//! I documenti salvati su questo Mac: scansioni e stampe archiviate.

use std::sync::Arc;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use super::{CommandError, internal};
use crate::archive::{self, Archive, ArchiveEntry};

/// Il lavoro sull'archivio (disco, PDF) fuori dai thread dell'interfaccia
/// e da quelli asincroni.
pub(crate) async fn on_archive<T: Send + 'static>(
    archive: &Arc<Archive>,
    work: impl FnOnce(&Archive) -> Result<T, archive::ArchiveError> + Send + 'static,
) -> Result<T, CommandError> {
    let archive = archive.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || work(&archive))
        .await
        .map_err(internal)??)
}

/// Solo le scansioni, dalla più recente.
#[tauri::command]
pub(crate) async fn list_scans(archive: State<'_, Arc<Archive>>) -> Result<Vec<ArchiveEntry>, CommandError> {
    on_archive(&archive, |a| a.list()).await
}

/// Scansioni e stampe, dalla più recente, ognuna con il suo `kind`.
#[tauri::command]
pub(crate) async fn list_documents(archive: State<'_, Arc<Archive>>) -> Result<Vec<ArchiveEntry>, CommandError> {
    on_archive(&archive, |a| a.list_documents()).await
}

/// Archivia una stampa: copia del file, impostazioni e miniatura. Il corpo
/// è binario: vedi `archive::prints`. Restituisce la voce salvata.
#[tauri::command]
pub(crate) async fn archive_print(
    archive: State<'_, Arc<Archive>>,
    request: Request<'_>,
) -> Result<ArchiveEntry, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new("invalid-print", "manca la stampa da archiviare"));
    };
    // Il lavoro sul disco va su un altro thread, che non può prendere in
    // prestito il corpo della richiesta
    let body = body.clone();
    let now = crate::printer::now_ms();
    on_archive(&archive, move |a| a.save_print(&body, now)).await
}

/// Prima pagina in JPEG, come byte (l'interfaccia ne fa un Blob). Per una
/// stampa, la sua miniatura.
#[tauri::command]
pub(crate) async fn scan_preview(archive: State<'_, Arc<Archive>>, id: String) -> Result<Response, CommandError> {
    Ok(Response::new(on_archive(&archive, move |a| a.preview(&id)).await?))
}

/// Il testo di `impostazioni.json` di una stampa, così come salvato. Su una
/// scansione l'errore `not-print`.
#[tauri::command]
pub(crate) async fn print_settings(archive: State<'_, Arc<Archive>>, id: String) -> Result<String, CommandError> {
    on_archive(&archive, move |a| a.print_settings(&id)).await
}

/// La copia salvata di una stampa, come byte: una busta con l'intestazione
/// `{ fileName, mime }` e il file (vedi `archive::prints`). Su una
/// scansione l'errore `not-print`.
#[tauri::command]
pub(crate) async fn document_file(archive: State<'_, Arc<Archive>>, id: String) -> Result<Response, CommandError> {
    Ok(Response::new(
        on_archive(&archive, move |a| a.document_file(&id)).await?,
    ))
}

/// I file di un documento, come byte: una busta con l'intestazione
/// `{ name, files: [{ fileName, mime, bytes }] }` e i byte di ogni file
/// nell'ordine dell'elenco (vedi `archive::pages`).
#[tauri::command]
pub(crate) async fn read_document(archive: State<'_, Arc<Archive>>, id: String) -> Result<Response, CommandError> {
    Ok(Response::new(
        on_archive(&archive, move |a| a.read_document(&id)).await?,
    ))
}

/// Salva le pagine JPEG dell'editor in un PDF nuovo, aggiunto all'archivio
/// come scansione. Il corpo è binario: vedi `archive::pages`. Restituisce
/// la voce salvata.
#[tauri::command]
pub(crate) async fn save_pages(
    archive: State<'_, Arc<Archive>>,
    request: Request<'_>,
) -> Result<ArchiveEntry, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new("invalid-pages", "mancano le pagine da salvare"));
    };
    // Il lavoro sul disco va su un altro thread, che non può prendere in
    // prestito il corpo della richiesta
    let body = body.clone();
    let now = crate::printer::now_ms();
    on_archive(&archive, move |a| a.save_pages(&body, now)).await
}

/// Apre i file della scansione con l'app predefinita (Anteprima).
#[tauri::command]
pub(crate) async fn open_scan(
    app: AppHandle,
    archive: State<'_, Arc<Archive>>,
    id: String,
) -> Result<(), CommandError> {
    for path in on_archive(&archive, move |a| a.paths(&id)).await? {
        app.opener()
            .open_path(path.to_string_lossy(), None::<&str>)
            .map_err(internal)?;
    }
    Ok(())
}

/// Mostra il file nel Finder.
#[tauri::command]
pub(crate) async fn reveal_scan(
    app: AppHandle,
    archive: State<'_, Arc<Archive>>,
    id: String,
) -> Result<(), CommandError> {
    let paths = on_archive(&archive, move |a| a.paths(&id)).await?;
    let first = paths.first().ok_or(archive::ArchiveError::NotFound)?;
    app.opener().reveal_item_in_dir(first).map_err(internal)
}

/// Elimina il documento: i file della scansione, o la cartella della stampa.
#[tauri::command]
pub(crate) async fn delete_scan(archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    on_archive(&archive, move |a| a.delete(&id)).await
}

/// Dà un nome nuovo al documento: ai file della scansione, o alla copia
/// dentro la cartella della stampa, e alla voce dell'elenco. Restituisce la
/// voce aggiornata.
#[tauri::command]
pub(crate) async fn rename_document(
    archive: State<'_, Arc<Archive>>,
    id: String,
    name: String,
) -> Result<ArchiveEntry, CommandError> {
    on_archive(&archive, move |a| a.rename(&id, &name)).await
}

/// Unisce i documenti, nell'ordine degli `ids`, in un PDF nuovo di nome
/// `name`, aggiunto all'archivio come scansione. I documenti di partenza
/// restano com'erano. Restituisce la voce nuova.
#[tauri::command]
pub(crate) async fn merge_documents(
    archive: State<'_, Arc<Archive>>,
    ids: Vec<String>,
    name: String,
) -> Result<ArchiveEntry, CommandError> {
    let now = crate::printer::now_ms();
    on_archive(&archive, move |a| a.merge_documents(&ids, &name, now)).await
}
