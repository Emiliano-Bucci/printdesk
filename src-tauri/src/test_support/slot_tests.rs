//! L'app contro la finta OfficeJet a posti contati (`fake_slots`): i comandi
//! non devono mai consumare i posti della stampante, e quando la stampa non
//! risponde più devono smettere di insistere e dirlo.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use crate::commands::CommandError;
use crate::endpoint::Endpoint;
use crate::ledm::PowerSave;
use crate::printer::StatusError;
use crate::stall::{Ask, Backoff, Stalls, Waiting};
use crate::test_support::fake_http::{Handler, Reply, Request, Router};
use crate::test_support::fake_printer::FakePrinter;
use crate::test_support::fake_slots::SlotServer;
use crate::{AppState, JobError};

const SCANNER_STATUS: &str = include_str!("../../tests/fixtures/escl/officejet3830-status-idle.xml");
const POWER_SAVE: &str = include_str!("../../tests/fixtures/ledm/officejet3830-status-power-save.xml");
const READY: &str = include_str!("../../tests/fixtures/ledm/officejet3830-status-ready.xml");

use super::printer_tests::{jpeg, options, quick_client};

fn scanner(r: &Request) -> Reply {
    match r.path.as_str() {
        "/eSCL/ScannerStatus" => Reply::raw_http("200 OK", "Content-Type: text/xml\r\n", SCANNER_STATUS.as_bytes()),
        _ => Reply::status(404),
    }
}

/// LEDM della OfficeJet in risparmio energetico (cattura vera).
fn in_power_save() -> Reply {
    Reply::raw_http("200 OK", "Content-Type: text/xml\r\n", POWER_SAVE.as_bytes())
}

/// LEDM della OfficeJet sveglia e pronta (cattura vera).
fn ready() -> Reply {
    Reply::raw_http("200 OK", "Content-Type: text/xml\r\n", READY.as_bytes())
}

/// LEDM in risparmio finché `awake` è falso, poi sveglia.
fn waking(awake: Arc<AtomicBool>) -> impl Handler {
    move |_: &Request| {
        if awake.load(Ordering::SeqCst) {
            ready()
        } else {
            in_power_save()
        }
    }
}

/// La finta OfficeJet con `slots` posti: IPP su /ipp/print, eSCL su /eSCL,
/// LEDM (in risparmio energetico) su /DevMgmt, tutto sulla stessa porta.
async fn officejet(slots: usize) -> (Arc<FakePrinter>, SlotServer) {
    officejet_with_ledm(slots, in_power_save()).await
}

/// Come [`officejet`], ma LEDM risponde `ledm`.
async fn officejet_with_ledm(slots: usize, ledm: impl Handler) -> (Arc<FakePrinter>, SlotServer) {
    let printer = FakePrinter::new();
    let ipp = printer.clone();
    let router = Router::new()
        .route("/ipp/print", move |r: &Request| ipp.handle(r))
        .route("/eSCL", scanner)
        .route("/DevMgmt", ledm);
    (printer, SlotServer::start(slots, router).await)
}

/// Un `AppState` che legge LEDM dal finto server.
fn state_with_ledm(server: &SlotServer) -> AppState {
    AppState::new(quick_client(), Some(server.port))
}

/// Lo stato, e il risparmio energetico che dice, dopo che la lettura di
/// LEDM partita con lo stato prima è finita.
async fn power_save(state: &AppState, printer: &Endpoint) -> Option<bool> {
    state.power_save.settled().await;
    let status = state.status(printer, false).await.unwrap();
    state.power_save.settled().await;
    status.power_save
}

/// Quante richieste LEDM ha ricevuto il finto server.
fn ledm_requests(server: &SlotServer) -> usize {
    server
        .stats
        .received()
        .iter()
        .filter(|r| r.path.starts_with("/DevMgmt"))
        .count()
}

