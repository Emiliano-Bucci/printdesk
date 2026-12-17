//! Leggere i file di un documento e salvare pagine nuove (lotto 3, T1).
//!
//! - `Archive::read_document(id)` (dietro il comando `read_document`)
//!   restituisce i file del documento in una busta come quella di
//!   `document_file`: 4 byte con la lunghezza dell'intestazione (u32 little
//!   endian), l'intestazione JSON `{ name, files: [{ fileName, mime, bytes
//!   }] }`, poi i byte di ogni file uno dopo l'altro, nell'ordine
//!   dell'intestazione (che è quello dell'indice). Un id sconosciuto, o un
//!   documento senza più file, dà `not-found`.
//! - `Archive::save_pages(body, now_ms)` (dietro il comando `save_pages`,
//!   corpo `InvokeBody::Raw` come `archive_print`) riceve 4 byte con la
//!   lunghezza dell'intestazione, l'intestazione JSON `{ name, dpi, pages:
//!   [lunghezza di ogni pagina] }` e poi i byte delle pagine JPEG; scrive
//!   `<nome>.pdf` con `pdf::write_pdf` e aggiunge all'indice una voce
//!   `kind: "scan"`. Una busta o pagine non valide danno `invalid-pages`,
//!   un nome non valido `invalid-name`; in entrambi i casi l'archivio resta
//!   com'era.
//!
//! Ogni prova lavora su un archivio vero in una cartella temporanea.

use std::fs;
use std::path::Path;

use lopdf::{Document, Object};
use serde_json::{Value, json};

use super::testing::{PAGE, temp_dir};
use super::{Archive, ArchiveEntry, SaveFormat, ScanMeta, index, names};
use crate::escl::ScanColor;

const NOW: u64 = 1_800_000_000_000;
const MB: usize = 1024 * 1024;

// ---------------------------------------------------------------------------
// Aiuti

/// Un JPEG a tinta unita di `w`×`h` pixel, del colore `rgb`.
fn jpeg(w: u32, h: u32, rgb: [u8; 3]) -> Vec<u8> {
    let image = image::RgbImage::from_pixel(w, h, image::Rgb(rgb));
    let mut out = Vec::new();
    image::DynamicImage::ImageRgb8(image)
        .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80))
        .unwrap();
    out
}

/// Una scansione salvata come la salva l'app, a 75 dpi.
fn scan(archive: &Archive, pages: &[&[u8]], name: &str, format: SaveFormat, now: u64) -> ArchiveEntry {
    let mut spool = archive.spool().unwrap();
    for page in pages {
        spool.add(page).unwrap();
    }
    let meta = ScanMeta {
        name: name.into(),
        format,
        resolution: 75,
        color: ScanColor::Color,
        page_pixels: (620, 877),
    };
    archive.save(spool, &meta, now).unwrap()
}

