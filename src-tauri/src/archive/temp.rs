//! Scansioni temporanee: le pagine di una scansione che non va
//! nell'archivio (la fotocopia, le pagine dell'editor) restano JPEG in
//! `.temp/<cartella>/` dentro la cartella dell'archivio, fuori
//! dall'elenco.
//!
//! - [`Archive::save_temp`] sposta lì la cartella del deposito, con le
//!   pagine `1.jpg`, `2.jpg`… nell'ordine di arrivo, e restituisce una voce
//!   con id `temp-<cartella>`.
//! - [`Archive::read_document`] su quell'id passa da
//!   [`Archive::read_temp`]: la busta di sempre, con nome "Scansione", poi
//!   la cartella sparisce. Una scansione temporanea si legge una volta
//!   sola: l'interfaccia ha già le pagine in memoria.
//! - [`remove_stale`] toglie le cartelle mai lette (scansione annullata
//!   dall'interfaccia, app chiusa a metà) ferme da più di un certo tempo.
//!
//! Il nome della cartella è quello del deposito, `<pid>-<ns>-<n>`: solo
//! cifre e `-`. Un id con altri caratteri non porta mai fuori da `.temp/`.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::{
    Archive, ArchiveEntry, ArchiveError, DocumentKind, SaveFormat, ScanMeta, Spool, is_dir, is_regular, pages,
};
use crate::pdf;

pub(super) const TEMP: &str = ".temp";
/// L'inizio dell'id di una scansione temporanea
pub(super) const ID_PREFIX: &str = "temp-";
/// Il nome nella busta: non è un documento, non ha un nome suo
const NAME: &str = "Scansione";

impl Archive {
    /// Sposta le pagine del deposito in `.temp/<cartella>/` e restituisce
    /// la voce della scansione temporanea, che non entra nell'elenco. Se
    /// lo spostamento non riesce il deposito sparisce, come per `save`.
    pub(crate) fn save_temp(&self, spool: Spool, meta: &ScanMeta, now_ms: u64) -> Result<ArchiveEntry, ArchiveError> {
        let pages = spool.pages();
        if pages.is_empty() {
            return Err(pdf::PdfError::Empty.into());
        }
        let count = pages.len();
        let bytes = pages.iter().map(|p| p.len).sum();
        let file_names: Vec<String> = pages
            .iter()
            .filter_map(|p| p.path.file_name().and_then(|n| n.to_str()).map(str::to_owned))
            .collect();
        super::ensure_dir(&self.dir)?;
        let folder = spool.keep_in(&self.temp_root())?;
        Ok(ArchiveEntry {
            id: format!("{ID_PREFIX}{folder}"),
            name: NAME.to_owned(),
            files: file_names.iter().map(|f| format!("{TEMP}/{folder}/{f}")).collect(),
            format: SaveFormat::Jpeg,
            pages: u32::try_from(count).unwrap_or(u32::MAX),
            resolution: meta.resolution,
            color: meta.color,
            created_at: now_ms,
            bytes,
            kind: DocumentKind::Scan,
            copies: 1,
        })
    }

    /// Le pagine della scansione temporanea `folder` (l'id senza `temp-`)
    /// nella busta di `read_document`, poi via la cartella. `NotFound` se
    /// il nome non è solo cifre e `-`, se la cartella non c'è, se `.temp`
    /// o la cartella sono collegamenti, o se non ha pagine.
    pub(super) fn read_temp(&self, folder: &str) -> Result<Vec<u8>, ArchiveError> {
        let dir = self.temp_folder(folder).ok_or(ArchiveError::NotFound)?;
        let paths = page_paths(&dir);
        if paths.is_empty() {
            return Err(ArchiveError::NotFound);
        }
        let body = pages::envelope(NAME, &paths)?;
        // Letta: le pagine le ha l'interfaccia. Se la cartella non si toglie
        // la toglie la pulizia, più tardi
        let _ = fs::remove_dir_all(&dir);
        Ok(body)
    }

    /// Toglie le scansioni temporanee mai lette, ferme da più di `max_age`.
    pub(crate) fn remove_stale_temp(&self, max_age: Duration) {
        if is_dir(&self.dir) {
            remove_stale(&self.temp_root(), max_age);
        }
    }

    fn temp_root(&self) -> PathBuf {
        self.dir.join(TEMP)
    }

    /// La cartella della scansione temporanea, se il nome è valido e
    /// `.temp` e la cartella sono cartelle vere.
    fn temp_folder(&self, folder: &str) -> Option<PathBuf> {
        if !is_folder_name(folder) {
            return None;
        }
        let root = self.temp_root();
        let dir = root.join(folder);
        (is_dir(&self.dir) && is_dir(&root) && is_dir(&dir)).then_some(dir)
    }
}

/// Il nome di una cartella di `.temp/`: solo cifre e `-`, mai vuoto.
fn is_folder_name(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(|b| b.is_ascii_digit() || b == b'-')
}

/// Le pagine della cartella, `1.jpg`, `2.jpg`… fino alla prima che manca:
/// l'ordine di arrivo. Solo file veri.
fn page_paths(dir: &Path) -> Vec<PathBuf> {
    (1u32..)
        .map(|n| dir.join(format!("{n}.jpg")))
        .take_while(|path| is_regular(path))
        .collect()
}

/// Toglie le cartelle di `.temp` ferme da più di `max_age`, come i depositi
/// di `.spool`: `.temp` deve essere una cartella vera.
pub(super) fn remove_stale(root: &Path, max_age: Duration) {
    super::spool::remove_stale(root, max_age);
}
