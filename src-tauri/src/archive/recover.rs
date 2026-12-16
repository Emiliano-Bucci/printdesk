//! Ricostruzione dell'elenco dai file presenti: i PDF e i JPEG della cartella
//! che nessuna voce nomina (elenco rovinato, voce scartata, elenco non
//! aggiornato dopo un salvataggio) tornano nell'archivio.
//!
//! Dei file si leggono solo i primi KB: misure, colore e densità vengono
//! dalle intestazioni scritte da PrintDesk; quello che manca prende un
//! valore ragionevole.

use std::collections::HashSet;
use std::fs;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;
use std::time::UNIX_EPOCH;

use super::names::{is_scan_file_name, scan_extension};
use super::{ArchiveEntry, DocumentKind, SaveFormat};
use crate::escl::ScanColor;
use crate::pdf;

/// Le intestazioni stanno ben dentro i primi 64 KB
const HEAD: u64 = 64 * 1024;
/// Quando il file non dice la risoluzione
pub(super) const DEFAULT_DPI: u32 = 300;
/// `%%EOF` chiude il PDF entro le ultime righe
const TAIL: u64 = 1024;

/// Aggiunge a `entries` i file di scansione non elencati. Restituisce se ne
/// ha aggiunti.
pub(super) fn adopt_orphans(dir: &Path, entries: &mut Vec<ArchiveEntry>) -> io::Result<bool> {
    let known: HashSet<String> = entries.iter().flat_map(|e| e.files.iter().cloned()).collect();
    let list = match fs::read_dir(dir) {
        Ok(list) => list,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e),
    };
    let before = entries.len();
    for item in list.flatten() {
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        if known.contains(&name) || !is_scan_file_name(&name) {
            continue;
        }
        if let Some(entry) = describe(&dir.join(&name), &name) {
            entries.push(entry);
        }
    }
    Ok(entries.len() > before)
}

/// La voce per un file trovato nella cartella. `None` se non è un file
/// vero (collegamenti compresi) o non sembra una scansione.
fn describe(path: &Path, name: &str) -> Option<ArchiveEntry> {
    let meta = path.symlink_metadata().ok().filter(|m| m.is_file())?;
    let mut file = fs::File::open(path).ok()?;
    let mut head = Vec::new();
    (&mut file).take(HEAD).read_to_end(&mut head).ok()?;
    let format = match scan_extension(name)? {
        "pdf" => SaveFormat::Pdf,
        _ => SaveFormat::Jpeg,
    };
    let (pages, resolution, color) = match format {
        // Un PDF tagliato (crash a metà di una scrittura) non ha la fine
        SaveFormat::Pdf if !has_pdf_end(&mut file, meta.len()) => return None,
        SaveFormat::Pdf => pdf_details(&head)?,
        SaveFormat::Jpeg => {
            let info = pdf::jpeg_info(&head)?;
            let color = if info.components == 1 {
                ScanColor::Gray
            } else {
                ScanColor::Color
            };
            (1, info.dpi.unwrap_or(DEFAULT_DPI), color)
        }
    };
    let created_at = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX));
    let stem = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    Some(ArchiveEntry {
        // Il nome del file è unico nella cartella e già controllato
        id: name.to_string(),
        name: stem.to_string(),
        files: vec![name.to_string()],
        format,
        pages,
        resolution,
        color,
        created_at,
        bytes: meta.len(),
        kind: DocumentKind::Scan,
        copies: 1,
    })
}

/// Pagine, risoluzione e colore dalla testa di un PDF scritto da
/// [`pdf::write_pdf`]: `/Count`, poi `/MediaBox` e `/Width` della prima
/// pagina, poi lo spazio colore della prima immagine.
fn pdf_details(head: &[u8]) -> Option<(u32, u32, ScanColor)> {
    if !head.starts_with(b"%PDF-") {
        return None;
    }
    let pages = number_after(head, b"/Count ").map_or(1, |n| n.max(1.0) as u32);
    let resolution = match (number_after(head, b"/MediaBox [0 0 "), number_after(head, b"/Width ")) {
        (Some(points), Some(pixels)) if points > 0.0 => (pixels * 72.0 / points).round() as u32,
        _ => DEFAULT_DPI,
    };
    let color = match find(head, b"/ColorSpace /DeviceGray") {
        Some(_) => ScanColor::Gray,
        None => ScanColor::Color,
    };
    Some((pages, resolution.max(1), color))
}

