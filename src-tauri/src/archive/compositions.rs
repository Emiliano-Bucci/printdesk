//! Le composizioni: fogli con uno o più elementi, salvati per riaprirli e
//! spostarli ancora. Ognuna ha la sua cartella `composizioni/<id>/` con
//! `composizione.json`, le copie dei file da cui vengono gli elementi
//! (`sorgente-….<pdf|jpg|png|webp|heic>`) e `miniatura.jpg`, e una voce
//! `kind: "composition"` nell'elenco.
//!
//! `save_composition` riceve una busta binaria: 4 byte con la lunghezza
//! dell'intestazione (u32 little endian), l'intestazione JSON `{ id?, name,
//! composition, sources: [{ id, fileName, bytes }], thumbnailBytes }`, i
//! byte dei file nell'ordine, quelli della miniatura. Con un `id` risalva
//! quella composizione: un file già salvato si nomina con il solo `{ id }`
//! e i suoi byte non viaggiano di nuovo, uno che manca dall'elenco si
//! cancella. Il nome vale solo la prima volta; dopo c'è Rinomina.
//!
//! `composition` (il modello di `composition.ts`) si salva com'è, dopo averne
//! controllato la forma e i file che gli elementi nominano. Un file da
//! tenere che non c'è più dà `MissingSource`: si rimanda tutto.
//!
//! `read_composition` risponde con una busta uguale, intestazione `{ name,
//! composition, sources: [{ id, fileName, mime, bytes }] }`.
//!
//! I byte si scrivono in `composizioni/<nuovo>.tmp/`, fuori dal lucchetto.
//! Quello che conta è `composizione.json`: nomina i file, che hanno nomi mai
//! riusati, e prende il posto del vecchio con una sola rinomina. Prima di
//! quella vale la versione vecchia, intera; dopo, la nuova. L'elenco si
//! scrive appena prima: se l'app si chiude lì in mezzo, fino al salvataggio
//! dopo mostra la data e le pagine della versione mai arrivata.

use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::names::{self, COMPOSITION, COMPOSITIONS, SOURCE_PREFIX, TEMP_SUFFIX, THUMBNAIL};
use super::pages::split_header;
use super::prints::{MAX_THUMBNAIL, free_name, write_new};
use super::{
    Archive, ArchiveEntry, ArchiveError, DocumentKind, SEQ, SaveFormat, ensure_dir, index, is_regular, read_limited,
};
use crate::escl::ScanColor;
use crate::pdf;

/// Un file: quanto quelli che l'interfaccia apre (`MAX_FILE_BYTES`)
const MAX_SOURCE: u64 = 200 * 1024 * 1024;
/// Tutti i file di una composizione
const MAX_TOTAL: u64 = 500 * 1024 * 1024;
const TOO_MUCH: &str = "i file superano 500 MB in tutto";
const MAX_SOURCES: usize = 200;
const MAX_SHEETS: usize = 100;
/// L'intestazione, con i dati della composizione
const MAX_HEADER: usize = 2 * 1024 * 1024;
/// `composizione.json`: gli stessi dati, più i nomi dei file
const MAX_MANIFEST: u64 = 4 * 1024 * 1024;
const MAX_SOURCE_ID: usize = 100;
const MAX_FILE_NAME: usize = 1024;
/// `%PDF-` può non essere proprio all'inizio
const PDF_HEAD: usize = 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    #[serde(default)]
    id: Option<String>,
    name: String,
    composition: Value,
    sources: Vec<SentSource>,
    thumbnail_bytes: u64,
}

/// Un file nell'intestazione: con nome e byte se arriva adesso, con il solo
/// id se è già salvato.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SentSource {
    id: String,
    #[serde(default)]
    file_name: Option<String>,
    #[serde(default)]
    bytes: Option<u64>,
}

/// La busta letta e controllata.
struct Request<'a> {
    id: Option<String>,
    name: String,
    composition: Value,
    sheets: u32,
    sources: Vec<Source<'a>>,
    thumbnail: &'a [u8],
}

enum Source<'a> {
    New {
        id: String,
        file_name: String,
        ext: &'static str,
        data: &'a [u8],
    },
    /// Già salvato con questo id
    Kept(String),
}

/// `composizione.json`.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    version: u32,
    composition: Value,
    sources: Vec<SavedSource>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedSource {
    id: String,
    /// Il nome del file scelto dall'utente: solo da mostrare
    file_name: String,
    /// Il nome della copia nella cartella
    file: String,
    bytes: u64,
}

