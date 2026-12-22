//! Archivio locale delle scansioni e delle stampe, nella cartella dati
//! dell'app (`~/Library/Application Support/com.printdesk.app/scans` sul
//! Mac).
//!
//! Dentro: i file salvati (PDF o JPEG), `index.json` con l'elenco,
//! `.previews/` con l'anteprima ridotta della prima pagina, `.spool/` con
//! le pagine delle scansioni in corso, `.temp/` con quelle delle scansioni
//! temporanee, fuori dall'elenco (vedi `temp`), e `stampe/<id>/` con le stampe
//! archiviate (vedi `prints`), con le loro impostazioni e il file da
//! ristampare, e `composizioni/<id>/` con i fogli composti (vedi
//! `compositions`).
//!
//! Dell'elenco ci si fida poco: i nomi devono essere semplici, i
//! collegamenti simbolici non si aprono né si cancellano, e i file di
//! scansione che l'elenco non nomina vengono ritrovati.

mod compositions;
#[cfg(test)]
mod compositions_tests;
mod index;
mod merge;
#[cfg(test)]
mod merge_tests;
mod names;
mod pages;
#[cfg(test)]
mod pages_tests;
mod preview;
mod prints;
#[cfg(test)]
mod prints_tests;
mod recover;
#[cfg(test)]
mod rename_tests;
mod spool;
mod temp;
#[cfg(test)]
mod trash_tests;
mod usage;
#[cfg(test)]
mod usage_tests;

use std::fs;
use std::io::{self, BufWriter, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::escl::ScanColor;
use crate::pdf::{self, PageFile};

pub(crate) use spool::Spool;
pub(crate) use usage::{ArchiveUsage, PruneResult};

const PREVIEWS: &str = ".previews";
/// Un'anteprima vera pesa qualche decina di KB
const MAX_PREVIEW: u64 = 8 * 1024 * 1024;
/// Depositi, scansioni temporanee e file temporanei fermi da più di così
/// sono avanzi di un crash, o di una scansione mai letta
pub(crate) const STALE: Duration = Duration::from_secs(3600);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SaveFormat {
    Pdf,
    Jpeg,
}

/// Che documento è: una scansione, la copia di una stampa o un foglio
/// composto.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum DocumentKind {
    /// Anche le voci salvate prima che le stampe entrassero nell'archivio
    #[default]
    Scan,
    Print,
    Composition,
}

impl DocumentKind {
    /// La cartella che tiene un documento di questo tipo in una sua
    /// sottocartella; i file delle scansioni stanno sciolti.
    fn folder(self) -> Option<&'static str> {
        match self {
            DocumentKind::Scan => None,
            DocumentKind::Print => Some(names::PRINTS),
            DocumentKind::Composition => Some(names::COMPOSITIONS),
        }
    }
}

/// Un documento salvato. Con il JPEG ogni pagina di una scansione è un file
/// a sé.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ArchiveEntry {
    id: String,
    /// Nome da mostrare, per esempio "Scansione 15-12-2026 10.12"
    name: String,
    /// Percorsi dei file, relativi alla cartella dell'archivio: nomi
    /// semplici per una scansione, `stampe/<id>/<nome>.<pdf|jpg>` per una
    /// stampa, `composizioni/<id>/composizione.json` per una composizione
    files: Vec<String>,
    format: SaveFormat,
    pages: u32,
    resolution: u32,
    color: ScanColor,
    /// Millisecondi dal 1970
    created_at: u64,
    bytes: u64,
    #[serde(default)]
    kind: DocumentKind,
    /// Le copie della stampa; 1 per le scansioni
    #[serde(default = "one")]
    copies: u32,
}

fn one() -> u32 {
    1
}

