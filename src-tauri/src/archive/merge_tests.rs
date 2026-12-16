//! Unisci (lotto 5, T6): `Archive::merge_documents(ids, name, now_ms)`
//! mette in un PDF nuovo le pagine dei documenti scelti, nell'ordine degli
//! `ids`, e lo aggiunge all'indice come scansione PDF.
//!
//! - i PDF (scansioni dell'app, stampe di PDF fatti da altri programmi) si
//!   uniscono con `lopdf`, così il testo resta estraibile;
//! - i JPEG (scansioni JPEG, stampe JPEG) si impaginano prima con
//!   `pdf::write_pdf`, con i dpi della voce o, se valgono 0 come per le
//!   stampe, quelli del JPEG, con ripiego a `recover::DEFAULT_DPI`;
//! - ogni errore lascia l'archivio com'era, senza file nuovi;
//! - i documenti di partenza non si toccano.
//!
//! Ogni prova lavora su un archivio vero in una cartella temporanea e
//! legge il PDF unito con `lopdf`.

use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::Hasher;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

use lopdf::{Document, Object, ObjectId};
use serde_json::{Value, json};

use super::recover::DEFAULT_DPI;
use super::testing::{PAGE, temp_dir};
use super::{Archive, ArchiveEntry, ArchiveError, SaveFormat, ScanMeta};
use crate::escl::ScanColor;
use crate::pdf;

/// Il PDF con testo fatto da un altro programma (cupsfilter del Mac): una
/// pagina con questa frase.
const TESTO: &[u8] = include_bytes!("../../tests/fixtures/testo.pdf");
const FRASE: &str = "Prova di unione PrintDesk";
const NOW: u64 = 1_800_000_000_000;
const MIB: u64 = 1024 * 1024;

// ---------------------------------------------------------------------------
// Aiuti

/// Un JPEG a tinta unita di `w`×`h` pixel; con `dpi` la densità nel JFIF,
/// senza nessuna densità in pollici.
fn jpeg(w: u32, h: u32, dpi: Option<u16>) -> Vec<u8> {
    use image::codecs::jpeg::{JpegEncoder, PixelDensity};
    let image = image::RgbImage::from_pixel(w, h, image::Rgb([90, 140, 200]));
    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, 80);
    if let Some(dpi) = dpi {
        encoder.set_pixel_density(PixelDensity::dpi(dpi));
    }
    encoder.encode_image(&image::DynamicImage::ImageRgb8(image)).unwrap();
    out
}

fn scan(
    archive: &Archive,
    pages: &[&[u8]],
    name: &str,
    format: SaveFormat,
    dpi: u32,
    color: ScanColor,
) -> ArchiveEntry {
    let mut spool = archive.spool().unwrap();
    for page in pages {
        spool.add(page).unwrap();
    }
    let meta = ScanMeta {
        name: name.into(),
        format,
        resolution: dpi,
        color,
        page_pixels: (620, 877),
    };
    archive.save(spool, &meta, NOW - 1000).unwrap()
}

/// Il corpo di `archive_print`: lunghezza dell'intestazione (u32 little
/// endian), intestazione JSON, file, miniatura.
fn print(archive: &Archive, name: &str, file_name: &str, file: &[u8], color: bool) -> ArchiveEntry {
    let thumb = jpeg(40, 30, None);
    let settings = json!({
        "version": 1,
        "settings": {
            "media": "iso_a4_210x297mm",
            "mediaType": "stationery",
            "quality": "normal",
            "color": color,
            "copies": 1,
            "borderless": false,
            "duplex": false
        },
        "pages": [1],
        "order": [0],
        "fit": "fit",
        "turns": {},
        "duplex": false
    });
    let header = json!({
        "name": name,
        "fileName": file_name,
        "settings": settings,
        "fileBytes": file.len(),
        "thumbnailBytes": thumb.len()
    })
    .to_string();
    let mut body = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    body.extend_from_slice(header.as_bytes());
    body.extend_from_slice(file);
    body.extend_from_slice(&thumb);
    archive.save_print(&body, NOW - 500).unwrap()
}

