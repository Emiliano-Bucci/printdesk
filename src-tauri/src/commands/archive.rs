//! I documenti salvati su questo Mac: scansioni, stampe archiviate e fogli
//! composti.

use std::sync::Arc;

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use super::{CommandError, internal};
use crate::archive::{self, Archive, ArchiveEntry, ArchiveUsage, PruneResult, SaveFormat};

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

/// Tutti i documenti, dal più recente, ognuno con il suo `kind`.
#[tauri::command]
pub(crate) async fn list_documents(archive: State<'_, Arc<Archive>>) -> Result<Vec<ArchiveEntry>, CommandError> {
    on_archive(&archive, |a| a.list_documents()).await
}

/// Quanto occupano le stampe archiviate: `{ bytes, prints }`.
#[tauri::command]
pub(crate) async fn archive_usage(archive: State<'_, Arc<Archive>>) -> Result<ArchiveUsage, CommandError> {
    on_archive(&archive, |a| a.usage()).await
}

/// Toglie le stampe archiviate da più di `older_than_days` giorni (1…36500,
/// altrimenti l'errore `invalid-days`); le scansioni restano. Restituisce
/// `{ removed, bytes }`.
#[tauri::command]
pub(crate) async fn prune_prints(
    archive: State<'_, Arc<Archive>>,
    older_than_days: u32,
) -> Result<PruneResult, CommandError> {
    let now = crate::printer::now_ms();
    on_archive(&archive, move |a| a.prune_prints(older_than_days, now)).await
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

/// Salva una composizione nuova, o di nuovo quella con l'id
/// dell'intestazione. Il corpo è binario: vedi `archive::compositions`.
/// Restituisce la voce salvata.
#[tauri::command]
pub(crate) async fn save_composition(
    archive: State<'_, Arc<Archive>>,
    request: Request<'_>,
) -> Result<ArchiveEntry, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new(
            "invalid-composition",
            "manca la composizione da salvare",
        ));
    };
    let body = body.clone();
    let now = crate::printer::now_ms();
    on_archive(&archive, move |a| a.save_composition(&body, now)).await
}

/// Una composizione salvata e i suoi file, come byte: vedi
/// `archive::compositions`.
#[tauri::command]
pub(crate) async fn read_composition(archive: State<'_, Arc<Archive>>, id: String) -> Result<Response, CommandError> {
    Ok(Response::new(
        on_archive(&archive, move |a| a.read_composition(&id)).await?,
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

/// Sostituisce le pagine di una scansione dell'archivio con quelle
/// dell'editor, allo stesso nome di file: id, nome, data e formato restano.
/// Il corpo è binario, come quello di `save_pages`, con l'intestazione
/// `{ id, dpi, pages }` (vedi `archive::pages`). Restituisce la voce
/// aggiornata.
#[tauri::command]
pub(crate) async fn replace_pages(
    archive: State<'_, Arc<Archive>>,
    request: Request<'_>,
) -> Result<ArchiveEntry, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new("invalid-pages", "mancano le pagine da salvare"));
    };
    let body = body.clone();
    on_archive(&archive, move |a| a.replace_pages(&body)).await
}

/// Il documento esportato: i percorsi scritti e il nome della cartella,
/// per il messaggio dell'interfaccia.
#[derive(Debug, Serialize)]
pub(crate) struct Exported {
    files: Vec<String>,
    folder: String,
}

/// Salva il documento fuori dall'archivio, dove l'utente sceglie nella
/// finestra Salva di sistema: la apre Rust, e il percorso non passa mai
/// dall'interfaccia. Il corpo è binario, con l'intestazione `{ name,
/// format, dpi, pages }` (vedi `archive::pages`). Finestra chiusa senza
/// scegliere: `null`.
#[tauri::command]
pub(crate) async fn export_document(app: AppHandle, request: Request<'_>) -> Result<Option<Exported>, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new("invalid-pages", "manca il documento da salvare"));
    };
    let body = body.clone();
    // Niente finestra per un documento che non si potrebbe scrivere
    let (file_name, format) = Archive::export_target(&body)?;
    let (label, extension) = match format {
        SaveFormat::Pdf => ("PDF", "pdf"),
        SaveFormat::Jpeg => ("JPEG", "jpg"),
    };
    let mut dialog = app
        .dialog()
        .file()
        .set_file_name(file_name)
        .add_filter(label, &[extension]);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    let (chosen_tx, chosen) = tokio::sync::oneshot::channel();
    dialog.save_file(move |path| {
        let _ = chosen_tx.send(path);
    });
    let Some(path) = chosen.await.map_err(internal)? else {
        return Ok(None);
    };
    let path = path.into_path().map_err(internal)?;
    let files = tauri::async_runtime::spawn_blocking(move || Archive::export_pages(&path, &body))
        .await
        .map_err(internal)??;
    let folder = files
        .first()
        .and_then(|f| f.parent())
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(Some(Exported {
        files: files.iter().map(|f| f.to_string_lossy().into_owned()).collect(),
        folder,
    }))
}

/// Apre i file del documento con l'app predefinita (Anteprima). Per una
/// composizione l'errore `is-composition`.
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

/// Mostra nel Finder il file, o la cartella di una composizione.
#[tauri::command]
pub(crate) async fn reveal_scan(
    app: AppHandle,
    archive: State<'_, Arc<Archive>>,
    id: String,
) -> Result<(), CommandError> {
    let path = on_archive(&archive, move |a| a.reveal_path(&id)).await?;
    app.opener().reveal_item_in_dir(path).map_err(internal)
}

/// Elimina il documento: i file della scansione, o la cartella della stampa
/// o della composizione.
#[tauri::command]
pub(crate) async fn delete_scan(archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    on_archive(&archive, move |a| a.delete(&id)).await
}

/// Sposta il documento nel Cestino del Mac: i file della scansione, o la
/// cartella della stampa o della composizione. Se non riesce resta nell'archivio.
#[tauri::command]
pub(crate) async fn trash_document(archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    on_archive(&archive, move |a| a.trash(&id)).await
}

/// Dà un nome nuovo al documento: ai file della scansione, o alla copia
/// dentro la cartella della stampa, e alla voce dell'elenco (per una
/// composizione, solo a quella). Restituisce la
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
