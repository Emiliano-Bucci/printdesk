//! Le stampe archiviate: ogni stampa ha la sua cartella `stampe/<id>/` con
//! la copia del file (`<nome>.pdf` o `<nome>.jpg`), `impostazioni.json` e
//! `miniatura.jpg`, e una voce `kind: "print"` nell'elenco.
//!
//! Arriva dal comando `archive_print` come busta binaria, sul modello di
//! `print_page`: 4 byte con la lunghezza dell'intestazione (u32 little
//! endian), l'intestazione JSON `{ name, fileName, settings, fileBytes,
//! thumbnailBytes }`, i byte del file, quelli della miniatura.
//!
//! La copia si scrive in `stampe/<id>.tmp/`, fuori dal lucchetto
//! dell'archivio: un file di 100 MB non ferma le altre operazioni. Sotto il
//! lucchetto si sceglie il nome, si rinomina la cartella e si scrive
//! l'elenco. Una cartella `.tmp` rimasta da un crash la toglie
//! `remove_stale` all'avvio.
//!
//! Per ristampare: `print_settings` restituisce `impostazioni.json` così
//! com'è, `document_file` la copia in una busta come quella d'arrivo, cioè
//! 4 byte con la lunghezza dell'intestazione, l'intestazione JSON
//! `{ fileName, mime }` e i byte del file. Su una scansione: `NotPrint`.

use std::collections::HashSet;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;

use super::names::{self, PRINT_TEMP_SUFFIX, PRINTS, SETTINGS, THUMBNAIL};
use super::{
    Archive, ArchiveEntry, ArchiveError, DocumentKind, SEQ, SaveFormat, ensure_dir, index, is_dir, is_present,
    read_limited,
};
use crate::escl::ScanColor;
use crate::pdf;

/// Il file stampato più grande che si archivia
const MAX_FILE: usize = 100 * 1024 * 1024;
/// L'intestazione JSON, impostazioni comprese
const MAX_HEADER: usize = 64 * 1024;
const MAX_THUMBNAIL: usize = 2 * 1024 * 1024;
/// `impostazioni.json`: l'intestazione d'arrivo, indentata, ci sta largamente
const MAX_SETTINGS: u64 = 1024 * 1024;
/// Un nome già usato diventa "<nome> 2", poi "<nome> 3"… fino a questo
const LAST_SUFFIX: u32 = 99;
/// Il nome della copia finché la stampa non ha il suo
const COPY: &str = "copia";
/// `%%EOF` chiude il PDF entro le ultime righe
const PDF_TAIL: usize = 1024;

/// L'intestazione della busta.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    name: String,
    file_name: String,
    /// Il record della stampa (`toPrintRecord`): finisce tale e quale in
    /// `impostazioni.json`
    settings: Value,
    file_bytes: u64,
    thumbnail_bytes: u64,
}

/// La busta letta e controllata.
struct PrintRequest<'a> {
    /// Il nome chiesto, non ancora reso sicuro
    name: String,
    settings: Value,
    file: &'a [u8],
    thumbnail: &'a [u8],
    format: SaveFormat,
    pages: u32,
    color: ScanColor,
    copies: u32,
}

impl Archive {
    /// Archivia una stampa ricevuta da `archive_print` e restituisce la sua
    /// voce. Con un nome già usato prende il primo libero tra "<nome> 2" e
    /// "<nome> 99". Se qualcosa non va, l'archivio resta com'era.
    pub(crate) fn save_print(&self, body: &[u8], now_ms: u64) -> Result<ArchiveEntry, ArchiveError> {
        let request = parse(body)?;
        ensure_dir(&self.dir)?;
        let prints = self.dir.join(PRINTS);
        ensure_dir(&prints)?;
        let id = format!("{now_ms}-{}", SEQ.fetch_add(1, Ordering::Relaxed));
        let tmp = prints.join(format!("{id}{PRINT_TEMP_SUFFIX}"));
        // `create_dir` e non `create_dir_all`: una cartella che c'è già non
        // è nostra
        fs::create_dir(&tmp)?;
        let copy = format!("{COPY}.{}", extension(request.format));
        let result = write_folder(&tmp, &request, &copy)
            .map_err(ArchiveError::from)
            .and_then(|()| self.place_print(&tmp, &id, &copy, &request, now_ms));
        if result.is_err() {
            let _ = fs::remove_dir_all(&tmp);
        }
        result
    }

