//! «Stampa con PrintDesk» nel menu PDF della finestra di stampa del Mac
//! (lotto 6, T3): un collegamento simbolico `Library/PDF Services/Stampa con
//! PrintDesk`, nella cartella Inizio, al pacchetto `.app` dell'app. macOS
//! manda il PDF all'app come un «Apri con».
//!
//! - `pdf_service::install(home, bundle)` crea `Library/PDF Services` se
//!   manca e dentro il collegamento al pacchetto. Un file o una cartella vera
//!   con quel nome non si toccano (`name-taken`); un collegamento a un altro
//!   pacchetto si toglie, senza seguirlo, e si rifà. Un'app che non gira da
//!   un pacchetto `.app` (il build di sviluppo), o da un pacchetto in un
//!   percorso volatile (`/Volumes/`, `AppTranslocation`), non scrive niente
//!   (`unsupported`). Gli errori dicono la loro categoria con `kind()`, come
//!   gli altri errori dei comandi;
//! - `pdf_service::installed(home, bundle)` risponde `true` solo se il
//!   collegamento c'è e porta a quel pacchetto.
//!
//! Cartella Inizio e pacchetto sono sempre cartelle temporanee della prova,
//! o percorsi finti: mai `$HOME` o `~/Library` veri. Che macOS mostri il
//! servizio nel menu PDF lo dice solo il passo manuale.

// I collegamenti simbolici delle prove sono quelli di Unix (il Mac)
#![cfg(unix)]

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use crate::archive::testing::temp_dir;
use crate::pdf_service;

/// Il nome del servizio nel menu PDF.
const SERVICE: &str = "Stampa con PrintDesk";

// ---------------------------------------------------------------------------
// Aiuti

/// Una cartella Inizio vuota e la cartella della prova che la contiene.
fn home_in(tag: &str) -> (PathBuf, PathBuf) {
    let base = temp_dir(tag);
    let home = base.join("Inizio");
    fs::create_dir_all(&home).unwrap();
    (base, home)
}

/// Un pacchetto `PrintDesk.app` finto ma vero sul disco, in `parent`, con
/// dentro un file riconoscibile.
fn bundle_in(parent: &Path) -> PathBuf {
    let bundle = parent.join("PrintDesk.app");
    let contents = bundle.join("Contents");
    fs::create_dir_all(contents.join("MacOS")).unwrap();
    fs::write(contents.join("Info.plist"), bundle.display().to_string()).unwrap();
    fs::write(contents.join("MacOS").join("printdesk"), b"eseguibile").unwrap();
    bundle
}

/// `Library/PDF Services` nella cartella Inizio.
fn services(home: &Path) -> PathBuf {
    home.join("Library").join("PDF Services")
}

/// Il posto del collegamento.
fn link(home: &Path) -> PathBuf {
    services(home).join(SERVICE)
}

/// Il percorso vero di una cartella che c'è (`/var` è `/private/var` sul Mac).
fn real(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|e| panic!("{} deve esserci: {e}", path.display()))
}

/// I nomi al primo livello di una cartella, in ordine.
fn names_in(dir: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter_map(|i| i.file_name().into_string().ok())
        .collect();
    out.sort();
    out
}

/// Il collegamento c'è, è un collegamento simbolico e porta a `bundle`.
fn assert_links_to(home: &Path, bundle: &Path) {
    let at = link(home);
    let meta = at
        .symlink_metadata()
        .unwrap_or_else(|e| panic!("il collegamento {} deve esserci: {e}", at.display()));
    assert!(
        meta.file_type().is_symlink(),
        "un collegamento simbolico, non una copia"
    );
    assert_eq!(real(&at), real(bundle), "il collegamento porta al pacchetto");
}

// ---------------------------------------------------------------------------
// AC4

/// Con un pacchetto in `Applications` il servizio si installa: nasce
/// `Library/PDF Services` e dentro il collegamento al pacchetto.
#[test]
fn servizio_pdf_installato() {
    let (base, home) = home_in("pdf-service-installa");
    let bundle = bundle_in(&base.join("Applications"));

    assert!(!pdf_service::installed(&home, &bundle), "prima di installare non c'è");
    assert!(!home.join("Library").exists());

    pdf_service::install(&home, &bundle).expect("il servizio si installa");

    assert!(services(&home).is_dir(), "Library/PDF Services creata");
    assert_eq!(names_in(&services(&home)), [SERVICE], "dentro solo il collegamento");
    assert_links_to(&home, &bundle);
    assert!(pdf_service::installed(&home, &bundle), "installato");

    // Di nuovo, con il collegamento già giusto: va bene e non cambia niente
    pdf_service::install(&home, &bundle).expect("installare di nuovo va bene");
    assert_links_to(&home, &bundle);
    assert!(pdf_service::installed(&home, &bundle));

    // Il pacchetto resta com'era
    assert!(bundle.join("Contents").join("MacOS").join("printdesk").is_file());

    let _ = fs::remove_dir_all(base);
}

// ---------------------------------------------------------------------------
// AC5

