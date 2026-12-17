//! I file di un documento per l'editor, e le pagine che l'editor salva.
//!
//! - [`Archive::read_document`] restituisce i file di un documento in una
//!   busta come quella di `document_file`: 4 byte con la lunghezza
//!   dell'intestazione (u32 little endian), l'intestazione JSON `{ name,
//!   files: [{ fileName, mime, bytes }] }`, poi i byte di ogni file
//!   nell'ordine dell'intestazione, che è quello dell'elenco. Per una
//!   scansione in JPEG un file per pagina, per una in PDF il PDF, per una
//!   stampa la copia salvata in `stampe/<id>/`. Per una scansione
//!   temporanea (id `temp-<cartella>`, vedi `temp`) le sue pagine JPEG, e
//!   la sua cartella sparisce.
//! - [`Archive::save_pages`] riceve dal comando `save_pages` una busta sul
//!   modello di `archive_print`: 4 byte con la lunghezza dell'intestazione,
//!   l'intestazione JSON `{ name, dpi, pages: [lunghezza di ogni pagina] }`,
//!   poi i byte delle pagine JPEG. Scrive `<nome>.pdf` con
//!   [`pdf::write_pdf`] e aggiunge all'elenco una scansione PDF.
//!
//! Il PDF si costruisce fuori dal lucchetto dell'archivio, in un file
//! temporaneo; sotto il lucchetto si legge l'elenco, il PDF prende il primo
//! nome libero e l'elenco si scrive. Una busta o un nome non validi si
//! scoprono prima di toccare il disco: l'archivio resta com'era.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use serde::Deserialize;

use super::spool::SpoolError;
use super::{
    Archive, ArchiveEntry, ArchiveError, DocumentKind, SEQ, SaveFormat, index, names, preview, read_limited, temp,
};
use crate::escl::ScanColor;
use crate::pdf;

/// Le pagine di un salvataggio
pub(super) const MAX_PAGES: usize = 40;
/// Una pagina JPEG
pub(super) const MAX_PAGE: u64 = 30 * 1024 * 1024;
/// Tutte le pagine insieme
pub(super) const MAX_TOTAL: u64 = 200 * 1024 * 1024;
/// La risoluzione delle pagine, in punti per pollice
pub(super) const MIN_DPI: u32 = 72;
pub(super) const MAX_DPI: u32 = 1200;
/// L'intestazione JSON: un nome e 40 lunghezze ci stanno largamente
const MAX_HEADER: usize = 64 * 1024;
/// Quello che si legge di un documento, tutti i file insieme: un PDF unito
/// arriva a 200 MB di documenti, più quello che aggiunge l'unione
const MAX_READ: u64 = 256 * 1024 * 1024;

/// L'intestazione della busta di `save_pages`.
#[derive(Deserialize)]
struct Header {
    name: String,
    dpi: u32,
    pages: Vec<u64>,
}

/// La busta letta e controllata.
struct PagesRequest<'a> {
    /// Il nome già reso sicuro
    name: String,
    dpi: u32,
    pages: Vec<&'a [u8]>,
}

fn invalid(why: &'static str) -> ArchiveError {
    ArchiveError::InvalidPages(why)
}

impl Archive {
    /// I file del documento `id`, nella busta descritta in cima. Un id
    /// sconosciuto, o un documento senza più file veri, dà `NotFound`.
    pub(crate) fn read_document(&self, id: &str) -> Result<Vec<u8>, ArchiveError> {
        // Una scansione temporanea non è nell'elenco: la legge `temp`
        if let Some(folder) = id.strip_prefix(temp::ID_PREFIX) {
            return self.read_temp(folder);
        }
        let entry = self.get(id)?;
        // Solo file veri dentro cartelle vere, niente collegamenti
        let paths = self.present_paths(&entry)?;
        envelope(&entry.name, &paths)
    }

    /// Salva le pagine ricevute da `save_pages` in un PDF nuovo e lo
    /// aggiunge all'elenco come scansione. Con un nome già usato il PDF
    /// prende il primo libero, "<nome> (2).pdf" e così via, come le
    /// scansioni. Busta o pagine non valide: `InvalidPages`; nome non
    /// valido: `InvalidName`. In entrambi i casi niente di scritto.
    pub(crate) fn save_pages(&self, body: &[u8], now_ms: u64) -> Result<ArchiveEntry, ArchiveError> {
        let request = parse(body)?;
        // Le pagine vanno su disco perché `write_pdf` le copia dai loro
        // file; il deposito sparisce comunque vada
        let mut spool = self.spool()?;
        for page in &request.pages {
            spool.add(page).map_err(|e| match e {
                SpoolError::NotJpeg(_) => invalid("una pagina non è un JPEG"),
                SpoolError::Io(e) => ArchiveError::Io(e),
            })?;
        }
        let pages = spool.pages();
        let first = pages.first().ok_or(invalid("nessuna pagina"))?;
        // Fuori dal lucchetto, come per le scansioni: ridurre una pagina
        // grande richiede tempo. Senza anteprima l'archivio funziona lo
        // stesso
        let preview = preview::make(first, (first.info.width, first.info.height)).ok();
        let color = if first.info.components == 1 {
            ScanColor::Gray
        } else {
            ScanColor::Color
        };
        let page_count = u32::try_from(pages.len()).unwrap_or(u32::MAX);

        let tmp = self.dir.join(names::pdf_temp_name());
        let placed = super::write_pdf_file(&tmp, pages, request.dpi).and_then(|bytes| {
            let entry = ArchiveEntry {
                id: format!("{now_ms}-{}", SEQ.fetch_add(1, Ordering::Relaxed)),
                name: request.name.clone(),
                files: Vec::new(),
                format: SaveFormat::Pdf,
                pages: page_count,
                resolution: request.dpi,
                color,
                created_at: now_ms,
                bytes,
                kind: DocumentKind::Scan,
                copies: 1,
            };
            self.add_pages(&tmp, entry, preview.as_deref())
        });
        let _ = fs::remove_file(&tmp);
        placed
    }

