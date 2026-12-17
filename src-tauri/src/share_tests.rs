//! I file da condividere (lotto 6, T3): Condividi apre il pannello di
//! condivisione del Mac su file veri, che si scrivono nella cache dell'app.
//!
//! - `share::prepare(cache, body)` riceve la busta di `export_document` (4
//!   byte con la lunghezza dell'intestazione, u32 little endian,
//!   l'intestazione JSON `{ name, format, dpi, pages }`, poi i byte delle
//!   parti) e scrive i file in una cartella nuova sotto `<cache>/condivisi/`,
//!   con il nome di `Archive::suggested_file_name` e la scrittura di
//!   `Archive::export_pages`; restituisce i percorsi scritti. Il nome della
//!   busta non decide mai dove si scrive: resta dentro la cartella nuova;
//! - `share::clean(cache)` toglie da `<cache>/condivisi/` le cartelle più
//!   vecchie di 24 ore (dalla data di modifica) e lascia le altre. Parte
//!   all'avvio dell'app.
//!
//! Il pannello del Mac (`NSSharingServicePicker`) non c'è nei test: si
//! provano solo `prepare` e la pulizia, in cartelle temporanee.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use lopdf::Document;
use serde_json::json;

use crate::archive::testing::temp_dir;
use crate::share;

/// Una pagina JPEG vera (un A4 a 75 dpi), come quelle dell'editor.
const PAGE: &[u8] = include_bytes!("../tests/fixtures/escl/officejet3830-platen-75dpi.jpg");

/// La cartella dei file condivisi nella cache.
const SHARED: &str = "condivisi";

/// Un'ora.
const HOUR: Duration = Duration::from_secs(60 * 60);

// ---------------------------------------------------------------------------
// Aiuti

/// La busta di `export_document`, con le lunghezze vere delle parti.
fn body(name: &str, format: &str, parts: &[&[u8]]) -> Vec<u8> {
    let lengths: Vec<usize> = parts.iter().map(|p| p.len()).collect();
    let header = json!({ "name": name, "format": format, "dpi": 300, "pages": lengths }).to_string();
    let mut out = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    out.extend_from_slice(header.as_bytes());
    for part in parts {
        out.extend_from_slice(part);
    }
    out
}

