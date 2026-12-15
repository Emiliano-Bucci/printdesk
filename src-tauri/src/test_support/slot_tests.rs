//! L'app contro la finta OfficeJet a posti contati (`fake_slots`): i comandi
//! non devono mai consumare i posti della stampante, e quando la stampa non
//! risponde più devono smettere di insistere e dirlo.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use crate::printer::StatusError;
use crate::stall::{Backoff, Stalls, Waiting};
use crate::test_support::fake_http::{Reply, Request, Router};
use crate::test_support::fake_printer::FakePrinter;
use crate::test_support::fake_slots::SlotServer;
use crate::{AppState, CommandError, JobError};

const SCANNER_STATUS: &str = include_str!("../../tests/fixtures/escl/officejet3830-status-idle.xml");

use super::printer_tests::quick_client;

fn scanner(r: &Request) -> Reply {
    match r.path.as_str() {
        "/eSCL/ScannerStatus" => Reply::raw_http("200 OK", "Content-Type: text/xml\r\n", SCANNER_STATUS.as_bytes()),
        _ => Reply::status(404),
    }
}

/// La finta OfficeJet con `slots` posti: IPP su /ipp/print, eSCL su /eSCL.
async fn officejet(slots: usize) -> (Arc<FakePrinter>, SlotServer) {
    let printer = FakePrinter::new();
    let ipp = printer.clone();
    let router = Router::new()
        .route("/ipp/print", move |r: &Request| ipp.handle(r))
        .route("/eSCL", scanner);
    (printer, SlotServer::start(slots, router).await)
}

/// Il polling di un pomeriggio, in piccolo: stato, capacità e scanner molte
/// volte di fila. Con due soli posti, ogni connessione deve liberare il suo.
#[tokio::test]
async fn polling_never_uses_up_the_printer_slots() {
    let (_, server) = officejet(2).await;
    let (printer, scanner) = (server.target(), server.scanner_target());
    let state = AppState::new(quick_client());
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
    assert_eq!(server.stats.leaked(), 0, "posti persi");
    assert_eq!(server.stats.max_taken(), 1, "mai due connessioni insieme");
    assert_eq!(server.stats.connections(), 24);
    let received = server.stats.received();
    assert!(
        received.iter().all(|r| r.header("Connection") == Some("close")),
        "ogni richiesta chiede alla stampante di chiudere lei"
    );
}

/// La raffica dell'avvio (stato, capacità, scanner insieme da più schermate):
/// la coda le manda una alla volta, e ognuna libera il posto.
#[tokio::test]
async fn a_burst_of_commands_takes_one_slot_at_a_time() {
    let (_, server) = officejet(2).await;
    let (printer, scanner) = (server.target(), server.scanner_target());
    let state = Arc::new(AppState::new(quick_client()));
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
    let mut state = AppState::new(quick_client());
    state.stalls = Stalls::new(QUICK);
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
