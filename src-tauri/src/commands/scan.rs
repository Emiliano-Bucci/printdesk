//! Scansione eSCL, salvata nell'archivio.

use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Channel;

use super::archive::on_archive;
use super::{CommandError, internal};
use crate::archive::{Archive, ArchiveEntry, STALE, SaveFormat, ScanMeta};
use crate::endpoint::Endpoint;
use crate::escl::{self, ScanEvent, ScanSettings, ScannerCapabilities, ScannerStatus, StopReason};
use crate::{AppState, discovery, printer};

/// Lo scanner della stampante.
#[derive(Debug, Serialize)]
pub(crate) struct ScannerLocation {
    target: Endpoint,
}

/// Cerca lo scanner `_uscan._tcp` della stampante (stesso indirizzo IP) e ne
/// prende porta e percorso, con l'host della stampante; se
/// mDNS non lo trova, ripiega sull'indirizzo della stampante con porta e
/// percorso standard.
#[tauri::command]
pub(crate) async fn find_scanner(printer: Endpoint) -> Result<ScannerLocation, CommandError> {
    let found = tauri::async_runtime::spawn_blocking(|| discovery::discover_scanners(Duration::from_millis(2500)))
        .await
        .map_err(internal)?
        .unwrap_or_default();
    let target = match discovery::scanner_endpoint(&found, &printer) {
        Some(target) => target,
        None => Endpoint::new(printer.host, Some(escl::ESCL.port), Some(escl::ESCL.path.into())),
    }?;
    Ok(ScannerLocation { target })
}

#[tauri::command]
pub(crate) async fn scanner_capabilities(
    state: State<'_, AppState>,
    target: Endpoint,
) -> Result<ScannerCapabilities, CommandError> {
    Ok(state.scanner_capabilities(&target).await?)
}

#[tauri::command]
pub(crate) async fn scanner_status(
    state: State<'_, AppState>,
    target: Endpoint,
) -> Result<ScannerStatus, CommandError> {
    Ok(state.scanner_status(&target).await?)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScanRequest {
    pub(crate) settings: ScanSettings,
    pub(crate) format: SaveFormat,
    /// Nome del file senza estensione, scelto dall'interfaccia
    pub(crate) name: String,
    /// Dove restano le pagine; `archive` se manca
    #[serde(default)]
    pub(crate) keep: Keep,
}

/// Dove va una scansione: nell'archivio, o in una scansione temporanea
/// (`.temp/`, fuori dall'elenco: vedi `archive::temp`) che `read_document`
/// legge una volta sola. Con `temp` nome e formato della richiesta non
/// contano: le pagine restano JPEG.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Keep {
    #[default]
    Archive,
    Temp,
}

/// La scansione salvata e, se lo scanner si è fermato prima della fine,
/// perché: `{ entry, incomplete: null | { pages, reason } }`.
#[derive(Debug, Serialize)]
pub(crate) struct ScanResult {
    pub(crate) entry: ArchiveEntry,
    pub(crate) incomplete: Option<Incomplete>,
}

#[derive(Debug, Serialize)]
pub(crate) struct Incomplete {
    pub(crate) pages: u32,
    /// Frammento in italiano, minuscolo: "Scansione incompleta: {reason}"
    pub(crate) reason: StopReason,
}

/// Scansiona, salva nell'archivio (o, con `keep: "temp"`, in una scansione
/// temporanea) e restituisce la scansione salvata. L'avanzamento arriva su
/// `on_event`.
#[tauri::command]
pub(crate) async fn start_scan(
    state: State<'_, AppState>,
    archive: State<'_, Arc<Archive>>,
    target: Endpoint,
    request: ScanRequest,
    on_event: Channel<ScanEvent>,
) -> Result<ScanResult, CommandError> {
    state
        .scan(&archive, &target, request, |e| {
            let _ = on_event.send(e);
        })
        .await
}

impl AppState {
    /// Quello che fa `start_scan`, senza Tauri (lo chiamano anche i test).
    pub(crate) async fn scan(
        &self,
        archive: &Arc<Archive>,
        target: &Endpoint,
        request: ScanRequest,
        mut on_event: impl FnMut(ScanEvent),
    ) -> Result<ScanResult, CommandError> {
        // Il posto si prende prima di qualsiasi attesa: un annullamento che
        // arriva durante la preparazione trova già il segnale di questa scansione.
        // Con una stampa in corso la scansione non parte (vedi `activity`)
        let turn = self.activity.enter_scan()?;
        // La stampante si sveglia per la scansione, anche se IPP resta `idle`
        self.power_save.woke(target);

        if request.keep == Keep::Temp {
            // Le scansioni temporanee mai lette, ferme da più di un'ora
            on_archive(archive, |a| {
                a.remove_stale_temp(STALE);
                Ok(())
            })
            .await?;
        }
        let caps = self.scanner_capabilities(target).await?;
        let scan = escl::resolve(&request.settings, &caps)?;
        // Le pagine vanno su disco man mano che arrivano; il deposito sparisce
        // comunque finisca (salvataggio, errore, annullamento)
        let mut spool = archive.spool().map_err(|e| escl::EsclError::Storage(e.to_string()))?;
        let outcome = escl::run_scan(&self.printer, target, &scan, turn.token(), &mut on_event, |page| {
            Ok(spool.add(&page)?)
        })
        .await?;
        // Lo scanner ha finito: il salvataggio (anche lungo, un PDF di molte
        // pagine) non tiene ferma la stampa. Il salvataggio non guarda
        // l'annullamento: non lo guardava nemmeno prima
        drop(turn);
        let incomplete = outcome.stop.map(|reason| Incomplete {
            pages: outcome.pages,
            reason,
        });

        on_event(ScanEvent::Saving);
        let meta = ScanMeta {
            name: request.name,
            format: request.format,
            resolution: scan.resolution,
            color: scan.color,
            page_pixels: scan.page_pixels(),
        };
        // PDF e file anche di decine di MB: fuori dai thread asincroni
        let now = printer::now_ms();
        let entry = match request.keep {
            Keep::Archive => on_archive(archive, move |a| a.save(spool, &meta, now)).await?,
            Keep::Temp => on_archive(archive, move |a| a.save_temp(spool, &meta, now)).await?,
        };
        Ok(ScanResult { entry, incomplete })
    }
}

#[tauri::command]
pub(crate) fn cancel_scan(state: State<'_, AppState>) {
    state.activity.cancel_scan();
}
