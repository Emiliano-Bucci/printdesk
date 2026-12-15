//! L'app contro la finta stampante: le stesse funzioni che usano i comandi
//! Tauri, con il client HTTP di produzione e la stessa coda.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use crate::capabilities::fetch_capabilities;
use crate::ipp::{self, IppError};
use crate::jobs::{self, JobStatus, PrintOptions, Quality};
use crate::endpoint::Endpoint;
use crate::printer::{StatusError, fetch_status, send_ipp};
use crate::queue::DeviceQueue;
use crate::{AppState, JobError};

use super::fake_http::{FakeServer, Reply, Request, Router};
use super::fake_printer::{FakePrinter, Fault, JOB_COMPLETED, valid_status_body};

fn jpeg(seed: u8) -> Vec<u8> {
    let mut data = vec![0xFF, 0xD8, 0xFF, 0xE0];
    data.extend(std::iter::repeat_n(seed, 2048));
    data.extend_from_slice(&[0xFF, 0xD9]);
    data
}

fn options(job_name: &str) -> PrintOptions {
    PrintOptions {
        job_name: job_name.into(),
        color: true,
        ..jobs::tests::options()
    }
}

/// Il client di produzione.
fn new_client() -> reqwest::Client {
    crate::http::client().unwrap()
}

/// Il client di produzione con tempi da test, per i casi di silenzio.
fn quick_client() -> reqwest::Client {
    crate::http::client_builder()
        .timeout(Duration::from_millis(400))
        .build()
        .unwrap()
}

/// Legge il lavoro finché non è finito, come fa l'interfaccia; restituisce gli stati visti.
async fn follow(client: &reqwest::Client, target: &Endpoint, job_id: i32) -> Vec<JobStatus> {
    let mut seen = Vec::new();
    for _ in 0..10 {
        let status = jobs::job_status(client, target, job_id).await.unwrap();
        let finished = status.finished;
        seen.push(status);
        if finished {
            return seen;
        }
    }
    panic!("il lavoro {job_id} non finisce: {seen:?}");
}

#[tokio::test]
async fn reads_status_and_capabilities() {
    let (_printer, server) = FakePrinter::start().await;
    let client = new_client();
    let status = fetch_status(&client, &server.target()).await.unwrap();
    assert_eq!(status.state, "idle");
    assert!(status.reasons.is_empty());
    assert_eq!(status.name.as_deref(), Some("OfficeJet finta"));
    assert_eq!(status.default_media.as_deref(), Some("A4"));
    let levels: Vec<_> = status
        .markers
        .iter()
        .map(|m| (m.kind.as_str(), m.level))
        .collect();
    assert_eq!(levels, vec![("black", Some(80)), ("color", Some(70))]);

    let caps = fetch_capabilities(&client, &server.target()).await.unwrap();
    assert!(caps.jpeg);
    assert_eq!(caps.media.len(), 4, "i formati custom_ restano fuori");
    assert_eq!(caps.default_media.as_deref(), Some("iso_a4_210x297mm"));
    assert_eq!(caps.default_media_type.as_deref(), Some("stationery"));
    assert_eq!(
        caps.qualities,
        vec![Quality::Draft, Quality::Normal, Quality::High]
    );
    assert!(caps.color && caps.monochrome);
}

#[tokio::test]
async fn prints_each_page_after_the_previous_one() {
    let (printer, server) = FakePrinter::start().await;
    let (client, target) = (new_client(), server.target());
    // Due copie di un documento di due pagine: 1-2, 1-2
    let pages = ["pagina 1", "pagina 2", "pagina 1", "pagina 2"];
    for (i, name) in pages.iter().enumerate() {
        let id = jobs::print_jpeg(&client, &target, &options(name), &jpeg(i as u8))
            .await
            .unwrap();
        let states: Vec<_> = follow(&client, &target, id)
            .await
            .iter()
            .map(|s| s.state)
            .collect();
        assert_eq!(states, vec!["processing", "completed"]);
    }
    let jobs = printer.jobs();
    assert_eq!(
        jobs.iter().map(|j| j.name.as_str()).collect::<Vec<_>>(),
        pages
    );
    for (i, job) in jobs.iter().enumerate() {
        assert_eq!(job.state, JOB_COMPLETED);
        assert_eq!(job.document, jpeg(i as u8), "il JPEG arriva intero");
        assert_eq!(job.media_type.as_deref(), Some("stationery"));
        assert_eq!(job.color_mode.as_deref(), Some("color"));
        assert_eq!(job.quality, Some(4));
    }
}

