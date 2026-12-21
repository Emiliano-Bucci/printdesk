//! Documenti nel Cestino del Mac (contro-proposta, T18):
//! `Archive::trash_with` sposta i file di una scansione, o la cartella di una
//! stampa, con un `TrashOps` e toglie la voce dall'indice. `Archive::trash`
//! fa lo stesso con il Cestino vero (crate `trash`), che qui non si tocca:
//! le prove usano un cestino finto, una cartella temporanea.
//!
//! Ogni prova lavora su un archivio vero in una cartella temporanea.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde_json::json;

use super::testing::{PAGE, temp_dir};
use super::{Archive, ArchiveEntry, ArchiveError, SaveFormat, ScanMeta, TrashOps, names};
use crate::escl::ScanColor;

// ---------------------------------------------------------------------------
// Aiuti

/// Il cestino finto: sposta ogni percorso ricevuto nella sua cartella e se
/// li segna. Con `fail`, non sposta niente e risponde con un errore.
struct FakeTrash {
    bin: PathBuf,
    received: Vec<PathBuf>,
    fail: bool,
}

impl FakeTrash {
    fn new(bin: PathBuf) -> Self {
        fs::create_dir_all(&bin).unwrap();
        FakeTrash {
            bin,
            received: Vec::new(),
            fail: false,
        }
    }

    fn failing(bin: PathBuf) -> Self {
        FakeTrash {
            fail: true,
            ..FakeTrash::new(bin)
        }
    }
}

impl TrashOps for FakeTrash {
    fn trash(&mut self, paths: &[PathBuf]) -> io::Result<()> {
        self.received.extend(paths.iter().cloned());
        if self.fail {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "Cestino non raggiungibile",
            ));
        }
        for path in paths {
            let name = path.file_name().unwrap();
            fs::rename(path, self.bin.join(name))?;
        }
        Ok(())
    }
}

fn meta(name: &str, format: SaveFormat) -> ScanMeta {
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
    archive.save(spool, &meta(name, format), now).unwrap()
}

/// Una stampa archiviata di un JPEG, con la busta di `archive_print`.
fn print(archive: &Archive, name: &str, now: u64) -> ArchiveEntry {
    let settings = json!({
        "version": 1,
        "settings": { "copies": 1, "color": true },
        "pages": [1],
        "order": [0],
        "fit": "fit",
        "turns": {},
        "duplex": false
    });
    let header = json!({
        "name": name,
        "fileName": format!("{name}.jpg"),
        "settings": settings,
        "fileBytes": PAGE.len(),
        "thumbnailBytes": PAGE.len()
    })
    .to_string();
    let mut body = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    body.extend_from_slice(header.as_bytes());
    body.extend_from_slice(PAGE);
    body.extend_from_slice(PAGE);
    archive.save_print(&body, now).unwrap()
}

fn ids(archive: &Archive) -> Vec<String> {
    archive.list_documents().unwrap().into_iter().map(|e| e.id).collect()
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut list: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter_map(|i| i.file_name().into_string().ok())
        .collect();
    list.sort();
    list
}

// ---------------------------------------------------------------------------
// T18/AC1