/// Una stampa archiviata con `archive_print`.
fn print(archive: &Archive, name: &str, file_name: &str, file: &[u8], now: u64) -> ArchiveEntry {
    let thumb = jpeg(40, 30, [200, 30, 30]);
    let settings = json!({
        "version": 1,
        "settings": { "media": "iso_a4_210x297mm", "color": true, "copies": 1 },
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
    archive.save_print(&body, now).unwrap()
}

/// La busta: lunghezza dell'intestazione, intestazione, poi i pezzi.
fn framed(header: &[u8], parts: &[&[u8]]) -> Vec<u8> {
    let mut body = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    body.extend_from_slice(header);
    for part in parts {
        body.extend_from_slice(part);
    }
    body
}

/// L'intestazione di `save_pages` con le lunghezze vere delle pagine.
fn pages_header(name: &str, dpi: u32, pages: &[&[u8]]) -> Value {
    let lengths: Vec<usize> = pages.iter().map(|p| p.len()).collect();
    json!({ "name": name, "dpi": dpi, "pages": lengths })
}

/// Il corpo completo di `save_pages`.
fn pages_body(name: &str, dpi: u32, pages: &[&[u8]]) -> Vec<u8> {
    framed(pages_header(name, dpi, pages).to_string().as_bytes(), pages)
}

/// Apre la busta di `read_document`: intestazione e, per ogni file
/// dell'intestazione, i suoi byte. La busta deve finire esattamente con
/// l'ultimo file.
fn unframe(body: &[u8]) -> (Value, Vec<Vec<u8>>) {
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
        out.push(part.to_vec());
        data = rest;
    }
    assert!(data.is_empty(), "{} byte in più in coda alla busta", data.len());
    (header, out)
}

/// La voce come la riceve l'interfaccia.
fn wire(entry: &ArchiveEntry) -> Value {
    serde_json::to_value(entry).unwrap()
}

/// Tutta la cartella, ricorsiva e senza seguire i collegamenti: percorso
/// relativo e contenuto (`<dir>` per le cartelle, `-> destinazione` per i
/// collegamenti).
fn tree(dir: &Path) -> Vec<(String, Vec<u8>)> {
    fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, Vec<u8>)>) {
        for item in fs::read_dir(dir).unwrap().flatten() {
            let path = item.path();
            let rel = path.strip_prefix(root).unwrap().to_string_lossy().into_owned();
            let meta = path.symlink_metadata().unwrap();
            if meta.file_type().is_symlink() {
                let target = fs::read_link(&path).unwrap();
                out.push((rel, format!("-> {}", target.display()).into_bytes()));
            } else if meta.is_dir() {
                out.push((rel, b"<dir>".to_vec()));
                walk(root, &path, out);
            } else {
                out.push((rel, fs::read(&path).unwrap()));
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, dir, &mut out);
    out.sort();
    out
}

/// Il comando esiste ed è registrato in `generate_handler!` di lib.rs.
fn registered(command: &str) {
    let lib = include_str!("../lib.rs");
    let path = format!("commands::archive::{command}");
    assert!(
        lib.contains(&path),
        "{path} va registrato in generate_handler! di lib.rs"
    );
}

/// Un valore, seguendo il riferimento se lo è.
fn resolve<'a>(doc: &'a Document, object: &'a Object) -> &'a Object {
    doc.dereference(object).unwrap().1
}

/// Una pagina del PDF: misure in punti dal `/MediaBox`, e larghezza,
/// altezza e byte dell'unica immagine che disegna.
struct PdfPage {
    size: (f32, f32),
    pixels: (i64, i64),
    image: Vec<u8>,
}

fn pdf_pages(data: &[u8]) -> Vec<PdfPage> {
    let doc = Document::load_mem(data).unwrap();
    doc.get_pages()
        .values()
        .map(|id| {
            let dict = doc.get_dictionary(*id).unwrap();
            let media: Vec<f32> = resolve(&doc, dict.get(b"MediaBox").unwrap())
                .as_array()
                .unwrap()
                .iter()
                .map(|v| resolve(&doc, v).as_float().unwrap())
                .collect();
            assert_eq!(media.len(), 4, "{media:?}");
            let resources = resolve(&doc, dict.get(b"Resources").unwrap()).as_dict().unwrap();
            let xobjects = resolve(&doc, resources.get(b"XObject").unwrap()).as_dict().unwrap();
            assert_eq!(xobjects.len(), 1, "una sola immagine per pagina");
            let (_, image) = xobjects.iter().next().unwrap();
            let stream = resolve(&doc, image).as_stream().unwrap();
            let width = resolve(&doc, stream.dict.get(b"Width").unwrap()).as_i64().unwrap();
            let height = resolve(&doc, stream.dict.get(b"Height").unwrap()).as_i64().unwrap();
            PdfPage {
                size: (media[2] - media[0], media[3] - media[1]),
                pixels: (width, height),
                image: stream.content.clone(),
            }
        })
        .collect()
}

/// La misura in punti di un'immagine di `w`×`h` pixel a `dpi`.
fn points(w: u32, h: u32, dpi: u32) -> (f32, f32) {
    (w as f32 * 72.0 / dpi as f32, h as f32 * 72.0 / dpi as f32)
}

fn close(got: (f32, f32), want: (f32, f32)) -> bool {
    (got.0 - want.0).abs() < 0.1 && (got.1 - want.1).abs() < 0.1
}

// ---------------------------------------------------------------------------
// read_document

/// T1/AC1
#[test]
fn read_document_scansione_jpeg() {
    let _read_document = crate::commands::archive::read_document;
    registered("read_document");

    let dir = temp_dir("pages-read-jpeg");
    let archive = Archive::open(dir.clone());
    let first = jpeg(300, 400, [10, 20, 30]);
    let second = jpeg(320, 240, [200, 100, 50]);
    let third = jpeg(200, 200, [0, 160, 90]);
    let entry = scan(
        &archive,
        &[&first, &second, &third],
        "Contratto",
        SaveFormat::Jpeg,
        1000,
    );
    assert_eq!(entry.files.len(), 3);
    let before = tree(&dir);

    let served: Vec<u8> = archive.read_document(&entry.id).unwrap();
    let (header, files) = unframe(&served);
    assert_eq!(header["name"], "Contratto", "{header}");
    let listed = header["files"].as_array().unwrap();
    assert_eq!(listed.len(), 3, "{header}");
    for (n, (item, rel)) in listed.iter().zip(&entry.files).enumerate() {
        assert_eq!(item["fileName"], rel.as_str(), "pagina {}: {header}", n + 1);
        assert_eq!(item["mime"], "image/jpeg", "pagina {}: {header}", n + 1);
    }
    assert_eq!(files, vec![first.clone(), second.clone(), third.clone()]);
    // Leggere non tocca niente
    assert_eq!(tree(&dir), before);

    // L'ordine è quello dell'indice, non quello dei nomi dei file
    let mut entries: Vec<Value> = serde_json::from_slice(&fs::read(dir.join(index::INDEX)).unwrap()).unwrap();
    let item = entries.iter_mut().find(|e| e["id"] == entry.id.as_str()).unwrap();
    item["files"] = json!([entry.files[2], entry.files[0], entry.files[1]]);
    fs::write(dir.join(index::INDEX), Value::Array(entries).to_string()).unwrap();
    let (header, files) = unframe(&archive.read_document(&entry.id).unwrap());
    let order: Vec<&str> = header["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["fileName"].as_str().unwrap())
        .collect();
    assert_eq!(
        order,
        [
            entry.files[2].as_str(),
            entry.files[0].as_str(),
            entry.files[1].as_str()
        ]
    );
    assert_eq!(files, vec![third, first, second]);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC2
#[test]
fn read_document_scansione_pdf() {
    let dir = temp_dir("pages-read-pdf");
    let archive = Archive::open(dir.clone());
    let entry = scan(&archive, &[PAGE, PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    let on_disk = fs::read(dir.join("Ricevuta.pdf")).unwrap();
    let before = tree(&dir);

    let (header, files) = unframe(&archive.read_document(&entry.id).unwrap());
    assert_eq!(header["name"], "Ricevuta", "{header}");
    let listed = header["files"].as_array().unwrap();
    assert_eq!(listed.len(), 1, "un solo file: {header}");
    assert_eq!(listed[0]["fileName"], "Ricevuta.pdf", "{header}");
    assert_eq!(listed[0]["mime"], "application/pdf", "{header}");
    assert_eq!(listed[0]["bytes"], on_disk.len() as u64, "{header}");
    assert_eq!(files, vec![on_disk]);
    assert_eq!(tree(&dir), before);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC3
#[test]
fn read_document_di_una_stampa() {
    let dir = temp_dir("pages-read-print");
    let archive = Archive::open(dir.clone());
    // Un PDF vero, scritto dall'app in un archivio a parte
    let src_dir = temp_dir("pages-read-print-src");
    let src = Archive::open(src_dir.clone());
    let src_entry = scan(&src, &[PAGE], "Sorgente", SaveFormat::Pdf, 1);
    let pdf = fs::read(src_dir.join(&src_entry.files[0])).unwrap();
    let _ = fs::remove_dir_all(&src_dir);

    let doc = print(&archive, "Bolletta luce", "bolletta-luce.pdf", &pdf, 1000);
    let photo = print(&archive, "Foto", "foto.jpg", PAGE, 2000);
    assert!(
        doc.files[0].starts_with(&format!("stampe/{}/", doc.id)),
        "{:?}",
        doc.files
    );
    let before = tree(&dir);

    let (header, files) = unframe(&archive.read_document(&doc.id).unwrap());
    assert_eq!(header["name"], "Bolletta luce", "{header}");
    let listed = header["files"].as_array().unwrap();
    assert_eq!(
        listed.len(),
        1,
        "solo la copia, senza miniatura né impostazioni: {header}"
    );
    assert_eq!(listed[0]["fileName"], "Bolletta luce.pdf", "{header}");
    assert_eq!(listed[0]["mime"], "application/pdf", "{header}");
    assert_eq!(files, vec![pdf]);

    let (header, files) = unframe(&archive.read_document(&photo.id).unwrap());
    assert_eq!(header["name"], "Foto", "{header}");
    let listed = header["files"].as_array().unwrap();
    assert_eq!(listed.len(), 1, "{header}");
    assert_eq!(listed[0]["fileName"], "Foto.jpg", "{header}");
    assert_eq!(listed[0]["mime"], "image/jpeg", "{header}");
    assert_eq!(files, vec![PAGE.to_vec()]);
    assert_eq!(tree(&dir), before);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC4
#[test]
fn read_document_errori() {
    let dir = temp_dir("pages-read-errors");
    let archive = Archive::open(dir.clone());
    let pdf_scan = scan(&archive, &[PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    let jpeg_scan = scan(&archive, &[PAGE, PAGE], "Contratto", SaveFormat::Jpeg, 2000);
    let photo = print(&archive, "Foto", "foto.jpg", PAGE, 3000);
    let before = tree(&dir);

    // Un id che l'archivio non conosce, o che non è un nome semplice
    for id in ["sconosciuto", "", "..", "../x", "stampe/x"] {
        let err = archive.read_document(id).unwrap_err();
        assert_eq!(err.kind(), "not-found", "{id:?}: {err:?}");
    }
    assert_eq!(tree(&dir), before);

    // I file spariti a mano
    fs::remove_file(dir.join("Ricevuta.pdf")).unwrap();
    assert_eq!(archive.read_document(&pdf_scan.id).unwrap_err().kind(), "not-found");
    for file in &jpeg_scan.files {
        fs::remove_file(dir.join(file)).unwrap();
    }
    assert_eq!(archive.read_document(&jpeg_scan.id).unwrap_err().kind(), "not-found");
    fs::remove_file(dir.join(&photo.files[0])).unwrap();
    assert_eq!(archive.read_document(&photo.id).unwrap_err().kind(), "not-found");

    // Un file sostituito da un collegamento verso fuori non si legge
    #[cfg(unix)]
    {
        let linked = scan(&archive, &[PAGE], "Vera", SaveFormat::Jpeg, 4000);
        let outside = dir.with_extension("pages-read-outside.jpg");
        let secret = jpeg(50, 50, [1, 2, 3]);
        fs::write(&outside, &secret).unwrap();
        let link = dir.join(&linked.files[0]);
        fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        let err = archive.read_document(&linked.id).unwrap_err();
        assert_eq!(err.kind(), "not-found", "{err:?}");
        assert_eq!(fs::read(&outside).unwrap(), secret);
        let _ = fs::remove_file(&outside);
    }
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// save_pages

/// T1/AC5
#[test]
fn save_pages_scrive_un_pdf() {
    let _save_pages = crate::commands::archive::save_pages;
    registered("save_pages");

    let dir = temp_dir("pages-save");
    let archive = Archive::open(dir.clone());
    let original = scan(&archive, &[PAGE], "Contratto", SaveFormat::Jpeg, 1000);
    let first = jpeg(600, 900, [10, 20, 30]);
    let second = jpeg(900, 600, [200, 100, 50]);
    let third = jpeg(300, 300, [0, 160, 90]);
    let pages: [&[u8]; 3] = [&first, &second, &third];

    let entry = archive
        .save_pages(&pages_body("Contratto ritagliato", 150, &pages), NOW)
        .unwrap();
    assert_eq!(entry.name, "Contratto ritagliato");
    assert_eq!(entry.files, ["Contratto ritagliato.pdf"]);
    assert_eq!(wire(&entry)["kind"], "scan", "{}", wire(&entry));
    assert_eq!(wire(&entry)["format"], "pdf", "{}", wire(&entry));
    assert_eq!(entry.format, SaveFormat::Pdf);
    assert_eq!(entry.pages, 3);
    assert_eq!(entry.resolution, 150);
    assert_eq!(entry.created_at, NOW);

    // Il PDF: le pagine nell'ordine dato, con le misure dai dpi
    let data = fs::read(dir.join("Contratto ritagliato.pdf")).unwrap();
    assert!(data.starts_with(b"%PDF-"));
    assert_eq!(entry.bytes, data.len() as u64);
    let got = pdf_pages(&data);
    assert_eq!(got.len(), 3);
    let want = [(600, 900), (900, 600), (300, 300)];
    for (n, (page, (w, h))) in got.iter().zip(want).enumerate() {
        assert!(
            close(page.size, points(w, h, 150)),
            "pagina {}: {:?}, attesa {:?}",
            n + 1,
            page.size,
            points(w, h, 150)
        );
        assert_eq!(page.pixels, (i64::from(w), i64::from(h)), "pagina {}", n + 1);
        assert_eq!(page.image, pages[n], "pagina {}: i byte del JPEG", n + 1);
    }

    // Nell'indice, e nell'elenco, accanto all'originale che resta com'era
    let indexed = index::load(&dir).unwrap().entries;
    assert!(indexed.contains(&entry), "{indexed:?}");
    let list = archive.list().unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0], entry);
    assert_eq!(list[1], original);
    assert_eq!(fs::read(dir.join(&original.files[0])).unwrap(), PAGE);
    let leftovers: Vec<String> = fs::read_dir(&dir)
        .unwrap()
        .flatten()
        .filter_map(|i| i.file_name().into_string().ok())
        .filter(|n| names::is_pdf_temp_name(n) || index::is_temp_name(n))
        .collect();
    assert!(leftovers.is_empty(), "{leftovers:?}");

    // Un nome già usato prende il primo libero, come le scansioni, senza
    // toccare il PDF di prima
    let again = archive
        .save_pages(&pages_body("Contratto ritagliato", 150, &[&first]), NOW + 1)
        .unwrap();
    assert_eq!(again.files, ["Contratto ritagliato (2).pdf"]);
    assert_eq!(again.pages, 1);
    assert_ne!(again.id, entry.id);
    assert_eq!(fs::read(dir.join("Contratto ritagliato.pdf")).unwrap(), data);
    // Anche un file della cartella che l'indice non nomina
    fs::write(dir.join("Altro.pdf"), b"di qualcun altro").unwrap();
    let other = archive
        .save_pages(&pages_body("Altro", 300, &[&second]), NOW + 2)
        .unwrap();
    assert_eq!(other.files, ["Altro (2).pdf"]);
    assert_eq!(other.resolution, 300);
    assert_eq!(fs::read(dir.join("Altro.pdf")).unwrap(), b"di qualcun altro");
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC6
#[test]
fn save_pages_rifiuta_e_non_lascia_avanzi() {
    let dir = temp_dir("pages-invalid");
    let archive = Archive::open(dir.clone());
    // Un archivio con una scansione e una stampa
    scan(&archive, &[PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    print(&archive, "Foto", "foto.jpg", PAGE, 2000);
    let docs = archive.list_documents().unwrap();
    assert_eq!(docs.len(), 2);
    let before = tree(&dir);

    let page = jpeg(120, 160, [90, 140, 200]);
    let good = pages_body("Nuova", 150, &[&page, &page]);
    let with_header = |h: Value, parts: &[&[u8]]| framed(h.to_string().as_bytes(), parts);
    let without = |field: &str| {
        let mut h = pages_header("Nuova", 150, &[&page]);
        h.as_object_mut().unwrap().remove(field);
        with_header(h, &[&page])
    };
    let mut lying_length = good.clone();
    lying_length[..4].copy_from_slice(&u32::MAX.to_le_bytes());
    let mut past_end = good.clone();
    past_end[..4].copy_from_slice(&u32::try_from(good.len()).unwrap().to_le_bytes());
    let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    let text = b"non sono un JPEG".to_vec();
    let many: Vec<&[u8]> = vec![page.as_slice(); 41];
    // Un JPEG valido allungato oltre 30 MB
    let mut huge = page.clone();
    huge.resize(30 * MB + 1, 0);
    // Pagine da 29 MB ciascuna: sette fanno più di 200 MB
    let mut big = page.clone();
    big.resize(29 * MB, 0);
    let heavy: Vec<&[u8]> = vec![big.as_slice(); 7];
    let mut short_page = pages_header("Nuova", 150, &[&page, &page]);
    short_page["pages"][1] = json!(page.len() + 1);
    let mut trailing = good.clone();
    trailing.extend_from_slice(b"avanzo");
    let mut text_lengths = pages_header("Nuova", 150, &[&page]);
    text_lengths["pages"] = json!(["tanti"]);

    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("corpo vuoto", Vec::new()),
        ("corpo troppo corto", vec![1, 0]),
        ("lunghezza dell'intestazione assurda", lying_length),
        ("intestazione oltre la fine del corpo", past_end),
        ("JSON rotto", framed(b"{\"name\": tagliato", &[&page])),
        ("JSON che non è un oggetto", framed(b"[1, 2]", &[&page])),
        ("JSON senza name", without("name")),
        ("JSON senza dpi", without("dpi")),
        ("JSON senza pages", without("pages")),
        ("lunghezze che non sono numeri", with_header(text_lengths, &[&page])),
        ("pagina PNG", pages_body("Nuova", 150, &[&page, &png])),
        ("pagina di testo", pages_body("Nuova", 150, &[&text])),
        ("pagina vuota", pages_body("Nuova", 150, &[&page, &[]])),
        ("nessuna pagina", pages_body("Nuova", 150, &[])),
        ("41 pagine", pages_body("Nuova", 150, &many)),
        ("pagina oltre 30 MB", pages_body("Nuova", 150, &[&huge])),
        ("più di 200 MB in tutto", pages_body("Nuova", 150, &heavy)),
        ("dpi 0", pages_body("Nuova", 0, &[&page])),
        ("dpi 71", pages_body("Nuova", 71, &[&page])),
        ("dpi 1201", pages_body("Nuova", 1201, &[&page])),
        (
            "lunghezza di pagina che non torna",
            with_header(short_page, &[&page, &page]),
        ),
        ("byte in più in coda", trailing),
    ];
    for (label, request) in cases {
        let result = archive.save_pages(&request, NOW);
        let err = result.expect_err(label);
        assert_eq!(err.kind(), "invalid-pages", "{label}: {err}");
        assert!(tree(&dir) == before, "{label}: l'archivio deve restare com'era");
    }
    assert_eq!(archive.list_documents().unwrap(), docs);

    // I limiti stessi si accettano: 72 e 1200 dpi, 40 pagine
    let low = archive.save_pages(&pages_body("Bassa", 72, &[&page]), NOW).unwrap();
    assert_eq!(low.resolution, 72);
    let high = archive.save_pages(&pages_body("Alta", 1200, &[&page]), NOW).unwrap();
    assert_eq!(high.resolution, 1200);
    let forty: Vec<&[u8]> = vec![page.as_slice(); 40];
    let long = archive.save_pages(&pages_body("Lunga", 150, &forty), NOW).unwrap();
    assert_eq!(long.pages, 40);
    // E la busta buona, dopo tutti i rifiuti, si salva
    let saved = archive.save_pages(&good, NOW).unwrap();
    assert_eq!(saved.name, "Nuova");
    assert_eq!(saved.pages, 2);
    assert_eq!(archive.list_documents().unwrap().len(), 6);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC7
#[test]
fn save_pages_nome_non_valido() {
    // L'archivio sta dentro una cartella: niente deve comparire né dentro
    // né accanto
    let base = temp_dir("pages-name");
    let dir = base.join("archivio");
    let archive = Archive::open(dir.clone());
    scan(&archive, &[PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    let before = tree(&base);
    let page = jpeg(120, 160, [90, 140, 200]);

    for name in [
        "",
        "   ",
        "a/b",
        "/assoluto",
        "a\\b",
        "..",
        "../fuori",
        "..\\fuori",
        "su/../giù",
        "..nascosto",
    ] {
        let err = archive
            .save_pages(&pages_body(name, 150, &[&page]), NOW)
            .expect_err(name);
        assert_eq!(err.kind(), "invalid-name", "{name:?}: {err}");
        assert!(tree(&base) == before, "{name:?}: niente di scritto");
    }
    assert!(!base.join("fuori.pdf").exists());
    assert_eq!(archive.list().unwrap().len(), 1);
    let _ = fs::remove_dir_all(&base);
}

/// T1/AC8
#[test]
fn save_pages_ritrovato_dopo_indice_perso() {
    let dir = temp_dir("pages-recover");
    let archive = Archive::open(dir.clone());
    let first = jpeg(600, 900, [10, 20, 30]);
    let second = jpeg(600, 900, [200, 100, 50]);
    let third = jpeg(600, 900, [0, 160, 90]);
    let saved = archive
        .save_pages(
            &pages_body("Contratto ritagliato", 150, &[&first, &second, &third]),
            NOW,
        )
        .unwrap();

    fs::remove_file(dir.join(index::INDEX)).unwrap();
    let archive = Archive::open(dir.clone());
    let list = archive.list().unwrap();
    assert_eq!(list.len(), 1, "{list:?}");
    let found = &list[0];
    assert_eq!(found.name, "Contratto ritagliato");
    assert_eq!(found.files, saved.files);
    assert_eq!(wire(found)["kind"], "scan");
    assert_eq!(found.format, SaveFormat::Pdf);
    assert_eq!(found.pages, 3);
    assert_eq!(found.resolution, 150);
    // E l'indice è di nuovo sul disco
    assert_eq!(index::load(&dir).unwrap().entries.len(), 1);
    let _ = fs::remove_dir_all(&dir);
}

// ===========================================================================
// Lotto 6, T1: salvare in JPEG, sostituire l'originale, esportare.
//
// - `save_pages` accetta `format: "jpeg"` nell'intestazione (senza `format`
//   resta il PDF di sempre) e scrive un JPEG per pagina.
// - `Archive::replace_pages(body)` (dietro il comando `replace_pages`)
//   riceve la busta di `save_pages` con l'intestazione `{ id, dpi, pages }` e
//   riscrive i file della scansione `id` allo stesso nome, tenendo id, nome,
//   data e formato. Restituisce la voce aggiornata.
// - `Archive::export_pages(destinazione, busta)` (dietro `export_document`)
//   riceve l'intestazione `{ name, format, dpi, pages }` e scrive nella
//   destinazione un PDF, il PDF originale così com'è, o i JPEG delle pagine.
//   Restituisce i percorsi scritti.
// - `Archive::suggested_file_name(name, format)` propone un nome di file
//   semplice per la finestra Salva.

use std::path::PathBuf;

use super::ArchiveError;

/// Ripiego finché i metodi nuovi non esistono: tiene compilabili le prove di
/// questo file (gli invarianti devono passare già oggi) e fa fallire quelle
/// nuove per la funzione assente. Quando `Archive` ha i suoi metodi con
/// questi nomi, quelli hanno la precedenza e questo ripiego non si usa più.
#[allow(dead_code)]
trait NotYetImplemented {
    fn replace_pages(&self, _body: &[u8]) -> Result<ArchiveEntry, ArchiveError> {
        unimplemented!("Archive::replace_pages non esiste ancora")
    }
    fn export_pages(_destination: &Path, _body: &[u8]) -> Result<Vec<PathBuf>, ArchiveError> {
        unimplemented!("Archive::export_pages non esiste ancora")
    }
    fn suggested_file_name(_name: &str, _format: SaveFormat) -> String {
        unimplemented!("Archive::suggested_file_name non esiste ancora")
    }
}

impl NotYetImplemented for Archive {}

// ---------------------------------------------------------------------------
// Aiuti del lotto 6

/// Il corpo di `save_pages` con `format` nell'intestazione.
fn pages_body_as(name: &str, dpi: u32, format: &str, pages: &[&[u8]]) -> Vec<u8> {
    let mut header = pages_header(name, dpi, pages);
    header["format"] = json!(format);
    framed(header.to_string().as_bytes(), pages)
}

/// L'intestazione di `replace_pages` con le lunghezze vere delle pagine.
fn replace_header(id: &str, dpi: u32, pages: &[&[u8]]) -> Value {
    let lengths: Vec<usize> = pages.iter().map(|p| p.len()).collect();
    json!({ "id": id, "dpi": dpi, "pages": lengths })
}

/// Il corpo completo di `replace_pages`.
fn replace_body(id: &str, dpi: u32, pages: &[&[u8]]) -> Vec<u8> {
    framed(replace_header(id, dpi, pages).to_string().as_bytes(), pages)
}

/// L'intestazione dell'esportazione con le lunghezze vere delle parti.
fn export_header(name: &str, format: &str, dpi: u32, parts: &[&[u8]]) -> Value {
    let lengths: Vec<usize> = parts.iter().map(|p| p.len()).collect();
    json!({ "name": name, "format": format, "dpi": dpi, "pages": lengths })
}

/// Il corpo completo dell'esportazione.
fn export_body(name: &str, format: &str, dpi: u32, parts: &[&[u8]]) -> Vec<u8> {
    framed(export_header(name, format, dpi, parts).to_string().as_bytes(), parts)
}

/// I file veri al primo livello della cartella, in ordine.
fn top_files(dir: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter(|i| i.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|i| i.file_name().into_string().ok())
        .collect();
    out.sort();
    out
}

/// Il colore del pixel centrale di un JPEG.
fn center_rgb(data: &[u8]) -> [u8; 3] {
    let image = image::load_from_memory(data).expect("un JPEG leggibile").to_rgb8();
    let (w, h) = image.dimensions();
    image.get_pixel(w / 2, h / 2).0
}

/// Due colori vicini, a meno delle perdite del JPEG.
fn near(got: [u8; 3], want: [u8; 3]) -> bool {
    got.iter().zip(want).all(|(g, w)| g.abs_diff(w) <= 24)
}

/// Un PDF vero, scritto dall'app in un archivio a parte.
fn real_pdf(tag: &str, pages: &[&[u8]]) -> Vec<u8> {
    let src_dir = temp_dir(tag);
    let src = Archive::open(src_dir.clone());
    let entry = scan(&src, pages, "Sorgente", SaveFormat::Pdf, 1);
    let pdf = fs::read(src_dir.join(&entry.files[0])).unwrap();
    let _ = fs::remove_dir_all(&src_dir);
    pdf
}

/// Un JPEG con un'intestazione valida (misure leggibili) ma senza i dati
/// dell'immagine: si accetta come pagina, ma non si decodifica, quindi la
/// sua anteprima non si può fare.
fn undecodable_jpeg() -> Vec<u8> {
    let full = jpeg(600, 900, [30, 160, 60]);
    let sos = full
        .windows(2)
        .position(|w| w == [0xFF, 0xDA])
        .expect("un JPEG ha il marcatore SOS");
    full[..sos].to_vec()
}

/// Rende un file immutabile (`chflags uchg`): non si riscrive e niente può
/// prenderne il posto con una rinomina, ma si legge. Torna normale quando
/// la guardia esce di scena, anche se la prova fallisce.
#[cfg(target_os = "macos")]
struct Immutable(PathBuf);

#[cfg(target_os = "macos")]
impl Immutable {
    fn set(path: PathBuf) -> Self {
        let status = std::process::Command::new("chflags")
            .arg("uchg")
            .arg(&path)
            .status()
            .unwrap();
        assert!(status.success(), "chflags uchg {}", path.display());
        Immutable(path)
    }
}

#[cfg(target_os = "macos")]
impl Drop for Immutable {
    fn drop(&mut self) {
        let _ = std::process::Command::new("chflags")
            .arg("nouchg")
            .arg(&self.0)
            .status();
    }
}

// ---------------------------------------------------------------------------
// save_pages in JPEG

/// T1/AC1 (lotto 6)
#[test]
fn salva_pagine_in_jpeg() {
    let dir = temp_dir("pages-save-jpeg");
    let archive = Archive::open(dir.clone());

    // Una pagina: "<nome>.jpg"
    let photo = jpeg(400, 300, [200, 30, 30]);
    let one = archive
        .save_pages(&pages_body_as("Foto", 300, "jpeg", &[&photo]), NOW)
        .unwrap();
    assert_eq!(one.files, ["Foto.jpg"], "{}", wire(&one));
    assert_eq!(wire(&one)["kind"], "scan", "{}", wire(&one));
    assert_eq!(wire(&one)["format"], "jpeg", "{}", wire(&one));
    assert_eq!(one.format, SaveFormat::Jpeg);
    assert_eq!(one.pages, 1);
    assert_eq!(one.resolution, 300);
    assert_eq!(fs::read(dir.join("Foto.jpg")).unwrap(), photo);
    assert!(!dir.join("Foto.pdf").exists(), "niente PDF");

    // Più pagine: "<nome> – N.jpg", con i byte ricevuti
    let first = jpeg(600, 900, [10, 20, 30]);
    let second = jpeg(900, 600, [200, 100, 50]);
    let third = jpeg(300, 300, [0, 160, 90]);
    let pages: [&[u8]; 3] = [&first, &second, &third];
    let many = archive
        .save_pages(&pages_body_as("Contratto", 150, "jpeg", &pages), NOW + 1)
        .unwrap();
    assert_eq!(
        many.files,
        ["Contratto – 1.jpg", "Contratto – 2.jpg", "Contratto – 3.jpg"],
        "{}",
        wire(&many)
    );
    assert_eq!(wire(&many)["kind"], "scan");
    assert_eq!(wire(&many)["format"], "jpeg");
    assert_eq!(many.pages, 3);
    assert_eq!(many.resolution, 150);
    for (file, page) in many.files.iter().zip(pages) {
        assert_eq!(fs::read(dir.join(file)).unwrap(), page, "{file}");
    }
    assert!(!dir.join("Contratto.pdf").exists(), "niente PDF");

    // Nell'indice tutte e due, come scansioni
    let indexed = index::load(&dir).unwrap().entries;
    assert!(indexed.contains(&one), "{indexed:?}");
    assert!(indexed.contains(&many), "{indexed:?}");
    assert_eq!(indexed.len(), 2);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/INV1 (lotto 6)
#[test]
fn salva_pagine_senza_formato_in_pdf() {
    let dir = temp_dir("pages-save-default-pdf");
    let archive = Archive::open(dir.clone());
    let first = jpeg(600, 900, [10, 20, 30]);
    let second = jpeg(900, 600, [200, 100, 50]);

    // Senza `format`: il PDF di sempre
    let entry = archive
        .save_pages(&pages_body("Ricevuta", 150, &[&first, &second]), NOW)
        .unwrap();
    assert_eq!(entry.files, ["Ricevuta.pdf"]);
    assert_eq!(entry.format, SaveFormat::Pdf);
    assert_eq!(wire(&entry)["format"], "pdf");
    assert_eq!(entry.pages, 2);
    let data = fs::read(dir.join("Ricevuta.pdf")).unwrap();
    assert!(data.starts_with(b"%PDF-"));
    let got = pdf_pages(&data);
    assert_eq!(got.len(), 2);
    assert_eq!(got[0].image, first);
    assert_eq!(got[1].image, second);
    assert!(!dir.join("Ricevuta.jpg").exists());
    assert!(!dir.join("Ricevuta – 1.jpg").exists());

    // Con `format: "pdf"` lo stesso
    let explicit = archive
        .save_pages(&pages_body_as("Bolletta", 150, "pdf", &[&first]), NOW + 1)
        .unwrap();
    assert_eq!(explicit.files, ["Bolletta.pdf"]);
    assert_eq!(explicit.format, SaveFormat::Pdf);
    assert!(fs::read(dir.join("Bolletta.pdf")).unwrap().starts_with(b"%PDF-"));
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// replace_pages

/// T1/AC2 (lotto 6)
#[test]
fn sostituisce_le_pagine_di_un_pdf() {
    registered("replace_pages");

    let dir = temp_dir("pages-replace-pdf");
    let archive = Archive::open(dir.clone());
    let original = scan(&archive, &[PAGE, PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    let other = scan(&archive, &[PAGE], "Altro", SaveFormat::Jpeg, 2000);
    let other_file = fs::read(dir.join(&other.files[0])).unwrap();
    let old_preview = archive.preview(&original.id).unwrap();
    let before_count = index::load(&dir).unwrap().entries.len();
    let before_names: Vec<String> = tree(&dir).into_iter().map(|(n, _)| n).collect();

    let red = jpeg(600, 900, [200, 30, 30]);
    let blue = jpeg(900, 600, [30, 30, 200]);
    let green = jpeg(300, 300, [30, 160, 60]);
    let pages: [&[u8]; 3] = [&red, &blue, &green];
    let updated = archive.replace_pages(&replace_body(&original.id, 150, &pages)).unwrap();

    // Stesso id, nome, data, formato e nome di file; il resto aggiornato
    assert_eq!(updated.id, original.id);
    assert_eq!(updated.name, "Ricevuta");
    assert_eq!(updated.created_at, original.created_at);
    assert_eq!(updated.format, SaveFormat::Pdf);
    assert_eq!(updated.files, ["Ricevuta.pdf"]);
    assert_eq!(wire(&updated)["kind"], "scan");
    assert_eq!(updated.pages, 3);
    assert_eq!(updated.resolution, 150);
    let data = fs::read(dir.join("Ricevuta.pdf")).unwrap();
    assert!(data.starts_with(b"%PDF-"));
    assert_eq!(updated.bytes, data.len() as u64);

    // Il PDF ha le pagine nuove, nell'ordine dato e con le misure dai dpi
    let got = pdf_pages(&data);
    assert_eq!(got.len(), 3);
    let want = [(600, 900), (900, 600), (300, 300)];
    for (n, (page, (w, h))) in got.iter().zip(want).enumerate() {
        assert!(close(page.size, points(w, h, 150)), "pagina {}: {:?}", n + 1, page.size);
        assert_eq!(page.image, pages[n], "pagina {}", n + 1);
    }

    // L'anteprima è quella della prima pagina nuova
    let new_preview = archive.preview(&original.id).unwrap();
    assert_ne!(new_preview, old_preview, "l'anteprima va rifatta");
    let rgb = center_rgb(&new_preview);
    assert!(near(rgb, [200, 30, 30]), "anteprima {rgb:?}, attesa rossa");

    // Indice con lo stesso numero di voci, la voce aggiornata e l'altra
    // com'era
    let indexed = index::load(&dir).unwrap().entries;
    assert_eq!(indexed.len(), before_count);
    assert!(indexed.contains(&updated), "{indexed:?}");
    assert!(indexed.contains(&other), "{indexed:?}");
    assert_eq!(archive.list().unwrap().len(), 2);
    assert_eq!(fs::read(dir.join(&other.files[0])).unwrap(), other_file);
    // Niente avanzi: copie, temporanei o file in più
    let after_names: Vec<String> = tree(&dir).into_iter().map(|(n, _)| n).collect();
    assert_eq!(after_names, before_names);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC3 (lotto 6)
#[test]
fn sostituisce_le_pagine_di_un_jpeg() {
    let dir = temp_dir("pages-replace-jpeg");
    let archive = Archive::open(dir.clone());
    let original = scan(&archive, &[PAGE, PAGE, PAGE], "Contratto", SaveFormat::Jpeg, 1000);
    assert_eq!(
        original.files,
        ["Contratto – 1.jpg", "Contratto – 2.jpg", "Contratto – 3.jpg"]
    );
    let other = scan(&archive, &[PAGE], "Ricevuta", SaveFormat::Pdf, 2000);
    let old_preview = archive.preview(&original.id).unwrap();

    let check = |updated: &ArchiveEntry, pages: &[&[u8]], dpi: u32, files: &[&str], color: [u8; 3]| {
        assert_eq!(updated.id, original.id);
        assert_eq!(updated.name, "Contratto");
        assert_eq!(updated.created_at, original.created_at);
        assert_eq!(updated.format, SaveFormat::Jpeg);
        assert_eq!(wire(updated)["format"], "jpeg");
        assert_eq!(updated.files, files, "{}", wire(updated));
        assert_eq!(updated.pages as usize, pages.len());
        assert_eq!(updated.resolution, dpi);
        let total: usize = pages.iter().map(|p| p.len()).sum();
        assert_eq!(updated.bytes, total as u64);
        for (file, page) in files.iter().zip(pages) {
            assert_eq!(&fs::read(dir.join(file)).unwrap(), page, "{file}");
        }
        // Al primo livello solo l'indice, i file della voce e quelli
        // dell'altra: quelli vecchi che avanzano sono spariti
        let mut want: Vec<String> = files.iter().map(|f| f.to_string()).collect();
        want.extend(other.files.iter().cloned());
        want.push(index::INDEX.to_string());
        want.sort();
        assert_eq!(top_files(&dir), want);
        let indexed = index::load(&dir).unwrap().entries;
        assert_eq!(indexed.len(), 2, "{indexed:?}");
        assert!(indexed.contains(updated), "{indexed:?}");
        assert!(indexed.contains(&other), "{indexed:?}");
        let preview = archive.preview(&original.id).unwrap();
        assert_ne!(preview, old_preview, "l'anteprima va rifatta");
        let rgb = center_rgb(&preview);
        assert!(near(rgb, color), "anteprima {rgb:?}, attesa {color:?}");
    };

    // Da 3 pagine a 2: "– 3" sparisce
    let red = jpeg(600, 900, [200, 30, 30]);
    let blue = jpeg(900, 600, [30, 30, 200]);
    let two: [&[u8]; 2] = [&red, &blue];
    let updated = archive.replace_pages(&replace_body(&original.id, 200, &two)).unwrap();
    check(
        &updated,
        &two,
        200,
        &["Contratto – 1.jpg", "Contratto – 2.jpg"],
        [200, 30, 30],
    );

    // Da 2 pagine a 1: "<nome>.jpg", e i numerati spariscono
    let green = jpeg(300, 300, [30, 160, 60]);
    let one: [&[u8]; 1] = [&green];
    let updated = archive.replace_pages(&replace_body(&original.id, 300, &one)).unwrap();
    check(&updated, &one, 300, &["Contratto.jpg"], [30, 160, 60]);

    // Da 1 pagina a 3: di nuovo numerati, e "<nome>.jpg" sparisce
    let three: [&[u8]; 3] = [&blue, &green, &red];
    let updated = archive.replace_pages(&replace_body(&original.id, 150, &three)).unwrap();
    check(
        &updated,
        &three,
        150,
        &["Contratto – 1.jpg", "Contratto – 2.jpg", "Contratto – 3.jpg"],
        [30, 30, 200],
    );
    assert_eq!(archive.list().unwrap().len(), 2);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC4 (lotto 6)
#[test]
fn sostituzione_rifiutata_lascia_l_originale() {
    let dir = temp_dir("pages-replace-refused");
    let archive = Archive::open(dir.clone());
    let pdf_scan = scan(&archive, &[PAGE, PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    let jpeg_scan = scan(&archive, &[PAGE, PAGE], "Contratto", SaveFormat::Jpeg, 2000);
    let photo = print(&archive, "Foto", "foto.jpg", PAGE, 3000);
    let docs = archive.list_documents().unwrap();
    let previews: Vec<Vec<u8>> = [&pdf_scan, &jpeg_scan]
        .iter()
        .map(|e| archive.preview(&e.id).unwrap())
        .collect();
    let before = tree(&dir);
    let page = jpeg(120, 160, [90, 140, 200]);

    let unchanged = |label: &str| {
        assert!(tree(&dir) == before, "{label}: file, anteprime e indice come prima");
        assert_eq!(archive.preview(&pdf_scan.id).unwrap(), previews[0], "{label}");
        assert_eq!(archive.preview(&jpeg_scan.id).unwrap(), previews[1], "{label}");
    };

    // Un id che l'archivio non conosce
    for id in ["sconosciuto", "", "..", "../x", "stampe/x"] {
        let err = archive.replace_pages(&replace_body(id, 150, &[&page])).expect_err(id);
        assert_eq!(err.kind(), "not-found", "{id:?}: {err}");
        unchanged(id);
    }

    // L'id di una stampa
    let err = archive
        .replace_pages(&replace_body(&photo.id, 150, &[&page]))
        .expect_err("stampa");
    assert_eq!(err.kind(), "invalid-pages", "stampa: {err}");
    unchanged("stampa");

    // Buste che non rispettano le regole di `save_pages`
    let with_header = |h: Value, parts: &[&[u8]]| framed(h.to_string().as_bytes(), parts);
    let without = |field: &str| {
        let mut h = replace_header(&pdf_scan.id, 150, &[&page]);
        h.as_object_mut().unwrap().remove(field);
        with_header(h, &[&page])
    };
    let good = replace_body(&pdf_scan.id, 150, &[&page, &page]);
    let mut lying_length = good.clone();
    lying_length[..4].copy_from_slice(&u32::MAX.to_le_bytes());
    let mut trailing = good.clone();
    trailing.extend_from_slice(b"avanzo");
    let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    let many: Vec<&[u8]> = vec![page.as_slice(); 41];
    let mut huge = page.clone();
    huge.resize(30 * MB + 1, 0);
    let mut short_page = replace_header(&pdf_scan.id, 150, &[&page, &page]);
    short_page["pages"][1] = json!(page.len() + 1);

    for target in [&pdf_scan, &jpeg_scan] {
        let id = target.id.as_str();
        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("corpo vuoto", Vec::new()),
            ("corpo troppo corto", vec![1, 0]),
            ("lunghezza dell'intestazione assurda", lying_length.clone()),
            ("JSON rotto", framed(b"{\"id\": tagliato", &[&page])),
            ("JSON senza id", without("id")),
            ("JSON senza dpi", without("dpi")),
            ("JSON senza pages", without("pages")),
            ("pagina PNG", replace_body(id, 150, &[&page, &png])),
            ("nessuna pagina", replace_body(id, 150, &[])),
            ("41 pagine", replace_body(id, 150, &many)),
            ("pagina oltre 30 MB", replace_body(id, 150, &[&huge])),
            ("dpi 71", replace_body(id, 71, &[&page])),
            ("dpi 1201", replace_body(id, 1201, &[&page])),
            (
                "lunghezza di pagina che non torna",
                with_header(short_page.clone(), &[&page, &page]),
            ),
            ("byte in più in coda", trailing.clone()),
        ];
        for (label, request) in cases {
            let err = archive.replace_pages(&request).expect_err(label);
            assert_eq!(err.kind(), "invalid-pages", "{id} {label}: {err}");
            unchanged(label);
        }
    }
    assert_eq!(archive.list_documents().unwrap(), docs);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC5 (lotto 6). L'indice si rende impossibile da scrivere con il flag
/// immutabile del Mac: si legge, ma niente può prendere il suo posto.
#[cfg(target_os = "macos")]
#[test]
fn sostituzione_indice_non_scritto_rimette_l_originale() {
    let dir = temp_dir("pages-replace-no-index");
    let archive = Archive::open(dir.clone());
    let pdf_scan = scan(&archive, &[PAGE, PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    let jpeg_scan = scan(&archive, &[PAGE, PAGE, PAGE], "Contratto", SaveFormat::Jpeg, 2000);
    let docs = archive.list_documents().unwrap();
    let before = tree(&dir);
    let red = jpeg(600, 900, [200, 30, 30]);
    let blue = jpeg(900, 600, [30, 30, 200]);

    let locked = Immutable::set(dir.join(index::INDEX));
    let attempts: Vec<(&str, Vec<u8>)> = vec![
        ("PDF", replace_body(&pdf_scan.id, 150, &[&red, &blue])),
        ("JPEG da 3 a 2", replace_body(&jpeg_scan.id, 150, &[&red, &blue])),
        ("JPEG da 3 a 1", replace_body(&jpeg_scan.id, 150, &[&red])),
        (
            "JPEG da 3 a 4",
            replace_body(&jpeg_scan.id, 150, &[&red, &blue, &red, &blue]),
        ),
    ];
    for (label, body) in &attempts {
        let result = archive.replace_pages(body);
        assert!(result.is_err(), "{label}: l'indice non si scrive, {result:?}");
        assert!(
            tree(&dir) == before,
            "{label}: file, anteprime e indice identici a prima"
        );
    }
    drop(locked);

    // Tutto come prima: l'elenco e i file dell'originale
    assert_eq!(archive.list_documents().unwrap(), docs);
    let (_, files) = unframe(&archive.read_document(&jpeg_scan.id).unwrap());
    assert_eq!(files, vec![PAGE.to_vec(), PAGE.to_vec(), PAGE.to_vec()]);
    // E con l'indice di nuovo scrivibile la sostituzione riesce
    let updated = archive
        .replace_pages(&replace_body(&pdf_scan.id, 150, &[&red]))
        .unwrap();
    assert_eq!(updated.pages, 1);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC6 (lotto 6). La prima pagina nuova si accetta ma non si decodifica:
/// l'anteprima nuova non si può scrivere.
#[test]
fn sostituzione_senza_anteprima_nuova() {
    let dir = temp_dir("pages-replace-no-preview");
    let archive = Archive::open(dir.clone());
    let pdf_scan = scan(&archive, &[PAGE], "Ricevuta", SaveFormat::Pdf, 1000);
    let jpeg_scan = scan(&archive, &[PAGE, PAGE], "Contratto", SaveFormat::Jpeg, 2000);
    let pdf_preview = archive.preview(&pdf_scan.id).unwrap();
    let jpeg_preview = archive.preview(&jpeg_scan.id).unwrap();
    let previews = dir.join(".previews");
    assert!(previews.join(format!("{}.jpg", pdf_scan.id)).is_file());
    assert!(previews.join(format!("{}.jpg", jpeg_scan.id)).is_file());

    let broken = undecodable_jpeg();
    assert!(crate::pdf::jpeg_info(&broken).is_some(), "le misure si leggono");
    assert!(image::load_from_memory(&broken).is_err(), "l'immagine no");
    let good = jpeg(300, 300, [30, 30, 200]);

    // PDF: la voce è aggiornata e l'anteprima vecchia non c'è più
    let updated = archive
        .replace_pages(&replace_body(&pdf_scan.id, 150, &[&broken, &good]))
        .unwrap();
    assert_eq!(updated.id, pdf_scan.id);
    assert_eq!(updated.pages, 2);
    assert_eq!(updated.resolution, 150);
    assert!(!previews.join(format!("{}.jpg", pdf_scan.id)).exists());
    match archive.preview(&pdf_scan.id) {
        Err(e) => assert_eq!(e.kind(), "not-found", "{e}"),
        Ok(data) => {
            assert_ne!(data, pdf_preview, "l'anteprima di prima");
            panic!("nessuna anteprima per il PDF senza anteprima nuova");
        }
    }

    // JPEG: senza anteprima vale la prima pagina nuova, non quella di prima
    let updated = archive
        .replace_pages(&replace_body(&jpeg_scan.id, 150, &[&broken, &good]))
        .unwrap();
    assert_eq!(updated.id, jpeg_scan.id);
    assert_eq!(updated.pages, 2);
    assert!(!previews.join(format!("{}.jpg", jpeg_scan.id)).exists());
    let shown = archive.preview(&jpeg_scan.id).unwrap();
    assert_ne!(shown, jpeg_preview, "l'anteprima di prima");
    assert_eq!(shown, broken, "la prima pagina nuova");
    let indexed = index::load(&dir).unwrap().entries;
    assert!(indexed.contains(&updated), "{indexed:?}");
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// export_pages

/// T1/AC7 (lotto 6)
#[test]
fn esporta_pdf_dalle_pagine_con_spazi_e_accenti() {
    registered("export_document");
    assert!(
        include_str!("../lib.rs").contains("tauri_plugin_dialog::init()"),
        "il plugin della finestra Salva va registrato in lib.rs"
    );

    let base = temp_dir("pages-export-pdf");
    let folder = base.join("Scrivania");
    fs::create_dir_all(&folder).unwrap();
    let destination = folder.join("Ricevuta è pronta.pdf");
    let first = jpeg(600, 900, [10, 20, 30]);
    let second = jpeg(900, 600, [200, 100, 50]);
    let third = jpeg(300, 300, [0, 160, 90]);
    let pages: [&[u8]; 3] = [&first, &second, &third];

    let written = Archive::export_pages(&destination, &export_body("Ricevuta è pronta", "pdf", 150, &pages)).unwrap();
    assert_eq!(written, vec![destination.clone()]);

    let data = fs::read(&destination).unwrap();
    assert!(data.starts_with(b"%PDF-"));
    let got = pdf_pages(&data);
    assert_eq!(got.len(), 3);
    let want = [(600, 900), (900, 600), (300, 300)];
    for (n, (page, (w, h))) in got.iter().zip(want).enumerate() {
        assert!(close(page.size, points(w, h, 150)), "pagina {}: {:?}", n + 1, page.size);
        assert_eq!(page.image, pages[n], "pagina {}", n + 1);
    }
    // Solo il PDF, niente temporanei
    assert_eq!(top_files(&folder), ["Ricevuta è pronta.pdf"]);
    assert_eq!(tree(&folder).len(), 1, "{:?}", tree(&folder));
    let _ = fs::remove_dir_all(&base);
}

/// T1/AC8 (lotto 6)
#[test]
fn esporta_pdf_originale_cosi_com_e() {
    let base = temp_dir("pages-export-original");
    fs::create_dir_all(&base).unwrap();
    let pdf = real_pdf("pages-export-original-src", &[PAGE, PAGE]);
    let destination = base.join("Bolletta luce.pdf");

    let written = Archive::export_pages(&destination, &export_body("Bolletta luce", "pdf", 300, &[&pdf])).unwrap();
    assert_eq!(written, vec![destination.clone()]);
    assert_eq!(fs::read(&destination).unwrap(), pdf, "i byte così come sono");
    assert_eq!(top_files(&base), ["Bolletta luce.pdf"]);
    assert_eq!(tree(&base).len(), 1, "{:?}", tree(&base));
    let _ = fs::remove_dir_all(&base);
}

/// T1/AC9 (lotto 6)
#[test]
fn esporta_jpeg_di_piu_pagine() {
    let base = temp_dir("pages-export-jpeg");
    let folder = base.join("Documenti scansionati");
    fs::create_dir_all(&folder).unwrap();
    let first = jpeg(600, 900, [10, 20, 30]);
    let second = jpeg(900, 600, [200, 100, 50]);
    let pages: [&[u8]; 2] = [&first, &second];
    let body = export_body("Contratto firmato", "jpeg", 150, &pages);
    let destination = folder.join("Contratto firmato.jpg");

    // "<nome> – N.jpg" accanto al nome scelto
    let written = Archive::export_pages(&destination, &body).unwrap();
    let want = vec![
        folder.join("Contratto firmato – 1.jpg"),
        folder.join("Contratto firmato – 2.jpg"),
    ];
    assert_eq!(written, want);
    for (path, page) in want.iter().zip(pages) {
        assert_eq!(fs::read(path).unwrap(), page, "{}", path.display());
    }
    assert!(!destination.exists(), "con più pagine il nome scelto resta libero");

    // Di nuovo: quei nomi ci sono già, si passa a "(2)" senza sovrascrivere
    let written = Archive::export_pages(&destination, &body).unwrap();
    assert_eq!(
        written,
        vec![
            folder.join("Contratto firmato (2) – 1.jpg"),
            folder.join("Contratto firmato (2) – 2.jpg"),
        ]
    );
    assert_eq!(fs::read(&want[0]).unwrap(), first);
    assert_eq!(fs::read(&want[1]).unwrap(), second);

    // Basta uno dei nomi già preso, anche da un file di qualcun altro
    let other = folder.join("Verbale – 2.jpg");
    fs::write(&other, b"di qualcun altro").unwrap();
    let written = Archive::export_pages(
        &folder.join("Verbale.jpg"),
        &export_body("Verbale", "jpeg", 150, &pages),
    )
    .unwrap();
    assert_eq!(
        written,
        vec![folder.join("Verbale (2) – 1.jpg"), folder.join("Verbale (2) – 2.jpg")]
    );
    assert_eq!(fs::read(&other).unwrap(), b"di qualcun altro");
    assert!(!folder.join("Verbale – 1.jpg").exists());

    // Una pagina sola: esattamente il percorso scelto
    let single = folder.join("Foto è bella.jpg");
    let written = Archive::export_pages(&single, &export_body("Foto", "jpeg", 300, &[&first])).unwrap();
    assert_eq!(written, vec![single.clone()]);
    assert_eq!(fs::read(&single).unwrap(), first);

    let mut expected = vec![
        "Contratto firmato (2) – 1.jpg",
        "Contratto firmato (2) – 2.jpg",
        "Contratto firmato – 1.jpg",
        "Contratto firmato – 2.jpg",
        "Foto è bella.jpg",
        "Verbale (2) – 1.jpg",
        "Verbale (2) – 2.jpg",
        "Verbale – 2.jpg",
    ];
    expected.sort();
    assert_eq!(top_files(&folder), expected);
    assert_eq!(tree(&folder).len(), expected.len(), "{:?}", tree(&folder));
    let _ = fs::remove_dir_all(&base);
}

/// T1/AC10 (lotto 6)
#[test]
fn esportazione_rifiutata_non_scrive_nulla() {
    let base = temp_dir("pages-export-refused");
    let folder = base.join("Scrivania");
    fs::create_dir_all(&folder).unwrap();
    let page = jpeg(120, 160, [90, 140, 200]);
    let pdf = real_pdf("pages-export-refused-src", &[PAGE]);
    let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    let many: Vec<&[u8]> = vec![page.as_slice(); 41];
    let mut huge = page.clone();
    huge.resize(30 * MB + 1, 0);
    let mut big = page.clone();
    big.resize(29 * MB, 0);
    let heavy: Vec<&[u8]> = vec![big.as_slice(); 7];
    let good = export_body("Nuova", "pdf", 150, &[&page, &page]);
    let mut lying_length = good.clone();
    lying_length[..4].copy_from_slice(&u32::MAX.to_le_bytes());
    let mut trailing = good.clone();
    trailing.extend_from_slice(b"avanzo");
    let mut short_page = export_header("Nuova", "pdf", 150, &[&page, &page]);
    short_page["pages"][1] = json!(page.len() + 1);

    let cases: Vec<(&str, &str, Vec<u8>)> = vec![
        ("corpo vuoto", "Nuova.pdf", Vec::new()),
        ("corpo troppo corto", "Nuova.pdf", vec![1, 0]),
        ("lunghezza dell'intestazione assurda", "Nuova.pdf", lying_length),
        ("JSON rotto", "Nuova.pdf", framed(b"{\"name\": tagliato", &[&page])),
        ("JSON che non è un oggetto", "Nuova.pdf", framed(b"[1, 2]", &[&page])),
        (
            "formato sconosciuto",
            "Nuova.png",
            export_body("Nuova", "png", 150, &[&page]),
        ),
        (
            "PDF tra pagine JPEG",
            "Nuova.pdf",
            export_body("Nuova", "pdf", 150, &[&page, &pdf]),
        ),
        ("due PDF", "Nuova.pdf", export_body("Nuova", "pdf", 150, &[&pdf, &pdf])),
        (
            "pagina PNG",
            "Nuova.pdf",
            export_body("Nuova", "pdf", 150, &[&page, &png]),
        ),
        (
            "PNG in JPEG",
            "Nuova.jpg",
            export_body("Nuova", "jpeg", 150, &[&page, &png]),
        ),
        (
            "un PDF come JPEG",
            "Nuova.jpg",
            export_body("Nuova", "jpeg", 150, &[&pdf]),
        ),
        (
            "una parte sola PNG",
            "Nuova.pdf",
            export_body("Nuova", "pdf", 150, &[&png]),
        ),
        ("nessuna pagina", "Nuova.pdf", export_body("Nuova", "pdf", 150, &[])),
        ("41 pagine", "Nuova.pdf", export_body("Nuova", "pdf", 150, &many)),
        (
            "pagina oltre 30 MB",
            "Nuova.pdf",
            export_body("Nuova", "pdf", 150, &[&huge]),
        ),
        (
            "più di 200 MB in tutto",
            "Nuova.pdf",
            export_body("Nuova", "pdf", 150, &heavy),
        ),
        ("dpi 71", "Nuova.pdf", export_body("Nuova", "pdf", 71, &[&page])),
        ("dpi 1201", "Nuova.pdf", export_body("Nuova", "pdf", 1201, &[&page])),
        (
            "lunghezza di pagina che non torna",
            "Nuova.pdf",
            framed(short_page.to_string().as_bytes(), &[&page, &page]),
        ),
        ("byte in più in coda", "Nuova.pdf", trailing),
    ];
    for (label, file_name, request) in cases {
        let result = Archive::export_pages(&folder.join(file_name), &request);
        let err = result.expect_err(label);
        assert_eq!(err.kind(), "invalid-pages", "{label}: {err}");
        assert!(
            tree(&folder).is_empty(),
            "{label}: niente nella cartella, {:?}",
            tree(&folder)
        );
    }

    // Una cartella che non c'è: l'errore del disco, e la cartella non nasce
    let missing = base.join("Manca");
    for (label, file_name, request) in [
        ("PDF", "Nuova.pdf", good.clone()),
        (
            "JPEG di una pagina",
            "Nuova.jpg",
            export_body("Nuova", "jpeg", 150, &[&page]),
        ),
        (
            "JPEG di più pagine",
            "Nuova.jpg",
            export_body("Nuova", "jpeg", 150, &[&page, &page]),
        ),
    ] {
        let err = Archive::export_pages(&missing.join(file_name), &request).expect_err(label);
        assert_eq!(err.kind(), "archive", "{label}: {err}");
        assert!(!missing.exists(), "{label}: la cartella non va creata");
    }
    assert!(tree(&folder).is_empty());
    let _ = fs::remove_dir_all(&base);
}

// ---------------------------------------------------------------------------
// suggested_file_name

/// Un nome proposto sicuro: semplice, senza separatori, `..` iniziale o
/// caratteri di controllo, al massimo 200 byte più l'estensione.
fn assert_safe_file_name(input: &str, got: &str, ext: &str) {
    let stem = got
        .strip_suffix(ext)
        .unwrap_or_else(|| panic!("{input:?} → {got:?}: manca {ext}"));
    assert!(!stem.is_empty(), "{input:?} → {got:?}: nome vuoto");
    assert!(stem.len() <= 200, "{input:?} → {got:?}: {} byte", stem.len());
    assert!(!got.contains(['/', '\\', '\0']), "{input:?} → {got:?}: separatori");
    assert!(!got.chars().any(char::is_control), "{input:?} → {got:?}: controllo");
    assert!(!got.starts_with(".."), "{input:?} → {got:?}: .. iniziale");
    let path = Path::new(got);
    assert_eq!(path.components().count(), 1, "{input:?} → {got:?}");
    assert_eq!(
        path.file_name().and_then(|n| n.to_str()),
        Some(got),
        "{input:?} → {got:?}"
    );
}

/// T1/AC11 (lotto 6)
#[test]
fn nome_proposto_sicuro() {
    // Un nome normale resta com'è, con la sua estensione
    assert_eq!(
        Archive::suggested_file_name("Ricevuta è pronta", SaveFormat::Pdf),
        "Ricevuta è pronta.pdf"
    );
    assert_eq!(
        Archive::suggested_file_name("Contratto", SaveFormat::Jpeg),
        "Contratto.jpg"
    );

    // Niente che resti: "Documento"
    for empty in ["", "   ", "\0", "\0\u{1}\u{1f}\u{7f}"] {
        assert_eq!(
            Archive::suggested_file_name(empty, SaveFormat::Pdf),
            "Documento.pdf",
            "{empty:?}"
        );
        assert_eq!(
            Archive::suggested_file_name(empty, SaveFormat::Jpeg),
            "Documento.jpg",
            "{empty:?}"
        );
    }

    let long_ascii = "a".repeat(300);
    let long_accents = "è".repeat(150);
    let long_emoji = "📄".repeat(100);
    let inputs = [
        "../../etc/passwd",
        "../fuori",
        "..\\fuori",
        "..",
        "/",
        "/assoluto",
        "a/b",
        "a\\b",
        "\\\\server\\share",
        "nome\0nascosto",
        "riga\nnuova\ttab\u{7}campanello",
        "..nascosto",
        ".",
        long_ascii.as_str(),
        long_accents.as_str(),
        long_emoji.as_str(),
    ];
    for input in inputs {
        let pdf = Archive::suggested_file_name(input, SaveFormat::Pdf);
        assert_safe_file_name(input, &pdf, ".pdf");
        let jpg = Archive::suggested_file_name(input, SaveFormat::Jpeg);
        assert_safe_file_name(input, &jpg, ".jpg");
    }
    // Un nome lungo si accorcia, ma non sparisce
    let long = Archive::suggested_file_name(&long_ascii, SaveFormat::Pdf);
    assert!(long.starts_with("aaaa"), "{long}");
}