/// Il polling di un pomeriggio, in piccolo: stato, capacità e scanner molte
/// volte di fila. Con due soli posti, ogni connessione deve liberare il suo.
#[tokio::test]
async fn polling_never_uses_up_the_printer_slots() {
    let (_, server) = officejet(2).await;
    let (printer, scanner) = (server.target(), server.scanner_target());
    let state = state_with_ledm(&server);
    for round in 0..8 {
        state
            .status(&printer, false)
            .await
            .unwrap_or_else(|e| panic!("giro {round}: {e:?}"));
        state.capabilities(&printer).await.unwrap();
        state
            .printer
            .run(async |c| crate::escl::fetch_status(c, &scanner).await)
            .await
            .unwrap();
    }
    state.power_save.settled().await;
    assert_eq!(server.stats.leaked(), 0, "posti persi");
    assert_eq!(server.stats.max_taken(), 1, "mai due connessioni insieme");
    // Per giro: stato IPP, capacità, scanner; il risparmio energetico (LEDM)
    // una volta sola, poi vale un minuto
    assert_eq!(server.stats.connections(), 25);
    let received = server.stats.received();
    assert!(
        received.iter().all(|r| r.header("Connection") == Some("close")),
        "ogni richiesta chiede alla stampante di chiudere lei"
    );
}

/// Il risparmio energetico arriva con lo stato del giro dopo (lo stato non
/// aspetta LEDM), e per un minuto non si rilegge. Prima della lettura è
/// "ancora da leggere", non "no".
#[tokio::test]
async fn the_status_says_when_the_printer_is_in_power_save() {
    let (_, server) = officejet(2).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    let first = state.status(&printer, false).await.unwrap();
    assert_eq!(first.power_save, None, "ancora da leggere");
    for _ in 0..3 {
        assert_eq!(power_save(&state, &printer).await, Some(true));
    }
    assert_eq!(ledm_requests(&server), 1);
    assert_eq!(server.stats.connections(), 5, "quattro stati IPP e un LEDM");
}

/// Uno stato chiesto mentre LEDM non risponde arriva subito: la lettura di
/// LEDM va a parte, e il suo tempo scaduto (400 ms) non lo tocca.
#[tokio::test]
async fn the_status_does_not_wait_for_ledm() {
    let (_, server) = officejet_with_ledm(2, Reply::Silent).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    let started = std::time::Instant::now();
    assert_eq!(state.status(&printer, false).await.unwrap().power_save, None);
    assert!(
        started.elapsed() < Duration::from_millis(300),
        "{:?}",
        started.elapsed()
    );
    state.power_save.settled().await;
    assert_eq!(ledm_requests(&server), 1);
}

/// Due stati insieme: una sola lettura di LEDM.
#[tokio::test]
async fn two_statuses_at_once_read_ledm_once() {
    let (_, server) = officejet(2).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    let (a, b) = tokio::join!(state.status(&printer, false), state.status(&printer, false));
    a.unwrap();
    b.unwrap();
    state.power_save.settled().await;
    assert_eq!(ledm_requests(&server), 1);
}

/// Una HP appena svegliata risponde con calma: LEDM la aspetta col tempo del
/// client, senza abbandonare la richiesta (e perdere un posto).
#[tokio::test]
async fn a_slow_ledm_is_waited_for() {
    let slow = Reply::After(Duration::from_millis(250), Box::new(in_power_save()));
    let (_, server) = officejet_with_ledm(2, slow).await;
    let state = state_with_ledm(&server);
    let printer = server.target();
    state.status(&printer, false).await.unwrap();
    assert_eq!(power_save(&state, &printer).await, Some(true));
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert_eq!(server.stats.leaked(), 0);
}

/// Un intoppo di LEDM (errore del server, o nessuna risposta in tempo): lo
/// stato arriva lo stesso, il risparmio resta da leggere, e LEDM aspetta
/// prima di essere richiesto.
#[tokio::test]
async fn after_a_ledm_hitch_the_status_comes_and_ledm_waits() {
    let never = Reply::After(Duration::from_secs(5), Box::new(in_power_save()));
    for (ledm, read_to_the_end) in [(Reply::status(500), true), (never, false)] {
        let (_, server) = officejet_with_ledm(2, ledm).await;
        let printer = server.target();
        let state = state_with_ledm(&server);
        for _ in 0..3 {
            assert_eq!(power_save(&state, &printer).await, None);
        }
        assert_eq!(ledm_requests(&server), 1, "LEDM in pausa dopo l'intoppo");
        if read_to_the_end {
            // Il corpo del 500 si legge fino in fondo: chiude la stampante
            tokio::time::sleep(Duration::from_millis(50)).await;
            assert_eq!(server.stats.leaked(), 0);
        }
    }
}

