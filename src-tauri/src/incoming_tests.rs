//! I file aperti dal Mac (lotto 6, T2): il Mac consegna all'app degli URL
//! (`RunEvent::Opened`, per esempio il PDF della finestra di stampa o un PDF
//! aperto con «Apri con»), l'app li tiene in coda e l'interfaccia li prende
//! con `take_opened_documents`.
//!
//! - `Incoming::push(&urls)` mette in coda i percorsi degli URL `file:`,
//!   nell'ordine di arrivo, con i caratteri decodificati (`%20` è uno spazio,
//!   `%C3%A8` è «è»);
//! - `Incoming::take()` restituisce i percorsi in coda e la svuota;
//! - `incoming::read_files(&paths)` legge i file in quel momento (il PDF
//!   della finestra di stampa sta in una cartella temporanea del sistema) e
//!   restituisce la busta di `read_document`: 4 byte con la lunghezza
//!   dell'intestazione (u32 little endian), l'intestazione JSON `{ name: "",
//!   files: [{ fileName, mime, bytes }] }`, poi i byte di ogni file
//!   nell'ordine dell'intestazione. Il `mime` viene dall'estensione;
//! - si saltano gli URL che non sono `file:`, le cartelle, i file che non si
//!   leggono più e quelli oltre 200 MB; si tengono al massimo i primi 40
//!   file e al massimo 200 MB in tutto, nell'ordine di arrivo;
//! - il comando `take_opened_documents` (`commands/mac.rs`) non riceve
//!   argomenti dall'interfaccia: legge solo la coda.
//!
//! Ogni prova lavora su file veri in una cartella temporanea. I file grandi
//! sono sparsi (`set_len`): non si scrivono centinaia di MB sul disco.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;
use tauri::Url;

use crate::archive::testing::temp_dir;
use crate::incoming::{self, Incoming};

/// 1 MiB. I limiti (200 MB) valgono sia in MB sia in MiB: le misure delle
/// prove stanno lontane da entrambi.
const MIB: u64 = 1024 * 1024;

// ---------------------------------------------------------------------------
// Aiuti

/// Un file con questo contenuto, nella cartella della prova.
fn write(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, bytes).unwrap();
    path
}

/// Un file sparso di `len` byte: lungo per il sistema, ma senza dati scritti.
fn sparse(dir: &Path, name: &str, len: u64) -> PathBuf {
    let path = dir.join(name);
    fs::File::create(&path).unwrap().set_len(len).unwrap();
    path
}

/// L'URL `file:` di un percorso, come lo consegna il Mac.
fn url_of(path: &Path) -> Url {
    Url::from_file_path(path).unwrap()
}

/// Un contenuto riconoscibile per il file `n`.
fn content(n: usize) -> Vec<u8> {
    format!("%PDF-1.4\n% file di prova numero {n}\n%%EOF\n").into_bytes()
}

/// Apre la busta: intestazione e, per ogni file dell'intestazione, i suoi
/// byte (presi in prestito dalla busta, senza copie). La busta deve finire
/// esattamente con l'ultimo file.
fn unframe(body: &[u8]) -> (Value, Vec<&[u8]>) {
    let (len, rest) = body.split_first_chunk::<4>().expect("busta troppo corta");
    let len = u32::from_le_bytes(*len) as usize;
    assert!(len <= rest.len(), "intestazione più lunga della busta");
    let (header, mut data) = rest.split_at(len);
    let header: Value = serde_json::from_slice(header).expect("intestazione JSON");
    let files = header["files"].as_array().expect("files è un elenco").clone();
    let mut out = Vec::new();
    for file in &files {
        let bytes = file["bytes"].as_u64().expect("bytes è un numero") as usize;
        assert!(bytes <= data.len(), "{file}: oltre la fine della busta");
        let (part, rest) = data.split_at(bytes);
        out.push(part);
        data = rest;
    }
    assert!(data.is_empty(), "{} byte in più in coda alla busta", data.len());
    (header, out)
}

/// Quello che riceve l'interfaccia: tutta la coda, letta adesso.
fn take_all(queue: &Incoming) -> Vec<u8> {
    incoming::read_files(&queue.take())
}

/// I nomi dei file nell'intestazione, in ordine.
fn names(header: &Value) -> Vec<String> {
    header["files"]
        .as_array()
        .expect("files è un elenco")
        .iter()
        .map(|f| f["fileName"].as_str().expect("fileName è un testo").to_string())
        .collect()
}