    /// Sotto il lucchetto: l'elenco, il PDF finito al primo nome libero,
    /// l'anteprima e l'elenco riscritto. Se l'elenco non si scrive il PDF
    /// resta, come per le scansioni: alla lettura dopo lo ritrova
    /// `recover`.
    fn add_pages(
        &self,
        tmp: &Path,
        mut entry: ArchiveEntry,
        preview: Option<&[u8]>,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        // L'elenco si legge prima di mettere il PDF al suo posto: se non si
        // legge, non c'è niente da rimettere a posto
        let mut entries = self.entries()?;
        let file = self.place_free(tmp, &entry.name, "pdf")?;
        entry.files = vec![file];
        index::sync_dir(&self.dir);
        if let Some(data) = preview {
            let _ = self.write_preview(&entry.id, data);
        }
        entries.push(entry.clone());
        index::write(&self.dir, &entries).map_err(|e| {
            self.remove_preview(&entry.id);
            ArchiveError::NotIndexed(entry.files.join(", "), e)
        })?;
        Ok(entry)
    }
}

/// Il nome chiesto per le pagine, come quello di una rinomina: niente
/// vuoti, barre, barre rovesciate o `..`, e un nome di documento valido
/// dopo `safe_name`. Restituisce quello sicuro.
fn document_name(wanted: &str) -> Result<String, ArchiveError> {
    let wanted = wanted.trim();
    if wanted.is_empty() || wanted.contains(['/', '\\']) || wanted.contains("..") {
        return Err(ArchiveError::InvalidName);
    }
    let name = names::safe_name(wanted);
    if names::is_document_name(&name) && names::is_scan_file_name(&format!("{name}.pdf")) {
        Ok(name)
    } else {
        Err(ArchiveError::InvalidName)
    }
}

/// La busta di `read_document` con i file `paths`, nell'ordine dato: in
/// tutto al massimo `MAX_READ` byte. I percorsi sono già controllati: file
/// veri dentro cartelle vere.
pub(super) fn envelope(name: &str, paths: &[PathBuf]) -> Result<Vec<u8>, ArchiveError> {
    let mut budget = MAX_READ;
    let mut files = Vec::with_capacity(paths.len());
    let mut listed = Vec::with_capacity(paths.len());
    for path in paths {
        let data = read_limited(path, budget)?;
        budget -= data.len() as u64;
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or(ArchiveError::NotFound)?;
        listed.push(serde_json::json!({
            "fileName": file_name,
            "mime": mime(file_name),
            "bytes": data.len(),
        }));
        files.push(data);
    }
    let header = serde_json::json!({ "name": name, "files": listed }).to_string();
    let header_len = u32::try_from(header.len()).map_err(io::Error::other)?;
    let total: usize = files.iter().map(Vec::len).sum();
    let mut body = Vec::with_capacity(4 + header.len() + total);
    body.extend_from_slice(&header_len.to_le_bytes());
    body.extend_from_slice(header.as_bytes());
    for data in &files {
        body.extend_from_slice(data);
    }
    Ok(body)
}

/// Legge e controlla la busta, senza toccare il disco.
fn parse(body: &[u8]) -> Result<PagesRequest<'_>, ArchiveError> {
    let (len, rest) = body.split_first_chunk::<4>().ok_or(invalid("busta troppo corta"))?;
    let header_len = u32::from_le_bytes(*len) as usize;
    if header_len > MAX_HEADER || header_len > rest.len() {
        return Err(invalid("intestazione troppo lunga"));
    }
    let (header, mut data) = rest.split_at(header_len);
    let header: Header = serde_json::from_slice(header).map_err(|_| invalid("intestazione non valida"))?;
    let name = document_name(&header.name)?;
    if !(MIN_DPI..=MAX_DPI).contains(&header.dpi) {
        return Err(invalid("risoluzione fuori dai limiti"));
    }
    if header.pages.is_empty() || header.pages.len() > MAX_PAGES {
        return Err(invalid("numero di pagine fuori dai limiti"));
    }
    let mut total = 0u64;
    for &len in &header.pages {
        if len > MAX_PAGE {
            return Err(invalid("pagina troppo grande"));
        }
        total += len;
    }
    if total > MAX_TOTAL {
        return Err(invalid("pagine troppo grandi in tutto"));
    }
    if total != data.len() as u64 {
        return Err(invalid("lunghezze che non tornano"));
    }
    let mut pages = Vec::with_capacity(header.pages.len());
    for &len in &header.pages {
        // Entro `MAX_PAGE`, e la somma è la lunghezza del resto
        let (page, rest) = data.split_at(len as usize);
        if !page.starts_with(&[0xFF, 0xD8, 0xFF]) || pdf::jpeg_info(page).is_none() {
            return Err(invalid("una pagina non è un JPEG"));
        }
        pages.push(page);
        data = rest;
    }
    Ok(PagesRequest {
        name,
        dpi: header.dpi,
        pages,
    })
}

/// Il tipo di un file dell'archivio, dalla sua estensione.
fn mime(file_name: &str) -> &'static str {
    match names::scan_extension(file_name) {
        Some("pdf") => "application/pdf",
        _ => "image/jpeg",
    }
}