#[tokio::test]
async fn one_document_at_a_time() {
    let (_printer, server) = FakePrinter::start().await;
    let (client, target) = (new_client(), server.target());
    let first = jobs::print_jpeg(&client, &target, &options("uno"), &jpeg(1))
        .await
        .unwrap();
    let err = jobs::print_jpeg(&client, &target, &options("due"), &jpeg(2))
        .await
        .unwrap_err();
    assert!(
        matches!(&err, StatusError::Ipp(e) if e.is_busy()),
        "{err:?}"
    );
    assert_eq!(err.kind(), "busy");
    follow(&client, &target, first).await;
    assert!(
        jobs::print_jpeg(&client, &target, &options("due"), &jpeg(2))
            .await
            .is_ok()
    );
}

#[tokio::test]
async fn cancel_stops_a_job_and_tolerates_finished_ones() {
    let (printer, server) = FakePrinter::start().await;
    let (client, target) = (new_client(), server.target());
    printer.hold_jobs(true);
    let id = jobs::print_jpeg(&client, &target, &options("annullami"), &jpeg(1))
        .await
        .unwrap();
    assert_eq!(
        jobs::job_status(&client, &target, id).await.unwrap().state,
        "pending"
    );
    jobs::cancel_job(&client, &target, id).await.unwrap();
    let status = jobs::job_status(&client, &target, id).await.unwrap();
    assert_eq!((status.state, status.finished), ("canceled", true));
    // Già annullato (0x0404) o mai esistito (0x0406): niente da fermare
    jobs::cancel_job(&client, &target, id).await.unwrap();
    jobs::cancel_job(&client, &target, 999).await.unwrap();
    assert_eq!(
        jobs::job_status(&client, &target, 999).await.unwrap().state,
        "gone"
    );
    // Dopo l'annullamento la stampante accetta il documento dopo
    assert!(
        jobs::print_jpeg(&client, &target, &options("dopo"), &jpeg(2))
            .await
            .is_ok()
    );
}

#[tokio::test]
async fn stopped_printer_holds_the_job_and_refuses_new_ones() {
    let (printer, server) = FakePrinter::start().await;
    let (client, target) = (new_client(), server.target());
    let id = jobs::print_jpeg(&client, &target, &options("in attesa"), &jpeg(1))
        .await
        .unwrap();
    printer.stop("media-empty-error");

    let status = fetch_status(&client, &target).await.unwrap();
    assert_eq!(status.state, "stopped");
    assert_eq!(status.reasons[0].keyword, "media-empty");
    assert_eq!(status.reasons[0].severity, "error");
    let job = jobs::job_status(&client, &target, id).await.unwrap();
    assert_eq!((job.state, job.finished), ("pending", false));
    assert_eq!(job.message.as_deref(), Some("Carta esaurita"));
    // Ferma non accetta lavori: è un'altra cosa da "occupata"
    let err = jobs::print_jpeg(&client, &target, &options("altro"), &jpeg(2))
        .await
        .unwrap_err();
    assert!(
        matches!(&err, StatusError::Ipp(e) if e.is_not_accepting() && !e.is_busy()),
        "{err:?}"
    );
    assert_eq!(err.kind(), "not-accepting");

    // Carta rimessa: il lavoro riparte da dov'era
    printer.resume();
    let states: Vec<_> = follow(&client, &target, id)
        .await
        .iter()
        .map(|s| s.state)
        .collect();
    assert_eq!(states, vec!["processing", "completed"]);
}

