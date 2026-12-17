//! Quello che arriva dal Mac: i file aperti con PrintDesk (vedi `incoming`).

use tauri::State;
use tauri::ipc::Response;

use super::{CommandError, internal};
use crate::incoming::{self, Incoming};

/// I file che il Mac ha consegnato dall'ultima chiamata, letti adesso, nella
/// busta di `read_document` (`{ name: "", files: [{ fileName, mime, bytes }]
/// }`, poi i byte). La coda resta vuota. Non riceve argomenti
/// dall'interfaccia: si leggono solo i percorsi messi in coda da
/// `RunEvent::Opened`.
#[tauri::command]
pub(crate) async fn take_opened_documents(queue: State<'_, Incoming>) -> Result<Response, CommandError> {
    let paths = queue.take();
    // La lettura dal disco fuori dai thread asincroni
    let body = tauri::async_runtime::spawn_blocking(move || incoming::read_files(&paths))
        .await
        .map_err(internal)?;
    Ok(Response::new(body))
}
