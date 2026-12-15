//! Scansione con eSCL (AirScan): capacità e stato dello scanner, lavoro di
//! scansione (`POST ScanJobs`, `GET NextDocument` fino alla fine, pulizia).
//!
//! Comportamento della OfficeJet 3833, letto dalla stampante vera
//! (fixture in `tests/fixtures/escl/`):
//! - servizio `_uscan._tcp` sulla porta 8080, percorso `eSCL`;
//! - `POST ScanJobs` risponde `201 Created` con `Location` assoluto;
//! - dal vetro, la prima `NextDocument` restituisce la pagina JPEG e la
//!   seconda `404`: solo allora il lavoro risulta concluso;
//! - con l'alimentatore vuoto `POST ScanJobs` risponde `409 Conflict`;
//! - `DELETE` su un lavoro concluso risponde `404` (va ignorato).
//!
//! Come per IPP: intestazioni con le maiuscole (`Content-Type`), una
//! richiesta alla volta (vedi [`crate::queue::PrinterQueue`]), nessuna connessione
//! tenuta aperta.

mod capabilities;
mod http;
mod job;
mod settings;
mod status;
mod stop;

use crate::endpoint::{Defaults, Endpoint};
use crate::http::BodyError;
use crate::xml::XmlError;

pub(crate) use capabilities::ScannerCapabilities;
pub(crate) use http::{answers, fetch_capabilities, fetch_status};
pub(crate) use job::{CancelToken, ScanEvent, run_scan};
/// Fuori da `escl` serve solo alla prova con la stampante vera
#[cfg(test)]
pub(crate) use settings::ScanSource;
pub(crate) use settings::{ScanColor, ScanSettings, resolve};
pub(crate) use status::ScannerStatus;
pub(crate) use stop::StopReason;

pub(crate) const ESCL: Defaults = Defaults {
    port: 8080,
    path: "eSCL",
};

/// Lo scanner di una stampante HP dove sta di solito: stesso indirizzo,
/// porta e percorso eSCL standard.
pub(crate) fn beside(printer: &Endpoint) -> Endpoint {
    Endpoint {
        host: printer.host.clone(),
        port: Some(ESCL.port),
        path: Some(ESCL.path.into()),
    }
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum EsclError {
    #[error("lo scanner non risponde ({0})")]
    Unreachable(String),
    #[error("risposta HTTP {0} dallo scanner")]
    Http(u16),
    #[error("risposta dello scanner non valida: {0}")]
    Xml(String),
    #[error("lo scanner è occupato: riprova tra poco")]
    Busy,
    #[error("non ci sono fogli nell'alimentatore")]
    FeederEmpty,
    /// Il testo viene dalla tabella di `stop`, mai dal codice dello scanner
    #[error("{0}")]
    Feeder(stop::FeederProblem),
    #[error("{0}")]
    Unsupported(String),
    #[error("lo scanner non ha indicato un indirizzo valido per il lavoro")]
    BadLocation,
    #[error("risposta dello scanner troppo grande")]
    TooLarge,
    #[error("lo scanner ha mandato un formato inatteso ({0})")]
    UnexpectedFormat(String),
    #[error("lo scanner non ha mandato nessuna pagina")]
    NoPages,
    #[error("impossibile conservare la pagina: {0}")]
    Storage(String),
    #[error("scansione annullata")]
    Cancelled,
}

impl EsclError {
    /// Categoria semplice per l'interfaccia.
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            EsclError::Unreachable(_) => "unreachable",
            EsclError::Http(_)
            | EsclError::Xml(_)
            | EsclError::NoPages
            | EsclError::BadLocation
            | EsclError::TooLarge
            | EsclError::UnexpectedFormat(_) => "protocol",
            EsclError::Busy => "busy",
            EsclError::FeederEmpty => "feeder-empty",
            EsclError::Feeder(_) => "feeder",
            EsclError::Unsupported(_) => "unsupported",
            EsclError::Storage(_) => "storage",
            EsclError::Cancelled => "cancelled",
        }
    }
}

impl From<XmlError> for EsclError {
    fn from(e: XmlError) -> Self {
        match e {
            XmlError::TooLarge => EsclError::TooLarge,
            other => EsclError::Xml(other.to_string()),
        }
    }
}

impl From<BodyError> for EsclError {
    fn from(e: BodyError) -> Self {
        match e {
            BodyError::TooLarge(_) => EsclError::TooLarge,
            BodyError::Interrupted(reason) => EsclError::Unreachable(reason),
            BodyError::TimedOut => EsclError::Unreachable("tempo scaduto".into()),
        }
    }
}

/// Fixture della OfficeJet vera e un finto scanner, per le prove dei moduli.
#[cfg(test)]
pub(crate) mod testing {
    use std::sync::Arc;

    use crate::endpoint::Endpoint;
    use crate::queue::PrinterQueue;
    use crate::test_support::fake_http::{FakeServer, Handler, Stats};

    pub(crate) const CAPS: &str = include_str!("../tests/fixtures/escl/officejet3830-capabilities.xml");
    pub(crate) const STATUS_IDLE: &str = include_str!("../tests/fixtures/escl/officejet3830-status-idle.xml");
    pub(super) const STATUS_DONE: &str = include_str!("../tests/fixtures/escl/officejet3830-status-job-completed.xml");
    pub(crate) const PAGE: &[u8] = include_bytes!("../tests/fixtures/escl/officejet3830-platen-75dpi.jpg");

    /// Un finto scanner sul server delle prove: lo scanner e le richieste
    /// che ha ricevuto.
    pub(super) async fn fake_scanner(handler: impl Handler) -> (Endpoint, Arc<Stats>) {
        let server = FakeServer::start(handler).await;
        (server.scanner_target(), server.stats)
    }

    /// La coda vera, con un client nuovo per ogni prova.
    pub(super) fn queue() -> PrinterQueue {
        PrinterQueue::new(crate::http::client().unwrap())
    }

    /// Lo stato con un solo lavoro e lo stato dell'alimentatore dati.
    pub(super) fn status_xml(adf: &str, job: Option<(&str, &str, &str)>) -> String {
        let jobs = job
            .map(|(uri, state, reason)| {
                format!(
                    "<scan:Jobs><scan:JobInfo><pwg:JobUri>{uri}</pwg:JobUri><pwg:JobState>{state}</pwg:JobState>\
                     <pwg:JobStateReasons><pwg:JobStateReason>{reason}</pwg:JobStateReason></pwg:JobStateReasons>\
                     </scan:JobInfo></scan:Jobs>"
                )
            })
            .unwrap_or_default();
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><scan:ScannerStatus xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm"><pwg:Version>2.5</pwg:Version><pwg:State>Idle</pwg:State><scan:AdfState>{adf}</scan:AdfState>{jobs}</scan:ScannerStatus>"#
        )
    }
}
