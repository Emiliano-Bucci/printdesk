//! Le stampe salvate nell'archivio (lotto 5, T1): `Archive::save_print`
//! (dietro il comando `archive_print`), `Archive::list_documents` (dietro
//! `list_documents`), l'indice con `kind` e `copies`, anteprima,
//! eliminazione e pulizia degli avanzi in `stampe/`.
//!
//! Il corpo di `archive_print` è una busta come quella di `print_page`:
//! 4 byte con la lunghezza dell'intestazione (u32 little endian), poi
//! l'intestazione JSON `{ name, fileName, settings, fileBytes,
//! thumbnailBytes }`, poi i byte del file, poi quelli della miniatura.
//! `settings` è il record di `toPrintRecord` (`{ version, settings, pages,
//! order, fit, turns, duplex }`): finisce in `impostazioni.json`, e copie e
//! colore della voce si leggono dal suo `settings.copies` e
//! `settings.color`.
//!
//! Ogni prova lavora su un archivio vero in una cartella temporanea.
//! `kind` e `copies` si leggono dalla voce serializzata: è quello che
//! riceve l'interfaccia.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};

use super::testing::{PAGE, temp_dir};
use super::{Archive, ArchiveEntry, STALE, SaveFormat, ScanMeta, index, names};
use crate::escl::ScanColor;

const MB: usize = 1024 * 1024;

// ---------------------------------------------------------------------------
// Aiuti

/// Il record di una stampa come lo manda l'interfaccia (`toPrintRecord`).
fn record(copies: u32, color: bool) -> Value {
    json!({
        "version": 1,
        "settings": {
            "media": "iso_a4_210x297mm",
            "mediaType": "stationery",
            "quality": "normal",
            "color": color,
            "copies": copies,
            "borderless": false,
            "duplex": true
        },
        "pages": [1, 2],
        "order": [0, 1],
        "fit": "fit",
        "turns": { "1": 1 },
        "duplex": true
    })
}

/// La busta: lunghezza dell'intestazione, intestazione, file, miniatura.
fn framed(header: &[u8], file: &[u8], thumb: &[u8]) -> Vec<u8> {
    let mut body = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    body.extend_from_slice(header);
    body.extend_from_slice(file);
    body.extend_from_slice(thumb);
    body
}

fn header(name: &str, file_name: &str, settings: &Value, file: &[u8], thumb: &[u8]) -> Value {
    json!({
        "name": name,
        "fileName": file_name,
        "settings": settings,
        "fileBytes": file.len(),
        "thumbnailBytes": thumb.len()
    })
}

/// Il corpo completo di `archive_print`.
fn body(name: &str, file_name: &str, settings: &Value, file: &[u8], thumb: &[u8]) -> Vec<u8> {
    let header = header(name, file_name, settings, file, thumb);
    framed(header.to_string().as_bytes(), file, thumb)
}

/// Una miniatura JPEG piccola, diversa dalla pagina di prova.
fn thumb() -> Vec<u8> {
    let image = image::RgbImage::from_pixel(40, 30, image::Rgb([200, 30, 30]));
    let mut out = Vec::new();
    image::DynamicImage::ImageRgb8(image)
        .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80))
        .unwrap();
    out
}

fn scan_meta(name: &str, format: SaveFormat) -> ScanMeta {
    ScanMeta {
        name: name.into(),
        format,
        resolution: 75,
        color: ScanColor::Color,
        page_pixels: (620, 877),
    }
}

fn scan(archive: &Archive, pages: usize, name: &str, format: SaveFormat, now: u64) -> ArchiveEntry {
    let mut spool = archive.spool().unwrap();
    for _ in 0..pages {
        spool.add(PAGE).unwrap();
    }
    archive.save(spool, &scan_meta(name, format), now).unwrap()
}

/// Un PDF vero di `pages` pagine, scritto dall'app in un archivio a parte.
fn pdf_bytes(tag: &str, pages: usize) -> Vec<u8> {
    let dir = temp_dir(tag);
    let archive = Archive::open(dir.clone());
    let entry = scan(&archive, pages, "Sorgente", SaveFormat::Pdf, 1);
    let data = fs::read(dir.join(&entry.files[0])).unwrap();
    let _ = fs::remove_dir_all(&dir);
    assert!(data.starts_with(b"%PDF-"));
    data
}