/// I passi di un salvataggio: le prove lo interrompono dopo uno di questi.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Step {
    /// I byte nella cartella temporanea
    Write,
    /// I file nuovi accanto a quelli di prima, o la cartella al suo posto
    Place,
    /// La voce dell'elenco
    Index,
    /// `composizione.json` al posto di quello di prima
    Commit,
}

type Checkpoint<'a> = &'a dyn Fn(Step) -> io::Result<()>;

impl Archive {
    /// Salva una composizione nuova, o di nuovo quella con l'`id`
    /// dell'intestazione, e restituisce la sua voce. La data della voce è
    /// quella dell'ultimo salvataggio. Se qualcosa non va, l'archivio resta
    /// com'era.
    pub(crate) fn save_composition(&self, body: &[u8], now_ms: u64) -> Result<ArchiveEntry, ArchiveError> {
        self.save_composition_with(body, now_ms, &|_| Ok(()))
    }

    pub(super) fn save_composition_with(
        &self,
        body: &[u8],
        now_ms: u64,
        checkpoint: Checkpoint<'_>,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let request = parse(body)?;
        ensure_dir(&self.dir)?;
        let root = self.dir.join(COMPOSITIONS);
        ensure_dir(&root)?;
        let new_id = format!("{now_ms}-{}", SEQ.fetch_add(1, Ordering::Relaxed));
        let tmp = root.join(format!("{new_id}{TEMP_SUFFIX}"));
        // `create_dir` e non `create_dir_all`: una cartella che c'è già non
        // è nostra
        fs::create_dir(&tmp)?;
        let result = write_parts(&tmp, &request)
            .and_then(|written| checkpoint(Step::Write).map(|()| written))
            .map_err(ArchiveError::from)
            .and_then(|written| match &request.id {
                Some(id) => self.update_composition(&tmp, id, &request, &written, now_ms, checkpoint),
                None => self.add_composition(&tmp, &new_id, &request, written, now_ms, checkpoint),
            });
        // Una composizione nuova l'ha rinominata: allora non c'è più
        let _ = fs::remove_dir_all(&tmp);
        result
    }

    /// Sotto il lucchetto: il nome, la cartella al suo posto, l'elenco.
    fn add_composition(
        &self,
        tmp: &Path,
        id: &str,
        request: &Request<'_>,
        written: Vec<SavedSource>,
        now_ms: u64,
        checkpoint: Checkpoint<'_>,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut entries = self.entries()?;
        let name = if request.name.trim().is_empty() {
            "Composizione"
        } else {
            &request.name
        };
        let name = free_name(name, &entries, |_| true).ok_or(ArchiveError::NameTaken)?;
        // Senza una versione di prima, un file non mandato non c'è
        let sources = resolve(request, written, &[])?;
        let bytes = write_manifest(tmp, request, sources)?;
        let root = self.dir.join(COMPOSITIONS);
        let folder = root.join(id);
        if folder.symlink_metadata().is_ok() {
            return Err(io::Error::from(io::ErrorKind::AlreadyExists).into());
        }
        let entry = ArchiveEntry {
            id: id.to_string(),
            name,
            files: vec![names::composition_path(id)],
            format: SaveFormat::Pdf,
            pages: request.sheets,
            resolution: 0,
            color: ScanColor::Color,
            created_at: now_ms,
            bytes,
            kind: DocumentKind::Composition,
            copies: 1,
        };
        entries.push(entry.clone());
        fs::rename(tmp, &folder)?;
        index::sync_dir(&root);
        // Una cartella che l'elenco non nomina non la ritrova nessuno
        let indexed = checkpoint(Step::Place)
            .and_then(|()| index::write(&self.dir, &entries))
            .inspect_err(|_| {
                let _ = fs::remove_dir_all(&folder);
            });
        indexed?;
        Ok(entry)
    }