/// Una cache vuota, dentro una cartella della prova che contiene solo lei:
/// così si vede se qualcosa finisce accanto alla cache.
fn cache_in(tag: &str) -> (PathBuf, PathBuf) {
    let base = temp_dir(tag);
    let cache = base.join("cache");
    fs::create_dir_all(&cache).unwrap();
    (base, cache)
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

/// La cartella che contiene i file scritti da `prepare`: una sola, figlia
/// diretta di `<cache>/condivisi`, che contiene esattamente quei file.
fn shared_folder(cache: &Path, paths: &[PathBuf]) -> PathBuf {
    assert!(!paths.is_empty(), "prepare deve restituire almeno un file");
    let shared = fs::canonicalize(cache.join(SHARED)).expect("la cartella condivisi/ deve esserci");
    let folder = fs::canonicalize(paths[0].parent().expect("un file dentro una cartella")).unwrap();
    assert_eq!(
        folder.parent(),
        Some(shared.as_path()),
        "i file vanno in una cartella figlia di condivisi/: {}",
        paths[0].display()
    );
    for path in paths {
        let parent = fs::canonicalize(path.parent().unwrap()).unwrap();
        assert_eq!(parent, folder, "tutti i file nella stessa cartella: {}", path.display());
        assert!(path.is_file(), "il file scritto deve esserci: {}", path.display());
    }
    let mut expected: Vec<String> = paths
        .iter()
        .map(|p| p.file_name().unwrap().to_str().unwrap().to_owned())
        .collect();
    expected.sort();
    assert_eq!(names_in(&folder), expected, "nella cartella solo i file restituiti");
    folder
}

/// Il nome di un file scritto.
fn file_name(path: &Path) -> &str {
    path.file_name().and_then(|n| n.to_str()).expect("un nome di file")
}

/// Le pagine di un PDF.
fn pdf_pages(path: &Path) -> usize {
    let data = fs::read(path).unwrap();
    assert!(data.starts_with(b"%PDF-"), "un PDF: {}", path.display());
    Document::load_mem(&data).expect("un PDF leggibile").get_pages().len()
}

/// Mette la data di modifica di un file o di una cartella `ago` fa.
fn set_age(path: &Path, ago: Duration) {
    let when = SystemTime::now() - ago;
    fs::File::open(path).unwrap().set_modified(when).unwrap();
}

/// Una cartella dentro condivisi/ con un file, entrambi di quell'età.
fn old_folder(cache: &Path, name: &str, ago: Duration) -> PathBuf {
    let folder = cache.join(SHARED).join(name);
    fs::create_dir_all(&folder).unwrap();
    let file = folder.join("Ricevuta.pdf");
    fs::write(&file, b"%PDF-1.4 prova").unwrap();
    set_age(&file, ago);
    // Per ultima: scrivere il file cambia la data della cartella
    set_age(&folder, ago);
    folder
}

// ---------------------------------------------------------------------------
// AC1

/// Un PDF dalle pagine, un PDF originale e i JPEG finiscono ognuno in una
/// cartella nuova sotto condivisi/, con i nomi di `suggested_file_name` e
/// `export_pages`.
#[test]
fn condivisione_prepara_i_file() {
    let (base, cache) = cache_in("share-prepara");

    // Un PDF fatto da due pagine JPEG, con spazi e accenti nel nome
    let pdf = share::prepare(&cache, &body("Ricevuta è pronta", "pdf", &[PAGE, PAGE])).expect("il PDF da condividere");
    assert_eq!(pdf.len(), 1, "un PDF solo: {pdf:?}");
    let pdf_folder = shared_folder(&cache, &pdf);
    assert_eq!(file_name(&pdf[0]), "Ricevuta è pronta.pdf");
    assert_eq!(pdf_pages(&pdf[0]), 2, "le due pagine nel PDF");

    // Il PDF originale, una sola parte che comincia con %PDF-: così com'è
    let original = fs::read(&pdf[0]).unwrap();
    let same = share::prepare(&cache, &body("Contratto", "pdf", &[&original])).expect("il PDF originale");
    assert_eq!(same.len(), 1, "un PDF solo: {same:?}");
    let same_folder = shared_folder(&cache, &same);
    assert_eq!(file_name(&same[0]), "Contratto.pdf");
    assert_eq!(
        fs::read(&same[0]).unwrap(),
        original,
        "i byte del PDF originale intatti"
    );

    // Più pagine in JPEG: un file per pagina, come in Salva in una cartella
    let jpegs = share::prepare(&cache, &body("Ricevuta", "jpeg", &[PAGE, PAGE])).expect("i JPEG da condividere");
    let jpeg_folder = shared_folder(&cache, &jpegs);
    let jpeg_names: Vec<&str> = jpegs.iter().map(|p| file_name(p)).collect();
    assert_eq!(jpeg_names, ["Ricevuta – 1.jpg", "Ricevuta – 2.jpg"]);
    for path in &jpegs {
        assert_eq!(fs::read(path).unwrap(), PAGE, "i byte della pagina: {}", path.display());
    }

    // Una pagina in JPEG: un file solo, col nome proposto
    let one = share::prepare(&cache, &body("Foto", "jpeg", &[PAGE])).expect("il JPEG da condividere");
    let one_folder = shared_folder(&cache, &one);
    assert_eq!(one.len(), 1);
    assert_eq!(file_name(&one[0]), "Foto.jpg");
    assert_eq!(fs::read(&one[0]).unwrap(), PAGE);

    // Ogni condivisione ha la sua cartella, e quelle di prima restano
    let mut folders = vec![&pdf_folder, &same_folder, &jpeg_folder, &one_folder];
    folders.sort();
    folders.dedup();
    assert_eq!(folders.len(), 4, "una cartella nuova per ogni condivisione");
    assert_eq!(
        names_in(&cache.join(SHARED)).len(),
        4,
        "in condivisi/ solo le quattro cartelle"
    );
    assert_eq!(fs::read(&pdf[0]).unwrap(), original, "il primo PDF resta com'era");
    assert_eq!(names_in(&cache), [SHARED], "nella cache solo condivisi/");

    let _ = fs::remove_dir_all(base);
}

// ---------------------------------------------------------------------------
// AC2

/// Un nome che proverebbe a uscire dalla cartella, vuoto, con `\0` o troppo
/// lungo: i file si scrivono comunque nella cartella nuova, con un nome
/// semplice, e niente esce da condivisi/.
#[test]
fn condivisione_nome_sicuro() {
    let (base, cache) = cache_in("share-nome");
    let long = "è".repeat(150); // 300 byte
    let names = ["../../fuori", "/etc/qualcosa", "Ricevuta\0.pdf", "", long.as_str()];

    let mut prepared = 0;
    for name in names {
        for (format, parts) in [("pdf", vec![PAGE]), ("jpeg", vec![PAGE, PAGE])] {
            let paths = share::prepare(&cache, &body(name, format, &parts))
                .unwrap_or_else(|e| panic!("il nome {name:?} in {format} deve condividersi lo stesso: {e:?}"));
            prepared += 1;
            shared_folder(&cache, &paths);
            assert_eq!(paths.len(), parts.len(), "un file per pagina o un PDF: {paths:?}");
            for path in &paths {
                let file = file_name(path);
                assert!(!file.is_empty(), "un nome di file");
                assert!(
                    !file.contains(['/', '\\', '\0']) && !file.chars().any(char::is_control),
                    "nessun separatore o carattere di controllo nel nome: {file:?}"
                );
                assert!(!file.starts_with('.'), "nessun punto iniziale: {file:?}");
                let extension = if format == "pdf" { ".pdf" } else { ".jpg" };
                assert!(file.ends_with(extension), "l'estensione del formato: {file:?}");
                // Il nome proposto è al massimo di 200 byte più l'estensione;
                // le pagine aggiungono " – N"
                assert!(
                    file.len() <= 200 + " – 99".len() + extension.len(),
                    "un nome corto: {file:?}"
                );
            }
        }
    }

    // Niente fuori da condivisi/: né accanto alla cache, né accanto a lei
    assert_eq!(names_in(&base), ["cache"], "accanto alla cache non c'è niente");
    assert_eq!(names_in(&cache), [SHARED], "nella cache solo condivisi/");
    assert_eq!(
        names_in(&cache.join(SHARED)).len(),
        prepared,
        "in condivisi/ una cartella per condivisione"
    );
    assert!(!Path::new("/etc/qualcosa.pdf").exists(), "niente in /etc");

    let _ = fs::remove_dir_all(base);
}

// ---------------------------------------------------------------------------
// AC3

/// All'avvio si tolgono le cartelle di condivisi/ più vecchie di 24 ore, con
/// i loro file; le altre restano come sono.
#[test]
fn condivisione_pulisce_le_vecchie() {
    let (base, cache) = cache_in("share-pulisce");

    // Senza condivisi/ la pulizia non fa niente e non si ferma
    share::clean(&cache);

    let fresh = share::prepare(&cache, &body("Appena condivisa", "pdf", &[PAGE])).expect("una condivisione nuova");
    let fresh_folder = shared_folder(&cache, &fresh);
    let old = old_folder(&cache, "vecchia", 25 * HOUR);
    let very_old = old_folder(&cache, "vecchissima", 24 * 30 * HOUR);
    let recent = old_folder(&cache, "di-ieri-sera", 23 * HOUR);

    share::clean(&cache);

    assert!(!old.exists(), "la cartella di 25 ore fa va tolta");
    assert!(!very_old.exists(), "la cartella di un mese fa va tolta");
    assert!(
        recent.join("Ricevuta.pdf").is_file(),
        "la cartella di 23 ore fa resta, col suo file"
    );
    assert!(fresh[0].is_file(), "la condivisione appena fatta resta");
    assert_eq!(names_in(&fresh_folder), [file_name(&fresh[0])]);
    assert_eq!(
        names_in(&cache.join(SHARED)).len(),
        2,
        "restano solo le due cartelle recenti"
    );

    let _ = fs::remove_dir_all(base);
}
