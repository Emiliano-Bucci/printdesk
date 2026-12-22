//! I file di un documento per l'editor, e le pagine che l'editor salva,
//! sostituisce o scrive fuori dall'archivio.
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
//!   l'intestazione JSON `{ name, dpi, format, pages: [lunghezza di ogni
//!   pagina] }`, poi i byte delle pagine JPEG. Con `format: "pdf"`, o senza
//!   `format`, scrive `<nome>.pdf` con [`pdf::write_pdf`]; con `"jpeg"` un
//!   file per pagina, come una scansione. Aggiunge all'elenco una scansione.
//! - [`Archive::replace_pages`] riceve la stessa busta con l'intestazione
//!   `{ id, dpi, pages }` e riscrive i file della scansione `id` allo
//!   stesso nome, tenendo id, nome, data e formato.
//! - [`Archive::export_pages`] riceve la busta con l'intestazione `{ name,
//!   format, dpi, pages }` e scrive fuori dall'archivio, nel percorso scelto
//!   nella finestra Salva: un PDF fatto dalle pagine, il PDF originale
//!   (una sola parte che comincia con `%PDF-`) così com'è, o i JPEG.
//!
//! I file nuovi si preparano fuori dal lucchetto dell'archivio (deposito e
//! PDF temporaneo); sotto il lucchetto si legge l'elenco, i file prendono il
//! loro nome e l'elenco si scrive. Una busta o un nome non validi si
//! scoprono prima di toccare il disco: l'archivio resta com'era.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use serde::Deserialize;
use serde::de::DeserializeOwned;

use super::spool::{self, Spool, SpoolError};
use super::{
    Archive, ArchiveEntry, ArchiveError, DocumentKind, SEQ, STALE, SaveFormat, ScanMeta, index, is_present, link_new,
    names, preview, read_limited, temp,
};
use crate::escl::ScanColor;
use crate::pdf::{self, PageFile};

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
/// Il nome proposto nella finestra Salva, in byte, estensione esclusa
const MAX_SUGGESTED: usize = 200;
/// Nella finestra Salva, se non resta niente del nome del documento
const FALLBACK_NAME: &str = "Documento";
/// I tentativi "<nome> (N)" per i JPEG esportati di più pagine
const MAX_EXPORT_TRIES: u32 = 1000;
/// Il deposito delle pagine di un PDF esportato, nella cartella temporanea
/// del sistema: niente di provvisorio nella cartella scelta dall'utente
const EXPORT_SPOOL: &str = "printdesk-esporta";

/// L'intestazione della busta di `save_pages`.
#[derive(Deserialize)]
struct SaveHeader {
    name: String,
    dpi: u32,
    pages: Vec<u64>,
    /// Senza: il PDF di sempre
    #[serde(default = "pdf_format")]
    format: SaveFormat,
}

fn pdf_format() -> SaveFormat {
    SaveFormat::Pdf
}

/// L'intestazione della busta di `replace_pages`.
#[derive(Deserialize)]
struct ReplaceHeader {
    id: String,
    dpi: u32,
    pages: Vec<u64>,
}

/// L'intestazione della busta di `export_document`.
#[derive(Deserialize)]
struct ExportHeader {
    name: String,
    format: SaveFormat,
    dpi: u32,
    pages: Vec<u64>,
}

/// La busta di `save_pages` letta e controllata.
struct PagesRequest<'a> {
    /// Il nome già reso sicuro
    name: String,
    dpi: u32,
    format: SaveFormat,
    pages: Vec<&'a [u8]>,
}

/// La busta di un'esportazione letta e controllata.
struct ExportRequest<'a> {
    name: String,
    format: SaveFormat,
    dpi: u32,
    content: Export<'a>,
}