    /// Sotto il lucchetto: i file nuovi accanto a quelli di prima, l'elenco,
    /// poi `composizione.json`. Da lì in poi la versione nuova è salvata, e
    /// il resto è pulizia.
    fn update_composition(
        &self,
        tmp: &Path,
        id: &str,
        request: &Request<'_>,
        written: &[SavedSource],
        now_ms: u64,
        checkpoint: Checkpoint<'_>,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let entries = self.entries()?;
        let pos = composition_at(&entries, id)?;
        let folder = self.folder_of(&entries[pos]).ok_or(ArchiveError::NotFound)?;
        let old = read_manifest(&folder)?;
        let sources = resolve(request, written.to_vec(), &old.sources)?;
        // Un file da tenere sparito dal disco: chi salva deve rimandarlo
        let gone = |s: &SavedSource| !written.iter().any(|w| w.file == s.file) && !is_regular(&folder.join(&s.file));
        if sources.iter().any(gone) {
            return Err(ArchiveError::MissingSource);
        }
        let names: HashSet<String> = sources.iter().map(|s| s.file.clone()).collect();
        let bytes = write_manifest(tmp, request, sources)?;
        let mut updated = entries.clone();
        updated[pos].pages = request.sheets;
        updated[pos].bytes = bytes;
        updated[pos].created_at = now_ms;

        let placed = (|| {
            for source in written {
                fs::rename(tmp.join(&source.file), folder.join(&source.file))?;
            }
            index::sync_dir(&folder);
            checkpoint(Step::Place)?;
            index::write(&self.dir, &updated)?;
            checkpoint(Step::Index)?;
            fs::rename(tmp.join(COMPOSITION), folder.join(COMPOSITION))
        })();
        if let Err(e) = placed {
            for source in written {
                let _ = fs::remove_file(folder.join(&source.file));
            }
            let _ = index::write(&self.dir, &entries);
            return Err(e.into());
        }
        index::sync_dir(&folder);
        // Salvata: una miniatura vecchia o un file in più non sono un errore,
        // e il salvataggio dopo li sistema
        if checkpoint(Step::Commit).is_ok() {
            let _ = fs::rename(tmp.join(THUMBNAIL), folder.join(THUMBNAIL));
            remove_unused(&folder, &names);
        }
        Ok(updated.swap_remove(pos))
    }

    /// La composizione salvata e i suoi file, nella busta descritta in cima.
    /// Id sconosciuto, di un altro documento, o un file che manca:
    /// `NotFound`.
    pub(crate) fn read_composition(&self, id: &str) -> Result<Vec<u8>, ArchiveError> {
        // Sotto il lucchetto fino in fondo: un salvataggio nel mezzo
        // cancellerebbe i file che `composizione.json` nomina
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let entries = self.entries()?;
        let entry = &entries[composition_at(&entries, id)?];
        let folder = self.folder_of(entry).ok_or(ArchiveError::NotFound)?;
        let manifest = read_manifest(&folder)?;
        let sources: Vec<Value> = manifest
            .sources
            .iter()
            .map(|s| {
                let mime = names::source_extension(&s.file).map_or("", mime);
                serde_json::json!({ "id": s.id, "fileName": s.file_name, "mime": mime, "bytes": s.bytes })
            })
            .collect();
        let header = serde_json::json!({
            "name": entry.name,
            "composition": manifest.composition,
            "sources": sources,
        })
        .to_string();
        let header_len = u32::try_from(header.len()).map_err(io::Error::other)?;
        let total: u64 = manifest.sources.iter().map(|s| s.bytes).sum();
        // `read_manifest` ha già controllato che `total` stia in MAX_TOTAL
        let mut body = Vec::with_capacity(4 + header.len() + total as usize);
        body.extend_from_slice(&header_len.to_le_bytes());
        body.extend_from_slice(header.as_bytes());
        for source in &manifest.sources {
            let data = read_limited(&folder.join(&source.file), source.bytes)?;
            // Più corto di quanto salvato: tagliato da qualcun altro
            if data.len() as u64 != source.bytes {
                return Err(ArchiveError::NotFound);
            }
            body.extend_from_slice(&data);
        }
        Ok(body)
    }
}

fn invalid(why: &'static str) -> ArchiveError {
    ArchiveError::InvalidComposition(why)
}

/// Il posto nell'elenco della composizione con questo id.
fn composition_at(entries: &[ArchiveEntry], id: &str) -> Result<usize, ArchiveError> {
    entries
        .iter()
        .position(|e| e.id == id && e.kind == DocumentKind::Composition)
        .ok_or(ArchiveError::NotFound)
}