fn merge(archive: &Archive, ids: &[&str], name: &str) -> Result<ArchiveEntry, ArchiveError> {
    let ids: Vec<String> = ids.iter().map(|id| (*id).to_string()).collect();
    archive.merge_documents(&ids, name, NOW)
}

/// La voce come la riceve l'interfaccia.
fn wire(entry: &ArchiveEntry) -> Value {
    serde_json::to_value(entry).unwrap()
}

/// Il PDF unito, letto con `lopdf`, dopo i controlli sulla voce che valgono
/// per ogni unione riuscita.
fn merged(dir: &Path, entry: &ArchiveEntry, name: &str, pages: u32) -> Document {
    assert_eq!(entry.name, name);
    assert_eq!(wire(entry)["kind"], "scan", "{:?}", wire(entry));
    assert_eq!(entry.format, SaveFormat::Pdf);
    assert_eq!(entry.pages, pages);
    assert_eq!(entry.created_at, NOW);
    assert_eq!(entry.files.len(), 1, "{:?}", entry.files);
    let file = &entry.files[0];
    assert!(!file.contains('/') && file.ends_with(".pdf"), "{file}");
    let data = fs::read(dir.join(file)).unwrap();
    assert!(data.starts_with(b"%PDF-"));
    assert_eq!(entry.bytes, data.len() as u64);
    let doc = Document::load_mem(&data).unwrap();
    assert!(!doc.is_encrypted());
    assert_eq!(doc.get_pages().len(), pages as usize);
    doc
}

/// Un valore, seguendo il riferimento se lo è.
fn resolve<'a>(doc: &'a Document, object: &'a Object) -> &'a Object {
    doc.dereference(object).unwrap().1
}

/// Le misure della pagina in punti (larghezza, altezza), dal suo
/// `/MediaBox` o da quello ereditato dai nodi `Pages` sopra.
fn page_size(doc: &Document, page: ObjectId) -> (f32, f32) {
    let mut id = page;
    loop {
        let dict = doc.get_dictionary(id).unwrap();
        if let Ok(object) = dict.get(b"MediaBox") {
            let values: Vec<f32> = resolve(doc, object)
                .as_array()
                .unwrap()
                .iter()
                .map(|v| resolve(doc, v).as_float().unwrap())
                .collect();
            assert_eq!(values.len(), 4, "{values:?}");
            return (values[2] - values[0], values[3] - values[1]);
        }
        id = dict
            .get(b"Parent")
            .and_then(Object::as_reference)
            .unwrap_or_else(|_| panic!("la pagina {page:?} non ha un /MediaBox"));
    }
}

/// Le misure di ogni pagina, in ordine.
fn sizes(doc: &Document) -> Vec<(f32, f32)> {
    doc.get_pages().values().map(|id| page_size(doc, *id)).collect()
}

/// La misura in punti di un JPEG di `w`×`h` pixel a `dpi`.
fn points(w: u32, h: u32, dpi: u32) -> (f32, f32) {
    (w as f32 * 72.0 / dpi as f32, h as f32 * 72.0 / dpi as f32)
}

fn assert_sizes(got: &[(f32, f32)], want: &[(f32, f32)]) {
    let close = got.len() == want.len()
        && got
            .iter()
            .zip(want)
            .all(|(g, w)| (g.0 - w.0).abs() < 0.1 && (g.1 - w.1).abs() < 0.1);
    assert!(close, "pagine {got:?}, attese {want:?}");
}