    /// Il testo di `impostazioni.json` della stampa, così come salvato.
    pub(crate) fn print_settings(&self, id: &str) -> Result<String, ArchiveError> {
        let (entry, folder) = self.print_entry(id)?;
        let data = read_limited(&folder.join(SETTINGS), MAX_SETTINGS)?;
        String::from_utf8(data).map_err(|_| {
            let why = format!("impostazioni di {} non in UTF-8", entry.id);
            ArchiveError::Io(io::Error::new(io::ErrorKind::InvalidData, why))
        })
    }

    /// La copia salvata della stampa, nella busta descritta in cima.
    pub(crate) fn document_file(&self, id: &str) -> Result<Vec<u8>, ArchiveError> {
        let (entry, _) = self.print_entry(id)?;
        let [rel] = entry.files.as_slice() else {
            return Err(ArchiveError::NotFound);
        };
        // `is_present`: un file vero dentro cartelle vere, niente
        // collegamenti lungo la strada
        if !is_present(&self.dir, rel) {
            return Err(ArchiveError::NotFound);
        }
        let file = read_limited(&self.dir.join(rel), MAX_FILE as u64)?;
        let file_name = rel.rsplit_once('/').map_or(rel.as_str(), |(_, name)| name);
        let header = serde_json::json!({ "fileName": file_name, "mime": mime(entry.format) }).to_string();
        let header_len = u32::try_from(header.len()).map_err(io::Error::other)?;
        let mut body = Vec::with_capacity(4 + header.len() + file.len());
        body.extend_from_slice(&header_len.to_le_bytes());
        body.extend_from_slice(header.as_bytes());
        body.extend_from_slice(&file);
        Ok(body)
    }

    /// La voce di una stampa e la sua cartella. Con un id sconosciuto
    /// `NotFound`, con quello di una scansione `NotPrint`.
    fn print_entry(&self, id: &str) -> Result<(ArchiveEntry, PathBuf), ArchiveError> {
        let entry = self.get(id)?;
        if entry.kind != DocumentKind::Print {
            return Err(ArchiveError::NotPrint);
        }
        let folder = self.print_dir(&entry.id).ok_or(ArchiveError::NotFound)?;
        Ok((entry, folder))
    }

    /// Sotto il lucchetto: il nome, la cartella al suo posto, l'elenco.
    fn place_print(
        &self,
        tmp: &Path,
        id: &str,
        copy: &str,
        request: &PrintRequest<'_>,
        now_ms: u64,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut entries = self.entries()?;
        let ext = extension(request.format);
        let name = free_name(&request.name, ext, &entries).ok_or(ArchiveError::NameTaken)?;
        let file = format!("{name}.{ext}");
        fs::rename(tmp.join(copy), tmp.join(&file))?;
        let prints = self.dir.join(PRINTS);
        let folder = prints.join(id);
        if folder.symlink_metadata().is_ok() {
            return Err(io::Error::from(io::ErrorKind::AlreadyExists).into());
        }
        fs::rename(tmp, &folder)?;
        index::sync_dir(&prints);

        let entry = ArchiveEntry {
            id: id.to_string(),
            name,
            files: vec![names::print_path(id, &file)],
            format: request.format,
            pages: request.pages,
            resolution: 0,
            color: request.color,
            created_at: now_ms,
            bytes: request.file.len() as u64,
            kind: DocumentKind::Print,
            copies: request.copies,
        };
        entries.push(entry.clone());
        // Una stampa che l'elenco non nomina non la ritrova nessuno: via
        // anche la cartella
        if let Err(e) = index::write(&self.dir, &entries) {
            let _ = fs::remove_dir_all(&folder);
            return Err(e.into());
        }
        Ok(entry)
    }
}