/// Legge e controlla la busta, senza toccare il disco.
fn parse(body: &[u8]) -> Result<Request<'_>, ArchiveError> {
    let (header, mut data) = split_header::<Header>(body, MAX_HEADER, invalid)?;
    let ids: HashSet<&str> = header.sources.iter().map(|s| s.id.as_str()).collect();
    if ids.len() != header.sources.len() {
        return Err(invalid("un file è elencato due volte"));
    }
    if ids.len() > MAX_SOURCES || ids.iter().any(|id| id.is_empty() || id.len() > MAX_SOURCE_ID) {
        return Err(invalid("elenco dei file non valido"));
    }
    let sheets = check_composition(&header.composition, &ids)?;

    let mut take = |len: u64, max: u64, too_big: &'static str| {
        if len > max {
            return Err(invalid(too_big));
        }
        let (part, rest) = usize::try_from(len)
            .ok()
            .and_then(|n| data.split_at_checked(n))
            .ok_or(invalid("lunghezze che non tornano"))?;
        data = rest;
        Ok(part)
    };
    // Prima di scrivere: con quelli già salvati si ricontrolla in `resolve`
    let sent = header.sources.iter().filter_map(|s| s.bytes);
    if sent.fold(0, u64::saturating_add) > MAX_TOTAL {
        return Err(invalid(TOO_MUCH));
    }
    let mut sources = Vec::with_capacity(header.sources.len());
    for SentSource { id, file_name, bytes } in header.sources {
        sources.push(match (file_name, bytes) {
            (None, None) => Source::Kept(id),
            (Some(file_name), Some(bytes)) => {
                if file_name.is_empty() || file_name.len() > MAX_FILE_NAME {
                    return Err(invalid("nome di un file non valido"));
                }
                let part = take(bytes, MAX_SOURCE, "un file è troppo grande")?;
                let ext = extension(part).ok_or(invalid("un file non è un PDF o una foto"))?;
                Source::New {
                    id,
                    file_name,
                    ext,
                    data: part,
                }
            }
            _ => return Err(invalid("elenco dei file non valido")),
        });
    }
    let thumbnail = take(header.thumbnail_bytes, MAX_THUMBNAIL as u64, "miniatura troppo grande")?;
    if !data.is_empty() {
        return Err(invalid("lunghezze che non tornano"));
    }
    if pdf::jpeg_info(thumbnail).is_none() {
        return Err(invalid("la miniatura non è un JPEG"));
    }
    Ok(Request {
        id: header.id,
        name: header.name,
        composition: header.composition,
        sheets,
        sources,
        thumbnail,
    })
}

/// Quanti fogli ha la composizione, se ha la forma di `Composition`
/// (`composition.ts`) e i suoi elementi nominano solo i file `ids`: chi la
/// riapre ne usa i dati senza controllarli.
fn check_composition(composition: &Value, ids: &HashSet<&str>) -> Result<u32, ArchiveError> {
    let malformed = || invalid("dati non validi");
    let text = |v: &Value, key: &str| v.get(key).is_some_and(Value::is_string);
    // I numeri JSON sono sempre finiti
    let number = |v: &Value, key: &str| v.get(key).is_some_and(Value::is_number);
    let side = |v: &Value, key: &str| v.get(key).and_then(Value::as_f64).is_some_and(|n| n > 0.0);
    let sized = |v: &Value| side(v, "width") && side(v, "height");
    // Il ritaglio è in frazioni della pagina: non vuoto e tutto dentro, a meno dell'arrotondamento
    let within = |crop: &Value, at: &str, size: &str| {
        let read = |key: &str| crop.get(key).and_then(Value::as_f64);
        matches!((read(at), read(size)), (Some(a), Some(n)) if a >= -1e-6 && n > 0.0 && a + n <= 1.0 + 1e-6)
    };
    let cropped = |e: &Value| {
        e.get("crop")
            .is_none_or(|c| within(c, "x", "width") && within(c, "y", "height"))
    };

    let paper = composition.get("paper").ok_or_else(malformed)?;
    if !text(paper, "media") || !sized(paper) || !composition.get("landscape").is_some_and(Value::is_boolean) {
        return Err(malformed());
    }
    let sheets = composition
        .get("sheets")
        .and_then(Value::as_array)
        .ok_or_else(malformed)?;
    if sheets.is_empty() || sheets.len() > MAX_SHEETS {
        return Err(invalid("numero di fogli fuori dai limiti"));
    }
    for sheet in sheets {
        let elements = sheet.get("elements").and_then(Value::as_array).ok_or_else(malformed)?;
        if !text(sheet, "id") {
            return Err(malformed());
        }
        for e in elements {
            let page = e.get("page").and_then(Value::as_u64).is_some_and(|n| n > 0);
            let known = e.get("kind").and_then(Value::as_str) == Some("page");
            let placed = sized(e) && ["cx", "cy", "angle"].iter().all(|k| number(e, k));
            if !text(e, "id") || !known || !page || !placed || !cropped(e) {
                return Err(malformed());
            }
            let source = e.get("source").and_then(Value::as_str).ok_or_else(malformed)?;
            if !ids.contains(source) {
                return Err(invalid("un elemento viene da un file che non c'è"));
            }
        }
    }
    Ok(sheets.len() as u32)
}

