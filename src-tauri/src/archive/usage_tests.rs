//! Lo spazio delle stampe nell'archivio e la pulizia di quelle vecchie
//! (lotto 5 spazio, T1): `Archive::usage` (dietro il comando
//! `archive_usage`) e `Archive::prune_prints` (dietro `prune_prints`).
//!
//! I risultati si leggono serializzati, come li riceve l'interfaccia:
//! `{ bytes, prints }` e `{ removed, bytes }`.
//!
//! Ogni prova lavora su un archivio vero in una cartella temporanea. Le
//! stampe passano da `save_print`, con la data di archiviazione scelta
//! dalla prova; la pulizia riceve l'ora "adesso" come parametro.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use super::testing::{PAGE, temp_dir};
use super::{Archive, ArchiveEntry, SaveFormat, ScanMeta, index};
use crate::escl::ScanColor;

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
/// "Adesso" per la pulizia: abbastanza avanti da poter tornare indietro
/// di mesi
const NOW: u64 = 400 * DAY_MS;

// ---------------------------------------------------------------------------
// Aiuti

/// Il record di una stampa come lo manda l'interfaccia (`toPrintRecord`).
fn record() -> Value {
    json!({
        "version": 1,
        "settings": {
            "media": "iso_a4_210x297mm",
            "mediaType": "stationery",
            "quality": "normal",
            "color": true,
            "copies": 1,
            "borderless": false,
            "duplex": false
        },
        "pages": [1],
        "order": [0],
        "fit": "fit",
        "turns": {},
        "duplex": false
    })
}

/// Il corpo di `archive_print`: lunghezza dell'intestazione, intestazione,
/// file, miniatura.
fn body(name: &str, file: &[u8], thumb: &[u8]) -> Vec<u8> {
    let header = json!({
        "name": name,
        "fileName": "foto.jpg",
        "settings": record(),
        "fileBytes": file.len(),
        "thumbnailBytes": thumb.len()
    })
    .to_string();
    let mut out = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    out.extend_from_slice(header.as_bytes());
    out.extend_from_slice(file);
    out.extend_from_slice(thumb);
    out
}

/// Una miniatura JPEG piccola, diversa dalla pagina di prova.
fn thumb() -> Vec<u8> {
    let image = image::RgbImage::from_pixel(40, 30, image::Rgb([30, 120, 200]));
    let mut out = Vec::new();
    image::DynamicImage::ImageRgb8(image)
        .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80))
        .unwrap();
    out
}

/// Una stampa archiviata `days` giorni prima di `NOW`.
fn print_days_ago(archive: &Archive, name: &str, days: u64) -> ArchiveEntry {
    archive
        .save_print(&body(name, PAGE, &thumb()), NOW - days * DAY_MS)
        .unwrap()
}

/// Una scansione JPEG di una pagina archiviata `days` giorni prima di
/// `NOW`.
fn scan_days_ago(archive: &Archive, name: &str, days: u64) -> ArchiveEntry {
    let mut spool = archive.spool().unwrap();
    spool.add(PAGE).unwrap();
    let meta = ScanMeta {
        name: name.into(),
        format: SaveFormat::Jpeg,
        resolution: 75,
        color: ScanColor::Color,
        page_pixels: (620, 877),
    };
    archive.save(spool, &meta, NOW - days * DAY_MS).unwrap()
}

fn print_folder(dir: &Path, entry: &ArchiveEntry) -> PathBuf {
    dir.join("stampe").join(&entry.id)
}

