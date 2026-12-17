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
