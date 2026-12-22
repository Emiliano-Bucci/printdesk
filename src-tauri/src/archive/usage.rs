//! Lo spazio occupato dalle stampe archiviate e la pulizia di quelle
//! vecchie.
//!
//! Si contano i file regolari dentro le cartelle `stampe/<id>/` delle
//! stampe nell'elenco: i collegamenti simbolici non si seguono e non si
//! contano. La pulizia guarda solo le voci `kind: "print"` e la loro data di
//! archiviazione: scansioni e composizioni restano come sono.

use std::fs;
use std::io;
use std::path::Path;

use serde::Serialize;

use super::{Archive, ArchiveError, DocumentKind, index};

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
/// Cento anni: oltre non è più una scelta sensata
const MAX_DAYS: u32 = 36_500;

/// Quanto occupano le stampe archiviate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ArchiveUsage {
    pub(crate) bytes: u64,
    pub(crate) prints: u32,
}

/// Quante stampe ha tolto la pulizia e quanto occupavano.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PruneResult {
    pub(crate) removed: u32,
    pub(crate) bytes: u64,
}

impl Archive {
    /// Le stampe nell'elenco e i byte dei file regolari nelle loro
    /// cartelle.
    pub(crate) fn usage(&self) -> Result<ArchiveUsage, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut usage = ArchiveUsage { bytes: 0, prints: 0 };
        for entry in self.entries()?.iter().filter(|e| e.kind == DocumentKind::Print) {
            usage.prints = usage.prints.saturating_add(1);
            if let Some(folder) = self.folder_of(entry) {
                usage.bytes = usage.bytes.saturating_add(regular_bytes(&folder)?);
            }
        }
        Ok(usage)
    }

    /// Toglie le stampe archiviate più di `older_than_days` giorni prima di
    /// `now_ms`: cartella, anteprima e voce dell'elenco, scritto una volta
    /// sola. Una stampa esattamente al limite resta. Con giorni fuori da
    /// 1…36500 `InvalidDays`, senza toccare niente.
    pub(crate) fn prune_prints(&self, older_than_days: u32, now_ms: u64) -> Result<PruneResult, ArchiveError> {
        if older_than_days == 0 || older_than_days > MAX_DAYS {
            return Err(ArchiveError::InvalidDays);
        }
        let cutoff = now_ms.saturating_sub(u64::from(older_than_days) * DAY_MS);
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let entries = self.entries()?;
        let mut kept = Vec::with_capacity(entries.len());
        let mut result = PruneResult { removed: 0, bytes: 0 };
        let mut failure = None;
        for entry in entries {
            let old = entry.kind == DocumentKind::Print && entry.created_at < cutoff;
            if !old || failure.is_some() {
                kept.push(entry);
                continue;
            }
            let bytes = match self.folder_of(&entry) {
                Some(folder) => regular_bytes(&folder),
                None => Ok(0),
            };
            match bytes.map_err(ArchiveError::from).and_then(|b| {
                self.remove_files(&entry)?;
                Ok(b)
            }) {
                Ok(b) => {
                    result.removed = result.removed.saturating_add(1);
                    result.bytes = result.bytes.saturating_add(b);
                }
                // La voce resta: alla lettura successiva, se i file sono
                // spariti, la toglie `entries`
                Err(e) => {
                    failure = Some(e);
                    kept.push(entry);
                }
            }
        }
        if result.removed > 0 {
            index::write(&self.dir, &kept)?;
        }
        match failure {
            Some(e) => Err(e),
            None => Ok(result),
        }
    }
}

/// I byte dei file regolari sotto `dir`, senza seguire i collegamenti. Un
/// file sparito nel frattempo vale 0.
fn regular_bytes(dir: &Path) -> io::Result<u64> {
    let list = match fs::read_dir(dir) {
        Ok(list) => list,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(e),
    };
    let mut total: u64 = 0;
    for item in list {
        let item = match item {
            Ok(item) => item,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        let path = item.path();
        let meta = match path.symlink_metadata() {
            Ok(meta) => meta,
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        };
        if meta.is_dir() {
            total = total.saturating_add(regular_bytes(&path)?);
        } else if meta.is_file() {
            total = total.saturating_add(meta.len());
        }
    }
    Ok(total)
}
