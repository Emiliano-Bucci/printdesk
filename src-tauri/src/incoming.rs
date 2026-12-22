//! I file aperti dal Mac: il PDF della finestra di stampa, un PDF aperto con
//! «Apri con» o trascinato sull'icona. Il Mac li consegna come URL
//! (`RunEvent::Opened`, in `lib.rs`); qui stanno in coda finché
//! l'interfaccia non li prende con `take_opened_documents`.
//!
//! In coda vanno solo i percorsi: i file si leggono quando l'interfaccia li
//! chiede, perché quello della finestra di stampa sta in una cartella
//! temporanea del sistema. [`read_files`] restituisce la busta di
//! `read_document` (vedi `archive::pages`): 4 byte con la lunghezza
//! dell'intestazione (u32 little endian), l'intestazione JSON `{ name: "",
//! files: [{ fileName, mime, bytes }] }`, poi i byte di ogni file
//! nell'ordine dell'intestazione.
//!
//! Si saltano le cartelle, i file che non si leggono più e quelli oltre
//! 200 MB; si tengono i primi 40 file, al massimo 200 MB in tutto,
//! nell'ordine di arrivo.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use tauri::Url;

/// L'evento, senza dati, che avvisa l'interfaccia di un arrivo
pub(crate) const DOCUMENT_OPENED: &str = "document-opened";
/// I file restituiti in una volta
const MAX_FILES: usize = 40;
/// Un file, e tutti i file insieme
const MAX_BYTES: u64 = 200 * 1024 * 1024;
/// I percorsi tenuti in coda: oltre, gli arrivi si scartano. Più largo di
/// `MAX_FILES`, perché qualcuno può non leggersi più quando arriva la
/// richiesta.
const MAX_QUEUED: usize = 100;

/// La coda dei percorsi consegnati dal Mac, nell'ordine di arrivo. Sta nello
/// stato dell'app.
#[derive(Default)]
pub(crate) struct Incoming {
    paths: Mutex<Vec<PathBuf>>,
}

impl Incoming {
    /// Mette in coda i percorsi degli URL `file:`, con i caratteri
    /// decodificati. Gli altri URL si saltano.
    pub(crate) fn push(&self, urls: &[Url]) {
        let mut paths = self.lock();
        for url in urls {
            if paths.len() >= MAX_QUEUED {
                break;
            }
            if url.scheme() != "file" {
                continue;
            }
            if let Ok(path) = url.to_file_path() {
                paths.push(path);
            }
        }
    }

    /// I percorsi in coda; la coda resta vuota.
    pub(crate) fn take(&self) -> Vec<PathBuf> {
        std::mem::take(&mut *self.lock())
    }

    fn lock(&self) -> MutexGuard<'_, Vec<PathBuf>> {
        self.paths.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Legge adesso i file di `paths` e li mette nella busta descritta in cima.
/// Quelli che non si leggono, o che non ci stanno, si saltano.
pub(crate) fn read_files(paths: &[PathBuf]) -> Vec<u8> {
    let mut budget = MAX_BYTES;
    let mut listed = Vec::new();
    let mut files = Vec::new();
    for path in paths {
        if files.len() >= MAX_FILES {
            break;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let Some(data) = read_file(path, budget) else {
            continue;
        };
        budget -= data.len() as u64;
        listed.push(serde_json::json!({
            "fileName": file_name,
            "mime": mime(file_name),
            "bytes": data.len(),
        }));
        files.push(data);
    }
    let header = serde_json::json!({ "name": "", "files": listed }).to_string();
    // 40 nomi di file: l'intestazione resta di pochi KB
    let header_len = u32::try_from(header.len()).unwrap_or(u32::MAX);
    let total: usize = files.iter().map(Vec::len).sum();
    let mut body = Vec::with_capacity(4 + header.len() + total);
    body.extend_from_slice(&header_len.to_le_bytes());
    body.extend_from_slice(header.as_bytes());
    for data in &files {
        body.extend_from_slice(data);
    }
    body
}

/// Un file (non una cartella, non un dispositivo) di al massimo `max` byte.
/// `None` se manca, non si legge o è più grande.
fn read_file(path: &Path, max: u64) -> Option<Vec<u8>> {
    // Prima di aprirlo: un file speciale (una pipe) bloccherebbe l'apertura
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > max {
        return None;
    }
    let file = fs::File::open(path).ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut data = Vec::new();
    // Un file che cresce dopo il controllo si legge solo fino al limite
    file.take(max + 1).read_to_end(&mut data).ok()?;
    (data.len() as u64 <= max).then_some(data)
}

/// Il tipo di un file, dalla sua estensione.
fn mime(file_name: &str) -> &'static str {
    let ext = file_name.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase());
    match ext.as_deref() {
        Some("pdf") => "application/pdf",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("heic") => "image/heic",
        _ => "application/octet-stream",
    }
}