/// I parametri di una funzione nel suo sorgente, senza il resto della firma.
fn params<'a>(source: &'a str, function: &str) -> Vec<&'a str> {
    let start = source
        .find(&format!("fn {function}"))
        .unwrap_or_else(|| panic!("manca fn {function}"));
    let rest = &source[start..];
    let open = rest.find('(').expect("manca la parentesi dei parametri");
    let mut depth = 0;
    let mut close = None;
    for (i, c) in rest[open..].char_indices() {
        match c {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    close = Some(open + i);
                    break;
                }
            }
            _ => {}
        }
    }
    let inner = &rest[open + 1..close.expect("parentesi dei parametri non chiusa")];
    // Le virgole fuori dai generici separano i parametri
    let mut out = Vec::new();
    let mut angle = 0;
    let mut from = 0;
    for (i, c) in inner.char_indices() {
        match c {
            '<' => angle += 1,
            '>' => angle -= 1,
            ',' if angle == 0 => {
                out.push(inner[from..i].trim());
                from = i + 1;
            }
            _ => {}
        }
    }
    out.push(inner[from..].trim());
    out.retain(|p| !p.is_empty());
    out
}

// ---------------------------------------------------------------------------
// Prove

/// T2/AC1
#[test]
fn percorso_con_spazi_e_accenti_intatto() {
    let dir = temp_dir("incoming-accenti");
    fs::create_dir_all(&dir).unwrap();
    let pdf = content(1);
    let path = write(&dir, "Ricevuta è pronta.pdf", &pdf);
    // L'URL come lo scrive il Mac, con spazi e accenti codificati
    let url = Url::from_directory_path(&dir)
        .unwrap()
        .join("Ricevuta%20%C3%A8%20pronta.pdf")
        .unwrap();
    assert!(url.as_str().ends_with("/Ricevuta%20%C3%A8%20pronta.pdf"), "{url}");

    let queue = Incoming::default();
    queue.push(&[url]);
    let queued = queue.take();
    assert_eq!(queued, vec![path.clone()], "in coda il percorso decodificato");

    let body = incoming::read_files(&queued);
    let (header, files) = unframe(&body);
    assert_eq!(header["name"], "", "{header}");
    let listed = header["files"].as_array().unwrap();
    assert_eq!(listed.len(), 1, "{header}");
    assert_eq!(listed[0]["fileName"], "Ricevuta è pronta.pdf", "{header}");
    assert_eq!(listed[0]["mime"], "application/pdf", "{header}");
    assert_eq!(listed[0]["bytes"], pdf.len() as u64, "{header}");
    assert_eq!(files, vec![pdf.as_slice()], "i byte del file intatti");
    // Leggere non toglie il file
    assert_eq!(fs::read(&path).unwrap(), pdf);
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC2
#[test]
fn file_aperti_presi_una_volta() {
    let dir = temp_dir("incoming-una-volta");
    fs::create_dir_all(&dir).unwrap();
    let first = content(1);
    let second = content(2);
    let a = write(&dir, "Primo.pdf", &first);
    let b = write(&dir, "Foto.jpg", &second);

    let queue = Incoming::default();
    // Due arrivi separati, come due «Apri con» di fila
    queue.push(&[url_of(&a)]);
    queue.push(&[url_of(&b)]);

    let body = take_all(&queue);
    let (header, files) = unframe(&body);
    assert_eq!(header["name"], "", "{header}");
    assert_eq!(names(&header), ["Primo.pdf", "Foto.jpg"], "nell'ordine di arrivo");
    let listed = header["files"].as_array().unwrap();
    assert_eq!(listed[0]["mime"], "application/pdf", "{header}");
    assert_eq!(listed[1]["mime"], "image/jpeg", "{header}");
    assert_eq!(files, vec![first.as_slice(), second.as_slice()]);

    // La coda è vuota: la chiamata dopo non restituisce niente
    assert!(queue.take().is_empty(), "la coda va svuotata");
    let body = take_all(&queue);
    let (header, files) = unframe(&body);
    assert_eq!(names(&header), Vec::<String>::new(), "{header}");
    assert!(files.is_empty());
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC3
#[test]
fn file_aperti_illeggibili_saltati() {
    let dir = temp_dir("incoming-illeggibili");
    fs::create_dir_all(&dir).unwrap();
    // Oltre 200 MB, sia in MB sia in MiB: si salta anche se viene prima
    let huge = sparse(&dir, "Enorme.pdf", 220_000_000);
    let good = content(1);
    let a = write(&dir, "Buono.pdf", &good);
    let folder = dir.join("Cartella.pdf");
    fs::create_dir_all(&folder).unwrap();
    let gone = write(&dir, "Sparito.pdf", &content(2));
    let other = content(3);
    let b = write(&dir, "Altro.png", &other);

    let queue = Incoming::default();
    queue.push(&[
        url_of(&huge),
        Url::parse("https://example.com/Ricevuta.pdf").unwrap(),
        url_of(&a),
        url_of(&folder),
        url_of(&gone),
        url_of(&b),
    ]);
    // Il file c'era quando è arrivato, non c'è più quando si legge
    fs::remove_file(&gone).unwrap();

    let body = take_all(&queue);
    let (header, files) = unframe(&body);
    assert_eq!(
        names(&header),
        ["Buono.pdf", "Altro.png"],
        "gli altri restano, in ordine"
    );
    let listed = header["files"].as_array().unwrap();
    assert_eq!(listed[0]["mime"], "application/pdf", "{header}");
    assert_eq!(listed[1]["mime"], "image/png", "{header}");
    assert_eq!(files, vec![good.as_slice(), other.as_slice()]);
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC4
#[test]
fn file_aperti_al_massimo_quaranta() {
    let dir = temp_dir("incoming-quaranta");
    fs::create_dir_all(&dir).unwrap();
    let paths: Vec<PathBuf> = (1..=45)
        .map(|n| write(&dir, &format!("Pagina {n:02}.pdf"), &content(n)))
        .collect();
    let urls: Vec<Url> = paths.iter().map(|p| url_of(p)).collect();

    let queue = Incoming::default();
    // 45 file in due arrivi
    queue.push(&urls[..12]);
    queue.push(&urls[12..]);

    let body = take_all(&queue);
    let (header, files) = unframe(&body);
    let expected: Vec<String> = (1..=40).map(|n| format!("Pagina {n:02}.pdf")).collect();
    assert_eq!(names(&header), expected, "i primi 40, nell'ordine di arrivo");
    let wanted: Vec<Vec<u8>> = (1..=40).map(content).collect();
    let wanted: Vec<&[u8]> = wanted.iter().map(Vec::as_slice).collect();
    assert_eq!(files, wanted);
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC5
#[test]
fn file_aperti_al_massimo_200_mb_in_tutto() {
    let dir = temp_dir("incoming-200mb");
    fs::create_dir_all(&dir).unwrap();
    let small = content(1);
    let a = write(&dir, "Piccolo.pdf", &small);
    // Ognuno sotto i 200 MB; i primi due insieme ci stanno (circa 126 MB),
    // con il terzo o il quarto si va oltre 209 MB (200 MiB)
    let b = sparse(&dir, "Grande.pdf", 120 * MIB);
    let c = sparse(&dir, "Troppo.pdf", 90 * MIB);
    let d = sparse(&dir, "Ancora.pdf", 85 * MIB);

    let queue = Incoming::default();
    queue.push(&[url_of(&a), url_of(&b), url_of(&c), url_of(&d)]);

    let body = take_all(&queue);
    let (header, files) = unframe(&body);
    assert_eq!(names(&header), ["Piccolo.pdf", "Grande.pdf"], "i primi che ci stanno");
    assert_eq!(files[0], small.as_slice());
    assert_eq!(files[1].len() as u64, 120 * MIB, "il file grande intero");
    assert!(
        files[1].iter().all(|&byte| byte == 0),
        "un file sparso si legge come zeri"
    );
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC6
#[test]
fn file_aperti_solo_dalla_coda() {
    // Il comando c'è, è registrato e non riceve argomenti dall'interfaccia:
    // solo quello che Tauri inietta (lo stato dell'app)
    let _take_opened_documents = crate::commands::mac::take_opened_documents;
    let lib = include_str!("lib.rs");
    assert!(
        lib.contains("commands::mac::take_opened_documents"),
        "commands::mac::take_opened_documents va registrato in generate_handler! di lib.rs"
    );
    assert!(
        lib.contains("RunEvent::Opened"),
        "la coda si riempie da RunEvent::Opened, in lib.rs"
    );
    let mac = include_str!("commands/mac.rs");
    for param in params(mac, "take_opened_documents") {
        assert!(
            ["State<", "AppHandle", "Window", "Webview"]
                .iter()
                .any(|injected| param.contains(injected)),
            "take_opened_documents non riceve argomenti dall'interfaccia: {param}"
        );
    }

    // Un file sul disco che il Mac non ha consegnato non c'entra
    let dir = temp_dir("incoming-solo-coda");
    fs::create_dir_all(&dir).unwrap();
    write(&dir, "Non consegnato.pdf", &content(1));

    let queue = Incoming::default();
    assert!(queue.take().is_empty(), "una coda nuova è vuota");
    let body = take_all(&queue);
    let (header, files) = unframe(&body);
    assert_eq!(header["name"], "", "{header}");
    assert_eq!(names(&header), Vec::<String>::new(), "zero file: {header}");
    assert!(files.is_empty());
    let _ = fs::remove_dir_all(&dir);
}