/// Una stampante senza LEDM (404): non in risparmio, e LEDM non si richiede.
#[tokio::test]
async fn without_ledm_the_status_comes_and_ledm_is_not_asked_again() {
    let (_, server) = officejet_with_ledm(2, Reply::status(404)).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    state.status(&printer, false).await.unwrap();
    for _ in 0..3 {
        assert_eq!(power_save(&state, &printer).await, Some(false));
    }
    assert_eq!(server.stats.connections(), 5, "quattro stati IPP e un LEDM");
    assert_eq!(server.stats.leaked(), 0);
}

/// In stampa o ferma con un problema la stampante è sveglia: LEDM non si chiede.
#[tokio::test]
async fn a_printing_or_stopped_printer_is_not_asked_about_power_save() {
    let (fake, server) = officejet(2).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    fake.busy();
    for _ in 0..2 {
        let status = state.status(&printer, false).await.unwrap();
        assert_eq!((status.state.as_str(), status.power_save), ("processing", Some(false)));
    }
    fake.stop("media-empty-error");
    for _ in 0..2 {
        let status = state.status(&printer, false).await.unwrap();
        assert_eq!((status.state.as_str(), status.power_save), ("stopped", Some(false)));
    }
    state.power_save.settled().await;
    assert_eq!(ledm_requests(&server), 0);
}

/// In risparmio, poi in stampa, poi di nuovo ferma: il risparmio letto prima
/// non vale più, e per un minuto LEDM non si rilegge (la stampante lavora).
#[tokio::test]
async fn after_printing_the_old_power_save_is_forgotten() {
    let (fake, server) = officejet(2).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    state.status(&printer, false).await.unwrap();
    assert_eq!(power_save(&state, &printer).await, Some(true));

    fake.busy();
    assert_eq!(state.status(&printer, false).await.unwrap().state, "processing");
    fake.resume();
    assert_eq!(power_save(&state, &printer).await, Some(false));
    assert_eq!(power_save(&state, &printer).await, Some(false));
    assert_eq!(ledm_requests(&server), 1);
}

/// Una pagina mandata sveglia la stampante, anche se IPP dice ancora `idle`.
#[tokio::test]
async fn sending_a_page_forgets_the_old_power_save() {
    let (_, server) = officejet(2).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    state.status(&printer, false).await.unwrap();
    assert_eq!(power_save(&state, &printer).await, Some(true));

    state.print(&printer, &options("p1"), &jpeg(1)).await.unwrap();
    assert_eq!(power_save(&state, &printer).await, Some(false));
    assert_eq!(ledm_requests(&server), 1);
}

/// Il controllo a mano (Riprova, "Fatto, controlla") rilegge LEDM anche
/// con un valore fresco, e aspetta la lettura: il valore nuovo arriva subito.
#[tokio::test]
async fn a_manual_check_reads_ledm_again() {
    let awake = Arc::new(AtomicBool::new(false));
    let (_, server) = officejet_with_ledm(2, waking(awake.clone())).await;
    let printer = server.target();
    let mut state = state_with_ledm(&server);
    let no_gap = Backoff {
        manual_gap: Duration::ZERO,
        ..crate::stall::BACKOFF
    };
    state.power_save = PowerSave::new(Some(server.port), no_gap);
    state.status(&printer, false).await.unwrap();
    assert_eq!(power_save(&state, &printer).await, Some(true));

    awake.store(true, Ordering::SeqCst);
    assert_eq!(
        power_save(&state, &printer).await,
        Some(true),
        "il giro automatico non rilegge"
    );
    let checked = state.status(&printer, true).await.unwrap();
    assert_eq!(checked.power_save, Some(false));
    assert_eq!(ledm_requests(&server), 2);
}

/// Nessuna porta LEDM (le prove che non lo usano): non si chiede mai, e
/// non è in risparmio.
#[tokio::test]
async fn without_a_ledm_port_ledm_is_never_asked() {
    let (_, server) = officejet(2).await;
    let state = AppState::new(quick_client(), None);
    let printer = server.target();
    for _ in 0..2 {
        assert_eq!(state.status(&printer, true).await.unwrap().power_save, Some(false));
    }
    state.power_save.settled().await;
    assert_eq!(ledm_requests(&server), 0);
}

/// Il risparmio è dell'apparecchio: una scansione (porta 8080) sveglia la
/// stessa stampante letta con IPP (porta 631).
#[tokio::test]
async fn power_save_is_per_device_whatever_the_port() {
    let (_, server) = officejet(2).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    state.status(&printer, false).await.unwrap();
    assert_eq!(power_save(&state, &printer).await, Some(true));
    let scanner = Endpoint {
        port: Some(crate::escl::ESCL.port),
        ..server.scanner_target()
    };
    state.power_save.woke(&scanner);
    assert_eq!(state.status(&printer, false).await.unwrap().power_save, Some(false));
    state.power_save.settled().await;
    assert_eq!(ledm_requests(&server), 1);
}