/// Come è stata fatta la scansione.
#[derive(Debug, Clone)]
pub(crate) struct ScanMeta {
    pub(crate) name: String,
    pub(crate) format: SaveFormat,
    pub(crate) resolution: u32,
    pub(crate) color: ScanColor,
    /// Larghezza e altezza della pagina chiesta allo scanner, in pixel:
    /// limitano la decodifica per l'anteprima
    pub(crate) page_pixels: (u32, u32),
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum ArchiveError {
    #[error("archivio: {0}")]
    Io(#[from] io::Error),
    #[error(transparent)]
    Pdf(#[from] pdf::PdfError),
    /// Il file è salvato, l'elenco no: alla lettura successiva lo ritrova
    /// `recover`. Ha un tipo suo perché l'interfaccia non lo dica "non
    /// salvata"; i nomi dei file e l'errore restano per i log (Debug).
    #[error("scansione salvata ma non ancora nell'elenco")]
    NotIndexed(String, io::Error),
    #[error("scansione non trovata nell'archivio")]
    NotFound,
    /// Rinomina: un altro documento, o un file della cartella, ha già quel
    /// nome (anche solo con maiuscole diverse)
    #[error("Esiste già un documento con questo nome")]
    NameTaken,
    /// Rinomina: il nome non può diventare un nome di file dell'archivio
    #[error("Nome non valido")]
    InvalidName,
    /// Stampa da archiviare: busta, intestazione, file o miniatura non
    /// validi. L'archivio resta com'era
    #[error("stampa non archiviabile: {0}")]
    InvalidPrint(&'static str),
    /// Composizione da salvare o da riaprire: busta, dati, file o miniatura
    /// non validi. L'archivio resta com'era
    #[error("composizione non valida: {0}")]
    InvalidComposition(&'static str),
    /// Composizione da risalvare: un file nominato come già salvato non c'è
    /// più. Va rimandata con tutti i file; l'archivio resta com'era
    #[error("un file della composizione va salvato di nuovo")]
    MissingSource,
    /// Chiesti i file di un documento che è un foglio composto
    #[error("un foglio composto si apre solo in PrintDesk")]
    IsComposition,
    /// Pagine da salvare (`save_pages`): busta, intestazione, pagine o
    /// risoluzione non validi. L'archivio resta com'era
    #[error("pagine non salvabili: {0}")]
    InvalidPages(&'static str),
    /// Impostazioni o file di stampa chiesti per una scansione
    #[error("il documento non è una stampa")]
    NotPrint,
    /// Unisci: i documenti scelti non si possono unire (troppo pochi,
    /// ripetuti, troppo grandi, un PDF illeggibile o cifrato). Il messaggio
    /// è per l'utente; l'archivio resta com'era
    #[error("{0}")]
    NotMergeable(&'static str),
    /// Pulizia delle stampe: giorni fuori da 1…36500. L'archivio resta
    /// com'era
    #[error("Numero di giorni non valido")]
    InvalidDays,
}

impl ArchiveError {
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            ArchiveError::NotFound => "not-found",
            ArchiveError::NotIndexed(..) => "not-indexed",
            ArchiveError::NameTaken => "name-taken",
            ArchiveError::InvalidName => "invalid-name",
            ArchiveError::InvalidPrint(_) => "invalid-print",
            ArchiveError::InvalidComposition(_) => "invalid-composition",
            ArchiveError::MissingSource => "missing-source",
            ArchiveError::IsComposition => "is-composition",
            ArchiveError::InvalidPages(_) => "invalid-pages",
            ArchiveError::NotPrint => "not-print",
            ArchiveError::NotMergeable(_) => "not-mergeable",
            ArchiveError::InvalidDays => "invalid-days",
            _ => "archive",
        }
    }
}

pub(crate) struct Archive {
    dir: PathBuf,
    /// Una modifica dell'elenco alla volta
    lock: Mutex<()>,
}

static SEQ: AtomicU32 = AtomicU32::new(0);

impl Archive {
    /// Apre l'archivio e toglie gli avanzi di un'esecuzione interrotta.
    pub(crate) fn open(dir: PathBuf) -> Self {
        let archive = Archive {
            dir,
            lock: Mutex::new(()),
        };
        archive.remove_leftovers(STALE);
        archive
    }

    /// Avanzi: depositi, scansioni temporanee mai lette, elenchi, PDF e
    /// cartelle di stampe e composizioni temporanei mai finiti. Solo dentro una cartella vera: dietro un collegamento si
    /// cancellerebbe altrove.
    fn remove_leftovers(&self, max_age: Duration) {
        if !is_dir(&self.dir) {
            return;
        }
        spool::remove_stale(&self.dir.join(spool::SPOOL), max_age);
        temp::remove_stale(&self.dir.join(temp::TEMP), max_age);
        for root in [names::PRINTS, names::COMPOSITIONS] {
            prints::remove_stale(&self.dir.join(root), max_age);
        }
        let Ok(list) = fs::read_dir(&self.dir) else {
            return;
        };
        for item in list.flatten() {
            let old = item
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|m| m.elapsed().ok())
                .is_none_or(|age| age >= max_age);
            let temp = item
                .file_name()
                .to_str()
                .is_some_and(|n| index::is_temp_name(n) || names::is_pdf_temp_name(n));
            if old && temp && item.file_type().is_ok_and(|t| t.is_file()) {
                let _ = fs::remove_file(item.path());
            }
        }
    }

    /// Un deposito nuovo per le pagine di una scansione.
    pub(crate) fn spool(&self) -> io::Result<Spool> {
        ensure_dir(&self.dir)?;
        Spool::create(&self.dir.join(spool::SPOOL))
    }

    /// Le scansioni, dalla più recente. Stampe e composizioni restano
    /// nell'elenco.
    pub(crate) fn list(&self) -> Result<Vec<ArchiveEntry>, ArchiveError> {
        let mut entries = self.list_documents()?;
        entries.retain(|e| e.kind == DocumentKind::Scan);
        Ok(entries)
    }

    /// Tutti i documenti, dal più recente.
    pub(crate) fn list_documents(&self) -> Result<Vec<ArchiveEntry>, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut entries = self.entries()?;
        entries.sort_by_key(|e| std::cmp::Reverse(e.created_at));
        Ok(entries)
    }

    /// L'elenco com'è sul disco: senza le scansioni i cui file sono spariti
    /// (cancellati dal Finder), con quelle ritrovate nella cartella. Se
    /// cambia lo riscrive; se non ci riesce lo mostra lo stesso, e ci
    /// riproverà la volta dopo.
    /// Passa di qui tutto quello che legge o tocca la cartella: se è un
    /// collegamento che porta altrove, si rifiuta.
    fn entries(&self) -> Result<Vec<ArchiveEntry>, ArchiveError> {
        ensure_dir(&self.dir)?;
        let loaded = index::load(&self.dir)?;
        let (mut present, missing): (Vec<_>, Vec<_>) = loaded
            .entries
            .into_iter()
            .partition(|e| e.files.iter().any(|f| is_present(&self.dir, f)));
        for e in &missing {
            self.remove_preview(&e.id);
        }
        let adopted = recover::adopt_orphans(&self.dir, &mut present)?;
        if loaded.dirty || adopted || !missing.is_empty() {
            let _ = index::write(&self.dir, &present);
        }
        Ok(present)
    }

    /// Salva le pagine del deposito e aggiunge la scansione all'elenco. Il
    /// deposito sparisce comunque vada.
    pub(crate) fn save(&self, spool: Spool, meta: &ScanMeta, now_ms: u64) -> Result<ArchiveEntry, ArchiveError> {
        let pages = spool.pages();
        let first = pages.first().ok_or(pdf::PdfError::Empty)?;
        // L'anteprima si calcola prima di prendere l'elenco: ridurre una
        // pagina grande richiede tempo, e intanto l'archivio resta libero.
        // Senza anteprima l'archivio funziona lo stesso
        let preview = preview::make(first, meta.page_pixels).ok();
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        ensure_dir(&self.dir)?;
        let base = names::safe_name(&meta.name);
        let id = format!("{now_ms}-{}", SEQ.fetch_add(1, Ordering::Relaxed));
        // L'elenco si legge prima di scrivere qualsiasi file: se non si
        // legge, non c'è niente da rimettere a posto
        let mut entries = self.entries()?;

        let mut files = Vec::new();
        let bytes = match self.write_scan(pages, meta, &base, &mut files) {
            Ok(bytes) => bytes,
            Err(e) => {
                // Niente file a metà: la scansione non è stata salvata
                for f in &files {
                    let _ = fs::remove_file(self.dir.join(f));
                }
                return Err(e);
            }
        };
        index::sync_dir(&self.dir);
        if let Some(data) = &preview {
            let _ = self.write_preview(&id, data);
        }

        let entry = ArchiveEntry {
            id,
            name: base,
            files,
            format: meta.format,
            pages: u32::try_from(pages.len()).unwrap_or(u32::MAX),
            resolution: meta.resolution,
            color: meta.color,
            created_at: now_ms,
            bytes,
            kind: DocumentKind::Scan,
            copies: 1,
        };
        entries.push(entry.clone());
        // I file sono al sicuro: se l'elenco non si scrive, non si cancellano.
        // Al prossimo giro li ritrova `recover`, con un altro id: questa
        // anteprima non servirebbe più a nessuno.
        index::write(&self.dir, &entries).map_err(|e| {
            self.remove_preview(&entry.id);
            ArchiveError::NotIndexed(entry.files.join(", "), e)
        })?;
        Ok(entry)
    }

    /// Scrive i file della scansione, aggiungendo i nomi a `files` man mano.
    /// Restituisce i byte scritti.
    fn write_scan(
        &self,
        pages: &[PageFile],
        meta: &ScanMeta,
        base: &str,
        files: &mut Vec<String>,
    ) -> Result<u64, ArchiveError> {
        match meta.format {
            SaveFormat::Pdf => {
                // Il PDF si scrive sotto un nome temporaneo e prende il suo
                // nome solo quando è completo e sul disco: un crash a metà
                // lascia un temporaneo, mai un PDF tagliato
                let tmp = self.dir.join(names::pdf_temp_name());
                let placed = write_pdf_file(&tmp, pages, meta.resolution)
                    .and_then(|bytes| Ok((self.place_free(&tmp, base, "pdf")?, bytes)));
                let _ = fs::remove_file(&tmp);
                let (name, bytes) = placed?;
                files.push(name);
                Ok(bytes)
            }
            SaveFormat::Jpeg => {
                let mut bytes = 0;
                for (n, page) in pages.iter().enumerate() {
                    let stem = if pages.len() == 1 {
                        base.to_string()
                    } else {
                        format!("{base} – {}", n + 1)
                    };
                    files.push(self.place_free(&page.path, &stem, "jpg")?);
                    bytes += page.len;
                }
                Ok(bytes)
            }
        }
    }

    /// Porta un file finito (pagina del deposito, PDF temporaneo)
    /// nell'archivio con "Scansione.pdf", o "Scansione (2).pdf" se c'è già,
    /// e così via. Un collegamento fisico non sovrascrive mai e non copia
    /// niente; dove il disco non lo permette, si copia senza sovrascrivere.
    fn place_free(&self, from: &Path, stem: &str, ext: &str) -> io::Result<String> {
        self.place_free_with(from, stem, ext, |path| fs::File::open(path)?.sync_all())
    }

    fn place_free_with(
        &self,
        from: &Path,
        stem: &str,
        ext: &str,
        sync: impl FnOnce(&Path) -> io::Result<()>,
    ) -> io::Result<String> {
        let (name, ()) = self.first_free(stem, ext, |path| link_new(from, path))?;
        let path = self.dir.join(&name);
        if let Err(e) = sync(&path) {
            // Un file che non è sicuro sul disco non resta: al riavvio
            // `recover` lo adotterebbe, e l'utente ha letto "non salvata"
            let _ = fs::remove_file(&path);
            return Err(e);
        }
        Ok(name)
    }

    fn first_free<T>(
        &self,
        stem: &str,
        ext: &str,
        mut make: impl FnMut(&Path) -> io::Result<T>,
    ) -> io::Result<(String, T)> {
        for n in 1u32.. {
            let name = if n == 1 {
                format!("{stem}.{ext}")
            } else {
                format!("{stem} ({n}).{ext}")
            };
            match make(&self.dir.join(&name)) {
                Ok(made) => return Ok((name, made)),
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
        Err(io::Error::new(io::ErrorKind::AlreadyExists, "nessun nome libero"))
    }

    fn get(&self, id: &str) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        self.entries()?
            .into_iter()
            .find(|e| e.id == id)
            .ok_or(ArchiveError::NotFound)
    }

    /// I percorsi completi dei file del documento: solo file veri, niente
    /// collegamenti simbolici.
    /// Un foglio composto non ha file da aprire altrove o da condividere.
    pub(crate) fn paths(&self, id: &str) -> Result<Vec<PathBuf>, ArchiveError> {
        let entry = self.get(id)?;
        if entry.kind == DocumentKind::Composition {
            return Err(ArchiveError::IsComposition);
        }
        self.present_paths(&entry)
    }

    /// Quello che si mostra nel Finder: il primo file del documento, o la
    /// cartella di una composizione.
    pub(crate) fn reveal_path(&self, id: &str) -> Result<PathBuf, ArchiveError> {
        let entry = self.get(id)?;
        if entry.kind == DocumentKind::Composition {
            return self.folder_of(&entry).ok_or(ArchiveError::NotFound);
        }
        Ok(self.present_paths(&entry)?.swap_remove(0))
    }

    /// I percorsi dei file della voce che ci sono ancora, nell'ordine
    /// dell'elenco. Nessuno: `NotFound`.
    fn present_paths(&self, entry: &ArchiveEntry) -> Result<Vec<PathBuf>, ArchiveError> {
        let paths: Vec<PathBuf> = entry
            .files
            .iter()
            .filter(|f| is_present(&self.dir, f))
            .map(|f| self.dir.join(f))
            .collect();
        if paths.is_empty() {
            Err(ArchiveError::NotFound)
        } else {
            Ok(paths)
        }
    }

    /// L'anteprima ridotta della prima pagina. Per le scansioni in JPEG
    /// senza anteprima (ritrovate, o salvate quando non è riuscita) vale la
    /// prima pagina, se non è troppo grande. Per stampe e composizioni, la
    /// miniatura salvata con loro.
    pub(crate) fn preview(&self, id: &str) -> Result<Vec<u8>, ArchiveError> {
        let entry = self.get(id)?;
        self.preview_of(&entry)
    }

    fn preview_of(&self, entry: &ArchiveEntry) -> Result<Vec<u8>, ArchiveError> {
        if entry.kind != DocumentKind::Scan {
            let folder = self.folder_of(entry).ok_or(ArchiveError::NotFound)?;
            return read_limited(&folder.join(names::THUMBNAIL), MAX_PREVIEW);
        }
        let path = self.preview_path(&entry.id);
        // `.previews` deve essere una cartella vera, come quella dell'archivio
        let path = match (entry.format, entry.files.first()) {
            _ if is_dir(&self.dir.join(PREVIEWS)) && is_regular(&path) => path,
            (SaveFormat::Jpeg, Some(first)) => self.dir.join(first),
            _ => return Err(ArchiveError::NotFound),
        };
        read_limited(&path, MAX_PREVIEW)
    }

    /// Toglie il documento dall'elenco e ne cancella i file: quelli della
    /// scansione, o tutta la cartella della stampa o della composizione. I collegamenti
    /// simbolici non sono file dell'archivio: restano dove sono, e da
    /// quelli dentro la cartella di una stampa si cancella solo il
    /// collegamento.
    pub(crate) fn delete(&self, id: &str) -> Result<(), ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut entries = self.entries()?;
        let pos = entries.iter().position(|e| e.id == id).ok_or(ArchiveError::NotFound)?;
        let entry = entries.remove(pos);
        self.remove_files(&entry)?;
        Ok(index::write(&self.dir, &entries)?)
    }

    /// Sposta il documento nel Cestino del Mac (i file della scansione, o la
    /// cartella della stampa o della composizione) e lo toglie dall'elenco. Dal Cestino lo si
    /// rimette con «Ripristina» del Finder.
    pub(crate) fn trash(&self, id: &str) -> Result<(), ArchiveError> {
        self.trash_with(id, &mut MacTrash)
    }

    /// Come `trash`, con un Cestino dato. Se lo spostamento non riesce la
    /// voce resta nell'elenco e l'errore torna a chi chiama.
    fn trash_with(&self, id: &str, ops: &mut impl TrashOps) -> Result<(), ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut entries = self.entries()?;
        let pos = entries.iter().position(|e| e.id == id).ok_or(ArchiveError::NotFound)?;
        let paths = match entries[pos].kind {
            DocumentKind::Scan => self.present_paths(&entries[pos])?,
            _ => vec![self.folder_of(&entries[pos]).ok_or(ArchiveError::NotFound)?],
        };
        ops.trash(&paths)?;
        let entry = entries.remove(pos);
        self.remove_preview(&entry.id);
        Ok(index::write(&self.dir, &entries)?)
    }

    /// I file del documento, sotto il lucchetto: quelli della scansione, o
    /// tutta la cartella della stampa o della composizione, e l'anteprima. Un file già sparito
    /// non è un errore; l'elenco lo riscrive chi chiama.
    fn remove_files(&self, entry: &ArchiveEntry) -> Result<(), ArchiveError> {
        let removals: Vec<io::Result<()>> = match entry.kind {
            DocumentKind::Scan => entry
                .files
                .iter()
                .filter(|f| is_present(&self.dir, f))
                .map(|f| fs::remove_file(self.dir.join(f)))
                .collect(),
            _ => self.folder_of(entry).map(fs::remove_dir_all).into_iter().collect(),
        };
        for removed in removals {
            match removed {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e.into()),
                _ => {}
            }
        }
        self.remove_preview(&entry.id);
        Ok(())
    }

    /// Dà un nome nuovo al documento: ai suoi file (con il numero della
    /// pagina, per i JPEG di più pagine) e alla voce dell'elenco.
    /// L'anteprima va con l'id e non cambia.
    pub(crate) fn rename(&self, id: &str, name: &str) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let entry = self
            .entries()?
            .into_iter()
            .find(|e| e.id == id)
            .ok_or(ArchiveError::NotFound)?;
        rename_with(&self.dir, &entry, name, &mut DiskOps)
    }