/// Cosa si esporta.
enum Export<'a> {
    /// Un PDF già fatto, da scrivere così com'è
    Original(&'a [u8]),
    /// Pagine JPEG
    Pages(Vec<&'a [u8]>),
}

/// Quello che cambia di una scansione sostituita.
struct NewPages {
    pages: u32,
    resolution: u32,
    color: ScanColor,
    bytes: u64,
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
        if entry.kind == DocumentKind::Composition {
            return Err(ArchiveError::IsComposition);
        }
        // Solo file veri dentro cartelle vere, niente collegamenti
        let paths = self.present_paths(&entry)?;
        envelope(&entry.name, &paths)
    }

    /// Salva le pagine ricevute da `save_pages` in un PDF nuovo, o in un
    /// JPEG per pagina, e le aggiunge all'elenco come scansione. Con un nome
    /// già usato i file prendono il primo libero, "<nome> (2).pdf" e così
    /// via, come le scansioni. Busta o pagine non valide: `InvalidPages`;
    /// nome non valido: `InvalidName`. In entrambi i casi niente di scritto.
    pub(crate) fn save_pages(&self, body: &[u8], now_ms: u64) -> Result<ArchiveEntry, ArchiveError> {
        let request = parse(body)?;
        // Le pagine vanno su disco perché `write_pdf` le copia dai loro
        // file; il deposito sparisce comunque vada
        let spool = fill(self.spool()?, &request.pages)?;
        let pages = spool.pages();
        let first = pages.first().ok_or(invalid("nessuna pagina"))?;
        let color = color_of(first);
        let first_pixels = (first.info.width, first.info.height);

        if request.format == SaveFormat::Jpeg {
            // Un JPEG per pagina, come una scansione: `save` li porta
            // nell'archivio con i loro nomi, fa l'anteprima e scrive l'elenco
            let meta = ScanMeta {
                name: request.name,
                format: SaveFormat::Jpeg,
                resolution: request.dpi,
                color,
                page_pixels: first_pixels,
            };
            return self.save(spool, &meta, now_ms);
        }

        // Fuori dal lucchetto, come per le scansioni: ridurre una pagina
        // grande richiede tempo. Senza anteprima l'archivio funziona lo
        // stesso
        let preview = preview::make(first, first_pixels).ok();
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

    /// Sostituisce le pagine della scansione `id` con quelle ricevute da
    /// `replace_pages`: un PDF riscritto allo stesso nome, o un JPEG per
    /// pagina con i nomi "<nome>.jpg" o "<nome> – N.jpg" (quelli vecchi che
    /// avanzano spariscono). Id, nome, data e formato restano; pagine,
    /// risoluzione, colore, byte e anteprima cambiano. Restituisce la voce
    /// aggiornata.
    ///
    /// Id sconosciuto: `NotFound`; una stampa, o una busta non valida:
    /// `InvalidPages`. Se qualcosa va storto prima che l'elenco sia
    /// scritto, i file dell'originale tornano com'erano.
    pub(crate) fn replace_pages(&self, body: &[u8]) -> Result<ArchiveEntry, ArchiveError> {
        let (header, data) = open_envelope::<ReplaceHeader>(body)?;
        let pages = jpeg_pages(header.dpi, &header.pages, data)?;
        let entry = self.get(&header.id)?;
        if entry.kind != DocumentKind::Scan {
            return Err(invalid("si sostituiscono solo le pagine di una scansione"));
        }

        // Fuori dal lucchetto: le pagine nel deposito, l'anteprima e, per
        // un PDF, il PDF nuovo sotto un nome temporaneo
        let spool = fill(self.spool()?, &pages)?;
        let pages = spool.pages();
        let first = pages.first().ok_or(invalid("nessuna pagina"))?;
        let preview = preview::make(first, (first.info.width, first.info.height)).ok();
        let mut new = NewPages {
            pages: u32::try_from(pages.len()).unwrap_or(u32::MAX),
            resolution: header.dpi,
            color: color_of(first),
            bytes: pages.iter().map(|p| p.len).sum(),
        };
        match entry.format {
            SaveFormat::Pdf => {
                let tmp = self.dir.join(names::pdf_temp_name());
                let swapped = super::write_pdf_file(&tmp, pages, header.dpi).and_then(|bytes| {
                    new.bytes = bytes;
                    self.swap_pages(&header.id, std::slice::from_ref(&tmp), &new, preview.as_deref())
                });
                let _ = fs::remove_file(&tmp);
                swapped
            }
            SaveFormat::Jpeg => {
                let sources: Vec<PathBuf> = pages.iter().map(|p| p.path.clone()).collect();
                self.swap_pages(&header.id, &sources, &new, preview.as_deref())
            }
        }
    }

    /// Sotto il lucchetto: una copia degli originali, i file nuovi sopra
    /// gli originali, quelli vecchi che avanzano tolti, l'elenco scritto.
    /// Poi via la copia, e l'anteprima nuova al posto di quella vecchia: se
    /// non si scrive, quella vecchia sparisce lo stesso, perché mostrerebbe
    /// le pagine di prima.
    fn swap_pages(
        &self,
        id: &str,
        sources: &[PathBuf],
        new: &NewPages,
        preview: Option<&[u8]>,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut entries = self.entries()?;
        let pos = entries.iter().position(|e| e.id == id).ok_or(ArchiveError::NotFound)?;
        let old = entries[pos].clone();
        let files = replaced_files(&old, sources.len())?;
        let updated = ArchiveEntry {
            files: files.clone(),
            pages: new.pages,
            resolution: new.resolution,
            color: new.color,
            bytes: new.bytes,
            ..old.clone()
        };
        entries[pos] = updated.clone();

        let mut swap = Swap::new(&self.dir);
        let swapped = swap
            .put(&old.files, sources, &files)
            .and_then(|()| Ok(index::write(&self.dir, &entries)?));
        if let Err(e) = swapped {
            swap.undo();
            return Err(e);
        }
        swap.finish();

        self.remove_preview(id);
        if let Some(data) = preview {
            let _ = self.write_preview(id, data);
        }
        Ok(updated)
    }

    /// Il nome di file da proporre nella finestra Salva per un documento di
    /// nome `name`: un nome semplice, senza separatori, caratteri di
    /// controllo o punti iniziali, di al massimo 200 byte più l'estensione.
    /// "Documento" se del nome non resta niente.
    pub(crate) fn suggested_file_name(name: &str, format: SaveFormat) -> String {
        let cleaned: String = name.chars().map(|c| if is_unsafe_char(c) { ' ' } else { c }).collect();
        let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
        let trimmed = collapsed.trim_start_matches(['.', ' ']);
        // Il disco conta i byte: si taglia tra un carattere e l'altro
        let short: String = trimmed
            .char_indices()
            .take_while(|(i, c)| i + c.len_utf8() <= MAX_SUGGESTED)
            .map(|(_, c)| c)
            .collect();
        let stem = short.trim_end_matches(['.', ' ']);
        let stem = if stem.is_empty() { FALLBACK_NAME } else { stem };
        format!("{stem}.{}", extension(format))
    }

    /// Controlla la busta di `export_document` prima di aprire la finestra
    /// Salva e restituisce il nome da proporre e il formato.
    pub(crate) fn export_target(body: &[u8]) -> Result<(String, SaveFormat), ArchiveError> {
        let request = parse_export(body)?;
        Ok((Self::suggested_file_name(&request.name, request.format), request.format))
    }

    /// Scrive fuori dall'archivio, in `destination` scelta nella finestra
    /// Salva, il documento della busta di `export_document`:
    /// - un PDF (dalle pagine, o l'originale così com'è) esattamente in
    ///   `destination`, passando da un temporaneo nella stessa cartella;
    /// - un JPEG di una pagina esattamente in `destination`;
    /// - i JPEG di più pagine accanto, "<nome> – 1.jpg", "<nome> – 2.jpg",
    ///   o "<nome> (2) – 1.jpg" e così via se uno di quei nomi c'è già:
    ///   mai sopra un file che c'è.
    ///
    /// Restituisce i percorsi scritti. Busta non valida: `InvalidPages`,
    /// cartella che non c'è: l'errore del disco. Niente resta nella
    /// cartella se non riesce.
    pub(crate) fn export_pages(destination: &Path, body: &[u8]) -> Result<Vec<PathBuf>, ArchiveError> {
        let request = parse_export(body)?;
        let file_name = destination
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "manca il nome del file"))?;
        let folder = destination
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "manca la cartella"))?;
        if !folder.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                format!("la cartella {} non c'è", folder.display()),
            )
            .into());
        }
        match (request.format, request.content) {
            (_, Export::Original(data)) => {
                write_aside(folder, destination, |tmp| Ok(write_new(tmp, data)?))?;
                Ok(vec![destination.to_path_buf()])
            }
            (SaveFormat::Pdf, Export::Pages(pages)) => {
                let root = std::env::temp_dir().join(EXPORT_SPOOL);
                // I depositi lasciati da un'esportazione interrotta
                spool::remove_stale(&root, STALE);
                let spool = fill(Spool::create(&root)?, &pages)?;
                write_aside(folder, destination, |tmp| {
                    super::write_pdf_file(tmp, spool.pages(), request.dpi).map(|_| ())
                })?;
                Ok(vec![destination.to_path_buf()])
            }
            (SaveFormat::Jpeg, Export::Pages(pages)) => match pages.as_slice() {
                // La finestra Salva ha già chiesto se sostituire
                [only] => {
                    write_aside(folder, destination, |tmp| Ok(write_new(tmp, only)?))?;
                    Ok(vec![destination.to_path_buf()])
                }
                _ => write_numbered(folder, jpeg_stem(file_name), &pages),
            },
        }
    }
}