/// Cosa succede mentre una lettura di LEDM aspetta il suo turno in coda.
enum Meanwhile {
    Nothing,
    Print,
    Scan,
    Stall,
}

/// Una lettura di LEDM già in coda non parte se intanto la stampante si è
/// messa a lavorare (pagina mandata, scansione) o la stampa si è bloccata;
/// neanche quella del Riprova, che non guarda la pausa del risveglio.
#[tokio::test]
async fn a_queued_ledm_read_does_not_run_once_the_printer_works() {
    for ask in [Ask::Auto, Ask::Retry] {
        for (meanwhile, expected) in [
            (Meanwhile::Nothing, 1),
            (Meanwhile::Print, 0),
            (Meanwhile::Scan, 0),
            (Meanwhile::Stall, 0),
        ] {
            let (_, server) = officejet(2).await;
            let printer = server.target();
            let mut state = state_with_ledm(&server);
            // Il Riprova senza pausa minima: lo ferma solo il risveglio
            let no_gap = Backoff {
                manual_gap: Duration::ZERO,
                ..QUICK
            };
            state.power_save = PowerSave::new(Some(server.port), no_gap);
            // La coda è occupata: la lettura di LEDM aspetta dietro
            let (release, hold) = tokio::sync::oneshot::channel::<()>();
            let queue = state.printer.clone();
            let blocker = tokio::spawn(async move { queue.run(async |_| drop(hold.await)).await });
            tokio::task::yield_now().await;
            let busy = state.busy_for_ledm(&printer);

            // Il Riprova aspetta la lettura: intanto succede il resto
            let (value, scan) = tokio::join!(state.power_save.current(&state.printer, &printer, ask, busy), async {
                tokio::task::yield_now().await;
                let mut scan = None;
                match meanwhile {
                    Meanwhile::Nothing => release.send(()).unwrap(),
                    Meanwhile::Print => {
                        let (options, page) = (options("p1"), jpeg(1));
                        // La pagina si prenota prima, poi la coda si libera
                        let (sent, ()) = tokio::join!(state.print(&printer, &options, &page), async {
                            release.send(()).unwrap()
                        });
                        sent.unwrap();
                    }
                    Meanwhile::Scan => {
                        scan = state.activity.enter_scan().ok();
                        release.send(()).unwrap();
                    }
                    Meanwhile::Stall => {
                        state.stalls.timed_out(&printer.stall_key());
                        release.send(()).unwrap();
                    }
                }
                scan
            });
            if ask == Ask::Auto {
                assert_eq!(value, None, "il giro automatico non aspetta");
            }
            blocker.await.unwrap();
            state.power_save.settled().await;
            drop(scan);
            assert_eq!(ledm_requests(&server), expected, "{ask:?}");
        }
    }
}

/// Il Riprova durante una scansione non aspetta una lettura che non partirà.
#[tokio::test]
async fn a_retry_during_a_scan_does_not_wait_for_ledm() {
    let (_, server) = officejet(2).await;
    let printer = server.target();
    let state = state_with_ledm(&server);
    let (release, hold) = tokio::sync::oneshot::channel::<()>();
    let queue = state.printer.clone();
    let blocker = tokio::spawn(async move { queue.run(async |_| drop(hold.await)).await });
    tokio::task::yield_now().await;
    let scan = state.activity.enter_scan().ok();
    let started = std::time::Instant::now();
    let busy = state.busy_for_ledm(&printer);
    assert_eq!(
        state
            .power_save
            .current(&state.printer, &printer, Ask::Retry, busy)
            .await,
        None
    );
    assert!(
        started.elapsed() < Duration::from_millis(500),
        "{:?}",
        started.elapsed()
    );
    release.send(()).unwrap();
    blocker.await.unwrap();
    state.power_save.settled().await;
    drop(scan);
    assert_eq!(ledm_requests(&server), 0);
}