    /// La cartella di una stampa o di una composizione, se è una cartella
    /// vera dentro una `stampe/` (o `composizioni/`) vera.
    fn folder_of(&self, entry: &ArchiveEntry) -> Option<PathBuf> {
        let root = self.dir.join(entry.kind.folder()?);
        let folder = root.join(&entry.id);
        (names::is_plain_name(&entry.id) && is_dir(&root) && is_dir(&folder)).then_some(folder)
    }

    fn preview_path(&self, id: &str) -> PathBuf {
        self.dir.join(PREVIEWS).join(format!("{id}.jpg"))
    }

    fn write_preview(&self, id: &str, data: &[u8]) -> io::Result<()> {
        ensure_dir(&self.dir.join(PREVIEWS))?;
        let path = self.preview_path(id);
        if path.symlink_metadata().is_ok() {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        fs::write(path, data)
    }

    fn remove_preview(&self, id: &str) {
        let path = self.preview_path(id);
        if is_dir(&self.dir.join(PREVIEWS)) && is_regular(&path) {
            let _ = fs::remove_file(path);
        }
    }
}

/// Lo spostamento nel Cestino. Le prove lo sostituiscono con un cestino
/// finto, per non toccare quello vero.
trait TrashOps {
    fn trash(&mut self, paths: &[PathBuf]) -> io::Result<()>;
}

/// Il Cestino vero, con il crate `trash`.
struct MacTrash;

impl TrashOps for MacTrash {
    fn trash(&mut self, paths: &[PathBuf]) -> io::Result<()> {
        trash::delete_all(paths).map_err(io::Error::other)
    }
}

/// Le due operazioni sul disco di una rinomina. Le prove le sostituiscono
/// per far fallire quella scelta.
trait RenameOps {
    fn rename(&mut self, from: &Path, to: &Path) -> io::Result<()>;
    fn write_index(&mut self, dir: &Path, entries: &[ArchiveEntry]) -> io::Result<()>;
}

/// Quelle vere.
struct DiskOps;

impl RenameOps for DiskOps {
    fn rename(&mut self, from: &Path, to: &Path) -> io::Result<()> {
        fs::rename(from, to)
    }