/// I file di una sostituzione, per tornare indietro: le copie degli
/// originali, con il loro posto, e i file nuovi messi dove prima non c'era
/// niente.
struct Swap<'a> {
    dir: &'a Path,
    backups: Vec<(PathBuf, PathBuf)>,
    placed: Vec<PathBuf>,
}

impl<'a> Swap<'a> {
    fn new(dir: &'a Path) -> Self {
        Swap {
            dir,
            backups: Vec::new(),
            placed: Vec::new(),
        }
    }

    /// Mette `sources` ai nomi `targets` al posto dei file `old`. Un nome
    /// nuovo già preso da un file che non è dell'originale è `NameTaken`,
    /// prima di toccare niente. Senza distinguere maiuscole e minuscole,
    /// come il disco del Mac.
    fn put(&mut self, old: &[String], sources: &[PathBuf], targets: &[String]) -> Result<(), ArchiveError> {
        let lower = |names: &[String]| -> Vec<String> { names.iter().map(|n| n.to_lowercase()).collect() };
        let (old_lower, target_lower) = (lower(old), lower(targets));
        for (target, wanted) in targets.iter().zip(&target_lower) {
            let own = old_lower.contains(wanted) && is_present(self.dir, target);
            if !own && self.dir.join(target).symlink_metadata().is_ok() {
                return Err(ArchiveError::NameTaken);
            }
        }
        // La copia: un secondo nome per gli stessi byte, nascosto e con il
        // nome dei temporanei che `remove_leftovers` toglie dopo un crash
        for file in old.iter().filter(|f| is_present(self.dir, f)) {
            let original = self.dir.join(file);
            let backup = self.dir.join(names::pdf_temp_name());
            link_new(&original, &backup)?;
            self.backups.push((backup, original));
        }
        for (source, target) in sources.iter().zip(targets) {
            let to = self.dir.join(target);
            if to.symlink_metadata().is_ok() {
                // Un originale: la sua copia è già da parte
                fs::rename(source, &to)?;
            } else {
                link_new(source, &to)?;
                self.placed.push(to);
            }
        }
        for (_, original) in &self.backups {
            let name = original.file_name().and_then(|n| n.to_str()).map(str::to_lowercase);
            if name.is_some_and(|n| !target_lower.contains(&n)) {
                fs::remove_file(original)?;
            }
        }
        index::sync_dir(self.dir);
        Ok(())
    }