/// Toglie le cartelle `stampe/*.tmp/` ferme da almeno `max_age`: stampe
/// interrotte a metà. Solo cartelle vere dentro una `stampe/` vera: i
/// collegamenti non si seguono.
pub(super) fn remove_stale(prints: &Path, max_age: Duration) {
    if !is_dir(prints) {
        return;
    }
    let Ok(list) = fs::read_dir(prints) else {
        return;
    };
    for item in list.flatten() {
        let temp = item
            .file_name()
            .to_str()
            .is_some_and(|n| n.len() > PRINT_TEMP_SUFFIX.len() && n.ends_with(PRINT_TEMP_SUFFIX));
        // `DirEntry::metadata` e `file_type` non seguono i collegamenti
        let old = item
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|m| m.elapsed().ok())
            .is_none_or(|age| age >= max_age);
        if temp && old && item.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = fs::remove_dir_all(item.path());
        }
    }
}

fn invalid(why: &'static str) -> ArchiveError {
    ArchiveError::InvalidPrint(why)
}

/// Legge e controlla la busta, senza toccare il disco.
fn parse(body: &[u8]) -> Result<PrintRequest<'_>, ArchiveError> {
    let (len, rest) = body.split_first_chunk::<4>().ok_or(invalid("busta troppo corta"))?;
    let header_len = u32::from_le_bytes(*len) as usize;
    if header_len > MAX_HEADER || header_len > rest.len() {
        return Err(invalid("intestazione troppo lunga"));
    }
    let (header, rest) = rest.split_at(header_len);
    let header: Header = serde_json::from_slice(header).map_err(|_| invalid("intestazione non valida"))?;
    if !header.settings.is_object() {
        return Err(invalid("impostazioni non valide"));
    }
    let file_len = usize::try_from(header.file_bytes)
        .ok()
        .filter(|n| *n <= MAX_FILE)
        .ok_or(invalid("file troppo grande"))?;
    let thumb_len = usize::try_from(header.thumbnail_bytes)
        .ok()
        .filter(|n| *n <= MAX_THUMBNAIL)
        .ok_or(invalid("miniatura troppo grande"))?;
    if file_len.checked_add(thumb_len) != Some(rest.len()) {
        return Err(invalid("lunghezze che non tornano"));
    }
    let (file, thumbnail) = rest.split_at(file_len);
    if pdf::jpeg_info(thumbnail).is_none() {
        return Err(invalid("la miniatura non è un JPEG"));
    }
    let (format, pages) = if is_pdf(file) {
        (SaveFormat::Pdf, pdf_pages(file))
    } else if file.starts_with(&[0xFF, 0xD8, 0xFF]) && pdf::jpeg_info(file).is_some() {
        (SaveFormat::Jpeg, 1)
    } else {
        return Err(invalid("il file non è un PDF o un JPEG"));
    };

    let options = header.settings.get("settings");
    let copies = options
        .and_then(|s| s.get("copies"))
        .and_then(Value::as_u64)
        .map_or(1, |n| u32::try_from(n).unwrap_or(u32::MAX).max(1));
    let color = match options.and_then(|s| s.get("color")) {
        Some(Value::Bool(true)) => ScanColor::Color,
        Some(Value::String(c)) if c == "color" => ScanColor::Color,
        _ => ScanColor::Gray,
    };
    // Senza un nome, quello del file senza estensione
    let stem = header
        .file_name
        .rsplit_once('.')
        .map_or(header.file_name.as_str(), |(stem, _)| stem);
    let name = [header.name.as_str(), stem]
        .into_iter()
        .find(|n| !n.trim().is_empty())
        .unwrap_or("Stampa")
        .to_string();
    Ok(PrintRequest {
        name,
        settings: header.settings,
        file,
        thumbnail,
        format,
        pages,
        color,
        copies,
    })
}

fn extension(format: SaveFormat) -> &'static str {
    match format {
        SaveFormat::Pdf => "pdf",
        SaveFormat::Jpeg => "jpg",
    }
}

fn mime(format: SaveFormat) -> &'static str {
    match format {
        SaveFormat::Pdf => "application/pdf",
        SaveFormat::Jpeg => "image/jpeg",
    }
}

/// Copia, miniatura e impostazioni nella cartella temporanea, sul disco.
fn write_folder(tmp: &Path, request: &PrintRequest<'_>, copy: &str) -> io::Result<()> {
    write_new(&tmp.join(copy), request.file)?;
    write_new(&tmp.join(THUMBNAIL), request.thumbnail)?;
    let settings = serde_json::to_vec_pretty(&request.settings).map_err(io::Error::other)?;
    write_new(&tmp.join(SETTINGS), &settings)?;
    index::sync_dir(tmp);
    Ok(())
}