#[tokio::test]
async fn unsupported_options_are_a_rejection() {
    let (printer, server) = FakePrinter::start().await;
    let mut opts = options("carta strana");
    opts.media_type = "com.hp.advanced-photo".into(); // parola valida, ma non di questa stampante
    let err = jobs::print_jpeg(&new_client(), &server.target(), &opts, &jpeg(1))
        .await
        .unwrap_err();
    assert!(
        matches!(&err, StatusError::Ipp(e) if e.is_rejection()),
        "{err:?}"
    );
    assert!(err.to_string().contains("0x040B"), "{err}");
    assert!(printer.jobs().is_empty());
}

/// I guasti di rete e di protocollo che la stampante può dare, con l'errore
/// esatto che l'app ne deve ricavare.
type Expected = fn(&StatusError) -> bool;

fn faults() -> Vec<(Fault, Expected)> {
    fn unreachable(e: &StatusError, text: &str) -> bool {
        matches!(e, StatusError::Unreachable(m) if m.contains(text))
    }
    vec![
        (Fault::TruncatedIpp, |e| {
            matches!(e, StatusError::Ipp(IppError::Truncated))
        }),
        // Una pagina HTML letta come IPP: "<h" non è una versione IPP
        (Fault::NotIpp, |e| {
            matches!(
                e,
                StatusError::Ipp(IppError::Malformed("non è una risposta IPP"))
            )
        }),
        (Fault::Http(500), |e| matches!(e, StatusError::Http(500))),
        (Fault::Http(503), |e| matches!(e, StatusError::Http(503))),
        (Fault::BrokenHttp, |e| {
            unreachable(e, "error sending request")
        }),
        (Fault::CutBody, |e| {
            unreachable(e, "error decoding response body")
        }),
        (Fault::Close, |e| unreachable(e, "error sending request")),
        (
            Fault::Silent,
            |e| matches!(e, StatusError::Unreachable(m) if m == "tempo scaduto"),
        ),
    ]
}

#[tokio::test]
async fn broken_answers_become_errors_and_the_next_request_works() {
    let (printer, server) = FakePrinter::start().await;
    let (client, target) = (quick_client(), server.target());
    let job = jobs::print_jpeg(&client, &target, &options("p"), &jpeg(1))
        .await
        .unwrap();
    for (fault, expected) in faults() {
        // Ogni operazione, perché le tolleranze (lavoro sparito, già
        // annullato) non nascondano un guasto vero
        for op in ["stato", "lavoro", "annulla", "stampa"] {
            if op == "stampa" && matches!(fault, Fault::Silent) {
                continue; // la stampa aspetta 90 s: vedi UPLOAD_TIMEOUT
            }
            printer.fail_next(fault.clone());
            let err = match op {
                "stato" => fetch_status(&client, &target).await.map(drop),
                "lavoro" => jobs::job_status(&client, &target, job).await.map(drop),
                "annulla" => jobs::cancel_job(&client, &target, job).await,
                _ => jobs::print_jpeg(&client, &target, &options("x"), &jpeg(2))
                    .await
                    .map(drop),
            }
            .unwrap_err();
            assert!(expected(&err), "{op}, {fault:?} → {err:?}");
            let status = fetch_status(&client, &target).await;
            assert!(status.is_ok(), "{op}, dopo {fault:?}: {status:?}");
        }
    }
    assert_eq!(printer.jobs().len(), 1, "nessun guasto ha creato lavori");
}

/// La stampante prende la pagina, poi la risposta si perde. L'app vede un
/// errore di rete ma il foglio esce: rimandarla ne stamperebbe due.
#[tokio::test]
async fn a_page_accepted_without_answer_is_still_printed() {
    let (printer, server) = FakePrinter::start().await;
    let (client, target) = (quick_client(), server.target());
    printer.fail_next(Fault::CloseAfterEffect);
    let err = jobs::print_jpeg(&client, &target, &options("persa"), &jpeg(1))
        .await
        .unwrap_err();
    assert!(matches!(err, StatusError::Unreachable(_)), "{err:?}");
    let jobs = printer.jobs();
    assert_eq!(jobs.len(), 1);
    assert_eq!(jobs[0].name, "persa");
}