    fn write_index(&mut self, dir: &Path, entries: &[ArchiveEntry]) -> io::Result<()> {
        index::write(dir, entries)
    }
}

/// La rinomina di `entry` nella cartella `dir`, con l'elenco già preso.
/// Tutto o niente: se un file non si rinomina, o l'elenco non si scrive, i
/// file già rinominati tornano al loro nome e l'elenco resta com'era. Un
/// nome già usato è un errore, mai un suffisso aggiunto da qui.
fn rename_with(
    dir: &Path,
    entry: &ArchiveEntry,
    name: &str,
    ops: &mut impl RenameOps,
) -> Result<ArchiveEntry, ArchiveError> {
    let name = name.trim();
    if !names::is_document_name(name) {
        return Err(ArchiveError::InvalidName);
    }
    let files = renamed_files(entry, name).ok_or(ArchiveError::InvalidName)?;
    if name == entry.name && files == entry.files {
        return Ok(entry.clone());
    }
    // L'elenco si legge prima di toccare i file: se non si legge, non c'è
    // niente da rimettere a posto
    let mut entries = index::load(dir)?.entries;
    let pos = entries
        .iter()
        .position(|e| e.id == entry.id)
        .ok_or(ArchiveError::NotFound)?;
    if name_taken(dir, &entries, Some(entry), name, &files)? {
        return Err(ArchiveError::NameTaken);
    }
    let renamed = ArchiveEntry {
        name: name.to_string(),
        files,
        ..entry.clone()
    };
    entries[pos] = renamed.clone();

    let moves: Vec<(PathBuf, PathBuf)> = entry
        .files
        .iter()
        .zip(&renamed.files)
        .filter(|(from, to)| from != to)
        .map(|(from, to)| (dir.join(from), dir.join(to)))
        .collect();
    for (done, (from, to)) in moves.iter().enumerate() {
        if let Err(e) = move_file(from, to, ops) {
            undo_moves(&moves[..done], ops);
            return Err(e);
        }
    }
    index::sync_dir(dir);
    if let Err(e) = ops.write_index(dir, &entries) {
        undo_moves(&moves, ops);
        index::sync_dir(dir);
        return Err(e.into());
    }
    Ok(renamed)
}

/// I nomi nuovi dei file, nello stesso ordine: "Nome.pdf", "Nome.jpg", o
/// "Nome – 1.jpg", "Nome – 2.jpg"… per un JPEG di più pagine. La copia di
/// una stampa resta nella sua cartella. `None` se uno non sarebbe un file
/// accettato in lettura.
fn renamed_files(entry: &ArchiveEntry, name: &str) -> Option<Vec<String>> {
    // Una composizione porta il suo nome solo nell'elenco
    if entry.kind == DocumentKind::Composition {
        return Some(entry.files.clone());
    }
    let fallback = match entry.format {
        SaveFormat::Pdf => "pdf",
        SaveFormat::Jpeg => "jpg",
    };
    if entry.kind == DocumentKind::Print {
        let [old] = entry.files.as_slice() else {
            return None;
        };
        let ext = names::scan_extension(old).unwrap_or(fallback);
        let file = names::print_path(&entry.id, &format!("{name}.{ext}"));
        return names::is_print_path(&entry.id, &file).then(|| vec![file]);
    }
    let several = entry.files.len() > 1;
    entry
        .files
        .iter()
        .enumerate()
        .map(|(n, old)| {
            let ext = names::scan_extension(old).unwrap_or(fallback);
            let file = if several {
                format!("{name} – {}.{ext}", n + 1)
            } else {
                format!("{name}.{ext}")
            };
            names::is_scan_file_name(&file).then_some(file)
        })
        .collect()
}

/// Il nome è già di un altro documento dell'elenco, o di un file della
/// cartella che non è del documento `own` (quello che si rinomina; nessuno
/// per un documento nuovo): uno dei file nuovi, o lo stesso nome con
/// un'altra estensione o un altro numero di pagina. Senza distinguere
/// maiuscole e minuscole, come il disco del Mac.
fn name_taken(
    dir: &Path,
    entries: &[ArchiveEntry],
    own: Option<&ArchiveEntry>,
    name: &str,
    files: &[String],
) -> io::Result<bool> {
    let wanted = name.to_lowercase();
    if entries
        .iter()
        .any(|e| own.is_none_or(|o| e.id != o.id) && e.name.to_lowercase() == wanted)
    {
        return Ok(true);
    }
    let targets: Vec<String> = files.iter().map(|f| f.to_lowercase()).collect();
    for item in fs::read_dir(dir)?.flatten() {
        let Ok(found) = item.file_name().into_string() else {
            continue;
        };
        if own.is_some_and(|o| o.files.contains(&found)) {
            continue;
        }
        let found = found.to_lowercase();
        if targets.contains(&found) || uses_name(&found, &wanted) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Un file di scansione che porta già quel nome: "nome.pdf", "nome.jpg"
/// o "nome – 2.jpg". Tutto in minuscolo.
fn uses_name(file: &str, name: &str) -> bool {
    let Some(ext) = names::scan_extension(file) else {
        return false;
    };
    let stem = &file[..file.len() - ext.len() - 1];
    stem == name
        || stem
            .strip_prefix(name)
            .and_then(|rest| rest.strip_prefix(" – "))
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// Rinomina un file dell'archivio senza mai sovrascrivere: la destinazione
/// non deve esistere, a meno che sia lo stesso file (sul disco del Mac
/// "Nome.pdf" e "NOME.pdf" sono lo stesso: cambiano solo le maiuscole).
fn move_file(from: &Path, to: &Path, ops: &mut impl RenameOps) -> Result<(), ArchiveError> {
    if !is_regular(from) {
        return Err(ArchiveError::NotFound);
    }
    if to.symlink_metadata().is_ok() && !same_file(from, to) {
        return Err(ArchiveError::NameTaken);
    }
    Ok(ops.rename(from, to)?)
}

/// Due nomi per lo stesso file, senza seguire i collegamenti.
fn same_file(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (a.symlink_metadata(), b.symlink_metadata()) {
            (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (a, b);
        false
    }
}

/// Due metadati dello stesso file (sugli altri sistemi: due file veri).
fn same_inode(a: &fs::Metadata, b: &fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        a.dev() == b.dev() && a.ino() == b.ino()
    }
    #[cfg(not(unix))]
    {
        a.is_file() && b.is_file()
    }
}

/// Rimette il nome di prima ai file già rinominati, dall'ultimo.
fn undo_moves(moves: &[(PathBuf, PathBuf)], ops: &mut impl RenameOps) {
    for (from, to) in moves.iter().rev() {
        let _ = ops.rename(to, from);
    }
}

/// Crea la cartella se manca; se c'è deve essere una cartella vera, non un
/// collegamento che porta altrove.
fn ensure_dir(dir: &Path) -> io::Result<()> {
    match dir.symlink_metadata() {
        Ok(meta) if meta.is_dir() => Ok(()),
        Ok(_) => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("{} non è una cartella", dir.display()),
        )),
        Err(e) if e.kind() == io::ErrorKind::NotFound => fs::create_dir_all(dir),
        Err(e) => Err(e),
    }
}

/// Un file dell'archivio dal suo percorso nell'elenco (già controllato da
/// `index::load`): un file vero, dentro cartelle vere. Un collegamento
/// lungo la strada porterebbe fuori dall'archivio.
fn is_present(dir: &Path, rel: &str) -> bool {
    let mut path = dir.to_path_buf();
    let mut parts = rel.split('/').peekable();
    while let Some(part) = parts.next() {
        path.push(part);
        let ok = if parts.peek().is_some() {
            is_dir(&path)
        } else {
            is_regular(&path)
        };
        if !ok {
            return false;
        }
    }
    true
}

/// Un file vero: non una cartella, non un collegamento simbolico.
fn is_regular(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_file())
}

/// Una cartella vera, non un collegamento simbolico.
fn is_dir(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_dir())
}