fn write_new(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    file.write_all(data)?;
    file.sync_all()
}

/// Il primo nome libero: quello chiesto (reso sicuro da `safe_name`), poi
/// "<nome> 2" … "<nome> 99", accorciato quanto serve perché anche con il
/// numero sia un nome di documento valido. Libero: nessun altro documento
/// lo porta, senza distinguere maiuscole e minuscole.
fn free_name(wanted: &str, ext: &str, entries: &[ArchiveEntry]) -> Option<String> {
    let base = names::safe_name(wanted);
    let taken: HashSet<String> = entries.iter().map(|e| e.name.to_lowercase()).collect();
    std::iter::once(base.clone())
        .chain((2..=LAST_SUFFIX).map(|n| numbered(&base, n)))
        .find(|name| {
            names::is_document_name(name)
                && names::is_print_file_name(&format!("{name}.{ext}"))
                && !taken.contains(&name.to_lowercase())
        })
}

/// "<nome> <n>", con il nome tagliato tra un carattere e l'altro se il
/// numero non ci starebbe.
fn numbered(base: &str, n: u32) -> String {
    let suffix = format!(" {n}");
    let room = names::MAX_NAME_BYTES.saturating_sub(suffix.len());
    let short: String = base
        .char_indices()
        .take_while(|(i, c)| i + c.len_utf8() <= room)
        .map(|(_, c)| c)
        .collect();
    format!("{}{suffix}", short.trim_end())
}

/// Un PDF intero: l'intestazione all'inizio, `%%EOF` nelle ultime righe.
fn is_pdf(data: &[u8]) -> bool {
    data.starts_with(b"%PDF-") && find(&data[data.len().saturating_sub(PDF_TAIL)..], b"%%EOF").is_some()
}

/// Le pagine di un PDF: il `/Count` più alto, quello della radice
/// dell'albero delle pagine. Se è dentro uno stream compresso non si vede:
/// allora 1.
fn pdf_pages(data: &[u8]) -> u32 {
    const KEY: &[u8] = b"/Count";
    let mut most = 0;
    let mut at = 0;
    while let Some(pos) = find(&data[at..], KEY) {
        let start = at + pos + KEY.len();
        let rest = &data[start..];
        let spaces = rest.iter().take_while(|b| b.is_ascii_whitespace()).count();
        let digits = rest[spaces..].iter().take_while(|b| b.is_ascii_digit()).count();
        let count = std::str::from_utf8(&rest[spaces..spaces + digits])
            .ok()
            .and_then(|n| n.parse::<u32>().ok());
        if let Some(count) = count {
            most = most.max(count);
        }
        at = start;
    }
    most.max(1)
}

/// La prima occorrenza di `key`, cercando i `/` e i `%` invece di ogni
/// finestra: i file arrivano a 100 MB.
fn find(data: &[u8], key: &[u8]) -> Option<usize> {
    let (&first, _) = key.split_first()?;
    let mut at = 0;
    while let Some(pos) = data[at..].iter().position(|&b| b == first) {
        let start = at + pos;
        if data[start..].starts_with(key) {
            return Some(start);
        }
        at = start + 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_from_the_largest_count() {
        assert_eq!(pdf_pages(b"%PDF-1.4 /Count 3 /Count 12 /Count\n7"), 12);
        assert_eq!(pdf_pages(b"%PDF-1.4 /CountX 9"), 1);
        assert_eq!(pdf_pages(b"%PDF-1.4 niente"), 1);
    }

    #[test]
    fn numbered_names_fit() {
        assert_eq!(numbered("Bolletta", 2), "Bolletta 2");
        let long = "x".repeat(names::MAX_NAME_BYTES);
        let name = numbered(&long, 99);
        assert_eq!(name.len(), names::MAX_NAME_BYTES);
        assert!(names::is_document_name(&name));
    }

    #[test]
    fn pdf_needs_its_end() {
        assert!(is_pdf(b"%PDF-1.4\n...\n%%EOF\n"));
        assert!(!is_pdf(b"%PDF-1.4\n1 0 obj"));
        assert!(!is_pdf(b"ciao %%EOF"));
    }
}