/// Il testo di una pagina, con gli spazi ridotti a uno.
fn text(doc: &Document, page: u32) -> String {
    let raw = doc.extract_text(&[page]).unwrap();
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Il PDF di prova con `/Resources` spostato dalla pagina al nodo `Pages`,
/// da cui la pagina lo eredita.
fn testo_con_risorse_ereditate() -> Vec<u8> {
    let mut doc = Document::load_mem(TESTO).unwrap();
    let page = *doc.get_pages().get(&1).unwrap();
    let dict = doc.get_dictionary(page).unwrap();
    let resources = dict.get(b"Resources").unwrap().clone();
    let parent = dict.get(b"Parent").unwrap().as_reference().unwrap();
    doc.get_dictionary_mut(page).unwrap().remove(b"Resources");
    doc.get_dictionary_mut(parent).unwrap().set("Resources", resources);
    let mut out = Vec::new();
    doc.save_to(&mut out).unwrap();
    out
}

/// Un PDF scritto a mano: gli oggetti in ordine (`1 0 obj`, `2 0 obj`…),
/// `trailer` aggiunto al dizionario del trailer. Con `hole` l'ultimo
/// oggetto è un flusso di tanti byte nulli, lasciati come buco nel file
/// (file sparso): il PDF è valido e grande, ma non occupa il disco.
fn write_hand_pdf(path: &Path, objects: &[&str], trailer: &str, hole: u64) {
    /// Scrive e restituisce la posizione dopo i byte scritti.
    fn put(file: &mut fs::File, bytes: &[u8]) -> u64 {
        file.write_all(bytes).unwrap();
        file.stream_position().unwrap()
    }
    let mut file = fs::File::create(path).unwrap();
    let mut offsets = Vec::new();
    let mut end = put(&mut file, b"%PDF-1.4\n");
    for (n, body) in objects.iter().enumerate() {
        offsets.push(end);
        end = put(&mut file, format!("{} 0 obj\n{body}\nendobj\n", n + 1).as_bytes());
    }
    let mut count = objects.len();
    if hole > 0 {
        count += 1;
        offsets.push(end);
        put(
            &mut file,
            format!("{count} 0 obj\n<< /Length {hole} >>\nstream\n").as_bytes(),
        );
        file.seek(SeekFrom::Current(i64::try_from(hole).unwrap())).unwrap();
        end = put(&mut file, b"\nendstream\nendobj\n");
    }
    let mut tail = format!("xref\n0 {}\n0000000000 65535 f \n", count + 1);
    for offset in &offsets {
        tail.push_str(&format!("{offset:010} 00000 n \n"));
    }
    tail.push_str(&format!(
        "trailer\n<< /Size {} /Root 1 0 R {trailer} >>\nstartxref\n{end}\n%%EOF\n",
        count + 1
    ));
    put(&mut file, tail.as_bytes());
    file.sync_all().unwrap();
}

const CATALOG: &str = "<< /Type /Catalog /Pages 2 0 R >>";
const PAGES: &str = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
const BLANK_PAGE: &str = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>";

/// Un PDF cifrato con una password che non è vuota: `lopdf` lo apre ma
/// non lo decifra.
fn write_encrypted_pdf(path: &Path) {
    let encrypt = format!(
        "<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <{}> /U <{}> >>",
        "11".repeat(32),
        "22".repeat(32)
    );
    let id = "33".repeat(16);
    write_hand_pdf(
        path,
        &[CATALOG, PAGES, BLANK_PAGE, &encrypt],
        &format!("/Encrypt 4 0 R /ID [<{id}> <{id}>]"),
        0,
    );
}

/// Ogni file della cartella, ricorsivo e senza seguire i collegamenti:
/// percorso relativo, misura e impronta del contenuto (letto a pezzi: ci
/// sono file da decine di MB).
fn files(dir: &Path) -> Vec<(String, u64, u64)> {
    fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, u64, u64)>) {
        for item in fs::read_dir(dir).unwrap().flatten() {
            let path = item.path();
            let meta = path.symlink_metadata().unwrap();
            if meta.is_dir() {
                walk(root, &path, out);
                continue;
            }
            let rel = path.strip_prefix(root).unwrap().to_string_lossy().into_owned();
            let mut hasher = DefaultHasher::new();
            if meta.is_file() {
                let mut file = fs::File::open(&path).unwrap();
                let mut buf = vec![0u8; MIB as usize];
                loop {
                    let n = file.read(&mut buf).unwrap();
                    if n == 0 {
                        break;
                    }
                    hasher.write(&buf[..n]);
                }
            } else {
                hasher.write(fs::read_link(&path).unwrap().to_string_lossy().as_bytes());
            }
            out.push((rel, meta.len(), hasher.finish()));
        }
    }
    let mut out = Vec::new();
    walk(dir, dir, &mut out);
    out.sort();
    out
}