fn print(archive: &Archive, name: &str, file_name: &str, file: &[u8], settings: &Value, now: u64) -> ArchiveEntry {
    archive
        .save_print(&body(name, file_name, settings, file, &thumb()), now)
        .unwrap()
}

/// La voce come la riceve l'interfaccia.
fn wire(entry: &ArchiveEntry) -> Value {
    serde_json::to_value(entry).unwrap()
}

fn kinds(entries: &[ArchiveEntry]) -> Vec<String> {
    entries
        .iter()
        .map(|e| wire(e)["kind"].as_str().unwrap_or("<manca>").to_string())
        .collect()
}

/// I nomi dentro una cartella, in ordine.
fn names_in(dir: &Path) -> Vec<String> {
    let mut list: Vec<String> = fs::read_dir(dir)
        .map(|d| d.flatten().filter_map(|i| i.file_name().into_string().ok()).collect())
        .unwrap_or_default();
    list.sort();
    list
}

/// I file normali nella cartella principale dell'archivio.
fn root_files(dir: &Path) -> Vec<String> {
    let mut list: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter(|i| i.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|i| i.file_name().into_string().ok())
        .collect();
    list.sort();
    list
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

/// Scansioni JPEG scritte a mano nell'indice, una per nome, senza `kind`
/// (come quelle salvate prima del lotto 5). Gli id sono `s<n>`, dal
/// primo nome.
fn scans_by_hand(dir: &Path, list: &[String]) {
    fs::create_dir_all(dir).unwrap();
    let entries: Vec<Value> = list
        .iter()
        .enumerate()
        .map(|(n, name)| {
            let file = format!("{name}.jpg");
            fs::write(dir.join(&file), PAGE).unwrap();
            json!({
                "id": format!("s{}", n + 1), "name": name, "files": [file], "format": "jpeg",
                "pages": 1, "resolution": 75, "color": "color", "createdAt": n + 1,
                "bytes": PAGE.len()
            })
        })
        .collect();
    fs::write(dir.join(index::INDEX), Value::Array(entries).to_string()).unwrap();
}

/// La voce di una stampa scritta a mano nell'indice.
fn print_json(id: &str, files: &[&str]) -> Value {
    json!({
        "id": id, "name": "Doc", "files": files, "format": "pdf", "pages": 1, "resolution": 0,
        "color": "color", "createdAt": 5, "bytes": 4, "kind": "print", "copies": 1
    })
}

fn set_old(path: &Path, age: Duration) {
    fs::File::open(path)
        .unwrap()
        .set_modified(SystemTime::now() - age)
        .unwrap();
}

// ---------------------------------------------------------------------------
// Prove

/// T1/AC1
#[test]
fn archive_print_salva_copia_impostazioni_miniatura() {
    // I comandi dell'interfaccia esistono e sono registrati in lib.rs
    let _archive_print = crate::commands::archive::archive_print;
    let _list_documents = crate::commands::archive::list_documents;
    let _list_scans = crate::commands::archive::list_scans;
    let lib = include_str!("../lib.rs");
    for command in [
        "commands::archive::archive_print",
        "commands::archive::list_documents",
        "commands::archive::list_scans",
    ] {
        assert!(
            lib.contains(command),
            "{command} va registrato in generate_handler! di lib.rs"
        );
    }

    let dir = temp_dir("prints-save");
    let archive = Archive::open(dir.clone());
    let pdf = pdf_bytes("prints-save-src", 2);
    let mini = thumb();
    let settings = record(2, true);

    // Un PDF a colori, 2 copie
    let entry = archive
        .save_print(
            &body("Bolletta luce", "bolletta-luce.pdf", &settings, &pdf, &mini),
            5000,
        )
        .unwrap();
    let id = entry.id.clone();
    assert!(names::is_plain_name(&id), "{id:?}");
    assert_eq!(entry.name, "Bolletta luce");
    assert_eq!(entry.files, [format!("stampe/{id}/Bolletta luce.pdf")]);
    assert_eq!(entry.format, SaveFormat::Pdf);
    assert_eq!(entry.pages, 2);
    assert_eq!(entry.resolution, 0);
    assert_eq!(entry.color, ScanColor::Color);
    assert_eq!(entry.created_at, 5000);
    assert_eq!(entry.bytes, pdf.len() as u64);
    let sent = wire(&entry);
    assert_eq!(sent["kind"], "print", "{sent}");
    assert_eq!(sent["copies"], 2, "{sent}");

    // La cartella della stampa: la copia, le impostazioni e la miniatura
    let folder = dir.join("stampe").join(&id);
    assert_eq!(
        names_in(&folder),
        ["Bolletta luce.pdf", "impostazioni.json", "miniatura.jpg"]
    );
    assert_eq!(fs::read(folder.join("Bolletta luce.pdf")).unwrap(), pdf);
    assert_eq!(fs::read(folder.join("miniatura.jpg")).unwrap(), mini);
    let saved: Value = serde_json::from_slice(&fs::read(folder.join("impostazioni.json")).unwrap()).unwrap();
    assert_eq!(saved, settings);
    // Niente cartelle temporanee rimaste, niente copie nella cartella principale
    assert_eq!(names_in(&dir.join("stampe")), [id.clone()]);
    assert_eq!(root_files(&dir), [index::INDEX]);

    // Un JPEG in bianco e nero, 1 copia: l'estensione diventa .jpg
    let photo = archive
        .save_print(
            &body("Foto vacanze", "IMG_0001.jpeg", &record(1, false), PAGE, &mini),
            6000,
        )
        .unwrap();
    let photo_id = photo.id.clone();
    assert_ne!(photo_id, id);
    assert_eq!(photo.name, "Foto vacanze");
    assert_eq!(photo.files, [format!("stampe/{photo_id}/Foto vacanze.jpg")]);
    assert_eq!(photo.format, SaveFormat::Jpeg);
    assert_eq!(photo.pages, 1);
    assert_eq!(photo.resolution, 0);
    assert_eq!(photo.color, ScanColor::Gray);
    assert_eq!(photo.bytes, PAGE.len() as u64);
    assert_eq!(wire(&photo)["kind"], "print");
    assert_eq!(wire(&photo)["copies"], 1);
    let photo_folder = dir.join("stampe").join(&photo_id);
    assert_eq!(
        names_in(&photo_folder),
        ["Foto vacanze.jpg", "impostazioni.json", "miniatura.jpg"]
    );
    assert_eq!(fs::read(photo_folder.join("Foto vacanze.jpg")).unwrap(), PAGE);

    // L'indice sul disco ha le due voci, uguali a quelle restituite
    let on_disk = index::load(&dir).unwrap().entries;
    assert_eq!(on_disk.len(), 2, "{on_disk:?}");
    assert!(on_disk.contains(&entry), "{on_disk:?}");
    assert!(on_disk.contains(&photo), "{on_disk:?}");
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC2
#[test]
fn archive_print_nome_unico_e_valido() {
    let pdf = pdf_bytes("prints-names-src", 1);

    // Il nome di una scansione, poi lo stesso con maiuscole diverse
    let dir = temp_dir("prints-names");
    let archive = Archive::open(dir.clone());
    scan(&archive, 1, "Bolletta", SaveFormat::Pdf, 1000);
    let second = print(&archive, "Bolletta", "bolletta.pdf", &pdf, &record(1, true), 2000);
    assert_eq!(second.name, "Bolletta 2");
    assert_eq!(second.files, [format!("stampe/{}/Bolletta 2.pdf", second.id)]);
    assert!(dir.join("stampe").join(&second.id).join("Bolletta 2.pdf").is_file());
    let third = print(&archive, "bolletta", "bolletta.pdf", &pdf, &record(1, true), 3000);
    assert_eq!(third.name, "bolletta 3");
    assert_eq!(third.files, [format!("stampe/{}/bolletta 3.pdf", third.id)]);
    // Il nome passa prima da `safe_name`
    let odd = print(
        &archive,
        "Bolletta/luce: dicembre",
        "x.pdf",
        &pdf,
        &record(1, true),
        4000,
    );
    assert_eq!(odd.name, names::safe_name("Bolletta/luce: dicembre"));
    assert_eq!(odd.name, "Bolletta luce dicembre");
    let _ = fs::remove_dir_all(&dir);

    // Da "Bolletta 2" a "Bolletta 99" tutti presi: nome già usato, e
    // l'archivio resta com'era
    let dir = temp_dir("prints-names-full");
    let mut taken = vec!["Bolletta".to_string()];
    taken.extend((2..=99).map(|n| format!("Bolletta {n}")));
    scans_by_hand(&dir, &taken);
    fs::create_dir_all(dir.join("stampe")).unwrap();
    let archive = Archive::open(dir.clone());
    assert_eq!(archive.list_documents().unwrap().len(), 99);
    let before = tree(&dir);
    let err = archive
        .save_print(
            &body("Bolletta", "bolletta.pdf", &record(1, true), &pdf, &thumb()),
            5000,
        )
        .unwrap_err();
    assert_eq!(err.kind(), "name-taken", "{err}");
    assert_eq!(tree(&dir), before, "file e indice come prima, niente avanzi in stampe/");
    // Se se ne libera uno, la stampa prende il primo libero
    archive.delete("s57").unwrap();
    assert!(!dir.join("Bolletta 57.jpg").exists());
    let freed = print(&archive, "Bolletta", "bolletta.pdf", &pdf, &record(1, true), 6000);
    assert_eq!(freed.name, "Bolletta 57");
    assert_eq!(freed.files, [format!("stampe/{}/Bolletta 57.pdf", freed.id)]);
    let _ = fs::remove_dir_all(&dir);

    // Un nome lungo (80 emoji, 320 byte): accorciato in modo che anche con
    // il numero resti un nome di documento valido
    let dir = temp_dir("prints-names-long");
    let long = "📄".repeat(80);
    let base = names::safe_name(&long);
    let mut taken = vec![base.clone()];
    taken.extend((2..=9).map(|n| format!("{base} {n}")));
    scans_by_hand(&dir, &taken);
    let archive = Archive::open(dir.clone());
    let entry = print(&archive, &long, "lungo.pdf", &pdf, &record(1, true), 7000);
    assert!(
        names::is_document_name(&entry.name),
        "{:?} ({} byte)",
        entry.name,
        entry.name.len()
    );
    let (stem, number) = entry.name.rsplit_once(' ').expect("un numero in fondo");
    let number: u32 = number.parse().expect("un numero in fondo");
    assert!((2..=99).contains(&number), "{number}");
    assert!(!stem.is_empty() && stem.chars().all(|c| c == '📄'), "{stem:?}");
    let lower = entry.name.to_lowercase();
    assert!(
        !taken.iter().any(|t| t.to_lowercase() == lower),
        "{:?} è già usato",
        entry.name
    );
    assert_eq!(entry.files, [format!("stampe/{}/{}.pdf", entry.id, entry.name)]);
    assert!(names::is_scan_file_name(&format!("{}.pdf", entry.name)));
    assert!(dir.join(&entry.files[0]).is_file());
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC3
#[test]
fn list_documents_stampe_restano_nell_indice() {
    let dir = temp_dir("prints-list");
    let pdf = pdf_bytes("prints-list-src", 1);
    {
        let archive = Archive::open(dir.clone());
        scan(&archive, 1, "Ricevuta", SaveFormat::Pdf, 1000);
        print(&archive, "Bolletta", "bolletta.pdf", &pdf, &record(2, true), 2000);
        scan(&archive, 1, "Foto", SaveFormat::Jpeg, 3000);
        print(&archive, "Foto stampata", "foto.jpg", PAGE, &record(1, false), 4000);
    }

    // Un nuovo avvio
    let archive = Archive::open(dir.clone());
    let first = archive.list_documents().unwrap();
    let second = archive.list_documents().unwrap();
    assert_eq!(first, second);
    assert_eq!(
        first.iter().map(|e| e.created_at).collect::<Vec<_>>(),
        [4000, 3000, 2000, 1000],
        "dalla più recente"
    );
    assert_eq!(kinds(&first), ["print", "scan", "print", "scan"]);
    assert_eq!(
        first.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(),
        ["Foto stampata", "Foto", "Bolletta", "Ricevuta"]
    );
    assert_eq!(wire(&first[2])["copies"], 2);
    assert_eq!(wire(&first[1])["copies"], 1);

    // L'indice sul disco tiene le stampe
    let on_disk = index::load(&dir).unwrap().entries;
    assert_eq!(on_disk.len(), 4, "{on_disk:?}");
    assert_eq!(kinds(&on_disk).iter().filter(|k| *k == "print").count(), 2);

    // `list` (dietro `list_scans`) dà solo le scansioni, senza togliere le
    // stampe dall'indice
    let scans = archive.list().unwrap();
    assert_eq!(scans.iter().map(|e| e.created_at).collect::<Vec<_>>(), [3000, 1000]);
    assert_eq!(kinds(&scans), ["scan", "scan"]);
    assert_eq!(index::load(&dir).unwrap().entries.len(), 4);

    // …e anche a un altro avvio
    let again = Archive::open(dir.clone()).list_documents().unwrap();
    assert_eq!(again, first);
    for entry in first.iter().filter(|e| wire(e)["kind"] == "print") {
        assert!(dir.join(&entry.files[0]).is_file(), "{:?}", entry.files);
    }
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC4
#[test]
fn index_senza_kind_vale_scan() {
    let dir = temp_dir("prints-old-index");
    fs::create_dir_all(&dir).unwrap();
    let pdf = pdf_bytes("prints-old-index-src", 1);
    fs::write(dir.join("Vecchia.pdf"), &pdf).unwrap();
    fs::write(dir.join("Vecchia foto.jpg"), PAGE).unwrap();
    // Le voci di prima del lotto 5: senza `kind` e senza `copies`
    let list = json!([
        {
            "id": "1000-0", "name": "Vecchia", "files": ["Vecchia.pdf"], "format": "pdf",
            "pages": 1, "resolution": 75, "color": "color", "createdAt": 1000, "bytes": pdf.len()
        },
        {
            "id": "2000-1", "name": "Vecchia foto", "files": ["Vecchia foto.jpg"], "format": "jpeg",
            "pages": 1, "resolution": 75, "color": "gray", "createdAt": 2000, "bytes": PAGE.len()
        }
    ]);
    fs::write(dir.join(index::INDEX), list.to_string()).unwrap();

    let loaded = index::load(&dir).unwrap();
    assert!(!loaded.dirty, "nessuna voce scartata");
    assert_eq!(loaded.entries.len(), 2);
    assert_eq!(kinds(&loaded.entries), ["scan", "scan"]);
    for entry in &loaded.entries {
        assert_eq!(wire(entry)["copies"], 1, "{entry:?}");
    }

    let archive = Archive::open(dir.clone());
    let docs = archive.list_documents().unwrap();
    assert_eq!(
        docs.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(),
        ["2000-1", "1000-0"]
    );
    assert_eq!(kinds(&docs), ["scan", "scan"]);
    assert_eq!(archive.list().unwrap(), docs);
    assert_eq!(index::load(&dir).unwrap().entries.len(), 2);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC5
#[test]
fn indice_stampa_manomessa_scartata() {
    let dir = temp_dir("prints-tamper");
    let outside = temp_dir("prints-tamper-outside");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("Doc.pdf"), b"segreto").unwrap();
    fs::write(outside.join("miniatura.jpg"), b"segreto").unwrap();
    let pdf = pdf_bytes("prints-tamper-src", 1);

    let stampe = dir.join("stampe");
    let make = |id: &str, files: &[&str]| {
        let folder = stampe.join(id);
        fs::create_dir_all(&folder).unwrap();
        for f in files {
            fs::write(folder.join(f), &pdf).unwrap();
        }
    };
    // La sola voce buona
    make("p5", &["Doc.pdf", "miniatura.jpg"]);
    make("p1", &[]);
    make("p8", &["Doc.pdf", "Altro.pdf"]);
    make("p10", &["impostazioni.json"]);
    make("p11", &[".nascosto.pdf"]);
    fs::create_dir_all(stampe.join("p14").join("sotto")).unwrap();
    fs::write(stampe.join("p14").join("sotto").join("Doc.pdf"), &pdf).unwrap();
    fs::write(dir.join("Fuori.pdf"), &pdf).unwrap();
    #[cfg(unix)]
    {
        // Il file della stampa è un collegamento verso fuori
        make("p4", &[]);
        std::os::unix::fs::symlink(outside.join("Doc.pdf"), stampe.join("p4").join("Doc.pdf")).unwrap();
        // La cartella della stampa è un collegamento verso fuori
        std::os::unix::fs::symlink(&outside, stampe.join("p6")).unwrap();
    }
    let absolute = outside.join("Doc.pdf").to_string_lossy().into_owned();
    let mut scan_in_prints = print_json("s9", &["stampe/p5/Doc.pdf"]);
    scan_in_prints["kind"] = json!("scan");
    let list = json!([
        print_json("p5", &["stampe/p5/Doc.pdf"]),
        // `..` che esce dalla cartella della stampa
        print_json("p1", &["stampe/p1/../p5/Doc.pdf"]),
        print_json("p0", &["stampe/../Fuori.pdf"]),
        // La cartella di un altro id
        print_json("p2", &["stampe/p5/Doc.pdf"]),
        // Un percorso assoluto
        print_json("p3", &[absolute.as_str()]),
        // Un collegamento simbolico, al file o alla cartella
        print_json("p4", &["stampe/p4/Doc.pdf"]),
        print_json("p6", &["stampe/p6/Doc.pdf"]),
        // Fuori da stampe/
        print_json("p7", &["Fuori.pdf"]),
        // Più di un file
        print_json("p8", &["stampe/p8/Doc.pdf", "stampe/p8/Altro.pdf"]),
        // Non un PDF o un JPEG, un nome nascosto, una cartella in più
        print_json("p10", &["stampe/p10/impostazioni.json"]),
        print_json("p11", &["stampe/p11/.nascosto.pdf"]),
        print_json("p14", &["stampe/p14/sotto/Doc.pdf"]),
        // Un id che non è un nome semplice
        print_json("p5/..", &["stampe/p5/../Doc.pdf"]),
        // Una scansione resta nella cartella principale
        scan_in_prints,
    ]);
    fs::write(dir.join(index::INDEX), list.to_string()).unwrap();

    let bad = [
        "p0", "p1", "p2", "p3", "p4", "p6", "p7", "p8", "p10", "p11", "p14", "p5/..", "s9",
    ];
    let archive = Archive::open(dir.clone());
    let docs = archive.list_documents().unwrap();
    let ids: Vec<&str> = docs.iter().map(|e| e.id.as_str()).collect();
    assert!(ids.contains(&"p5"), "{ids:?}");
    for id in bad {
        assert!(!ids.contains(&id), "{id} doveva essere scartata: {ids:?}");
        assert!(archive.paths(id).is_err(), "{id}");
        assert!(archive.preview(id).is_err(), "{id}");
        let err = archive.delete(id).unwrap_err();
        assert_eq!(err.kind(), "not-found", "{id}: {err}");
    }
    // L'indice riscritto non le ha più
    let on_disk: Vec<String> = index::load(&dir).unwrap().entries.into_iter().map(|e| e.id).collect();
    assert!(on_disk.contains(&"p5".to_string()), "{on_disk:?}");
    for id in bad {
        assert!(!on_disk.iter().any(|i| i == id), "{id}: {on_disk:?}");
    }
    // Niente di fuori è stato toccato, e la stampa buona c'è ancora
    assert_eq!(fs::read(outside.join("Doc.pdf")).unwrap(), b"segreto");
    assert_eq!(fs::read(outside.join("miniatura.jpg")).unwrap(), b"segreto");
    assert_eq!(fs::read(stampe.join("p5").join("Doc.pdf")).unwrap(), pdf);
    assert_eq!(archive.paths("p5").unwrap(), [stampe.join("p5").join("Doc.pdf")]);
    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&outside);
}

/// T1/AC6
#[test]
fn archive_print_rifiuta_e_non_lascia_avanzi() {
    let dir = temp_dir("prints-invalid");
    let archive = Archive::open(dir.clone());
    let pdf = pdf_bytes("prints-invalid-src", 1);
    let mini = thumb();
    let settings = record(1, true);
    // Un archivio con una scansione e una stampa: stampe/ c'è già
    scan(&archive, 1, "Ricevuta", SaveFormat::Pdf, 1000);
    print(&archive, "Bolletta", "bolletta.pdf", &pdf, &settings, 2000);
    let docs = archive.list_documents().unwrap();
    assert_eq!(docs.len(), 2);
    let before = tree(&dir);

    let good = body("Nuova", "nuova.pdf", &settings, &pdf, &mini);
    let with_header = |h: Value, file: &[u8], thumb: &[u8]| framed(h.to_string().as_bytes(), file, thumb);
    let without = |field: &str| {
        let mut h = header("Nuova", "nuova.pdf", &settings, &pdf, &mini);
        h.as_object_mut().unwrap().remove(field);
        with_header(h, &pdf, &mini)
    };
    let mut lying_length = good.clone();
    lying_length[..4].copy_from_slice(&u32::MAX.to_le_bytes());
    let mut past_end = good.clone();
    past_end[..4].copy_from_slice(&u32::try_from(good.len()).unwrap().to_le_bytes());
    let mut big_settings = settings.clone();
    big_settings["nota"] = json!("x".repeat(70_000));
    let png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    let docx = b"PK\x03\x04\x14\0\x06\0word/document.xml".to_vec();
    let mut huge_pdf = b"%PDF-1.4\n".to_vec();
    huge_pdf.resize(100 * MB + 1, b' ');
    let mut huge_thumb = mini.clone();
    huge_thumb.resize(2 * MB + 1, 0);
    let mut short_file = header("Nuova", "nuova.pdf", &settings, &pdf, &mini);
    short_file["fileBytes"] = json!(pdf.len() + 1);
    let mut trailing = good.clone();
    trailing.extend_from_slice(b"avanzo");

    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("corpo troppo corto", vec![1, 0]),
        ("lunghezza dell'intestazione assurda", lying_length),
        ("intestazione oltre la fine del corpo", past_end),
        ("JSON rotto", framed(b"{\"name\": tagliato", &pdf, &mini)),
        ("JSON che non è un oggetto", framed(b"[1, 2]", &pdf, &mini)),
        ("JSON senza settings", without("settings")),
        ("JSON senza name", without("name")),
        ("JSON senza fileBytes", without("fileBytes")),
        (
            "JSON oltre 64 KB",
            body("Nuova", "nuova.pdf", &big_settings, &pdf, &mini),
        ),
        ("miniatura PNG", body("Nuova", "nuova.pdf", &settings, &pdf, &png)),
        ("miniatura vuota", body("Nuova", "nuova.pdf", &settings, &pdf, &[])),
        ("file Word", body("Nuova", "lettera.docx", &settings, &docx, &mini)),
        (
            "testo chiamato .pdf",
            body("Nuova", "finto.pdf", &settings, b"ciao", &mini),
        ),
        ("file vuoto", body("Nuova", "vuoto.pdf", &settings, &[], &mini)),
        (
            "file oltre 100 MB",
            body("Nuova", "enorme.pdf", &settings, &huge_pdf, &mini),
        ),
        (
            "miniatura oltre 2 MB",
            body("Nuova", "nuova.pdf", &settings, &pdf, &huge_thumb),
        ),
        ("fileBytes che non torna", with_header(short_file, &pdf, &mini)),
        ("byte in più in coda", trailing),
    ];
    for (label, request) in cases {
        let result = archive.save_print(&request, 3000);
        let err = result.expect_err(label);
        assert_eq!(err.kind(), "invalid-print", "{label}: {err}");
        assert!(tree(&dir) == before, "{label}: l'archivio deve restare com'era");
    }
    assert_eq!(archive.list_documents().unwrap(), docs);

    // La busta buona, dopo tutti i rifiuti, si salva
    let saved = archive.save_print(&good, 4000).unwrap();
    assert_eq!(saved.name, "Nuova");
    assert_eq!(archive.list_documents().unwrap().len(), 3);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC7
#[test]
fn anteprima_di_una_stampa() {
    let dir = temp_dir("prints-preview");
    let archive = Archive::open(dir.clone());
    let pdf = pdf_bytes("prints-preview-src", 1);
    let mini = thumb();
    let doc = archive
        .save_print(&body("Bolletta", "bolletta.pdf", &record(1, true), &pdf, &mini), 1000)
        .unwrap();
    let photo = archive
        .save_print(&body("Foto", "foto.jpg", &record(1, true), PAGE, &mini), 2000)
        .unwrap();
    // L'anteprima è la miniatura salvata, per il PDF e per il JPEG
    assert_eq!(archive.preview(&doc.id).unwrap(), mini);
    assert_eq!(archive.preview(&photo.id).unwrap(), mini);
    assert_eq!(
        fs::read(dir.join("stampe").join(&doc.id).join("miniatura.jpg")).unwrap(),
        mini
    );

    // Una miniatura sostituita da un collegamento verso fuori non si legge
    #[cfg(unix)]
    {
        let outside = dir.with_extension("prints-preview-outside.jpg");
        fs::write(&outside, b"segreto").unwrap();
        let link = dir.join("stampe").join(&doc.id).join("miniatura.jpg");
        fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        let read = archive.preview(&doc.id);
        assert!(!matches!(&read, Ok(data) if data.as_slice() == b"segreto"), "{read:?}");
        assert_eq!(fs::read(&outside).unwrap(), b"segreto");
        let _ = fs::remove_file(&outside);
    }
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC8
#[test]
fn stampa_eliminata_con_la_cartella() {
    let dir = temp_dir("prints-delete");
    let archive = Archive::open(dir.clone());
    let pdf = pdf_bytes("prints-delete-src", 1);
    let ricevuta = scan(&archive, 1, "Ricevuta", SaveFormat::Pdf, 1000);
    let doc = print(&archive, "Bolletta", "bolletta.pdf", &pdf, &record(1, true), 2000);
    let photo = print(&archive, "Foto", "foto.jpg", PAGE, &record(1, true), 3000);
    let folder = dir.join("stampe").join(&doc.id);
    // Qualcosa in più nella cartella della stampa: va via con lei
    fs::write(folder.join("nota.txt"), b"x").unwrap();
    let outside: PathBuf = dir.with_extension("prints-delete-outside.pdf");
    fs::write(&outside, b"di qualcun altro").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, folder.join("collegamento.pdf")).unwrap();

    archive.delete(&doc.id).unwrap();
    assert!(
        folder.symlink_metadata().is_err(),
        "la cartella della stampa sparisce tutta"
    );
    // Il collegamento se ne va, il file a cui puntava no
    assert_eq!(fs::read(&outside).unwrap(), b"di qualcun altro");
    let on_disk = index::load(&dir).unwrap().entries;
    assert!(!on_disk.iter().any(|e| e.id == doc.id), "{on_disk:?}");
    assert_eq!(on_disk.len(), 2);
    let left: Vec<String> = archive.list_documents().unwrap().into_iter().map(|e| e.id).collect();
    assert_eq!(left, [photo.id.clone(), ricevuta.id.clone()]);
    // Gli altri documenti sono intatti
    assert!(dir.join(&photo.files[0]).is_file());
    assert!(dir.join("stampe").join(&photo.id).join("miniatura.jpg").is_file());
    assert!(dir.join(&ricevuta.files[0]).is_file());
    // Una seconda volta non c'è più
    assert_eq!(archive.delete(&doc.id).unwrap_err().kind(), "not-found");
    let _ = fs::remove_file(&outside);
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC9
#[test]
fn avanzi_di_stampa_tolti_all_apertura() {
    let dir = temp_dir("prints-leftovers");
    let pdf = pdf_bytes("prints-leftovers-src", 1);
    let old = STALE + Duration::from_secs(600);
    let entry = {
        let archive = Archive::open(dir.clone());
        print(&archive, "Bolletta", "bolletta.pdf", &pdf, &record(1, true), 1000)
    };
    let stampe = dir.join("stampe");
    let stale_tmp = stampe.join("111-0.tmp");
    let fresh_tmp = stampe.join("222-0.tmp");
    for tmp in [&stale_tmp, &fresh_tmp] {
        fs::create_dir_all(tmp).unwrap();
        fs::write(tmp.join("Doc.pdf"), &pdf).unwrap();
        fs::write(tmp.join("miniatura.jpg"), thumb()).unwrap();
    }
    set_old(&stale_tmp, old);
    // Una stampa vera, vecchia quanto l'avanzo: resta
    let real = stampe.join(&entry.id);
    set_old(&real, old);
    // Un avanzo che è un collegamento verso fuori: non si segue
    let outside = temp_dir("prints-leftovers-outside");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("importante.pdf"), b"importante").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(&outside, stampe.join("333-0.tmp")).unwrap();

    // All'apertura: via quelle vecchie, restano le recenti
    let archive = Archive::open(dir.clone());
    assert!(stale_tmp.symlink_metadata().is_err(), "l'avanzo vecchio va tolto");
    assert!(
        fresh_tmp.join("Doc.pdf").is_file(),
        "l'avanzo recente può essere una stampa in corso"
    );
    assert!(
        real.join("Bolletta.pdf").is_file(),
        "una stampa salvata non è un avanzo"
    );
    assert_eq!(fs::read(outside.join("importante.pdf")).unwrap(), b"importante");

    // Con età zero va via anche quella recente, mai la stampa salvata
    archive.remove_leftovers(Duration::ZERO);
    assert!(fresh_tmp.symlink_metadata().is_err());
    assert!(real.join("Bolletta.pdf").is_file());
    assert!(real.join("impostazioni.json").is_file() && real.join("miniatura.jpg").is_file());
    assert_eq!(fs::read(outside.join("importante.pdf")).unwrap(), b"importante");
    let docs = archive.list_documents().unwrap();
    assert_eq!(docs, [entry]);
    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&outside);
}