/// La raffica dell'avvio (stato, capacità, scanner insieme da più schermate):
/// la coda le manda una alla volta, e ognuna libera il posto.
#[tokio::test]
async fn a_burst_of_commands_takes_one_slot_at_a_time() {
    let (_, server) = officejet(2).await;
    let (printer, scanner) = (server.target(), server.scanner_target());
    let state = Arc::new(AppState::new(quick_client(), None));
    let mut tasks = Vec::new();
    for _ in 0..4 {
        let (state, printer, scanner) = (state.clone(), printer.clone(), scanner.clone());
        tasks.push(tokio::spawn(async move {
            let (a, b, c) = tokio::join!(
                state.status(&printer, false),
                state.capabilities(&printer),
                state
                    .printer
                    .run(async |c| crate::escl::fetch_status(c, &scanner).await)
            );
            a.is_ok() && b.is_ok() && c.is_ok()
        }));
    }
    for task in tasks {
        assert!(task.await.unwrap());
    }
    assert_eq!(server.stats.leaked(), 0);
    assert_eq!(server.stats.max_taken(), 1);
}

const QUICK: Backoff = Backoff {
    first: Duration::from_millis(600),
    max: Duration::from_secs(2),
    manual_gap: Duration::from_millis(200),
};

/// Una stampa che non risponde finché `stuck` è vero (e perde un posto a
/// ogni richiesta, come la OfficeJet), lo scanner a parte sulla sua porta.
async fn stuck_officejet(stuck: Arc<AtomicBool>) -> (SlotServer, SlotServer, AppState) {
    let printer = FakePrinter::new();
    let ipp = SlotServer::start(4, move |r: &Request| {
        if stuck.load(Ordering::SeqCst) {
            Reply::Silent
        } else {
            printer.handle(r)
        }
    })
    .await;
    let escl = SlotServer::start(2, scanner).await;
    let mut state = AppState::new(quick_client(), None);
    state.stalls = Arc::new(Stalls::new(QUICK));
    state.scanner_port = escl.port;
    (ipp, escl, state)
}

fn waiting(result: Result<impl std::fmt::Debug, StatusError>) -> Waiting {
    match result {
        Err(StatusError::Waiting(w)) => w,
        other => panic!("doveva aspettare: {other:?}"),
    }
}

/// La stampa non risponde ma lo scanner sì: l'app lo dice ("stalled", con
/// quando riprova) e per un po' non apre più connessioni alla stampa.
#[tokio::test]
async fn a_stuck_printer_is_left_alone_and_the_error_says_why() {
    let (ipp, escl, state) = stuck_officejet(Arc::new(AtomicBool::new(true))).await;
    let printer = ipp.target();
    let err = state.status(&printer, false).await.unwrap_err();
    assert_eq!(err.kind(), "stalled", "{err:?}");
    assert_eq!(err.to_string(), "la stampante è accesa ma la stampa non risponde");
    let sent = CommandError::from(err);
    assert!(sent.retry_in_ms.is_some_and(|ms| ms <= 600), "{sent:?}");

    for _ in 0..5 {
        assert!(waiting(state.status(&printer, false).await).scanner_answers);
    }
    assert!(matches!(
        state.capabilities(&printer).await,
        Err(StatusError::Waiting(_))
    ));
    assert_eq!(ipp.stats.connections(), 1, "nessun tentativo durante l'attesa");
    assert_eq!(escl.stats.connections(), 1, "lo scanner si guarda una volta");
    assert_eq!(escl.stats.leaked(), 0);
}

/// Stato e capacità chiesti insieme a una stampa bloccata: quella rimasta in
/// fila dietro alla richiesta scaduta non parte più.
#[tokio::test]
async fn a_request_queued_behind_a_timeout_does_not_go_out() {
    let (ipp, _escl, state) = stuck_officejet(Arc::new(AtomicBool::new(true))).await;
    let printer = ipp.target();
    let (status, caps) = tokio::join!(state.status(&printer, false), state.capabilities(&printer));
    assert_eq!(status.unwrap_err().kind(), "stalled");
    waiting(caps);
    assert_eq!(ipp.stats.connections(), 1, "una sola connessione persa");
}

