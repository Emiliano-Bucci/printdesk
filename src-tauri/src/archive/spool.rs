//! Deposito delle pagine durante la scansione: ogni pagina finisce subito in
//! un file in `.spool/<id>/` dentro la cartella dell'archivio, così in
//! memoria non resta mai più di una pagina. La cartella sparisce con il
//! deposito, comunque finisca la scansione.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use super::names::unique;
use crate::pdf::{self, PageFile};

pub(super) const SPOOL: &str = ".spool";

#[derive(Debug, thiserror::Error)]
pub(crate) enum SpoolError {
    #[error("pagina {0}: non è un'immagine JPEG valida")]
    NotJpeg(usize),
    #[error("{0}")]
    Io(#[from] io::Error),
}

/// Una pagina rotta è colpa dello scanner; un disco pieno, del Mac.
impl From<SpoolError> for crate::escl::EsclError {
    fn from(e: SpoolError) -> Self {
        match e {
            SpoolError::NotJpeg(_) => Self::UnexpectedFormat(e.to_string()),
            SpoolError::Io(_) => Self::Storage(e.to_string()),
        }
    }
}

/// Le pagine di una scansione in corso.
#[derive(Debug)]
pub(crate) struct Spool {
    dir: PathBuf,
    pages: Vec<PageFile>,
}

impl Spool {
    /// Una cartella nuova sotto `root` (`.spool`), che deve essere una
    /// cartella vera e non un collegamento.
    pub(super) fn create(root: &Path) -> io::Result<Spool> {
        super::ensure_dir(root)?;
        let dir = root.join(unique());
        fs::create_dir(&dir)?;
        Ok(Spool { dir, pages: Vec::new() })
    }

    /// Controlla che la pagina sia un JPEG leggibile e la scrive su disco.
    /// Gira nel thread della scansione: una pagina sono pochi MB, scritti
    /// nella cache del disco.
    pub(crate) fn add(&mut self, page: &[u8]) -> Result<(), SpoolError> {
        let number = self.pages.len() + 1;
        let info = pdf::jpeg_info(page).ok_or(SpoolError::NotJpeg(number))?;
        let path = self.dir.join(format!("{number}.jpg"));
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?
            .write_all(page)?;
        self.pages.push(PageFile {
            path,
            len: page.len() as u64,
            info,
        });
        Ok(())
    }

    pub(super) fn pages(&self) -> &[PageFile] {
        &self.pages
    }

    /// Sposta la cartella con le pagine sotto `root` (che deve essere una
    /// cartella vera, e si crea se manca), con lo stesso nome, e la lascia
    /// lì: dopo lo spostamento il deposito non la cancella più.
    /// Restituisce il nome della cartella. Se lo spostamento non riesce il
    /// deposito resta com'era, e sparisce con lui.
    pub(super) fn keep_in(mut self, root: &Path) -> io::Result<String> {
        super::ensure_dir(root)?;
        let name = self
            .dir
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| io::Error::other("deposito senza nome"))?
            .to_owned();
        fs::rename(&self.dir, root.join(&name))?;
        self.dir = PathBuf::new();
        Ok(name)
    }
}

