//! Stato, capacità e stampa.

use std::time::Duration;

use tauri::State;
use tauri::ipc::{InvokeBody, Request};

use super::{CommandError, internal};
use crate::AppState;
use crate::borderless::BorderlessMedia;
use crate::capabilities::Capabilities;
use crate::discovery::{self, FoundPrinter};
use crate::endpoint::{self, Endpoint};
use crate::jobs::{self, JobStatus};
use crate::maintenance::{Command, Details};
use crate::printer::PrinterStatus;

/// Cerca le stampanti in rete per qualche secondo.
#[tauri::command]
pub(crate) async fn discover_printers(timeout_ms: Option<u64>) -> Result<Vec<FoundPrinter>, CommandError> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(4000).clamp(500, 15000));
    tauri::async_runtime::spawn_blocking(move || discovery::discover(timeout))
        .await
        .map_err(internal)?
        .map_err(|e| CommandError::new("discovery", e.to_string()))
}

/// Trasforma un indirizzo scritto a mano in una destinazione.
#[tauri::command]
pub(crate) fn parse_printer_address(input: String) -> Result<Endpoint, CommandError> {
    endpoint::parse_address(&input).map_err(|e| {
        let message = match e {
            endpoint::BadAddress::Invalid => {
                "Indirizzo non valido: serve una stampante della rete di casa, per esempio 192.168.1.20"
            }
            endpoint::BadAddress::LinkLocal => {
                "Gli indirizzi IPv6 fe80:: non si possono usare: scrivi il nome .local della stampante o il suo IPv4."
            }
            endpoint::BadAddress::ThisMac => "Questo è l'indirizzo del Mac, non della stampante.",
        };
        CommandError::new("invalid-address", message)
    })
}

/// Legge stato, avvisi e inchiostro via IPP.
#[tauri::command]
pub(crate) async fn printer_status(
    state: State<'_, AppState>,
    target: Endpoint,
    manual: Option<bool>,
) -> Result<PrinterStatus, CommandError> {
    state
        .status(&target, manual.unwrap_or(false))
        .await
        .map_err(CommandError::from)
}

/// Formati, carta, qualità e colore che la stampante dichiara.
#[tauri::command]
pub(crate) async fn printer_capabilities(
    state: State<'_, AppState>,
    target: Endpoint,
) -> Result<Capabilities, CommandError> {
    state.capabilities(&target).await.map_err(CommandError::from)
}

/// Le carte che la stampante stampa senza bordi. Si chiede solo quando la
/// carta scelta lo rende utile; se fallisce, il senza bordi resta spento.
#[tauri::command]
pub(crate) async fn printer_borderless(
    state: State<'_, AppState>,
    target: Endpoint,
) -> Result<Vec<BorderlessMedia>, CommandError> {
    state.borderless(&target).await.map_err(CommandError::from)
}

/// Manda una pagina JPEG come lavoro a sé e restituisce il numero del lavoro.
/// Il corpo è binario: vedi `jobs::parse_page_request`.
#[tauri::command]
pub(crate) async fn print_page(state: State<'_, AppState>, request: Request<'_>) -> Result<i32, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new("invalid-request", "manca la pagina da stampare"));
    };
    let (header, jpeg) =
        jobs::parse_page_request(body).map_err(|e| CommandError::new("invalid-request", e.to_string()))?;
    state.check_borderless(&header.target, &header.options).await?;
    state
        .print(&header.target, &header.options, jpeg)
        .await
        .map_err(CommandError::from)
}

/// Dopo un invio senza risposta: il numero del lavoro, se la pagina è
/// entrata in coda lo stesso.
#[tauri::command]
pub(crate) async fn find_print_job(
    state: State<'_, AppState>,
    target: Endpoint,
    job_name: String,
) -> Result<Option<i32>, CommandError> {
    state.find(&target, &job_name).await.map_err(CommandError::from)
}

/// Avanzamento di un lavoro mandato con `print_page`.
#[tauri::command]
pub(crate) async fn print_job_status(
    state: State<'_, AppState>,
    target: Endpoint,
    job_id: i32,
) -> Result<JobStatus, CommandError> {
    state.job_status(&target, job_id).await.map_err(CommandError::from)
}

#[tauri::command]
pub(crate) async fn cancel_print_job(
    state: State<'_, AppState>,
    target: Endpoint,
    job_id: i32,
    manual: Option<bool>,
) -> Result<(), CommandError> {
    state
        .cancel(&target, job_id, manual.unwrap_or(false))
        .await
        .map_err(CommandError::from)
}

/// Cartucce, pagine stampate, rete, firmware, risparmio e spegnimento, e i
/// comandi di manutenzione che la stampante dichiara (LEDM, vedi `maintenance`).
#[tauri::command]
pub(crate) async fn printer_details(
    state: State<'_, AppState>,
    target: Endpoint,
    manual: Option<bool>,
) -> Result<Details, CommandError> {
    state
        .printer_details(&target, manual.unwrap_or(false))
        .await
        .map_err(CommandError::from)
}

/// Pulizia delle testine, allineamento o pagina di prova. Restituisce per
/// quanti millisecondi la stampante resta occupata.
#[tauri::command]
pub(crate) async fn run_maintenance(
    state: State<'_, AppState>,
    target: Endpoint,
    command: Command,
) -> Result<u64, CommandError> {
    state.run_maintenance(&target, command).await?;
    Ok(command.busy().as_millis() as u64)
}