/// Dopo l'invio senza risposta l'app ritrova il lavoro per nome, e da lì lo
/// segue o lo annulla come uno dei suoi.
#[tokio::test]
async fn a_page_without_answer_is_found_again_by_name() {
    let (printer, server) = FakePrinter::start().await;
    let target = server.target();
    let state = AppState::new(quick_client());
    // Un lavoro vecchio, finito, con un altro nome
    let old = state
        .print(&target, &options("vecchia"), &jpeg(1))
        .await
        .unwrap();
    while !state.job_status(&target, old).await.unwrap().finished {}

    printer.hold_jobs(true);
    printer.fail_next(Fault::CloseAfterEffect);
    let name = "lettera.pdf · pagina 2 di 3 · rif. K7Q2";
    let err = state
        .print(&target, &options(name), &jpeg(2))
        .await
        .unwrap_err();
    assert!(matches!(err, StatusError::Unreachable(_)), "{err:?}");
    // Finché non lo ritrova, non è uno dei suoi
    assert!(matches!(
        state.job_status(&target, old + 1).await,
        Err(JobError::Unknown(_))
    ));

    let found = state.find(&target, name).await.unwrap();
    assert_eq!(found, Some(old + 1));
    assert_eq!(
        state.job_status(&target, old + 1).await.unwrap().state,
        "pending"
    );
    state.cancel(&target, old + 1).await.unwrap();
    assert_eq!(printer.jobs()[1].state, super::fake_printer::JOB_CANCELED);

    // Un nome che non c'è: nessun lavoro (l'interfaccia dice "potrebbe essere partita")
    assert!(matches!(
        state.find(&target, "mai mandata").await,
        Err(JobError::Unknown(_))
    ));
}

/// Un nome oltre i 255 byte arriva tagliato alla stampante: la ricerca
/// confronta il nome tagliato, così la pagina persa si ritrova lo stesso.
#[tokio::test]
async fn a_lost_page_with_a_long_name_is_found_again() {
    let (printer, server) = FakePrinter::start().await;
    let target = server.target();
    let state = AppState::new(quick_client());
    let name = format!("{} · pagina 2 di 3", "契約書".repeat(40));
    assert!(name.len() > 255);
    printer.hold_jobs(true);
    printer.fail_next(Fault::CloseAfterEffect);
    let err = state
        .print(&target, &options(&name), &jpeg(1))
        .await
        .unwrap_err();
    assert!(matches!(err, StatusError::Unreachable(_)), "{err:?}");
    assert!(printer.jobs()[0].name.len() <= 255);
    let found = state.find(&target, &name).await.unwrap();
    assert_eq!(found, Some(printer.jobs()[0].id));
}

/// Una ripresa con lo stesso nome non ritrova il lavoro della volta prima:
/// un numero già noto non è la pagina persa.
#[tokio::test]
async fn a_lost_page_is_never_an_older_job_with_the_same_name() {
    let (printer, server) = FakePrinter::start().await;
    let target = server.target();
    let state = AppState::new(quick_client());
    let first = state
        .print(&target, &options("p2"), &jpeg(1))
        .await
        .unwrap();
    follow(&quick_client(), &target, first).await;

    // Di nuovo la stessa pagina, ma la richiesta muore prima di arrivare
    printer.fail_next(Fault::Close);
    state
        .print(&target, &options("p2"), &jpeg(1))
        .await
        .unwrap_err();
    assert_eq!(printer.jobs().len(), 1);
    assert_eq!(state.find(&target, "p2").await.unwrap(), None);
}

