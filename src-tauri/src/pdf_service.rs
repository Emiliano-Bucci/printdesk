//! «Stampa con PrintDesk» nel menu PDF della finestra di stampa del Mac: un
//! collegamento simbolico `Library/PDF Services/Stampa con PrintDesk`, nella
//! cartella Inizio, al pacchetto `.app` dell'app. macOS manda il PDF all'app
//! come un «Apri con» (vedi `incoming`).
//!
//! Cartella Inizio e pacchetto arrivano come parametri: il comando passa
//! `$HOME` e il pacchetto che contiene l'eseguibile ([`bundle_of`]), le
//! prove cartelle temporanee.
//!
//! - [`install`] crea `Library/PDF Services` se manca e dentro il
//!   collegamento. Un file o una cartella vera con quel nome sono di
//!   qualcun altro e non si toccano ([`PdfServiceError::NameTaken`]); un
//!   collegamento a un altro pacchetto si toglie, senza seguirlo, e si
//!   rifà. Un pacchetto che non è un `.app`, o che sta in un percorso che
//!   può sparire (`/Volumes/`, `AppTranslocation`), non scrive niente
//!   ([`PdfServiceError::Unsupported`]);
//! - [`installed`] risponde `true` solo se il collegamento c'è e porta a
//!   quel pacchetto.

use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};

/// Il nome del servizio nel menu PDF.
const SERVICE: &str = "Stampa con PrintDesk";

#[derive(Debug, thiserror::Error)]
pub(crate) enum PdfServiceError {
    /// L'app non gira da un pacchetto `.app` stabile: il build di sviluppo,
    /// un disco montato, una copia spostata da macOS (`AppTranslocation`)
    #[error("Stampa con PrintDesk si attiva solo dall'app nella cartella Applicazioni")]
    Unsupported,
    /// Nel menu PDF c'è già un servizio con quel nome che non è nostro
    #[error("Nel menu PDF c'è già un servizio «Stampa con PrintDesk»")]
    NameTaken,
    #[error("servizio PDF: {0}")]
    Io(#[from] io::Error),
}

impl PdfServiceError {
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            PdfServiceError::Unsupported => "unsupported",
            PdfServiceError::NameTaken => "name-taken",
            PdfServiceError::Io(_) => "pdf-service",
        }
    }
}

/// Il pacchetto `.app` che contiene l'eseguibile `exe`
/// (`<pacchetto>.app/Contents/MacOS/<eseguibile>`). Fuori da un pacchetto
/// restituisce `exe` stesso: [`install`] risponderà `Unsupported`.
pub(crate) fn bundle_of(exe: &Path) -> PathBuf {
    let macos = exe.parent();
    let contents = macos.and_then(Path::parent);
    let bundle = contents.and_then(Path::parent);
    match (macos, contents, bundle) {
        (Some(m), Some(c), Some(b)) if m.ends_with("MacOS") && c.ends_with("Contents") && is_app(b) => b.to_path_buf(),
        _ => exe.to_path_buf(),
    }
}

/// Un percorso assoluto che finisce con `.app`.
fn is_app(path: &Path) -> bool {
    path.is_absolute()
        && path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("app"))
}

/// Un percorso che può sparire: un disco montato, o la copia temporanea in
/// cui macOS sposta un'app scaricata e mai spostata (`AppTranslocation`).
fn is_volatile(path: &Path) -> bool {
    path.starts_with("/Volumes")
        || path
            .components()
            .any(|c| matches!(c, Component::Normal(n) if n == "AppTranslocation"))
}

/// Il pacchetto si può collegare: un `.app` assoluto, in un percorso
/// stabile, che c'è. Non tocca il disco se non per guardare.
fn check_bundle(bundle: &Path) -> Result<(), PdfServiceError> {
    if !is_app(bundle) || is_volatile(bundle) || !bundle.is_dir() {
        return Err(PdfServiceError::Unsupported);
    }
    Ok(())
}

/// Il posto del collegamento nella cartella Inizio.
fn link_path(home: &Path) -> PathBuf {
    home.join("Library").join("PDF Services").join(SERVICE)
}

/// Il collegamento in `link` porta a `bundle`: lo stesso percorso, o lo
/// stesso pacchetto una volta risolti i collegamenti (`/var` è
/// `/private/var`).
fn links_to(link: &Path, bundle: &Path) -> bool {
    let Ok(target) = fs::read_link(link) else {
        return false;
    };
    if target == bundle {
        return true;
    }
    match (fs::canonicalize(link), fs::canonicalize(bundle)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

/// Mette nel menu PDF «Stampa con PrintDesk», collegato a `bundle`. Già
/// installato: non cambia niente.
pub(crate) fn install(home: &Path, bundle: &Path) -> Result<(), PdfServiceError> {
    check_bundle(bundle)?;
    let link = link_path(home);
    match link.symlink_metadata() {
        Ok(meta) if meta.file_type().is_symlink() => {
            if links_to(&link, bundle) {
                return Ok(());
            }
            // Solo il collegamento: `remove_file` non lo segue
            fs::remove_file(&link)?;
        }
        // Un file o una cartella vera: di qualcun altro
        Ok(_) => return Err(PdfServiceError::NameTaken),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            if let Some(services) = link.parent() {
                fs::create_dir_all(services)?;
            }
        }
        Err(e) => return Err(e.into()),
    }
    create_link(bundle, &link)
}

#[cfg(unix)]
fn create_link(bundle: &Path, link: &Path) -> Result<(), PdfServiceError> {
    match std::os::unix::fs::symlink(bundle, link) {
        Ok(()) => Ok(()),
        // Comparso nel frattempo: non si sovrascrive
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => Err(PdfServiceError::NameTaken),
        Err(e) => Err(e.into()),
    }
}

#[cfg(not(unix))]
fn create_link(bundle: &Path, link: &Path) -> Result<(), PdfServiceError> {
    let _ = (bundle, link);
    Err(PdfServiceError::Unsupported)
}

/// «Stampa con PrintDesk» c'è nel menu PDF e porta a `bundle`.
pub(crate) fn installed(home: &Path, bundle: &Path) -> bool {
    if check_bundle(bundle).is_err() {
        return false;
    }
    let link = link_path(home);
    link.symlink_metadata().is_ok_and(|m| m.file_type().is_symlink()) && links_to(&link, bundle)
}
