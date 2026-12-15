//! Le risposte vere della OfficeJet 3830 (vedi `officejet/README.md`), lette
//! con le funzioni dell'app: se il lettore IPP o le decodifiche cambiano in
//! modo che la stampante vera non si capisca più, questi test se ne accorgono.

use crate::capabilities::capabilities_from;
use crate::ipp::{self, IppError};
use crate::jobs::{job_named, job_status_from};
use crate::printer::{PrinterStatus, fetch_status, status_from_attributes};

use super::fake_printer::{FakePrinter, Fault};

macro_rules! real {
    ($name:literal) => {
        include_bytes!(concat!("officejet/", $name, ".ipp")).as_slice()
    };
}

fn status(data: &[u8]) -> PrinterStatus {
    let response = ipp::parse_response(data).unwrap();
    status_from_attributes(&response.attributes, "ipp://192.168.1.20/ipp/print".into())
}

fn reasons(s: &PrinterStatus) -> Vec<(&str, &str)> {
    s.reasons
        .iter()
        .map(|r| (r.keyword.as_str(), r.severity.as_str()))
        .collect()
}

#[test]
fn printer_status_from_the_real_printer() {
    let idle = status(real!("status-prima"));
    assert_eq!(idle.state, "idle");
    assert_eq!(reasons(&idle), [("media-empty", "report")]);
    assert!(idle.uuid.is_some() && !idle.markers.is_empty());
    assert_eq!(idle.default_media.as_deref(), Some("A4"));

    // Durante il lavoro, prima di fermarsi: la carta che manca è già lì,
    // a gravità report (l'interfaccia lo mostra subito)
    for name in [real!("status-durante1"), real!("status-durante2")] {
        let s = status(name);
        assert_eq!(s.state, "processing");
        assert!(reasons(&s).contains(&("media-empty", "report")), "{:?}", s.reasons);
    }
    for name in [real!("status-durante3"), real!("status-durante4")] {
        let s = status(name);
        assert_eq!(s.state, "stopped");
        let r = reasons(&s);
        assert!(r.contains(&("media-empty", "error")), "{r:?}");
        assert!(r.iter().any(|(k, _)| *k == "media-needed"), "{r:?}");
    }
    assert_eq!(status(real!("status-dopo-annulla")).state, "idle");
}

#[test]
fn capabilities_from_the_real_printer() {
    let response = ipp::parse_response(real!("capabilities")).unwrap();
    let c = capabilities_from(&response.attributes);
    assert!(c.jpeg && c.color && c.monochrome);
    let a4 = c.media.iter().find(|m| m.keyword == "iso_a4_210x297mm").unwrap();
    assert_eq!((a4.width_hmm, a4.height_hmm), (21000, 29700));
    assert!(c.media_types.iter().any(|t| t == "stationery"));
    assert!(!c.qualities.is_empty());
}

#[test]
fn a_real_job_from_print_to_cancel() {
    for name in [
        real!("validate-job-color"),
        real!("validate-job-mono"),
        real!("cancel-job-color"),
    ] {
        assert!(ipp::parse_response(name).is_ok());
    }
    let printed = ipp::parse_response(real!("print-job-color")).unwrap();
    assert_eq!(ipp::first_int(&printed.attributes, "job-id"), Some(1));

    let state = |data: &[u8]| job_status_from(&ipp::parse_response(data).unwrap().attributes);
    for name in [real!("job-status-giro1"), real!("job-status-giro2")] {
        let s = state(name);
        assert_eq!((s.state, s.finished), ("processing", false));
        assert!(s.reasons.is_empty(), "\"none\" non è un motivo: {:?}", s.reasons);
    }
    for name in [
        real!("job-status-giro3"),
        real!("job-status-giro4"),
        real!("job-attributes-giro4"),
    ] {
        let s = state(name);
        assert_eq!((s.state, s.finished), ("stopped", false));
        assert!(s.reasons.is_empty());
    }
    for name in [real!("job-status-dopo-annulla"), real!("job-attributes-dopo-annulla")] {
        let s = state(name);
        assert_eq!((s.state, s.finished), ("canceled", true));
    }
    assert_eq!(
        state(real!("job-attributes-dopo-annulla")).reasons,
        ["job-canceled-by-user"]
    );
}

#[test]
fn get_jobs_from_the_real_printer() {
    for name in [
        real!("get-jobs-prima"),
        real!("get-jobs-dopo-validate"),
        real!("get-jobs-dopo-annulla"),
        real!("get-jobs-dopo-annulla-5s"),
        real!("get-jobs-finale"),
        real!("get-jobs-finale-2"),
    ] {
        assert!(ipp::parse_response(name).unwrap().jobs.is_empty());
    }
    let done = ipp::parse_response(real!("get-jobs-controllo")).unwrap();
    assert_eq!(done.jobs.len(), 1);
    assert_eq!(job_named(&done.jobs, "prova.pdf", |_| true), Some(1));
    assert_eq!(job_named(&done.jobs, "altro.pdf", |_| true), None);
    // Un lavoro già noto (o più vecchio dell'invio) non è la pagina persa
    assert_eq!(job_named(&done.jobs, "prova.pdf", |id| id > 1), None);
}

#[test]
fn every_real_response_survives_truncation() {
    // Tagliata in qualunque punto, una risposta vera dà un errore, mai un panic
    let data = real!("capabilities");
    for cut in (0..data.len()).step_by(97) {
        if let Err(e) = ipp::parse_response(&data[..cut]) {
            assert!(matches!(e, IppError::Malformed(_) | IppError::Truncated), "{e:?}");
        }
    }
}

/// La stessa risposta vera, ma attraverso HTTP e la funzione dei comandi.
#[tokio::test]
async fn real_status_through_http() {
    let (printer, server) = FakePrinter::start().await;
    printer.fail_next(Fault::Body(real!("status-durante3").to_vec()));
    let s = fetch_status(&crate::http::client().unwrap(), &server.target())
        .await
        .unwrap();
    assert_eq!(s.state, "stopped");
    assert!(reasons(&s).contains(&("media-empty", "error")));
}

/// Gli stati in `e2e/replay/officejet` sono quelli della prova dal vivo,
/// salvati da questa parte: un campo nuovo di `PrinterStatus` (come
/// `powerSave`) va aggiunto a mano anche lì, e questa prova lo ricorda.
#[test]
fn the_e2e_replays_have_the_fields_the_status_sends() {
    let keys = |value: serde_json::Value| -> Vec<String> {
        let mut keys: Vec<String> = value.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        keys
    };
    let sent = keys(serde_json::to_value(status(real!("status-prima"))).unwrap());
    let replays = [
        include_str!("../../../e2e/replay/officejet/status-idle.json"),
        include_str!("../../../e2e/replay/officejet/status-processing.json"),
        include_str!("../../../e2e/replay/officejet/status-stopped.json"),
        include_str!("../../../e2e/replay/officejet/status-after.json"),
    ];
    for replay in replays {
        assert_eq!(keys(serde_json::from_str(replay).unwrap()), sent);
    }
}