    /// Toglie i file nuovi e rimette gli originali dalla copia.
    fn undo(&mut self) {
        for path in self.placed.drain(..) {
            let _ = fs::remove_file(path);
        }
        for (backup, original) in self.backups.drain(..) {
            let _ = fs::rename(&backup, &original);
            // Se l'originale non era ancora stato toccato, copia e
            // originale sono lo stesso file e la rinomina non fa niente
            let _ = fs::remove_file(&backup);
        }
        index::sync_dir(self.dir);
    }

    /// L'elenco è scritto: le copie non servono più.
    fn finish(&mut self) {
        for (backup, _) in self.backups.drain(..) {
            let _ = fs::remove_file(backup);
        }
        self.placed.clear();
        index::sync_dir(self.dir);
    }
}

/// I nomi dei file di una scansione sostituita con `count` pagine. Il PDF
/// tiene il suo nome. I JPEG prendono "<nome>.jpg" o "<nome> – N.jpg", con
/// `<nome>` preso dal primo file di prima, così resta anche un "(2)"
/// aggiunto al salvataggio: "Contratto (2) – 1.jpg" → "Contratto (2)".
fn replaced_files(old: &ArchiveEntry, count: usize) -> Result<Vec<String>, ArchiveError> {
    let first = old.files.first().ok_or(ArchiveError::NotFound)?;
    if old.format == SaveFormat::Pdf {
        return Ok(vec![first.clone()]);
    }
    let ext_len = names::scan_extension(first).map_or(0, |ext| ext.len() + 1);
    let mut stem = &first[..first.len() - ext_len];
    if old.files.len() > 1 {
        stem = stem
            .rsplit_once(" – ")
            .filter(|(_, n)| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
            .map_or(stem, |(base, _)| base);
    }
    let files: Vec<String> = (1..=count)
        .map(|n| {
            if count == 1 {
                format!("{stem}.jpg")
            } else {
                format!("{stem} – {n}.jpg")
            }
        })
        .collect();
    if files.iter().all(|f| names::is_scan_file_name(f)) {
        Ok(files)
    } else {
        Err(ArchiveError::InvalidName)
    }
}

/// Porta le pagine nel deposito.
fn fill(mut spool: Spool, pages: &[&[u8]]) -> Result<Spool, ArchiveError> {
    for page in pages {
        spool.add(page).map_err(|e| match e {
            SpoolError::NotJpeg(_) => invalid("una pagina non è un JPEG"),
            SpoolError::Io(e) => ArchiveError::Io(e),
        })?;
    }
    Ok(spool)
}

fn color_of(page: &PageFile) -> ScanColor {
    if page.info.components == 1 {
        ScanColor::Gray
    } else {
        ScanColor::Color
    }
}

fn extension(format: SaveFormat) -> &'static str {
    match format {
        SaveFormat::Pdf => "pdf",
        SaveFormat::Jpeg => "jpg",
    }
}

