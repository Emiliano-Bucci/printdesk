mod archive;
mod discovery;
mod endpoint;
mod escl;
#[cfg(test)]
mod fake_http;
mod ipp;
mod pdf;
mod printer;
mod scan_slot;
mod turns;
mod xml;

use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use archive::{Archive, ArchiveEntry, SaveFormat, ScanMeta, SpoolError};
use discovery::FoundPrinter;
use endpoint::Endpoint;
use escl::{ScanEvent, ScanSettings, ScannerCapabilities, ScannerStatus, StopReason};
use printer::PrinterStatus;
use scan_slot::ScanSlot;
use turns::{PrinterTurns, Turns};

struct AppState {
    turns: PrinterTurns,
    /// Una scansione alla volta, annullabile da un altro comando
    scan: ScanSlot,
}

/// Errore mandato all'interfaccia: una categoria e un messaggio leggibile.
#[derive(Debug, Serialize)]
struct CommandError {
    kind: &'static str,
    message: String,
}

impl From<escl::EsclError> for CommandError {
    fn from(e: escl::EsclError) -> Self {
        CommandError {
            kind: e.kind(),
            message: e.to_string(),
        }
    }
}

impl From<printer::StatusError> for CommandError {
    fn from(e: printer::StatusError) -> Self {
        CommandError {
            kind: e.kind(),
            message: e.to_string(),
        }
    }
}

impl From<archive::ArchiveError> for CommandError {
    fn from(e: archive::ArchiveError) -> Self {
        CommandError {
            kind: e.kind(),
            message: e.to_string(),
        }
    }
}

/// Una pagina rotta è colpa dello scanner; un disco pieno, del Mac.
impl From<SpoolError> for escl::EsclError {
    fn from(e: SpoolError) -> Self {
        match e {
            SpoolError::NotJpeg(_) => escl::EsclError::UnexpectedFormat(e.to_string()),
            SpoolError::Io(_) => escl::EsclError::Storage(e.to_string()),
        }
    }
}

fn internal(e: impl std::fmt::Display) -> CommandError {
    CommandError {
        kind: "internal",
        message: e.to_string(),
    }
}

/// Cerca le stampanti in rete per qualche secondo.
#[tauri::command]
async fn discover_printers(timeout_ms: Option<u64>) -> Result<Vec<FoundPrinter>, CommandError> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(4000).clamp(500, 15000));
    tauri::async_runtime::spawn_blocking(move || discovery::discover(timeout))
        .await
        .map_err(internal)?
        .map_err(|e| CommandError {
            kind: "discovery",
            message: e.to_string(),
        })
}

/// Trasforma un indirizzo scritto a mano in una destinazione.
#[tauri::command]
fn parse_printer_address(input: String) -> Result<Endpoint, CommandError> {
    printer::parse_address(&input).ok_or_else(|| CommandError {
        kind: "invalid-address",
        message: "Indirizzo non valido. Scrivi per esempio 192.168.1.20".into(),
    })
}

/// Legge stato, avvisi e inchiostro via IPP.
#[tauri::command]
async fn printer_status(state: State<'_, AppState>, target: Endpoint) -> Result<PrinterStatus, CommandError> {
    Ok(state
        .turns
        .turn(async |c| printer::fetch_status(c, &target).await)
        .await?)
}

/// Lo scanner della stampante.
#[derive(Debug, Serialize)]
struct ScannerLocation {
    target: Endpoint,
}

/// Cerca lo scanner `_uscan._tcp` della stampante; se mDNS non lo trova,
/// ripiega sull'indirizzo della stampante con porta e percorso standard.
#[tauri::command]
async fn find_scanner(printer: Endpoint, uuid: Option<String>) -> Result<ScannerLocation, CommandError> {
    let found = tauri::async_runtime::spawn_blocking(|| discovery::discover_scanners(Duration::from_millis(2500)))
        .await
        .map_err(internal)?
        .unwrap_or_default();
    let target = match discovery::match_scanner(&found, &printer.host, uuid.as_deref()) {
        Some(s) => Endpoint {
            host: s.address.to_string(),
            port: Some(s.port),
            path: Some(s.path.clone()),
        },
        None => Endpoint {
            host: printer.host,
            port: Some(escl::ESCL.port),
            path: Some(escl::ESCL.path.into()),
        },
    };
    Ok(ScannerLocation { target })
}