impl Drop for Spool {
    fn drop(&mut self) {
        // Vuoto: la cartella è stata spostata (`keep_in`)
        if !self.dir.as_os_str().is_empty() {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }
}

/// Toglie i depositi rimasti da un'esecuzione interrotta (crash, app chiusa
/// a forza). Solo quelli fermi da più di `max_age`: le pagine arrivano ogni
/// pochi secondi, quindi un deposito più vecchio non è di nessuno.
/// `.spool` deve essere una cartella vera: dietro un collegamento si
/// cancellerebbero file fuori dall'archivio.
pub(super) fn remove_stale(root: &Path, max_age: Duration) {
    if super::ensure_dir(root).is_err() {
        return;
    }
    let Ok(list) = fs::read_dir(root) else { return };
    for item in list.flatten() {
        let Ok(meta) = item.path().symlink_metadata() else {
            continue;
        };
        let age = meta
            .modified()
            .ok()
            .and_then(|m| m.elapsed().ok())
            .unwrap_or(Duration::MAX);
        if age < max_age {
            continue;
        }
        let _ = if meta.is_dir() {
            fs::remove_dir_all(item.path())
        } else {
            fs::remove_file(item.path())
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive::testing::{PAGE, temp_dir};

    /// Le pagine vanno su disco; se la scansione viene annullata (o fallisce
    /// dopo qualche pagina) il deposito si chiude senza salvare e sparisce.
    #[test]
    fn cancelled_scan_removes_the_spool() {
        let root = temp_dir("spool-cancel").join(SPOOL);
        let mut spool = Spool::create(&root).unwrap();
        spool.add(PAGE).unwrap();
        spool.add(PAGE).unwrap();
        let dir = spool.dir.clone();
        assert_eq!(spool.pages().len(), 2);
        assert_eq!(fs::read(&spool.pages()[1].path).unwrap(), PAGE);
        assert_eq!(spool.pages()[0].len, PAGE.len() as u64);
        drop(spool);
        assert!(!dir.exists());
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }

    /// Una pagina rotta fa fallire `on_page` (e quindi la scansione): il
    /// deposito, con le pagine già arrivate, sparisce lo stesso.
    #[test]
    fn a_bad_page_fails_and_the_spool_is_removed() {
        let root = temp_dir("spool-bad").join(SPOOL);
        let mut spool = Spool::create(&root).unwrap();
        spool.add(PAGE).unwrap();
        assert!(matches!(spool.add(b"<html>errore</html>"), Err(SpoolError::NotJpeg(2))));
        let dir = spool.dir.clone();
        drop(spool);
        assert!(!dir.exists());
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }

    #[cfg(unix)]
    #[test]
    fn a_symlinked_spool_root_is_refused() {
        let base = temp_dir("spool-link");
        let elsewhere = temp_dir("spool-link-target");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&elsewhere).unwrap();
        std::os::unix::fs::symlink(&elsewhere, base.join(SPOOL)).unwrap();
        assert!(Spool::create(&base.join(SPOOL)).is_err());
        assert_eq!(fs::read_dir(&elsewhere).unwrap().count(), 0);
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&elsewhere);
    }

    /// `.spool` che porta fuori dall'archivio: all'avvio non si tocca niente.
    #[cfg(unix)]
    #[test]
    fn a_symlinked_spool_root_is_not_cleaned() {
        let base = temp_dir("spool-link-clean");
        let elsewhere = temp_dir("spool-link-clean-target");
        fs::create_dir_all(elsewhere.join("cartella")).unwrap();
        fs::write(elsewhere.join("documento.txt"), b"importante").unwrap();
        fs::create_dir_all(&base).unwrap();
        std::os::unix::fs::symlink(&elsewhere, base.join(SPOOL)).unwrap();
        remove_stale(&base.join(SPOOL), Duration::ZERO);
        assert!(elsewhere.join("documento.txt").exists() && elsewhere.join("cartella").exists());
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&elsewhere);
    }

    /// Spostato, il deposito lascia la cartella con le pagine dove l'ha
    /// messa; in `.spool` non resta niente.
    #[test]
    fn a_kept_spool_moves_and_stays() {
        let base = temp_dir("spool-keep");
        let root = base.join(SPOOL);
        let mut spool = Spool::create(&root).unwrap();
        spool.add(PAGE).unwrap();
        let name = spool.keep_in(&base.join("altrove")).unwrap();
        assert_eq!(fs::read(base.join("altrove").join(&name).join("1.jpg")).unwrap(), PAGE);
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        let _ = fs::remove_dir_all(&base);
    }

    /// Una destinazione che è un collegamento: niente spostamento, e il
    /// deposito sparisce lo stesso.
    #[cfg(unix)]
    #[test]
    fn a_spool_is_not_kept_behind_a_symlink() {
        let base = temp_dir("spool-keep-link");
        let elsewhere = temp_dir("spool-keep-link-target");
        fs::create_dir_all(&base).unwrap();
        fs::create_dir_all(&elsewhere).unwrap();
        std::os::unix::fs::symlink(&elsewhere, base.join("altrove")).unwrap();
        let root = base.join(SPOOL);
        let mut spool = Spool::create(&root).unwrap();
        spool.add(PAGE).unwrap();
        assert!(spool.keep_in(&base.join("altrove")).is_err());
        assert_eq!(fs::read_dir(&elsewhere).unwrap().count(), 0);
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&elsewhere);
    }

    #[test]
    fn stale_spools_are_removed() {
        let root = temp_dir("spool-stale").join(SPOOL);
        let mut live = Spool::create(&root).unwrap();
        live.add(PAGE).unwrap();
        let leftover = root.join("123-456-0");
        fs::create_dir_all(&leftover).unwrap();
        fs::write(leftover.join("1.jpg"), PAGE).unwrap();

        // Appena creati: non si toccano
        remove_stale(&root, Duration::from_secs(3600));
        assert!(leftover.exists() && live.dir.exists());
        remove_stale(&root, Duration::ZERO);
        assert!(!leftover.exists());
        let _ = fs::remove_dir_all(root.parent().unwrap());
    }
}