/// Finita l'attesa si riprova una volta; se la stampa risponde, tutto riparte.
/// Il pulsante Riprova anticipa il tentativo, ma non fa raffica.
#[tokio::test]
async fn after_the_wait_the_printer_is_asked_again_and_recovers() {
    let stuck = Arc::new(AtomicBool::new(true));
    let (ipp, _escl, state) = stuck_officejet(stuck.clone()).await;
    let printer = ipp.target();
    state.status(&printer, false).await.unwrap_err();

    tokio::time::sleep(QUICK.manual_gap).await;
    let wait = waiting(state.status(&printer, true).await).retry_in;
    assert!(
        wait > QUICK.first && wait <= QUICK.first * 2,
        "l'attesa raddoppia: {wait:?}"
    );
    assert_eq!(ipp.stats.connections(), 2, "il Riprova è partito");
    waiting(state.status(&printer, true).await);
    assert_eq!(ipp.stats.connections(), 2, "ma non due volte di fila");

    stuck.store(false, Ordering::SeqCst);
    tokio::time::sleep(QUICK.first * 2).await;
    state
        .status(&printer, false)
        .await
        .expect("la stampa risponde di nuovo");
    state.status(&printer, false).await.expect("e non c'è più attesa");
    assert_eq!(ipp.stats.connections(), 4);
}

/// Né stampa né scanner rispondono: per l'app è spenta o lontana, non bloccata.
#[tokio::test]
async fn a_printer_that_does_not_answer_at_all_is_not_called_stuck() {
    let (ipp, escl, mut state) = stuck_officejet(Arc::new(AtomicBool::new(true))).await;
    let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    state.scanner_port = closed.local_addr().unwrap().port();
    drop(closed);
    let printer = ipp.target();
    // Già il primo tempo scaduto dice quanto aspetta (non "ogni 10 secondi")
    let first = waiting(state.status(&printer, false).await);
    assert!(!first.scanner_answers && !first.retry_in.is_zero(), "{first:?}");
    let err = state.status(&printer, false).await.unwrap_err();
    assert_eq!(err.kind(), "not-connected", "{err:?}");
    assert_eq!(err.to_string(), "la stampante non risponde");
    assert_eq!(ipp.stats.connections(), 1);
    assert_eq!(escl.stats.connections(), 0);
}

/// Uno scanner che risponde con un errore (503) non basta per dire "lo
/// scanner funziona, intanto scansiona".
#[tokio::test]
async fn a_scanner_that_answers_with_an_error_is_not_working() {
    let (ipp, _escl, mut state) = stuck_officejet(Arc::new(AtomicBool::new(true))).await;
    let broken = SlotServer::start(4, |_: &Request| Reply::raw_http("503 Service Unavailable", "", b"")).await;
    state.scanner_port = broken.port;
    let err = state.status(&ipp.target(), false).await.unwrap_err();
    assert_eq!(err.kind(), "not-connected", "{err:?}");
    assert_eq!(broken.stats.connections(), 1, "lo scanner è stato chiesto");
}

/// Subito dopo un tempo scaduto: l'annullamento automatico aspetta come gli
/// altri giri, quello del pulsante Annulla parte comunque (anche dentro la
/// pausa minima del Riprova), perché perso lascerebbe uscire la pagina.
#[tokio::test]
async fn only_the_cancel_button_goes_out_during_the_wait() {
    let (ipp, _escl, state) = stuck_officejet(Arc::new(AtomicBool::new(true))).await;
    let printer = ipp.target();
    waiting(state.status(&printer, false).await);
    state.remember(&printer, 7);
    let auto = state.cancel(&printer, 7, false).await.unwrap_err();
    assert!(matches!(auto, JobError::Printer(StatusError::Waiting(_))), "{auto:?}");
    assert_eq!(ipp.stats.connections(), 1, "l'annullamento automatico non esce");
    let manual = state.cancel(&printer, 7, true).await.unwrap_err();
    assert!(matches!(manual, JobError::Printer(StatusError::TimedOut)), "{manual:?}");
    assert_eq!(ipp.stats.connections(), 2, "quello del pulsante sì");
}

/// La chiave dell'attesa non cambia con maiuscole o punto finale nel nome,
/// né con la forma in cui è scritto un IPv6.
#[test]
fn the_wait_is_per_device_however_the_name_is_written() {
    let at = |host: &str| crate::endpoint::Endpoint {
        host: host.into(),
        port: None,
        path: None,
    };
    assert_eq!(at("HP.local.").stall_key(), at("hp.local").stall_key());
    assert_ne!(at("hp.local").stall_key(), at("altra.local").stall_key());
    assert_eq!(at("fd00:0:0::20").stall_key(), at("FD00::20").stall_key());
    assert_eq!(at("fd00::20").stall_key(), "fd00::20:631");
    assert_ne!(at("fd00::20").stall_key(), at("fd00::21").stall_key());
}