/// Se nelle ultime righe del file c'è `%%EOF`.
fn has_pdf_end(file: &mut fs::File, len: u64) -> bool {
    let mut tail = Vec::new();
    file.seek(SeekFrom::Start(len.saturating_sub(TAIL))).is_ok()
        && file.take(TAIL).read_to_end(&mut tail).is_ok()
        && find(&tail, b"%%EOF").is_some()
}

/// Il numero che segue la prima occorrenza di `key`.
fn number_after(head: &[u8], key: &[u8]) -> Option<f64> {
    let start = find(head, key)? + key.len();
    let digits = head[start..]
        .iter()
        .take_while(|b| b.is_ascii_digit() || **b == b'.')
        .count();
    std::str::from_utf8(&head[start..start + digits]).ok()?.parse().ok()
}

fn find(head: &[u8], key: &[u8]) -> Option<usize> {
    head.windows(key.len()).position(|w| w == key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive::testing::{PAGE, temp_dir};

    #[test]
    fn reads_details_from_printdesk_pdfs() {
        let head = b"%PDF-1.4\n1 0 obj\n<< /Type /Pages /Kids [4 0 R 7 0 R] /Count 2 >>\n\
                     << /MediaBox [0 0 595.2 841.92] >> << /Width 2480 /Height 3508 /ColorSpace /DeviceGray";
        assert_eq!(pdf_details(head), Some((2, 300, ScanColor::Gray)));
        assert_eq!(pdf_details(b"%PDF-1.7 altro"), Some((1, DEFAULT_DPI, ScanColor::Color)));
        assert_eq!(pdf_details(b"<html>"), None);
    }

    #[test]
    fn adopts_only_real_scan_files() {
        let dir = temp_dir("recover");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("Foto.jpg"), PAGE).unwrap();
        fs::write(dir.join("Elencata.jpg"), PAGE).unwrap();
        fs::write(dir.join("Finta.jpg"), b"non un jpeg").unwrap();
        fs::write(dir.join("note.txt"), b"x").unwrap();
        fs::write(dir.join(".nascosta.pdf"), b"%PDF-1.4\n%%EOF\n").unwrap();
        // Il temporaneo di un PDF lasciato da un crash, anche se completo
        fs::write(dir.join(".scan-1-2-3.pdf.tmp"), b"%PDF-1.4\n%%EOF\n").unwrap();
        // Un PDF tagliato: l'inizio c'è, la fine no
        fs::write(
            dir.join("Tagliato.pdf"),
            b"%PDF-1.4\n1 0 obj\n<< /Type /Pages /Count 1 >>\nendobj\n",
        )
        .unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.join("Foto.jpg"), dir.join("Collegamento.jpg")).unwrap();

        let mut entries = vec![describe(&dir.join("Elencata.jpg"), "Elencata.jpg").unwrap()];
        assert!(adopt_orphans(&dir, &mut entries).unwrap());
        assert_eq!(entries.len(), 2);
        let foto = &entries[1];
        assert_eq!((foto.id.as_str(), foto.name.as_str()), ("Foto.jpg", "Foto"));
        assert_eq!((foto.pages, foto.resolution, foto.color), (1, 75, ScanColor::Color));
        assert_eq!(foto.bytes, PAGE.len() as u64);
        // Una seconda passata non trova altro
        assert!(!adopt_orphans(&dir, &mut entries).unwrap());

        // Lo stesso PDF, finito, si riprende
        let mut complete = fs::read(dir.join("Tagliato.pdf")).unwrap();
        complete.extend_from_slice(b"trailer\n<< /Root 1 0 R >>\nstartxref\n9\n%%EOF\n");
        fs::write(dir.join("Tagliato.pdf"), complete).unwrap();
        assert!(adopt_orphans(&dir, &mut entries).unwrap());
        assert_eq!(entries[2].id, "Tagliato.pdf");
        let _ = fs::remove_dir_all(&dir);
    }
}