#[tauri::command]
async fn scanner_capabilities(
    state: State<'_, AppState>,
    target: Endpoint,
) -> Result<ScannerCapabilities, CommandError> {
    Ok(state
        .turns
        .turn(async |c| escl::fetch_capabilities(c, &target).await)
        .await?)
}

#[tauri::command]
async fn scanner_status(state: State<'_, AppState>, target: Endpoint) -> Result<ScannerStatus, CommandError> {
    Ok(state.turns.turn(async |c| escl::fetch_status(c, &target).await).await?)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanRequest {
    settings: ScanSettings,
    format: SaveFormat,
    /// Nome del file senza estensione, scelto dall'interfaccia
    name: String,
}

/// La scansione salvata e, se lo scanner si è fermato prima della fine,
/// perché: `{ entry, incomplete: null | { pages, reason } }`.
#[derive(Debug, Serialize)]
struct ScanResult {
    entry: ArchiveEntry,
    incomplete: Option<Incomplete>,
}

#[derive(Debug, Serialize)]
struct Incomplete {
    pages: u32,
    /// Frammento in italiano, minuscolo: "Scansione incompleta: {reason}"
    reason: StopReason,
}

/// Scansiona, salva nell'archivio e restituisce la scansione salvata.
/// L'avanzamento arriva su `on_event`.
#[tauri::command]
async fn start_scan(
    state: State<'_, AppState>,
    archive: State<'_, Arc<Archive>>,
    target: Endpoint,
    request: ScanRequest,
    on_event: Channel<ScanEvent>,
) -> Result<ScanResult, CommandError> {
    // Il posto si prende prima di qualsiasi attesa: un annullamento che
    // arriva durante la preparazione trova già il segnale di questa scansione
    let turn = state.scan.enter().ok_or(escl::EsclError::Busy)?;

    let caps = state
        .turns
        .turn(async |c| escl::fetch_capabilities(c, &target).await)
        .await?;
    let scan = escl::resolve(&request.settings, &caps)?;
    // Le pagine vanno su disco man mano che arrivano; il deposito sparisce
    // comunque finisca (salvataggio, errore, annullamento)
    let mut spool = archive.spool().map_err(|e| escl::EsclError::Storage(e.to_string()))?;
    let outcome = escl::run_scan(
        &state.turns,
        &target,
        &scan,
        turn.token(),
        |e| {
            let _ = on_event.send(e);
        },
        |page| Ok(spool.add(&page)?),
    )
    .await?;
    let incomplete = outcome.stop.map(|reason| Incomplete {
        pages: outcome.pages,
        reason,
    });

    let _ = on_event.send(ScanEvent::Saving);
    let meta = ScanMeta {
        name: request.name,
        format: request.format,
        resolution: scan.resolution,
        color: scan.color,
        page_pixels: scan.page_pixels(),
    };
    // PDF e file anche di decine di MB: fuori dai thread asincroni
    let now = printer::now_ms();
    let entry = on_archive(&archive, move |a| a.save(spool, &meta, now)).await?;
    Ok(ScanResult { entry, incomplete })
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    state.scan.cancel();
}

/// Il lavoro sull'archivio (disco, PDF) fuori dai thread dell'interfaccia
/// e da quelli asincroni.
async fn on_archive<T: Send + 'static>(
    archive: &Arc<Archive>,
    work: impl FnOnce(&Archive) -> Result<T, archive::ArchiveError> + Send + 'static,
) -> Result<T, CommandError> {
    let archive = archive.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || work(&archive))
        .await
        .map_err(internal)??)
}

#[tauri::command]
async fn list_scans(archive: State<'_, Arc<Archive>>) -> Result<Vec<ArchiveEntry>, CommandError> {
    on_archive(&archive, |a| a.list()).await
}

/// Prima pagina in JPEG, come byte (l'interfaccia ne fa un Blob).
#[tauri::command]
async fn scan_preview(archive: State<'_, Arc<Archive>>, id: String) -> Result<Response, CommandError> {
    Ok(Response::new(on_archive(&archive, move |a| a.preview(&id)).await?))
}

/// Apre i file della scansione con l'app predefinita (Anteprima).
#[tauri::command]
async fn open_scan(app: AppHandle, archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    for path in on_archive(&archive, move |a| a.paths(&id)).await? {
        app.opener()
            .open_path(path.to_string_lossy(), None::<&str>)
            .map_err(internal)?;
    }
    Ok(())
}

