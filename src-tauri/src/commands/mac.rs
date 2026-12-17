//! Quello che arriva dal Mac e quello che gli si manda: i file aperti con
//! PrintDesk (vedi `incoming`), il pannello di condivisione (vedi `share`)
//! e «Stampa con PrintDesk» nel menu PDF (vedi `pdf_service`).

use std::path::PathBuf;
use std::sync::Arc;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State, WebviewWindow};

use super::archive::on_archive;
use super::{CommandError, internal};
use crate::archive::Archive;
use crate::incoming::{self, Incoming};
use crate::pdf_service::{self, PdfServiceError};
use crate::share::{self, ShareError};

impl From<ShareError> for CommandError {
    fn from(e: ShareError) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

impl From<PdfServiceError> for CommandError {
    fn from(e: PdfServiceError) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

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

/// Il pannello di condivisione si apre nella finestra principale.
fn main_window(app: &AppHandle) -> Result<WebviewWindow, CommandError> {
    app.get_webview_window("main")
        .ok_or_else(|| ShareError::Unsupported.into())
}

/// Condivide il documento dell'editor: la busta di `export_document` (vedi
/// `archive::pages`) con in più, nell'intestazione, `anchor: { x, y, width,
/// height }`, il rettangolo del pulsante in pixel CSS. I file si scrivono in
/// una cartella nuova della cache (vedi `share`), poi si apre il pannello di
/// condivisione del Mac sopra il pulsante. Fuori dal Mac: `unsupported`.
#[tauri::command]
pub(crate) async fn share_document(app: AppHandle, request: Request<'_>) -> Result<(), CommandError> {
    if !cfg!(target_os = "macos") {
        return Err(ShareError::Unsupported.into());
    }
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new("invalid-pages", "manca il documento da condividere"));
    };
    let anchor = share::anchor(body)?;
    let window = main_window(&app)?;
    let cache = app.path().app_cache_dir().map_err(internal)?;
    // Il lavoro sul disco va su un altro thread, che non può prendere in
    // prestito il corpo della richiesta
    let body = body.clone();
    let paths = tauri::async_runtime::spawn_blocking(move || share::prepare(&cache, &body))
        .await
        .map_err(internal)??;
    Ok(share::show(&window, paths, anchor).await?)
}

/// Condivide un documento dell'archivio: il pannello si apre sui suoi file,
/// così come sono, senza copiarli. Fuori dal Mac: `unsupported`.
#[tauri::command]
pub(crate) async fn share_archived(
    app: AppHandle,
    archive: State<'_, Arc<Archive>>,
    id: String,
    anchor: share::Anchor,
) -> Result<(), CommandError> {
    if !cfg!(target_os = "macos") {
        return Err(ShareError::Unsupported.into());
    }
    let window = main_window(&app)?;
    let paths = on_archive(&archive, move |a| a.paths(&id)).await?;
    Ok(share::show(&window, paths, anchor.sanitized()).await?)
}

/// La cartella Inizio e il pacchetto `.app` che contiene l'eseguibile: i
/// due percorsi che `pdf_service` riceve. Non arrivano mai dall'interfaccia.
fn pdf_service_paths(app: &AppHandle) -> Result<(PathBuf, PathBuf), CommandError> {
    let home = app.path().home_dir().map_err(internal)?;
    let exe = std::env::current_exe().map_err(internal)?;
    Ok((home, pdf_service::bundle_of(&exe)))
}

/// Mette «Stampa con PrintDesk» nel menu PDF della finestra di stampa del
/// Mac (vedi `pdf_service`). Errori: `unsupported` (build di sviluppo,
/// pacchetto su un disco montato o spostato da macOS), `name-taken` (c'è
/// già un servizio con quel nome che non è nostro).
#[tauri::command]
pub(crate) async fn install_pdf_service(app: AppHandle) -> Result<(), CommandError> {
    let (home, bundle) = pdf_service_paths(&app)?;
    tauri::async_runtime::spawn_blocking(move || pdf_service::install(&home, &bundle))
        .await
        .map_err(internal)??;
    Ok(())
}

/// «Stampa con PrintDesk» c'è nel menu PDF e porta a questa app.
#[tauri::command]
pub(crate) async fn pdf_service_installed(app: AppHandle) -> Result<bool, CommandError> {
    let (home, bundle) = pdf_service_paths(&app)?;
    tauri::async_runtime::spawn_blocking(move || pdf_service::installed(&home, &bundle))
        .await
        .map_err(internal)
}