#[test]
fn archive_trash_moves_scan_to_trash() {
    // Il Cestino vero esiste (crate `trash`), con la stessa forma, e il
    // comando dell'interfaccia è registrato in lib.rs
    let _real: fn(&Archive, &str) -> Result<(), ArchiveError> = Archive::trash;
    assert!(
        include_str!("../lib.rs").contains("trash_document"),
        "trash_document va registrato in generate_handler! di lib.rs"
    );

    let dir = temp_dir("trash-scan");
    let bin = temp_dir("trash-scan-bin");
    let archive = Archive::open(dir.clone());
    // Una scansione di tre JPEG (tre file) e una che resta
    let gone = scan(&archive, 3, "Bollette", SaveFormat::Jpeg, 1_000);
    let kept = scan(&archive, 1, "Contratto", SaveFormat::Pdf, 2_000);
    assert_eq!(gone.files.len(), 3);

    let mut trash = FakeTrash::new(bin.clone());
    archive.trash_with(&gone.id, &mut trash).unwrap();

    // Al Cestino vanno proprio i file della scansione, tutti e soli quelli
    let mut expected: Vec<PathBuf> = gone.files.iter().map(|f| dir.join(f)).collect();
    expected.sort();
    let mut received = trash.received.clone();
    received.sort();
    assert_eq!(received, expected);

    // Sono nel Cestino, non più nell'archivio
    let mut files = gone.files.clone();
    files.sort();
    assert_eq!(names_in(&bin), files);
    for f in &gone.files {
        assert!(!dir.join(f).exists(), "{f} è ancora nell'archivio");
    }
    // L'indice non la elenca più; l'altra resta, con il suo file
    assert_eq!(ids(&archive), vec![kept.id.clone()]);
    assert!(dir.join(&kept.files[0]).exists());
    // Anche rileggendo l'archivio da capo
    assert_eq!(ids(&Archive::open(dir.clone())), vec![kept.id]);

    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&bin);
}

// ---------------------------------------------------------------------------
// T18/AC2

#[test]
fn archive_trash_moves_print_dir_to_trash() {
    let dir = temp_dir("trash-print");
    let bin = temp_dir("trash-print-bin");
    let archive = Archive::open(dir.clone());
    let gone = print(&archive, "Relazione", 1_000);
    let kept = scan(&archive, 1, "Contratto", SaveFormat::Pdf, 2_000);
    let folder = dir.join(names::PRINTS).join(&gone.id);
    assert!(folder.is_dir(), "la stampa ha la sua cartella in stampe/");

    let mut trash = FakeTrash::new(bin.clone());
    archive.trash_with(&gone.id, &mut trash).unwrap();

    // Al Cestino va la cartella intera della stampa, una sola voce
    assert_eq!(trash.received, vec![folder.clone()]);
    assert!(!folder.exists(), "la cartella della stampa è ancora nell'archivio");
    assert!(bin.join(&gone.id).is_dir(), "la cartella non è nel Cestino");
    assert!(!names_in(&bin.join(&gone.id)).is_empty());
    // Tolta dall'indice; la scansione resta
    assert_eq!(ids(&archive), vec![kept.id.clone()]);
    assert_eq!(ids(&Archive::open(dir.clone())), vec![kept.id]);

    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&bin);
}

// ---------------------------------------------------------------------------
// T18/AC3

#[test]
fn archive_trash_failure_keeps_entry() {
    let dir = temp_dir("trash-fail");
    let bin = temp_dir("trash-fail-bin");
    let archive = Archive::open(dir.clone());
    let scanned = scan(&archive, 2, "Bollette", SaveFormat::Jpeg, 1_000);
    let printed = print(&archive, "Relazione", 2_000);
    let before = ids(&archive);

    // La scansione: errore, la voce e i file restano
    let mut trash = FakeTrash::failing(bin.clone());
    let result = archive.trash_with(&scanned.id, &mut trash);
    assert!(result.is_err(), "lo spostamento non riuscito va restituito come errore");
    assert!(!trash.received.is_empty(), "il Cestino non è stato chiamato");
    assert_eq!(ids(&archive), before);
    for f in &scanned.files {
        assert!(dir.join(f).exists(), "{f} non c'è più");
    }

    // La stampa: lo stesso, la cartella resta al suo posto
    let mut trash = FakeTrash::failing(bin.clone());
    assert!(archive.trash_with(&printed.id, &mut trash).is_err());
    assert_eq!(ids(&archive), before);
    assert!(dir.join(names::PRINTS).join(&printed.id).is_dir());

    // Riaprendo l'archivio i due documenti ci sono ancora
    assert_eq!(ids(&Archive::open(dir.clone())), before);

    // Un id che non c'è: not-found, il Cestino non si chiama
    let mut trash = FakeTrash::new(bin.clone());
    let missing = archive.trash_with("non-esiste", &mut trash).unwrap_err();
    assert_eq!(missing.kind(), "not-found");
    assert!(trash.received.is_empty());

    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&bin);
}