/// Mostra il file nel Finder.
#[tauri::command]
async fn reveal_scan(app: AppHandle, archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    let paths = on_archive(&archive, move |a| a.paths(&id)).await?;
    let first = paths.first().ok_or(archive::ArchiveError::NotFound)?;
    app.opener().reveal_item_in_dir(first).map_err(internal)
}

#[tauri::command]
async fn delete_scan(archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    on_archive(&archive, move |a| a.delete(&id)).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            app.manage(AppState {
                turns: PrinterTurns::new(printer::http_client()?),
                scan: ScanSlot::default(),
            });
            let dir = app.path().app_data_dir()?.join("scans");
            app.manage(Arc::new(Archive::open(dir)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            discover_printers,
            parse_printer_address,
            printer_status,
            find_scanner,
            scanner_capabilities,
            scanner_status,
            start_scan,
            cancel_scan,
            list_scans,
            scan_preview,
            open_scan,
            reveal_scan,
            delete_scan
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// Prove contro la stampante vera: `cargo test -- --ignored --nocapture`
#[cfg(test)]
mod live_tests {
    use super::*;

    #[tokio::test]
    #[ignore = "serve la stampante in rete"]
    async fn discover_and_read_status() {
        let found = tokio::task::spawn_blocking(|| discovery::discover(Duration::from_secs(4)))
            .await
            .unwrap()
            .unwrap();
        println!("trovate: {found:#?}");
        let first = found.first().expect("nessuna stampante trovata");
        let target = Endpoint {
            host: first.address.clone(),
            port: Some(first.port),
            path: Some(first.path.clone()),
        };
        let status = printer::fetch_status(&printer::http_client().unwrap(), &target)
            .await
            .unwrap();
        println!("stato: {status:#?}");
        assert!(!status.markers.is_empty());
    }

    /// Trova lo scanner, legge capacità e stato e fa una scansione a 75 dpi
    /// dal vetro (anche vuoto: non cambia niente sulla stampante).
    #[tokio::test]
    #[ignore = "serve la stampante in rete"]
    async fn discover_and_scan() {
        let found = tokio::task::spawn_blocking(|| discovery::discover_scanners(Duration::from_secs(4)))
            .await
            .unwrap()
            .unwrap();
        println!("scanner: {found:#?}");
        let s = found.first().expect("nessuno scanner trovato");
        let target = Endpoint {
            host: s.address.to_string(),
            port: Some(s.port),
            path: Some(s.path.clone()),
        };
        let turns = PrinterTurns::new(printer::http_client().unwrap());
        let caps = turns
            .turn(async |c| escl::fetch_capabilities(c, &target).await)
            .await
            .unwrap();
        println!("capacità: {caps:#?}");
        let status = turns
            .turn(async |c| escl::fetch_status(c, &target).await)
            .await
            .unwrap();
        println!("stato: {status:#?}");
        let settings = ScanSettings {
            source: escl::ScanSource::Platen,
            resolution: 75,
            color: escl::ScanColor::Gray,
        };
        let scan = escl::resolve(&settings, &caps).unwrap();
        let dir = std::env::temp_dir().join("printdesk-prova-archivio");
        let archive = Archive::open(dir.clone());
        let mut spool = archive.spool().unwrap();
        let outcome = escl::run_scan(
            &turns,
            &target,
            &scan,
            &escl::CancelToken::default(),
            |e| println!("{e:?}"),
            |page| {
                let info = pdf::jpeg_info(&page).expect("pagina JPEG");
                println!("pagina: {info:?}, {} byte", page.len());
                assert_eq!(info.components, 1, "in scala di grigi");
                Ok(spool.add(&page)?)
            },
        )
        .await
        .unwrap();
        assert_eq!((outcome.pages, outcome.stop), (1, None));
        let meta = ScanMeta {
            name: "Prova".into(),
            format: SaveFormat::Pdf,
            resolution: scan.resolution,
            color: scan.color,
            page_pixels: scan.page_pixels(),
        };
        let entry = archive.save(spool, &meta, printer::now_ms()).unwrap();
        println!("salvata: {entry:?} in {}", dir.display());
    }
}