/// Un carattere che non va in un nome di file proposto: separatori,
/// caratteri di controllo e quelli che girano il verso del testo (un nome
/// che si legge diverso da com'è).
fn is_unsafe_char(c: char) -> bool {
    c.is_control()
        || matches!(c, '/' | '\\' | ':')
        || matches!(c, '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}

/// Il nome scelto senza l'estensione `.jpg` o `.jpeg`.
fn jpeg_stem(file_name: &str) -> &str {
    let lower = file_name.to_ascii_lowercase();
    [".jpg", ".jpeg"]
        .into_iter()
        .find(|ext| lower.len() > ext.len() && lower.ends_with(ext))
        // Le lettere dell'estensione sono ASCII: il taglio cade tra due
        // caratteri
        .map_or(file_name, |ext| &file_name[..file_name.len() - ext.len()])
}

/// Scrive `destination` passando da un temporaneo nascosto nella stessa
/// cartella, scritto da `write`: prende il suo nome solo quando è completo,
/// e sostituisce quello che c'era (la finestra Salva l'ha già chiesto).
fn write_aside(
    folder: &Path,
    destination: &Path,
    write: impl FnOnce(&Path) -> Result<(), ArchiveError>,
) -> Result<(), ArchiveError> {
    let tmp = folder.join(names::pdf_temp_name());
    let result = write(&tmp).and_then(|()| Ok(fs::rename(&tmp, destination)?));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// Un file nuovo con quei byte, portato sul disco; mai sopra uno che c'è.
/// Se non riesce, non resta.
fn write_new(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    let result = file.write_all(data).and_then(|()| file.sync_all());
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}

/// I JPEG di più pagine nella cartella: "<stem> – N.jpg", o "<stem> (2) –
/// N.jpg" e così via, finché tutti i nomi sono liberi.
fn write_numbered(folder: &Path, stem: &str, pages: &[&[u8]]) -> Result<Vec<PathBuf>, ArchiveError> {
    'names: for n in 1..=MAX_EXPORT_TRIES {
        let prefix = if n == 1 {
            stem.to_string()
        } else {
            format!("{stem} ({n})")
        };
        let paths: Vec<PathBuf> = (1..=pages.len())
            .map(|page| folder.join(format!("{prefix} – {page}.jpg")))
            .collect();
        if paths.iter().any(|p| p.symlink_metadata().is_ok()) {
            continue;
        }
        for (done, (path, page)) in paths.iter().zip(pages).enumerate() {
            if let Err(e) = write_new(path, page) {
                for written in &paths[..done] {
                    let _ = fs::remove_file(written);
                }
                // Preso nel frattempo: si prova il nome dopo
                if e.kind() == io::ErrorKind::AlreadyExists {
                    continue 'names;
                }
                return Err(e.into());
            }
        }
        return Ok(paths);
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "nessun nome libero").into())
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

/// Apre la busta: l'intestazione JSON `H` e i byte che la seguono.
fn open_envelope<H: DeserializeOwned>(body: &[u8]) -> Result<(H, &[u8]), ArchiveError> {
    split_header(body, MAX_HEADER, invalid)
}

/// Come `open_envelope`, con l'intestazione più lunga accettata e l'errore
/// di chi chiama.
pub(super) fn split_header<H: DeserializeOwned>(
    body: &[u8],
    max: usize,
    invalid: fn(&'static str) -> ArchiveError,
) -> Result<(H, &[u8]), ArchiveError> {
    let (len, rest) = body.split_first_chunk::<4>().ok_or(invalid("busta troppo corta"))?;
    let header_len = u32::from_le_bytes(*len) as usize;
    if header_len > max || header_len > rest.len() {
        return Err(invalid("intestazione troppo lunga"));
    }
    let (header, data) = rest.split_at(header_len);
    let header = serde_json::from_slice(header).map_err(|_| invalid("intestazione non valida"))?;
    Ok((header, data))
}

/// Controlla risoluzione, numero e lunghezze delle parti (ognuna al massimo
/// `max_part` byte) e le taglia dai byte che seguono l'intestazione, che
/// devono finire esattamente con l'ultima.
fn split_parts<'a>(
    dpi: u32,
    lengths: &[u64],
    mut data: &'a [u8],
    max_part: u64,
) -> Result<Vec<&'a [u8]>, ArchiveError> {
    if !(MIN_DPI..=MAX_DPI).contains(&dpi) {
        return Err(invalid("risoluzione fuori dai limiti"));
    }
    if lengths.is_empty() || lengths.len() > MAX_PAGES {
        return Err(invalid("numero di pagine fuori dai limiti"));
    }
    let mut total = 0u64;
    for &len in lengths {
        if len > max_part {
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
    let mut parts = Vec::with_capacity(lengths.len());
    for &len in lengths {
        // Entro `max_part`, e la somma è la lunghezza del resto
        let (part, rest) = data.split_at(len as usize);
        parts.push(part);
        data = rest;
    }
    Ok(parts)
}

/// Una pagina JPEG con le misure leggibili.
fn is_jpeg(page: &[u8]) -> bool {
    page.starts_with(&[0xFF, 0xD8, 0xFF]) && pdf::jpeg_info(page).is_some()
}

/// Le pagine JPEG della busta, con i limiti di `save_pages`.
fn jpeg_pages<'a>(dpi: u32, lengths: &[u64], data: &'a [u8]) -> Result<Vec<&'a [u8]>, ArchiveError> {
    let pages = split_parts(dpi, lengths, data, MAX_PAGE)?;
    if pages.iter().all(|p| is_jpeg(p)) {
        Ok(pages)
    } else {
        Err(invalid("una pagina non è un JPEG"))
    }
}

/// Legge e controlla la busta di `save_pages`, senza toccare il disco.
fn parse(body: &[u8]) -> Result<PagesRequest<'_>, ArchiveError> {
    let (header, data) = open_envelope::<SaveHeader>(body)?;
    let name = document_name(&header.name)?;
    let pages = jpeg_pages(header.dpi, &header.pages, data)?;
    Ok(PagesRequest {
        name,
        dpi: header.dpi,
        format: header.format,
        pages,
    })
}