/// Un file o una cartella vera con il nome del servizio sono di qualcun
/// altro: `name-taken`, e restano come sono.
#[test]
fn servizio_pdf_non_sovrascrive_un_file() {
    // Un file vero
    let (base, home) = home_in("pdf-service-file");
    let bundle = bundle_in(&base.join("Applications"));
    fs::create_dir_all(services(&home)).unwrap();
    fs::write(link(&home), b"un flusso di Automator").unwrap();

    let err = pdf_service::install(&home, &bundle).expect_err("un file con quel nome non si sovrascrive");
    assert_eq!(err.kind(), "name-taken");
    let meta = link(&home).symlink_metadata().unwrap();
    assert!(meta.is_file(), "resta un file vero");
    assert_eq!(fs::read(link(&home)).unwrap(), b"un flusso di Automator", "intatto");
    assert!(!pdf_service::installed(&home, &bundle), "il servizio non c'è");
    let _ = fs::remove_dir_all(base);

    // Una cartella vera, con dentro qualcosa
    let (base, home) = home_in("pdf-service-cartella");
    let bundle = bundle_in(&base.join("Applications"));
    let taken = link(&home);
    fs::create_dir_all(taken.join("Contents")).unwrap();
    fs::write(taken.join("Contents").join("document.wflow"), b"flusso").unwrap();

    let err = pdf_service::install(&home, &bundle).expect_err("una cartella con quel nome non si tocca");
    assert_eq!(err.kind(), "name-taken");
    let meta = taken.symlink_metadata().unwrap();
    assert!(
        meta.is_dir() && !meta.file_type().is_symlink(),
        "resta una cartella vera"
    );
    assert_eq!(names_in(&taken), ["Contents"]);
    assert_eq!(
        fs::read(taken.join("Contents").join("document.wflow")).unwrap(),
        b"flusso"
    );
    assert!(!pdf_service::installed(&home, &bundle), "il servizio non c'è");
    let _ = fs::remove_dir_all(base);
}

// ---------------------------------------------------------------------------
// AC6

/// Un collegamento a un altro pacchetto (per esempio una copia vecchia
/// dell'app) non conta come installato; l'installazione toglie solo il
/// collegamento, senza seguirlo, e ne fa uno nuovo.
#[test]
fn servizio_pdf_sostituisce_solo_il_collegamento() {
    let (base, home) = home_in("pdf-service-sostituisce");
    let bundle = bundle_in(&base.join("Applications"));
    let other = bundle_in(&base.join("Scaricati"));
    fs::create_dir_all(services(&home)).unwrap();
    symlink(&other, link(&home)).unwrap();

    assert!(
        !pdf_service::installed(&home, &bundle),
        "un collegamento a un altro pacchetto non è installato"
    );

    pdf_service::install(&home, &bundle).expect("il collegamento si rifà");

    assert_links_to(&home, &bundle);
    assert!(pdf_service::installed(&home, &bundle), "installato");
    assert_eq!(names_in(&services(&home)), [SERVICE], "un collegamento solo");

    // Il pacchetto a cui portava resta intatto
    assert!(other.is_dir(), "l'altro pacchetto c'è ancora");
    assert_eq!(names_in(&other.join("Contents")), ["Info.plist", "MacOS"]);
    assert_eq!(
        fs::read_to_string(other.join("Contents").join("Info.plist")).unwrap(),
        other.display().to_string()
    );
    assert_eq!(
        fs::read(other.join("Contents").join("MacOS").join("printdesk")).unwrap(),
        b"eseguibile"
    );

    // Anche un collegamento a niente (un pacchetto cancellato) si rifà
    fs::remove_file(link(&home)).unwrap();
    symlink(base.join("Cestino").join("PrintDesk.app"), link(&home)).unwrap();
    assert!(!pdf_service::installed(&home, &bundle));
    pdf_service::install(&home, &bundle).expect("il collegamento rotto si rifà");
    assert_links_to(&home, &bundle);

    let _ = fs::remove_dir_all(base);
}

// ---------------------------------------------------------------------------
// AC7

/// Il build di sviluppo non gira da un pacchetto `.app`: `unsupported`, e
/// nella cartella Inizio non si scrive niente.
#[test]
fn servizio_pdf_fuori_da_un_pacchetto() {
    let (base, home) = home_in("pdf-service-sviluppo");
    let debug = base.join("printdesk").join("src-tauri").join("target").join("debug");
    fs::create_dir_all(&debug).unwrap();
    let exe = debug.join("printdesk");
    fs::write(&exe, b"eseguibile").unwrap();

    for not_bundle in [&debug, &exe] {
        let err = pdf_service::install(&home, not_bundle)
            .expect_err("fuori da un pacchetto .app il servizio non si installa");
        assert_eq!(err.kind(), "unsupported", "per {}", not_bundle.display());
        assert!(!pdf_service::installed(&home, not_bundle));
    }

    assert!(names_in(&home).is_empty(), "nella cartella Inizio niente di nuovo");
    assert!(exe.is_file(), "l'eseguibile resta");

    let _ = fs::remove_dir_all(base);
}

// ---------------------------------------------------------------------------
// AC8

/// Un pacchetto su un disco montato o spostato da macOS in
/// `AppTranslocation` può sparire: `unsupported`, senza scrivere niente.
#[test]
fn servizio_pdf_pacchetto_volatile() {
    let (base, home) = home_in("pdf-service-volatile");
    let volatile = [
        PathBuf::from("/Volumes/PrintDesk/PrintDesk.app"),
        PathBuf::from("/Volumes/Chiavetta USB/Programmi/PrintDesk.app"),
        PathBuf::from("/private/var/folders/xy/abc123/T/AppTranslocation/0A1B2C3D-4E5F/d/PrintDesk.app"),
    ];

    for bundle in &volatile {
        let err = pdf_service::install(&home, bundle).expect_err("un pacchetto volatile non si collega");
        assert_eq!(err.kind(), "unsupported", "per {}", bundle.display());
        assert!(!pdf_service::installed(&home, bundle));
    }

    assert!(names_in(&home).is_empty(), "nella cartella Inizio niente di nuovo");

    let _ = fs::remove_dir_all(base);
}
