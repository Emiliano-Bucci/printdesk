//! I comandi che l'interfaccia chiama, divisi per area. `lib.rs` li registra.

pub(crate) mod archive;
pub(crate) mod mac;
pub(crate) mod printer;
pub(crate) mod scan;

use serde::Serialize;

use crate::activity::Conflict;
use crate::endpoint::InvalidEndpoint;
use crate::maintenance::MaintenanceError;
use crate::printer::StatusError;
use crate::{JobError, escl};

/// Errore mandato all'interfaccia: una categoria e un messaggio leggibile.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommandError {
    pub(crate) kind: &'static str,
    pub(crate) message: String,
    /// Fra quanto la stampante accetta un nuovo tentativo (vedi `stall`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) retry_in_ms: Option<u64>,
}

impl CommandError {
    pub(crate) fn new(kind: &'static str, message: impl Into<String>) -> Self {
        CommandError {
            kind,
            message: message.into(),
            retry_in_ms: None,
        }
    }
}

impl From<escl::EsclError> for CommandError {
    fn from(e: escl::EsclError) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

impl From<Conflict> for CommandError {
    fn from(e: Conflict) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

impl From<InvalidEndpoint> for CommandError {
    fn from(e: InvalidEndpoint) -> Self {
        CommandError::new("invalid-address", e.to_string())
    }
}

impl From<StatusError> for CommandError {
    fn from(e: StatusError) -> Self {
        let retry_in_ms = match &e {
            StatusError::Waiting(w) => Some(w.retry_in.as_millis() as u64),
            _ => None,
        };
        CommandError {
            retry_in_ms,
            ..CommandError::new(e.kind(), e.to_string())
        }
    }
}

impl From<JobError> for CommandError {
    fn from(e: JobError) -> Self {
        match e {
            JobError::Unknown(e) => CommandError::new("invalid-request", e.to_string()),
            JobError::Conflict(e) => e.into(),
            JobError::Printer(e) => e.into(),
        }
    }
}

impl From<MaintenanceError> for CommandError {
    fn from(e: MaintenanceError) -> Self {
        let retry_in_ms = match &e {
            MaintenanceError::Waiting { retry_in } => Some(retry_in.as_millis() as u64).filter(|ms| *ms > 0),
            // Il comando può essere partito: la stampante è occupata per tanto
            MaintenanceError::Unsure { busy } => Some(busy.as_millis() as u64),
            _ => None,
        };
        CommandError {
            retry_in_ms,
            ..CommandError::new(e.kind(), e.to_string())
        }
    }
}

impl From<crate::archive::ArchiveError> for CommandError {
    fn from(e: crate::archive::ArchiveError) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

pub(crate) fn internal(e: impl std::fmt::Display) -> CommandError {
    CommandError::new("internal", e.to_string())
}