/// Legge e controlla la busta di un'esportazione, senza toccare il disco.
/// Un PDF originale è una sola parte che comincia con `%PDF-`, fino a
/// 200 MB come un PDF unito; altrimenti tutte le parti sono pagine JPEG con
/// i limiti di `save_pages`.
fn parse_export(body: &[u8]) -> Result<ExportRequest<'_>, ArchiveError> {
    let (header, data) = open_envelope::<ExportHeader>(body)?;
    let parts = split_parts(header.dpi, &header.pages, data, MAX_TOTAL)?;
    let content = match (header.format, parts.as_slice()) {
        (SaveFormat::Pdf, [only]) if only.starts_with(b"%PDF-") => Export::Original(only),
        _ => {
            if parts.iter().any(|p| p.len() as u64 > MAX_PAGE) {
                return Err(invalid("pagina troppo grande"));
            }
            if !parts.iter().all(|p| is_jpeg(p)) {
                return Err(invalid("una pagina non è un JPEG"));
            }
            Export::Pages(parts)
        }
    };
    Ok(ExportRequest {
        name: header.name,
        format: header.format,
        dpi: header.dpi,
        content,
    })
}

/// Il tipo di un file dell'archivio, dalla sua estensione.
fn mime(file_name: &str) -> &'static str {
    match names::scan_extension(file_name) {
        Some("pdf") => "application/pdf",
        _ => "image/jpeg",
    }
}