/// Scrive il PDF in un file nuovo e lo porta sul disco. Restituisce i byte.
fn write_pdf_file(path: &Path, pages: &[PageFile], dpi: u32) -> Result<u64, ArchiveError> {
    let file = fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    let mut out = BufWriter::new(file);
    let bytes = pdf::write_pdf(&mut out, pages, dpi)?;
    out.into_inner().map_err(io::IntoInnerError::into_error)?.sync_all()?;
    Ok(bytes)
}

/// Legge un file vero di al massimo `max` byte.
fn read_limited(path: &Path, max: u64) -> Result<Vec<u8>, ArchiveError> {
    let meta = path.symlink_metadata().map_err(|e| match e.kind() {
        io::ErrorKind::NotFound => ArchiveError::NotFound,
        _ => e.into(),
    })?;
    if !meta.is_file() || meta.len() > max {
        return Err(ArchiveError::NotFound);
    }
    let file = fs::File::open(path)?;
    // Tra il controllo e l'apertura il file può essere stato sostituito da
    // un collegamento: quello aperto deve essere lo stesso file vero
    if !same_inode(&meta, &file.metadata()?) {
        return Err(ArchiveError::NotFound);
    }
    let mut data = Vec::new();
    file.take(max + 1).read_to_end(&mut data)?;
    if data.len() as u64 > max {
        return Err(ArchiveError::NotFound);
    }
    Ok(data)
}