/// Una pagina sola può uscire prima che l'app torni a chiedere: si cerca
/// anche tra i lavori finiti.
#[tokio::test]
async fn a_lost_page_already_printed_is_found_among_finished_jobs() {
    let (printer, server) = FakePrinter::start().await;
    let target = server.target();
    let state = AppState::new(quick_client());
    printer.fail_next(Fault::CloseAfterEffect);
    state
        .print(&target, &options("veloce"), &jpeg(1))
        .await
        .unwrap_err();
    // La stampa finisce mentre l'app non sa niente
    let client = quick_client();
    follow(&client, &target, 1).await;

    assert_eq!(state.find(&target, "veloce").await.unwrap(), Some(1));
    let status = state.job_status(&target, 1).await.unwrap();
    assert_eq!((status.state, status.finished), ("completed", true));
    assert_eq!(
        printer
            .operations()
            .iter()
            .filter(|op| **op == ipp::OP_GET_JOBS)
            .count(),
        2,
        "prima tra gli aperti, poi tra i finiti"
    );
}

/// Si leggono e si annullano solo i lavori creati dall'app, su quella stampante.
#[tokio::test]
async fn only_jobs_sent_by_the_app_can_be_read_or_canceled() {
    let (printer, server) = FakePrinter::start().await;
    let target = server.target();
    let state = AppState::new(new_client());
    let job = state
        .print(&target, &options("mia"), &jpeg(1))
        .await
        .unwrap();
    let elsewhere = Endpoint {
        port: Some(server.port.wrapping_add(1)),
        ..target.clone()
    };
    let before = server.stats.requests();
    for (t, id) in [
        (&target, 0),
        (&target, -1),
        (&target, job + 1),
        (&elsewhere, job),
    ] {
        assert!(
            matches!(state.job_status(t, id).await, Err(JobError::Unknown(_))),
            "{id}"
        );
        assert!(
            matches!(state.cancel(t, id).await, Err(JobError::Unknown(_))),
            "{id}"
        );
    }
    assert_eq!(
        server.stats.requests(),
        before,
        "rifiutati senza chiedere alla stampante"
    );
    assert!(state.job_status(&target, job).await.is_ok());
    assert_eq!(printer.jobs().len(), 1);
}

/// Il finto server conta una richiesta dal primo byte: una lettura dello
/// stato che partisse durante un upload lento si vedrebbe. Senza coda si
/// vede, con la coda dei comandi no.
#[tokio::test]
async fn a_slow_upload_holds_the_printer_until_it_is_answered() {
    let (_printer, server) = FakePrinter::start().await;
    let target = server.target();
    server.stats.slow_reads(Duration::from_millis(15));
    let big = {
        let mut data = jpeg(3);
        data.resize(6 * 1024 * 1024, 0x55);
        data
    };

    // Senza coda: lo stato arriva mentre la pagina sta ancora salendo
    let client = new_client();
    let opts = options("grande");
    let (printed, status) = tokio::join!(jobs::print_jpeg(&client, &target, &opts, &big), async {
        tokio::time::sleep(Duration::from_millis(30)).await;
        fetch_status(&client, &target).await
    });
    printed.unwrap();
    status.unwrap();
    assert_eq!(
        server.stats.max_concurrent(),
        2,
        "il server vede la sovrapposizione"
    );

    // Con la coda dei comandi: mai due insieme
    let (_printer, server) = FakePrinter::start().await;
    let target = server.target();
    server.stats.slow_reads(Duration::from_millis(15));
    let state = AppState::new(new_client());
    let started = Instant::now();
    let (printed, status) = tokio::join!(state.print(&target, &opts, &big), async {
        tokio::time::sleep(Duration::from_millis(30)).await;
        state.status(&target).await
    });
    printed.unwrap();
    status.unwrap();
    assert_eq!(server.stats.max_concurrent(), 1);
    assert!(
        started.elapsed() > Duration::from_millis(60),
        "l'upload è stato davvero lento"
    );
}

#[tokio::test]
async fn lowercase_content_type_goes_unanswered_like_the_officejet() {
    let (_printer, server) = FakePrinter::start().await;
    let target = server.target();
    let body = || ipp::get_printer_attributes_request(1, &target.ipp_uri(), &["printer-state"]);
    // reqwest scrive le intestazioni in minuscolo se non gli si dice altro
    let plain = reqwest::Client::builder()
        .timeout(Duration::from_millis(300))
        .build()
        .unwrap();
    let err = send_ipp(&plain, &target, body(), None).await.unwrap_err();
    assert!(
        matches!(err, StatusError::Unreachable(ref m) if m == "tempo scaduto"),
        "{err:?}"
    );
    assert!(
        send_ipp(&quick_client(), &target, body(), None)
            .await
            .is_ok()
    );
}