/// I file nuovi e la miniatura nella cartella temporanea, sul disco.
fn write_parts(tmp: &Path, request: &Request<'_>) -> io::Result<Vec<SavedSource>> {
    let mut written = Vec::new();
    for source in &request.sources {
        let Source::New {
            id,
            file_name,
            ext,
            data,
        } = source
        else {
            continue;
        };
        let file = format!("{SOURCE_PREFIX}{}.{ext}", names::unique());
        write_new(&tmp.join(&file), data)?;
        written.push(SavedSource {
            id: id.clone(),
            file_name: file_name.clone(),
            file,
            bytes: data.len() as u64,
        });
    }
    write_new(&tmp.join(THUMBNAIL), request.thumbnail)?;
    Ok(written)
}

/// I file della versione nuova, nell'ordine chiesto: quelli appena scritti e
/// quelli `saved` da tenere.
fn resolve(
    request: &Request<'_>,
    written: Vec<SavedSource>,
    saved: &[SavedSource],
) -> Result<Vec<SavedSource>, ArchiveError> {
    let mut written = written.into_iter();
    let sources = request
        .sources
        .iter()
        .map(|source| match source {
            Source::New { .. } => written.next(),
            Source::Kept(id) => saved.iter().find(|s| &s.id == id).cloned(),
        })
        .collect::<Option<Vec<_>>>()
        .ok_or(ArchiveError::MissingSource)?;
    if total(&sources) > MAX_TOTAL {
        return Err(invalid(TOO_MUCH));
    }
    Ok(sources)
}

fn total(sources: &[SavedSource]) -> u64 {
    sources.iter().fold(0, |sum, s| sum.saturating_add(s.bytes))
}

/// `composizione.json` nella cartella temporanea, sul disco. Restituisce i
/// byte che la composizione occupa in tutto.
fn write_manifest(tmp: &Path, request: &Request<'_>, sources: Vec<SavedSource>) -> io::Result<u64> {
    let files = total(&sources);
    let manifest = Manifest {
        version: 1,
        composition: request.composition.clone(),
        sources,
    };
    let data = serde_json::to_vec(&manifest).map_err(io::Error::other)?;
    write_new(&tmp.join(COMPOSITION), &data)?;
    index::sync_dir(tmp);
    Ok(files + (request.thumbnail.len() + data.len()) as u64)
}

/// `composizione.json` di una cartella vera, controllato come una busta: un
/// file manomesso non deve far leggere fuori dalla cartella.
fn read_manifest(folder: &Path) -> Result<Manifest, ArchiveError> {
    let data = read_limited(&folder.join(COMPOSITION), MAX_MANIFEST)?;
    let manifest: Manifest = serde_json::from_slice(&data).map_err(|_| invalid("dati salvati non validi"))?;
    let ids: HashSet<&str> = manifest.sources.iter().map(|s| s.id.as_str()).collect();
    if ids.len() != manifest.sources.len()
        || manifest
            .sources
            .iter()
            .any(|s| names::source_extension(&s.file).is_none())
        || total(&manifest.sources) > MAX_TOTAL
    {
        return Err(invalid("dati salvati non validi"));
    }
    check_composition(&manifest.composition, &ids)?;
    Ok(manifest)
}

/// Toglie dalla cartella i file di elementi che la composizione non usa più.
fn remove_unused(folder: &Path, used: &HashSet<String>) {
    let Ok(list) = fs::read_dir(folder) else {
        return;
    };
    for item in list.flatten() {
        let unused = item
            .file_name()
            .to_str()
            .is_some_and(|n| names::source_extension(n).is_some() && !used.contains(n));
        if unused && item.file_type().is_ok_and(|t| t.is_file()) {
            let _ = fs::remove_file(item.path());
        }
    }
}

/// L'estensione dai primi byte: i tipi che l'interfaccia mette su un foglio.
fn extension(data: &[u8]) -> Option<&'static str> {
    const HEIF_BRANDS: [&[u8]; 8] = [b"heic", b"heix", b"heim", b"heis", b"hevc", b"hevx", b"mif1", b"msf1"];
    if data.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else if data.get(4..8) == Some(b"ftyp") && data.get(8..12).is_some_and(|b| HEIF_BRANDS.contains(&b)) {
        Some("heic")
    } else if data[..data.len().min(PDF_HEAD)].windows(5).any(|w| w == b"%PDF-") {
        Some("pdf")
    } else {
        None
    }
}

fn mime(ext: &str) -> &'static str {
    match ext {
        "pdf" => "application/pdf",
        "png" => "image/png",
        "webp" => "image/webp",
        "heic" => "image/heic",
        _ => "image/jpeg",
    }
}