/// Dà a un file finito un secondo nome, senza sovrascrivere: un
/// collegamento fisico, che non copia niente, o dove il disco non lo
/// permette una copia.
fn link_new(from: &Path, to: &Path) -> io::Result<()> {
    match fs::hard_link(from, to) {
        Err(e) if e.kind() != io::ErrorKind::AlreadyExists => copy_new(from, to),
        other => other,
    }
}

/// Copia senza sovrascrivere.
fn copy_new(from: &Path, to: &Path) -> io::Result<()> {
    let mut out = fs::OpenOptions::new().write(true).create_new(true).open(to)?;
    let result = io::copy(&mut fs::File::open(from)?, &mut out);
    if result.is_err() {
        let _ = fs::remove_file(to);
    }
    result.map(|_| ())
}

#[cfg(test)]
pub(crate) mod testing {
    use std::path::PathBuf;

    pub(super) const PAGE: &[u8] = include_bytes!("../tests/fixtures/escl/officejet3830-platen-75dpi.jpg");

    /// Una cartella nuova per la prova, vuota.
    pub(crate) fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("printdesk-archive-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }
}

#[cfg(test)]
mod tests {
    use super::testing::{PAGE, temp_dir};
    use super::*;

    fn meta(name: &str, format: SaveFormat) -> ScanMeta {
        // Un A4 a 75 dpi, come la pagina di prova
        ScanMeta {
            name: name.into(),
            format,
            resolution: 75,
            color: ScanColor::Color,
            page_pixels: (620, 877),
        }
    }

    fn spool_of(archive: &Archive, pages: usize) -> Spool {
        let mut spool = archive.spool().unwrap();
        for _ in 0..pages {
            spool.add(PAGE).unwrap();
        }
        spool
    }

    fn save(archive: &Archive, pages: usize, name: &str, format: SaveFormat, now: u64) -> ArchiveEntry {
        archive
            .save(spool_of(archive, pages), &meta(name, format), now)
            .unwrap()
    }

    fn spool_is_empty(dir: &Path) -> bool {
        fs::read_dir(dir.join(spool::SPOOL)).map_or(true, |mut d| d.next().is_none())
    }