/// La somma delle dimensioni dei file regolari sotto `dir`, senza seguire
/// né contare i collegamenti simbolici.
fn regular_bytes(dir: &Path) -> u64 {
    let mut total = 0;
    for item in fs::read_dir(dir).unwrap().flatten() {
        let meta = item.path().symlink_metadata().unwrap();
        if meta.is_dir() {
            total += regular_bytes(&item.path());
        } else if meta.is_file() {
            total += meta.len();
        }
    }
    total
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

fn ids(entries: &[ArchiveEntry]) -> Vec<String> {
    let mut list: Vec<String> = entries.iter().map(|e| e.id.clone()).collect();
    list.sort();
    list
}

fn usage(archive: &Archive) -> Value {
    serde_json::to_value(archive.usage().unwrap()).unwrap()
}

fn prune(archive: &Archive, days: u32) -> Value {
    serde_json::to_value(archive.prune_prints(days, NOW).unwrap()).unwrap()
}

// ---------------------------------------------------------------------------
// Prove

/// T1/AC1
#[test]
fn usage_conta_solo_le_stampe() {
    // Il comando dell'interfaccia esiste ed è registrato in lib.rs
    let _archive_usage = crate::commands::archive::archive_usage;
    assert!(
        include_str!("../lib.rs").contains("commands::archive::archive_usage"),
        "archive_usage va registrato in generate_handler! di lib.rs"
    );

    let dir = temp_dir("usage-count");
    let archive = Archive::open(dir.clone());
    let first = print_days_ago(&archive, "Bolletta", 3);
    let scan = scan_days_ago(&archive, "Ricevuta", 2);
    let second = print_days_ago(&archive, "Foto", 1);

    // Le cartelle delle stampe hanno copia, impostazioni e miniatura
    let expected = regular_bytes(&print_folder(&dir, &first)) + regular_bytes(&print_folder(&dir, &second));
    assert!(expected > 2 * PAGE.len() as u64, "{expected}");
    let scan_bytes = fs::metadata(dir.join(&scan.files[0])).unwrap().len();
    assert!(scan_bytes > 0);

    assert_eq!(usage(&archive), json!({ "bytes": expected, "prints": 2 }));
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC2
#[test]
fn usage_senza_stampe() {
    // Archivio mai usato: la cartella non c'è ancora
    let dir = temp_dir("usage-empty");
    let archive = Archive::open(dir.clone());
    assert_eq!(usage(&archive), json!({ "bytes": 0, "prints": 0 }));

    // Solo scansioni, con le loro anteprime
    scan_days_ago(&archive, "Ricevuta", 2);
    scan_days_ago(&archive, "Contratto", 1);
    assert_eq!(usage(&archive), json!({ "bytes": 0, "prints": 0 }));
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC3
#[test]
fn prune_toglie_solo_le_stampe_vecchie() {
    // Il comando dell'interfaccia esiste ed è registrato in lib.rs
    let _prune_prints = crate::commands::archive::prune_prints;
    assert!(
        include_str!("../lib.rs").contains("commands::archive::prune_prints"),
        "prune_prints va registrato in generate_handler! di lib.rs"
    );

    let dir = temp_dir("prune-old");
    let archive = Archive::open(dir.clone());
    let recent = print_days_ago(&archive, "Recente", 10);
    let limit = print_days_ago(&archive, "Al limite", 30);
    let old = print_days_ago(&archive, "Vecchia", 45);
    let old_folder = print_folder(&dir, &old);
    let old_bytes = regular_bytes(&old_folder);
    assert!(old_bytes > PAGE.len() as u64);
    // Un'anteprima con l'id della stampa vecchia: va via con lei
    let previews = dir.join(".previews");
    fs::create_dir_all(&previews).unwrap();
    let old_preview = previews.join(format!("{}.jpg", old.id));
    fs::write(&old_preview, thumb()).unwrap();
    let recent_tree = tree(&print_folder(&dir, &recent));
    let limit_tree = tree(&print_folder(&dir, &limit));

    assert_eq!(prune(&archive, 30), json!({ "removed": 1, "bytes": old_bytes }));

    assert!(
        old_folder.symlink_metadata().is_err(),
        "la cartella della stampa vecchia sparisce tutta"
    );
    assert!(old_preview.symlink_metadata().is_err(), "l'anteprima va tolta");
    // Le altre due sono intatte, file e voci
    assert_eq!(tree(&print_folder(&dir, &recent)), recent_tree);
    assert_eq!(tree(&print_folder(&dir, &limit)), limit_tree);
    let on_disk = index::load(&dir).unwrap().entries;
    assert_eq!(ids(&on_disk), ids(&[recent.clone(), limit.clone()]));
    assert_eq!(
        ids(&archive.list_documents().unwrap()),
        ids(&[recent.clone(), limit.clone()])
    );

    // Una seconda volta non c'è più niente da togliere
    assert_eq!(prune(&archive, 30), json!({ "removed": 0, "bytes": 0 }));
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC4
#[test]
fn prune_non_tocca_le_scansioni() {
    let dir = temp_dir("prune-scans");
    let archive = Archive::open(dir.clone());
    let old_scan = scan_days_ago(&archive, "Ricevuta vecchia", 90);
    let older_scan = scan_days_ago(&archive, "Contratto antico", 365);
    let before = tree(&dir);
    let index_before = index::load(&dir).unwrap().entries;
    assert_eq!(index_before.len(), 2);

    assert_eq!(prune(&archive, 30), json!({ "removed": 0, "bytes": 0 }));

    // File, anteprime e indice com'erano
    assert_eq!(tree(&dir), before);
    assert_eq!(index::load(&dir).unwrap().entries, index_before);
    assert_eq!(ids(&archive.list_documents().unwrap()), ids(&[old_scan, older_scan]));
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC5
#[test]
fn prune_resta_dopo_la_riapertura() {
    let dir = temp_dir("prune-reopen");
    let kept = {
        let archive = Archive::open(dir.clone());
        let scan = scan_days_ago(&archive, "Ricevuta", 100);
        let recent = print_days_ago(&archive, "Recente", 5);
        print_days_ago(&archive, "Vecchia", 60);
        print_days_ago(&archive, "Antica", 200);
        let result = prune(&archive, 30);
        assert_eq!(result["removed"], 2, "{result}");
        vec![scan, recent]
    };

    let reopened = Archive::open(dir.clone());
    let listed = reopened.list_documents().unwrap();
    assert_eq!(ids(&listed), ids(&kept));
    assert_eq!(ids(&index::load(&dir).unwrap().entries), ids(&kept));
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC6
#[test]
fn prune_giorni_non_validi() {
    let dir = temp_dir("prune-days");
    let archive = Archive::open(dir.clone());
    scan_days_ago(&archive, "Ricevuta", 100);
    print_days_ago(&archive, "Antica", 300);
    print_days_ago(&archive, "Recente", 1);
    let before = tree(&dir);

    for days in [0, 36501, u32::MAX] {
        let err = archive.prune_prints(days, NOW).unwrap_err();
        assert_eq!(err.kind(), "invalid-days", "{days}: {err:?}");
        assert_eq!(err.to_string(), "Numero di giorni non valido", "{days}");
        assert_eq!(tree(&dir), before, "{days}: l'archivio resta com'era");
    }
    // Il limite più alto è valido
    let result = prune(&archive, 36500);
    assert_eq!(result, json!({ "removed": 0, "bytes": 0 }));
    let _ = fs::remove_dir_all(&dir);
}

/// T1/AC7
#[cfg(unix)]
#[test]
fn usage_e_prune_non_seguono_i_link() {
    let dir = temp_dir("usage-links");
    let archive = Archive::open(dir.clone());
    let old = print_days_ago(&archive, "Vecchia", 60);
    let folder = print_folder(&dir, &old);
    let real_bytes = regular_bytes(&folder);
    // Un file grande fuori dall'archivio, raggiunto da un collegamento
    // dentro la cartella della stampa
    let outside: PathBuf = dir.with_extension("usage-links-outside.bin");
    let content = vec![7u8; 100_000];
    fs::write(&outside, &content).unwrap();
    let link = folder.join("collegamento.bin");
    std::os::unix::fs::symlink(&outside, &link).unwrap();
    // E una cartella fuori, raggiunta da un collegamento
    let outside_dir: PathBuf = dir.with_extension("usage-links-outside-dir");
    let _ = fs::remove_dir_all(&outside_dir);
    fs::create_dir_all(&outside_dir).unwrap();
    fs::write(outside_dir.join("dentro.bin"), &content).unwrap();
    std::os::unix::fs::symlink(&outside_dir, folder.join("cartella")).unwrap();

    assert_eq!(usage(&archive), json!({ "bytes": real_bytes, "prints": 1 }));

    assert_eq!(prune(&archive, 30), json!({ "removed": 1, "bytes": real_bytes }));
    assert!(folder.symlink_metadata().is_err(), "la cartella della stampa sparisce");
    // I collegamenti se ne vanno, i file a cui puntavano no
    assert_eq!(fs::read(&outside).unwrap(), content);
    assert_eq!(fs::read(outside_dir.join("dentro.bin")).unwrap(), content);
    assert_eq!(usage(&archive), json!({ "bytes": 0, "prints": 0 }));
    let _ = fs::remove_file(&outside);
    let _ = fs::remove_dir_all(&outside_dir);
    let _ = fs::remove_dir_all(&dir);
}