/// Attraverso gli stessi metodi che usano i comandi Tauri: se uno saltasse
/// la coda, il server vedrebbe due richieste insieme.
#[tokio::test]
async fn commands_never_send_two_requests_at_once() {
    let (printer, server) = FakePrinter::start().await;
    let target = server.target();
    printer.set_latency(Duration::from_millis(15));
    let state = Arc::new(AppState::new(new_client()));
    let job = state
        .print(&target, &options("p1"), &jpeg(1))
        .await
        .unwrap();

    // Stato, capacità, lavoro, annullamento e stampa tutti insieme
    let mut tasks = Vec::new();
    for i in 0..15 {
        let (state, target) = (state.clone(), target.clone());
        tasks.push(tokio::spawn(async move {
            match i % 5 {
                0 => state
                    .status(&target)
                    .await
                    .map(drop)
                    .map_err(|e| e.to_string()),
                1 => state
                    .capabilities(&target)
                    .await
                    .map(drop)
                    .map_err(|e| e.to_string()),
                2 => state
                    .job_status(&target, job)
                    .await
                    .map(drop)
                    .map_err(|e| e.to_string()),
                3 => state.cancel(&target, job).await.map_err(|e| e.to_string()),
                // Rifiutata (c'è già un lavoro), ma è comunque una richiesta
                _ => state
                    .print(&target, &options("p2"), &jpeg(2))
                    .await
                    .map(drop)
                    .or(Ok(())),
            }
        }));
    }
    for task in tasks {
        task.await.unwrap().unwrap();
    }
    assert_eq!(server.stats.requests(), 16);
    assert_eq!(server.stats.max_concurrent(), 1);
}

#[tokio::test]
async fn without_the_queue_requests_overlap() {
    // Controllo del controllo: senza coda il server vede le sovrapposizioni
    let (printer, server) = FakePrinter::start().await;
    printer.set_latency(Duration::from_millis(30));
    let client = new_client();
    let target = server.target();
    let (a, b, c) = tokio::join!(
        fetch_status(&client, &target),
        fetch_status(&client, &target),
        fetch_capabilities(&client, &target)
    );
    assert!(a.is_ok() && b.is_ok() && c.is_ok());
    assert!(server.stats.max_concurrent() > 1);
}

#[tokio::test]
async fn a_request_that_times_out_frees_the_queue() {
    let (printer, server) = FakePrinter::start().await;
    let target = server.target();
    printer.fail_next(Fault::Silent);
    let queue = DeviceQueue::new(quick_client());
    // Contate dal lato del client: il server vede la chiusura un attimo dopo
    let (running, most) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let counted = async |h: &reqwest::Client| {
        let now = running.fetch_add(1, Ordering::SeqCst) + 1;
        most.fetch_max(now, Ordering::SeqCst);
        let result = fetch_status(h, &target).await;
        running.fetch_sub(1, Ordering::SeqCst);
        result
    };
    let started = Instant::now();
    let (first, second) = tokio::join!(
        queue.run(async |h| counted(h).await),
        queue.run(async |h| counted(h).await)
    );
    assert!(
        matches!(first, Err(StatusError::Unreachable(_))),
        "{first:?}"
    );
    assert!(second.is_ok(), "{second:?}");
    assert!(started.elapsed() < Duration::from_secs(2));
    assert_eq!(most.load(Ordering::SeqCst), 1);
    assert_eq!(printer.operations(), vec![ipp::OP_GET_PRINTER_ATTRIBUTES]);
}