    #[test]
    fn unknown_or_tampered_ids_are_not_found() {
        let dir = temp_dir("tampered");
        fs::create_dir_all(&dir).unwrap();
        let outside = dir.with_extension("secret.pdf");
        fs::write(&outside, b"x").unwrap();
        let escape = format!("../{}", outside.file_name().unwrap().to_string_lossy());
        let entry = serde_json::json!([{
            "id": "evil", "name": "x", "files": [escape], "format": "pdf", "pages": 1,
            "resolution": 300, "color": "color", "createdAt": 1, "bytes": 1
        }]);
        fs::write(dir.join(index::INDEX), entry.to_string()).unwrap();
        let archive = Archive::open(dir.clone());
        for id in ["evil", "", "../x", "nope"] {
            assert!(matches!(archive.delete(id), Err(ArchiveError::NotFound)), "{id}");
            assert!(matches!(archive.paths(id), Err(ArchiveError::NotFound)), "{id}");
        }
        assert!(outside.exists());
        let _ = fs::remove_file(&outside);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_list_preview_delete() {
        let dir = temp_dir("cycle");
        let archive = Archive::open(dir.clone());
        assert!(archive.list().unwrap().is_empty());

        let pdf = save(&archive, 2, "Ricevuta", SaveFormat::Pdf, 1000);
        assert_eq!(pdf.files, vec!["Ricevuta.pdf"]);
        assert_eq!(pdf.pages, 2);
        let data = fs::read(dir.join("Ricevuta.pdf")).unwrap();
        assert!(data.starts_with(b"%PDF-"));
        assert_eq!(pdf.bytes, data.len() as u64);
        assert!(pdf::jpeg_info(&archive.preview(&pdf.id).unwrap()).is_some());
        assert!(spool_is_empty(&dir), "il deposito sparisce dopo il salvataggio");

        let jpg = save(&archive, 2, "Ricevuta", SaveFormat::Jpeg, 2000);
        assert_eq!(jpg.files, vec!["Ricevuta – 1.jpg", "Ricevuta – 2.jpg"]);
        assert_eq!(jpg.bytes, 2 * PAGE.len() as u64);
        assert_eq!(fs::read(dir.join("Ricevuta – 2.jpg")).unwrap(), PAGE);
        assert!(spool_is_empty(&dir));

        // Stesso nome: non sovrascrive
        let again = save(&archive, 1, "Ricevuta", SaveFormat::Pdf, 3000);
        assert_eq!(again.files, vec!["Ricevuta (2).pdf"]);

        let list = archive.list().unwrap();
        assert_eq!(
            list.iter().map(|e| e.created_at).collect::<Vec<_>>(),
            vec![3000, 2000, 1000]
        );
        assert_eq!(archive.paths(&jpg.id).unwrap().len(), 2);

        archive.delete(&pdf.id).unwrap();
        assert!(!dir.join("Ricevuta.pdf").exists());
        assert!(!archive.preview_path(&pdf.id).exists());
        assert!(matches!(archive.delete(&pdf.id), Err(ArchiveError::NotFound)));
        assert_eq!(archive.list().unwrap().len(), 2);

        // Un file cancellato dal Finder sparisce dall'elenco
        fs::remove_file(dir.join("Ricevuta (2).pdf")).unwrap();
        let list = archive.list().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, jpg.id);
        // …anche dopo un nuovo avvio
        assert_eq!(Archive::open(dir.clone()).list().unwrap().len(), 1);

        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn single_jpeg_page_has_plain_name_and_small_preview() {
        let dir = temp_dir("single");
        let archive = Archive::open(dir.clone());
        let e = save(&archive, 1, "Carta identità", SaveFormat::Jpeg, 1);
        assert_eq!(e.files, vec!["Carta identità.jpg"]);
        let info = pdf::jpeg_info(&archive.preview(&e.id).unwrap()).unwrap();
        assert!(info.width.max(info.height) <= preview::PREVIEW_SIDE);
        // Senza anteprima vale la prima pagina
        fs::remove_file(archive.preview_path(&e.id)).unwrap();
        assert_eq!(archive.preview(&e.id).unwrap(), PAGE);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn empty_spool_is_refused_and_removed() {
        let dir = temp_dir("empty");
        let archive = Archive::open(dir.clone());
        let result = archive.save(archive.spool().unwrap(), &meta("Vuota", SaveFormat::Pdf), 1);
        assert!(matches!(result, Err(ArchiveError::Pdf(pdf::PdfError::Empty))));
        assert!(spool_is_empty(&dir));
        let _ = fs::remove_dir_all(dir);
    }

    /// Un errore mentre si scrive il PDF: nessun file a metà, deposito tolto.
    #[test]
    fn failed_write_leaves_no_files() {
        let dir = temp_dir("orphans");
        let archive = Archive::open(dir.clone());
        let spool = spool_of(&archive, 2);
        // La seconda pagina sparisce prima del salvataggio
        fs::remove_file(&spool.pages()[1].path).unwrap();
        assert!(archive.save(spool, &meta("Ricevuta", SaveFormat::Pdf), 1000).is_err());
        assert!(!dir.join("Ricevuta.pdf").exists());
        assert!(spool_is_empty(&dir));
        assert!(archive.list().unwrap().is_empty());
        let _ = fs::remove_dir_all(&dir);
    }

    /// I file sono scritti ma l'elenco no: i file restano e tornano in elenco
    /// appena si può.
    /// `index.json` immutabile (`chflags uchg`, solo sul Mac): si legge, ma
    /// `rename` non lo può sostituire, mentre i file della scansione si
    /// creano normalmente.
    #[cfg(target_os = "macos")]
    #[test]
    fn index_write_failure_keeps_the_files() {
        fn chflags(flag: &str, path: &Path) -> bool {
            std::process::Command::new("chflags")
                .arg(flag)
                .arg(path)
                .status()
                .is_ok_and(|s| s.success())
        }
        /// Toglie il blocco anche se la prova fallisce a metà
        struct Unlock(PathBuf);
        impl Drop for Unlock {
            fn drop(&mut self) {
                chflags("nouchg", &self.0);
            }
        }
        let dir = temp_dir("not-indexed");
        let archive = Archive::open(dir.clone());
        save(&archive, 1, "Prima", SaveFormat::Pdf, 1000);
        let index_path = dir.join(index::INDEX);
        assert!(chflags("uchg", &index_path));
        let unlock = Unlock(index_path);

        let result = archive.save(spool_of(&archive, 1), &meta("Ricevuta", SaveFormat::Pdf), 2000);
        let err = result.unwrap_err();
        assert!(
            matches!(err, ArchiveError::NotIndexed(ref f, _) if f == "Ricevuta.pdf"),
            "{err}"
        );
        assert_eq!(err.kind(), "not-indexed");
        assert_eq!(err.to_string(), "scansione salvata ma non ancora nell'elenco");
        assert!(dir.join("Ricevuta.pdf").exists(), "il file salvato resta");
        assert!(spool_is_empty(&dir));
        assert_eq!(
            fs::read_dir(dir.join(PREVIEWS)).unwrap().count(),
            1,
            "solo l'anteprima della prima"
        );
        // Anche senza poter scrivere l'elenco, la scansione si vede
        let names: Vec<_> = archive.list().unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["Ricevuta", "Prima"]);

        drop(unlock);
        // E appena si può, entra nell'elenco
        archive.list().unwrap();
        assert_eq!(index::load(&dir).unwrap().entries.len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_are_not_opened_revealed_or_deleted() {
        let dir = temp_dir("symlinks");
        let archive = Archive::open(dir.clone());
        let e = save(&archive, 1, "Vera", SaveFormat::Jpeg, 1);
        // Il file della scansione sostituito da un collegamento verso fuori
        let outside = dir.with_extension("outside.jpg");
        fs::write(&outside, PAGE).unwrap();
        fs::remove_file(dir.join("Vera.jpg")).unwrap();
        std::os::unix::fs::symlink(&outside, dir.join("Vera.jpg")).unwrap();
        fs::remove_file(archive.preview_path(&e.id)).unwrap();
        std::os::unix::fs::symlink(&outside, archive.preview_path(&e.id)).unwrap();

        // Per l'archivio la scansione non c'è più, e il collegamento non
        // viene ritrovato come scansione nuova
        assert!(matches!(archive.paths(&e.id), Err(ArchiveError::NotFound)));
        assert!(matches!(archive.preview(&e.id), Err(ArchiveError::NotFound)));
        assert!(matches!(archive.delete(&e.id), Err(ArchiveError::NotFound)));
        assert!(archive.list().unwrap().is_empty());
        assert!(
            dir.join("Vera.jpg").symlink_metadata().is_ok(),
            "il collegamento non si cancella"
        );

        // L'anteprima di un PDF sostituita da un collegamento non si legge
        let pdf = save(&archive, 1, "Documento", SaveFormat::Pdf, 2);
        fs::remove_file(archive.preview_path(&pdf.id)).unwrap();
        std::os::unix::fs::symlink(&outside, archive.preview_path(&pdf.id)).unwrap();
        assert!(matches!(archive.preview(&pdf.id), Err(ArchiveError::NotFound)));
        assert_eq!(archive.paths(&pdf.id).unwrap().len(), 1);
        archive.delete(&pdf.id).unwrap();
        assert!(outside.exists());
        let _ = fs::remove_file(&outside);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn corrupt_index_is_rebuilt_from_the_files() {
        let dir = temp_dir("rebuild");
        let archive = Archive::open(dir.clone());
        save(&archive, 2, "Contratto", SaveFormat::Pdf, 1000);
        save(&archive, 1, "Foto", SaveFormat::Jpeg, 2000);
        fs::write(dir.join(index::INDEX), b"{ rotto").unwrap();

        let list = archive.list().unwrap();
        let mut names: Vec<_> = list.iter().map(|e| (e.name.as_str(), e.pages, e.resolution)).collect();
        names.sort();
        assert_eq!(names, [("Contratto", 2, 75), ("Foto", 1, 75)]);
        // L'elenco rovinato resta da parte, quello nuovo è valido
        let bad: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .filter(|n| n.starts_with("index.json.bad-"))
            .collect();
        assert_eq!(bad.len(), 1);
        assert_eq!(fs::read(dir.join(&bad[0])).unwrap(), b"{ rotto");
        assert_eq!(index::load(&dir).unwrap().entries.len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn leftovers_are_removed_on_open() {
        let dir = temp_dir("leftovers");
        let archive = Archive::open(dir.clone());
        let spool = spool_of(&archive, 1);
        let tmp = dir.join("index.json.1-2-3.tmp");
        fs::write(&tmp, b"[]").unwrap();
        // Un PDF interrotto a metà dal crash, e uno finito ma mai rinominato
        let pdf_tmp = dir.join(names::pdf_temp_name());
        fs::write(&pdf_tmp, b"%PDF-1.4\n1 0 obj").unwrap();
        let done_tmp = dir.join(names::pdf_temp_name());
        fs::write(&done_tmp, b"%PDF-1.4\n%%EOF\n").unwrap();
        std::mem::forget(spool); // come un crash: il deposito resta
        assert!(!spool_is_empty(&dir));
        // Finché ci sono, l'elenco non li prende per scansioni
        assert!(archive.list().unwrap().is_empty());
        archive.remove_leftovers(Duration::ZERO);
        assert!(spool_is_empty(&dir) && !tmp.exists() && !pdf_tmp.exists() && !done_tmp.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    /// Un PDF salvato non lascia temporanei, e non prende mai il posto di
    /// un file che c'è già.
    #[test]
    fn pdf_is_written_aside_and_never_overwrites() {
        let dir = temp_dir("pdf-aside");
        let archive = Archive::open(dir.clone());
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("Doc.pdf"), b"di qualcun altro").unwrap();
        let entry = save(&archive, 1, "Doc", SaveFormat::Pdf, 1);
        assert_eq!(entry.files, ["Doc (2).pdf"]);
        assert_eq!(fs::read(dir.join("Doc.pdf")).unwrap(), b"di qualcun altro");
        assert!(fs::read(dir.join("Doc (2).pdf")).unwrap().ends_with(b"%%EOF\n"));
        let names: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .filter_map(|i| i.file_name().into_string().ok())
            .collect();
        assert!(!names.iter().any(|n| names::is_pdf_temp_name(n)), "{names:?}");
        let _ = fs::remove_dir_all(&dir);
    }

    /// `.spool` e `.previews` che portano fuori dall'archivio: all'avvio
    /// e alla cancellazione i file di fuori restano dove sono.
    #[cfg(unix)]
    #[test]
    fn symlinked_folders_inside_the_archive_are_not_followed() {
        let dir = temp_dir("inner-links");
        let elsewhere = temp_dir("inner-links-target");
        fs::create_dir_all(&elsewhere).unwrap();
        let archive = Archive::open(dir.clone());
        let entry = save(&archive, 1, "Doc", SaveFormat::Pdf, 1);
        fs::write(elsewhere.join("vecchio"), b"importante").unwrap();
        fs::write(elsewhere.join(format!("{}.jpg", entry.id)), b"importante").unwrap();
        fs::remove_dir_all(dir.join(spool::SPOOL)).unwrap();
        std::os::unix::fs::symlink(&elsewhere, dir.join(spool::SPOOL)).unwrap();
        fs::remove_dir_all(dir.join(PREVIEWS)).unwrap();
        std::os::unix::fs::symlink(&elsewhere, dir.join(PREVIEWS)).unwrap();

        archive.remove_leftovers(Duration::ZERO);
        assert!(matches!(archive.preview(&entry.id), Err(ArchiveError::NotFound)));
        archive.delete(&entry.id).unwrap();
        assert!(elsewhere.join("vecchio").exists() && elsewhere.join(format!("{}.jpg", entry.id)).exists());
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&elsewhere);
    }

    /// La cartella delle scansioni stessa è un collegamento: niente si
    /// legge, si cancella o si pulisce dietro di lei.
    #[cfg(unix)]
    #[test]
    fn a_symlinked_archive_folder_is_refused() {
        let base = temp_dir("outer-link");
        let elsewhere = temp_dir("outer-link-target");
        fs::create_dir_all(&base).unwrap();
        let real = Archive::open(elsewhere.clone());
        let entry = save(&real, 1, "Doc", SaveFormat::Jpeg, 1);
        fs::write(elsewhere.join("index.json.1-2-3.tmp"), b"[]").unwrap();
        let link = base.join("Scansioni");
        std::os::unix::fs::symlink(&elsewhere, &link).unwrap();

        let archive = Archive::open(link);
        archive.remove_leftovers(Duration::ZERO);
        assert!(elsewhere.join("index.json.1-2-3.tmp").exists());
        assert!(matches!(archive.list(), Err(ArchiveError::Io(_))));
        assert!(matches!(archive.paths(&entry.id), Err(ArchiveError::Io(_))));
        assert!(matches!(archive.delete(&entry.id), Err(ArchiveError::Io(_))));
        assert!(archive.spool().is_err());
        assert!(elsewhere.join("Doc.jpg").exists());
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&elsewhere);
    }

    /// Se il file finale non arriva sul disco, non resta nell'archivio.
    #[test]
    fn failed_sync_removes_the_placed_file() {
        let dir = temp_dir("sync");
        let archive = Archive::open(dir.clone());
        ensure_dir(&dir).unwrap();
        let from = dir.join("pagina.tmp");
        fs::write(&from, PAGE).unwrap();
        let err = archive
            .place_free_with(&from, "Scansione", "pdf", |_| Err(io::Error::other("disco")))
            .unwrap_err();
        assert_eq!(err.to_string(), "disco");
        assert!(!dir.join("Scansione.pdf").exists());
        assert!(from.exists());
        assert_eq!(archive.place_free(&from, "Scansione", "pdf").unwrap(), "Scansione.pdf");
        let _ = fs::remove_dir_all(&dir);
    }
}