// ---------------------------------------------------------------------------
// T6/AC1

#[test]
fn merge_due_scansioni_pdf() {
    let dir = temp_dir("merge-ac1");
    let archive = Archive::open(dir.clone());
    let (wide, tall) = (jpeg(200, 100, Some(150)), jpeg(100, 200, Some(150)));
    let first = scan(
        &archive,
        &[&wide, &tall],
        "Prima",
        SaveFormat::Pdf,
        150,
        ScanColor::Gray,
    );
    let second = scan(&archive, &[PAGE], "Seconda", SaveFormat::Pdf, 75, ScanColor::Color);
    let page = pdf::jpeg_info(PAGE).unwrap();

    let entry = merge(&archive, &[&first.id, &second.id], "Unione").unwrap();

    let doc = merged(&dir, &entry, "Unione", 3);
    // Le pagine della prima, poi quella della seconda
    assert_sizes(
        &sizes(&doc),
        &[
            points(200, 100, 150),
            points(100, 200, 150),
            points(page.width, page.height, 75),
        ],
    );
    // Risoluzione e colore dal primo documento
    assert_eq!(entry.resolution, 150);
    assert_eq!(entry.color, ScanColor::Gray);
    assert_ne!(entry.id, first.id);
    assert_ne!(entry.id, second.id);

    // Nell'indice, anche dopo aver riaperto l'archivio
    let listed = Archive::open(dir.clone()).list_documents().unwrap();
    assert_eq!(listed.len(), 3, "{listed:?}");
    assert_eq!(listed.iter().find(|e| e.id == entry.id), Some(&entry));

    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// T6/AC2

#[test]
fn merge_jpeg_e_pdf() {
    let dir = temp_dir("merge-ac2");
    let archive = Archive::open(dir.clone());
    // Scansione JPEG di due pagine a 150 dpi: i JPEG dicono 600, vale la voce
    let (wide, tall) = (jpeg(200, 100, Some(600)), jpeg(100, 200, Some(600)));
    let jpeg_scan = scan(
        &archive,
        &[&wide, &tall],
        "Foto",
        SaveFormat::Jpeg,
        150,
        ScanColor::Gray,
    );
    assert_eq!(jpeg_scan.files.len(), 2, "{:?}", jpeg_scan.files);
    let pdf_scan = scan(&archive, &[PAGE], "Lettera", SaveFormat::Pdf, 75, ScanColor::Color);
    // Stampe JPEG: la voce ha 0 dpi. La prima dice 75 dpi nel JFIF, la
    // seconda non dice niente
    let with_dpi = print(&archive, "Biglietto", "biglietto.jpg", PAGE, true);
    let no_dpi_file = jpeg(300, 150, None);
    assert_eq!(pdf::jpeg_info(&no_dpi_file).unwrap().dpi, None);
    let no_dpi = print(&archive, "Etichetta", "etichetta.jpg", &no_dpi_file, true);
    assert_eq!(with_dpi.resolution, 0);
    assert_eq!(no_dpi.resolution, 0);
    let page = pdf::jpeg_info(PAGE).unwrap();
    assert_eq!(page.dpi, Some(75));

    let entry = merge(
        &archive,
        &[&jpeg_scan.id, &pdf_scan.id, &with_dpi.id, &no_dpi.id],
        "Raccolta",
    )
    .unwrap();

    let doc = merged(&dir, &entry, "Raccolta", 5);
    assert_sizes(
        &sizes(&doc),
        &[
            // I file della scansione JPEG nel loro ordine, ai dpi della voce
            points(200, 100, 150),
            points(100, 200, 150),
            // La scansione PDF com'era
            points(page.width, page.height, 75),
            // Le stampe JPEG ai dpi del JPEG, o a quelli di ripiego
            points(page.width, page.height, 75),
            points(300, 150, DEFAULT_DPI),
        ],
    );
    assert_eq!(entry.resolution, 150);
    assert_eq!(entry.color, ScanColor::Gray);

    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// T6/AC3

#[test]
fn merge_pdf_esterno_mantiene_il_testo() {
    // La prova: il PDF fatto da cupsfilter ha il testo, e la misura della
    // pagina sta nel nodo `Pages`, da cui la pagina la eredita
    let source = Document::load_mem(TESTO).unwrap();
    assert_eq!(source.get_pages().len(), 1);
    assert!(text(&source, 1).contains(FRASE), "{}", text(&source, 1));
    let inherited = testo_con_risorse_ereditate();
    let variant = Document::load_mem(&inherited).unwrap();
    assert!(text(&variant, 1).contains(FRASE), "{}", text(&variant, 1));

    let dir = temp_dir("merge-ac3");
    let archive = Archive::open(dir.clone());
    let external = print(&archive, "Lettera esterna", "testo.pdf", TESTO, true);
    assert_eq!(external.resolution, 0);
    let pdf_scan = scan(&archive, &[PAGE], "Ricevuta", SaveFormat::Pdf, 75, ScanColor::Gray);
    let shared = print(&archive, "Risorse comuni", "comuni.pdf", &inherited, false);

    let entry = merge(&archive, &[&external.id, &pdf_scan.id, &shared.id], "Pratica").unwrap();

    let doc = merged(&dir, &entry, "Pratica", 3);
    // Il testo resta estraibile, anche quando le risorse erano ereditate
    assert!(text(&doc, 1).contains(FRASE), "pagina 1: {}", text(&doc, 1));
    assert!(text(&doc, 3).contains(FRASE), "pagina 3: {}", text(&doc, 3));
    // Ogni pagina ha le sue misure: 612×792 ereditate per il PDF esterno
    let page = pdf::jpeg_info(PAGE).unwrap();
    assert_sizes(
        &sizes(&doc),
        &[(612.0, 792.0), points(page.width, page.height, 75), (612.0, 792.0)],
    );
    // Il primo documento è una stampa: 0 dpi diventano quelli di ripiego
    assert_eq!(entry.resolution, DEFAULT_DPI);
    assert_eq!(entry.color, ScanColor::Color);

    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// T6/AC4

#[test]
fn merge_errori_senza_avanzi() {
    let dir = temp_dir("merge-ac4");
    let archive = Archive::open(dir.clone());
    let first = scan(&archive, &[PAGE], "Prima", SaveFormat::Pdf, 75, ScanColor::Color);
    let second = scan(
        &archive,
        &[PAGE, PAGE],
        "Seconda",
        SaveFormat::Pdf,
        75,
        ScanColor::Color,
    );
    let photo = scan(&archive, &[PAGE], "Foto", SaveFormat::Jpeg, 75, ScanColor::Color);
    let broken = scan(&archive, &[PAGE], "Rotta", SaveFormat::Pdf, 75, ScanColor::Color);
    let locked = scan(&archive, &[PAGE], "Chiusa", SaveFormat::Pdf, 75, ScanColor::Color);
    // Un PDF che non si legge, uno cifrato
    fs::write(dir.join(&broken.files[0]), b"%PDF-1.4\nrotto\n%%EOF\n").unwrap();
    write_encrypted_pdf(&dir.join(&locked.files[0]));
    archive.list_documents().unwrap();
    let before = files(&dir);
    let entries = archive.list_documents().unwrap();
    assert_eq!(entries.len(), 5);

    let check = |what: &str, result: Result<ArchiveEntry, ArchiveError>| {
        assert!(result.is_err(), "{what}: {result:?}");
        assert_eq!(files(&dir), before, "{what}: l'archivio è cambiato");
        assert_eq!(
            archive.list_documents().unwrap(),
            entries,
            "{what}: l'indice è cambiato"
        );
        result.unwrap_err()
    };
    let ok = [first.id.as_str(), second.id.as_str()];

    // Id sconosciuto, anche insieme a documenti veri
    let err = check("id sconosciuto", merge(&archive, &[&first.id, "1-999"], "Unione"));
    assert!(matches!(err, ArchiveError::NotFound), "{err:?}");
    check("id manomesso", merge(&archive, &[&first.id, "../index"], "Unione"));
    // Meno di 2 documenti
    check("nessun id", merge(&archive, &[], "Unione"));
    check("un solo id", merge(&archive, &[&first.id], "Unione"));
    // PDF illeggibile o cifrato, anche dopo documenti buoni
    check(
        "PDF illeggibile",
        merge(&archive, &[&first.id, &photo.id, &broken.id], "Unione"),
    );
    check("PDF cifrato", merge(&archive, &[&first.id, &locked.id], "Unione"));
    // Nome non valido
    for name in ["", "   ", "a/b", ".nascosto", &"x".repeat(300)] {
        let err = check(&format!("nome {name:?}"), merge(&archive, &ok, name));
        assert!(matches!(err, ArchiveError::InvalidName), "{name:?}: {err:?}");
    }
    // Nome già usato da un altro documento, anche con maiuscole diverse
    for name in ["Foto", "Prima", "PRIMA"] {
        let err = check(&format!("nome {name:?}"), merge(&archive, &ok, name));
        assert!(matches!(err, ArchiveError::NameTaken), "{name:?}: {err:?}");
    }

    // Più di 200 MB in tutto: tre PDF validi da 70 MiB, ognuno sotto i
    // 100 MB
    let big: Vec<ArchiveEntry> = ["Grande 1", "Grande 2", "Grande 3"]
        .iter()
        .map(|name| {
            let entry = scan(&archive, &[PAGE], name, SaveFormat::Pdf, 75, ScanColor::Color);
            write_hand_pdf(&dir.join(&entry.files[0]), &[CATALOG, PAGES, BLANK_PAGE], "", 70 * MIB);
            entry
        })
        .collect();
    let readable = Document::load(dir.join(&big[0].files[0])).unwrap();
    assert_eq!(readable.get_pages().len(), 1);
    drop(readable);
    archive.list_documents().unwrap();
    let before = files(&dir);
    let entries = archive.list_documents().unwrap();
    let ids: Vec<&str> = big.iter().map(|e| e.id.as_str()).collect();
    let result = merge(&archive, &ids, "Troppo grande");
    assert!(result.is_err(), "oltre 200 MB: {result:?}");
    assert_eq!(files(&dir), before, "oltre 200 MB: l'archivio è cambiato");
    assert_eq!(archive.list_documents().unwrap(), entries);

    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// T6/AC5

#[test]
fn merge_non_tocca_gli_originali() {
    let dir = temp_dir("merge-ac5");
    let archive = Archive::open(dir.clone());
    let pdf_scan = scan(
        &archive,
        &[PAGE, PAGE],
        "Contratto",
        SaveFormat::Pdf,
        75,
        ScanColor::Color,
    );
    let jpeg_scan = scan(&archive, &[PAGE, PAGE], "Pagine", SaveFormat::Jpeg, 75, ScanColor::Gray);
    let pdf_print = print(&archive, "Esterno", "testo.pdf", TESTO, false);
    let jpeg_print = print(&archive, "Immagine", "immagine.jpg", PAGE, true);
    archive.list_documents().unwrap();
    let files_before = files(&dir);
    let entries_before = archive.list_documents().unwrap();

    let ids = [&pdf_scan.id, &jpeg_scan.id, &pdf_print.id, &jpeg_print.id];
    let entry = merge(&archive, &ids.map(String::as_str), "Tutto").unwrap();
    assert_eq!(entry.pages, 6);

    // Ogni file di prima è ancora lì, uguale; cambia solo l'indice
    let files_after = files(&dir);
    for file in files_before.iter().filter(|f| f.0 != "index.json") {
        assert!(files_after.contains(file), "{} è cambiato o sparito", file.0);
    }
    // Le voci di prima sono uguali, più quella nuova
    let entries_after = archive.list_documents().unwrap();
    assert_eq!(entries_after.len(), entries_before.len() + 1);
    for before in &entries_before {
        assert_eq!(entries_after.iter().find(|e| e.id == before.id), Some(before));
    }
    assert!(entries_after.contains(&entry));
    // E si uniscono ancora: niente è stato spostato o consumato
    let again = merge(&archive, &ids.map(String::as_str), "Tutto di nuovo").unwrap();
    assert_eq!(again.pages, 6);

    let _ = fs::remove_dir_all(&dir);
}