#[tokio::test]
async fn cut_or_tampered_ipp_from_the_network_is_an_error_not_a_crash() {
    let (printer, server) = FakePrinter::start().await;
    let (client, target) = (new_client(), server.target());
    let good = valid_status_body();
    let mut bodies: Vec<Vec<u8>> = (0..good.len())
        .step_by(7)
        .map(|n| good[..n].to_vec())
        .collect();
    for at in (8..good.len()).step_by(5) {
        let mut bad = good.clone();
        bad[at] ^= 0xFF;
        bodies.push(bad);
    }
    // Una lunghezza dichiarata enorme dopo il primo attributo
    let mut liar = good.clone();
    liar[10..12].copy_from_slice(&u16::MAX.to_be_bytes());
    bodies.push(liar);
    let sent = bodies.len();
    let mut errors = 0;
    for body in bodies {
        printer.fail_next(Fault::Body(body));
        if fetch_status(&client, &target).await.is_err() {
            errors += 1;
        }
    }
    // Ogni taglio è un errore; un byte cambiato a volte dà una risposta ancora valida
    assert!(errors >= good.len() / 7, "{errors} errori su {sent}");
    assert!(
        fetch_status(&client, &target).await.is_ok(),
        "la stampante risponde ancora"
    );
}

/// Nessuno in ascolto: la pagina non è partita, e l'errore lo dice
/// (diverso da una risposta persa dopo l'invio).
#[tokio::test]
async fn a_refused_connection_is_not_a_lost_page() {
    let port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let target = Endpoint {
        host: "127.0.0.1".into(),
        port: Some(port),
        path: None,
    };
    let err = jobs::print_jpeg(&quick_client(), &target, &options("p"), &jpeg(1))
        .await
        .unwrap_err();
    assert!(matches!(err, StatusError::NotConnected(_)), "{err:?}");
    assert_eq!(err.kind(), "not-connected");
}

/// Stampante e scanner sulla stessa porta, come sulla OfficeJet: le
/// richieste IPP ed eSCL passano dalla stessa coda e non si sovrappongono
/// mai; senza coda sì.
#[tokio::test]
async fn printer_and_scanner_share_the_queue() {
    const SCANNER_STATUS: &str = include_str!("../../tests/fixtures/escl/officejet3830-status-idle.xml");
    let start = async || {
        let printer = FakePrinter::new();
        printer.set_latency(Duration::from_millis(80));
        let ipp = printer.clone();
        let router = Router::new()
            .route("/ipp/print", move |r: &Request| ipp.handle(r))
            .route("/eSCL", |r: &Request| match r.path.as_str() {
                "/eSCL/ScannerStatus" => Reply::After(
                    Duration::from_millis(80),
                    Box::new(Reply::raw_http("200 OK", "Content-Type: text/xml\r\n", SCANNER_STATUS.as_bytes())),
                ),
                _ => Reply::status(404),
            });
        FakeServer::start(router).await
    };

    // Senza coda: il server vede le due richieste insieme
    let server = start().await;
    let (printer, scanner) = (server.target(), server.scanner_target());
    let client = new_client();
    let (status, scan) = tokio::join!(fetch_status(&client, &printer), crate::escl::fetch_status(&client, &scanner));
    status.unwrap();
    scan.unwrap();
    assert_eq!(server.stats.max_concurrent(), 2, "il server vede la sovrapposizione");

    // Con la coda dei comandi: una per volta, ed entrambe arrivano
    let server = start().await;
    let (printer, scanner) = (server.target(), server.scanner_target());
    let state = AppState::new(new_client());
    let (status, scan) = tokio::join!(
        state.status(&printer),
        state.printer.run(async |c| crate::escl::fetch_status(c, &scanner).await)
    );
    status.unwrap();
    scan.unwrap();
    assert_eq!(server.stats.max_concurrent(), 1);
    let mut log = server.stats.log();
    log.sort();
    assert_eq!(log, vec!["GET /eSCL/ScannerStatus", "POST /ipp/print"]);

    // Un percorso che nessuno serve
    let response = new_client()
        .get(format!("http://127.0.0.1:{}/altro", server.port))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status().as_u16(), 404);
}
