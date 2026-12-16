//! Rinomina di un documento dell'archivio (T2): `Archive::rename`, il
//! comando `rename_document` e, per i guasti a metà, `rename_with` con un
//! `RenameOps` che fallisce alla chiamata scelta.
//!
//! Ogni prova lavora su un archivio vero in una cartella temporanea, con
//! scansioni salvate da `Archive::save`.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use super::testing::{PAGE, temp_dir};
use super::{Archive, ArchiveEntry, RenameOps, SaveFormat, ScanMeta, index, rename_with};
use crate::escl::ScanColor;

const NAME_TAKEN: &str = "Esiste già un documento con questo nome";

fn meta(name: &str, format: SaveFormat) -> ScanMeta {
    ScanMeta {
        name: name.into(),
        format,
        resolution: 75,
        color: ScanColor::Color,
        page_pixels: (620, 877),
    }
}

fn save(archive: &Archive, pages: usize, name: &str, format: SaveFormat, now: u64) -> ArchiveEntry {
    let mut spool = archive.spool().unwrap();
    for _ in 0..pages {
        spool.add(PAGE).unwrap();
    }
    archive.save(spool, &meta(name, format), now).unwrap()
}

/// La cartella com'è: i file (cartelle interne escluse) con il loro
/// contenuto, e i byte di `index.json`.
#[derive(Debug, PartialEq)]
struct Snapshot {
    files: Vec<(String, Vec<u8>)>,
    index: Vec<u8>,
}

fn snapshot(dir: &Path) -> Snapshot {
    let mut files: Vec<(String, Vec<u8>)> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter(|i| i.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|i| i.file_name().into_string().ok())
        .filter(|n| n != index::INDEX)
        .map(|n| {
            let data = fs::read(dir.join(&n)).unwrap();
            (n, data)
        })
        .collect();
    files.sort();
    let index = fs::read(dir.join(index::INDEX)).unwrap_or_default();
    Snapshot { files, index }
}

fn file_names(dir: &Path) -> Vec<String> {
    snapshot(dir).files.into_iter().map(|(n, _)| n).collect()
}

/// Un archivio con un PDF "Bolletta" e un JPEG di tre pagine "Ricetta".
fn two_docs(tag: &str) -> (PathBuf, Archive, ArchiveEntry, ArchiveEntry) {
    let dir = temp_dir(tag);
    let archive = Archive::open(dir.clone());
    let bolletta = save(&archive, 1, "Bolletta", SaveFormat::Pdf, 1000);
    let ricetta = save(&archive, 3, "Ricetta", SaveFormat::Jpeg, 2000);
    assert_eq!(bolletta.files, ["Bolletta.pdf"]);
    assert_eq!(ricetta.files, ["Ricetta – 1.jpg", "Ricetta – 2.jpg", "Ricetta – 3.jpg"]);
    // L'elenco è già quello definitivo: le prove confrontano il prima e il dopo
    archive.list().unwrap();
    (dir, archive, bolletta, ricetta)
}

/// T2/AC1
#[test]
fn rename_document_ok() {
    // Il comando dell'interfaccia esiste e passa per l'archivio
    let _command = crate::commands::archive::rename_document;
    // …ed è registrato tra i comandi che l'interfaccia può chiamare
    assert!(
        include_str!("../lib.rs").contains("commands::archive::rename_document"),
        "rename_document va registrato in generate_handler! di lib.rs"
    );

    let (dir, archive, bolletta, ricetta) = two_docs("rename-ok");

    // JPEG di più pagine: ogni file prende il nome nuovo, con il suo numero
    let renamed = archive.rename(&ricetta.id, "Ricetta della nonna").unwrap();
    assert_eq!(renamed.name, "Ricetta della nonna");
    assert_eq!(
        renamed.files,
        [
            "Ricetta della nonna – 1.jpg",
            "Ricetta della nonna – 2.jpg",
            "Ricetta della nonna – 3.jpg"
        ]
    );
    // Il resto della voce non cambia
    assert_eq!(renamed.format, ricetta.format);
    assert_eq!(renamed.pages, ricetta.pages);
    assert_eq!(renamed.resolution, ricetta.resolution);
    assert_eq!(renamed.color, ricetta.color);
    assert_eq!(renamed.bytes, ricetta.bytes);
    assert_eq!(renamed.created_at, ricetta.created_at);
    for f in &renamed.files {
        assert_eq!(fs::read(dir.join(f)).unwrap(), PAGE, "{f}");
    }
    for f in &ricetta.files {
        assert!(dir.join(f).symlink_metadata().is_err(), "{f} non deve restare");
    }

    // L'indice sul disco ha la voce aggiornata, e solo quella è cambiata
    let on_disk = index::load(&dir).unwrap().entries;
    assert_eq!(on_disk.len(), 2);
    assert!(on_disk.contains(&renamed), "{on_disk:?}");
    assert!(on_disk.contains(&bolletta), "{on_disk:?}");
    let listed = archive.list().unwrap();
    assert_eq!(listed.iter().find(|e| e.id == renamed.id), Some(&renamed));
    assert!(!listed.iter().any(|e| e.name == "Ricetta"));
    // …anche a un nuovo avvio
    let names: Vec<_> = Archive::open(dir.clone())
        .list()
        .unwrap()
        .into_iter()
        .map(|e| e.name)
        .collect();
    assert_eq!(names, ["Ricetta della nonna", "Bolletta"]);

    // PDF di un solo file
    let pdf = archive.rename(&bolletta.id, "Bolletta luce dicembre").unwrap();
    assert_eq!(pdf.name, "Bolletta luce dicembre");
    assert_eq!(pdf.files, ["Bolletta luce dicembre.pdf"]);
    assert!(
        fs::read(dir.join("Bolletta luce dicembre.pdf"))
            .unwrap()
            .starts_with(b"%PDF-")
    );
    assert!(!file_names(&dir).contains(&"Bolletta.pdf".to_string()));

    // Solo le maiuscole dello stesso documento: è valido, non è "già usato"
    let upper = archive.rename(&pdf.id, "BOLLETTA LUCE DICEMBRE").unwrap();
    assert_eq!(upper.name, "BOLLETTA LUCE DICEMBRE");
    assert_eq!(upper.files, ["BOLLETTA LUCE DICEMBRE.pdf"]);
    assert!(file_names(&dir).contains(&"BOLLETTA LUCE DICEMBRE.pdf".to_string()));
    assert!(!file_names(&dir).contains(&"Bolletta luce dicembre.pdf".to_string()));

    // Lo stesso nome di adesso: niente cambia
    let before = snapshot(&dir);
    let same = archive.rename(&upper.id, "BOLLETTA LUCE DICEMBRE").unwrap();
    assert_eq!(same, upper);
    assert_eq!(snapshot(&dir), before);

    // Nella cartella restano solo i file dei due documenti
    assert_eq!(
        file_names(&dir),
        [
            "BOLLETTA LUCE DICEMBRE.pdf",
            "Ricetta della nonna – 1.jpg",
            "Ricetta della nonna – 2.jpg",
            "Ricetta della nonna – 3.jpg"
        ]
    );
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC2
#[test]
fn rename_document_nome_usato() {
    let (dir, archive, bolletta, ricetta) = two_docs("rename-taken");
    // Un PDF tagliato (senza la fine): sta nella cartella ma non nell'indice,
    // e `recover` non lo adotta
    fs::write(dir.join("ESTRANEO.pdf"), b"%PDF-1.4\n1 0 obj").unwrap();
    // Una pagina JPEG illeggibile, anche lei fuori dall'indice: prenderebbe
    // il posto della seconda pagina di "Nuovo"
    fs::write(dir.join("nuovo – 2.jpg"), b"non un jpeg").unwrap();
    archive.list().unwrap();
    let indexed = index::load(&dir).unwrap().entries;
    assert!(
        !indexed
            .iter()
            .any(|e| e.name == "ESTRANEO" || e.name.starts_with("nuovo")),
        "{indexed:?}"
    );
    let before = snapshot(&dir);

    let cases = [
        // Il nome di un altro documento, uguale o con maiuscole diverse,
        // anche se i file avrebbero nomi diversi (PDF contro JPEG)
        (&ricetta, "Bolletta"),
        (&ricetta, "bolletta"),
        (&ricetta, "BOLLETTA"),
        (&bolletta, "Ricetta"),
        (&bolletta, "rIcEtTa"),
        // Un file della cartella che l'indice non nomina
        (&bolletta, "ESTRANEO"),
        (&bolletta, "estraneo"),
        // Il nome di una pagina del JPEG di tre pagine è già un file della
        // cartella, con maiuscole diverse: niente pagina rinominata a metà
        (&ricetta, "Nuovo"),
        (&ricetta, "NUOVO"),
    ];
    for (entry, name) in cases {
        let err = archive.rename(&entry.id, name).unwrap_err();
        assert_eq!(err.to_string(), NAME_TAKEN, "{} → {name}", entry.name);
        assert_eq!(
            snapshot(&dir),
            before,
            "{} → {name}: file e indice come prima",
            entry.name
        );
    }
    // Il file estraneo è intatto
    assert_eq!(fs::read(dir.join("ESTRANEO.pdf")).unwrap(), b"%PDF-1.4\n1 0 obj");
    assert_eq!(fs::read(dir.join("nuovo – 2.jpg")).unwrap(), b"non un jpeg");
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC3
#[test]
fn rename_document_nome_non_valido() {
    let (dir, archive, bolletta, ricetta) = two_docs("rename-invalid");
    let before = snapshot(&dir);
    let long_ascii = "x".repeat(151);
    // 38 caratteri da 4 byte: 152 byte, anche se sono pochi caratteri
    let long_emoji = "📄".repeat(38);
    let invalid: Vec<&str> = vec![
        // Vuoto dopo il trim
        "",
        "   ",
        "\t",
        // Separatori e due punti
        "a/b",
        "a\\b",
        "a:b",
        "Ore 10:12",
        // Caratteri di controllo
        "a\nb",
        "a\0b",
        // Nascosti, o che finiscono con un punto o uno spazio
        ".nascosto",
        "..",
        ".",
        "fine.",
        // Nomi riservati
        "CON",
        "nul",
        "Com1",
        "lpt9",
        "aux.txt",
        // Oltre 150 byte
        &long_ascii,
        &long_emoji,
    ];
    for entry in [&bolletta, &ricetta] {
        for name in &invalid {
            assert!(
                archive.rename(&entry.id, name).is_err(),
                "{} → {name:?} deve essere rifiutato",
                entry.name
            );
            assert_eq!(
                snapshot(&dir),
                before,
                "{} → {name:?}: file e indice come prima",
                entry.name
            );
        }
    }
    // Il rifiuto riguarda il nome, non il documento: uno valido passa
    assert_eq!(
        archive.rename(&ricetta.id, "Ricetta valida").unwrap().name,
        "Ricetta valida"
    );
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC4
#[test]
fn rename_document_fuori_archivio() {
    let (dir, archive, bolletta, ricetta) = two_docs("rename-outside");
    let before = snapshot(&dir);
    let parent = dir.parent().unwrap().to_path_buf();
    let outside = format!("{}-fuori", dir.file_name().unwrap().to_string_lossy());

    // Id sconosciuti o manomessi
    for id in ["nope", "", "../x", "..", "Ricetta – 1.jpg", "Ricetta – 1.jpg/../x"] {
        assert!(archive.rename(id, "Nuovo").is_err(), "id {id:?}");
        assert_eq!(snapshot(&dir), before, "id {id:?}");
    }
    assert!(!dir.join("Nuovo.pdf").exists() && !dir.join("Nuovo – 1.jpg").exists());

    // Nomi che porterebbero fuori dalla cartella dell'archivio
    let escapes = [
        format!("../{outside}"),
        format!("../../{outside}"),
        format!("sotto/../../{outside}"),
        parent.join(&outside).to_string_lossy().into_owned(),
        "/tmp/printdesk-rename-fuori".to_string(),
        "..\\fuori".to_string(),
    ];
    for entry in [&bolletta, &ricetta] {
        for name in &escapes {
            assert!(archive.rename(&entry.id, name).is_err(), "{} → {name}", entry.name);
            assert_eq!(snapshot(&dir), before, "{} → {name}", entry.name);
        }
    }
    // Fuori non è arrivato niente
    let leaked: Vec<String> = fs::read_dir(&parent)
        .unwrap()
        .flatten()
        .filter_map(|i| i.file_name().into_string().ok())
        .filter(|n| n.starts_with(&outside))
        .collect();
    assert!(leaked.is_empty(), "{leaked:?}");
    assert!(!Path::new("/tmp/printdesk-rename-fuori.pdf").exists());
    assert!(!Path::new("/tmp/printdesk-rename-fuori – 1.jpg").exists());

    // Con un id vero e un nome semplice la rinomina resta dentro la cartella
    let inside = archive.rename(&bolletta.id, &outside).unwrap();
    assert_eq!(inside.files, [format!("{outside}.pdf")]);
    assert!(dir.join(format!("{outside}.pdf")).exists());
    assert!(!parent.join(format!("{outside}.pdf")).exists());
    let _ = fs::remove_dir_all(&dir);
}

/// Le operazioni vere, tranne quella scelta che fallisce. Tiene il conto di
/// cosa è stato chiamato.
struct Faulty {
    /// La rinomina che parte da questo file fallisce
    fail_from: Option<PathBuf>,
    /// La scrittura dell'indice fallisce
    fail_index: bool,
    renames: Vec<(PathBuf, PathBuf)>,
    index_writes: usize,
}

impl Faulty {
    fn new() -> Self {
        Faulty {
            fail_from: None,
            fail_index: false,
            renames: Vec::new(),
            index_writes: 0,
        }
    }
}

impl RenameOps for Faulty {
    fn rename(&mut self, from: &Path, to: &Path) -> io::Result<()> {
        self.renames.push((from.to_path_buf(), to.to_path_buf()));
        if self.fail_from.as_deref() == Some(from) {
            return Err(io::Error::other("disco: rinomina rifiutata"));
        }
        fs::rename(from, to)
    }

    fn write_index(&mut self, dir: &Path, entries: &[ArchiveEntry]) -> io::Result<()> {
        self.index_writes += 1;
        if self.fail_index {
            return Err(io::Error::other("disco: indice non scritto"));
        }
        index::write(dir, entries)
    }
}

/// T2/AC5
#[test]
fn rename_document_ripristino_file() {
    let (dir, archive, _bolletta, ricetta) = two_docs("rename-restore-files");
    let before = snapshot(&dir);

    let mut ops = Faulty::new();
    ops.fail_from = Some(dir.join("Ricetta – 2.jpg"));
    let result = rename_with(&dir, &ricetta, "Ricetta della nonna", &mut ops);
    assert!(result.is_err());

    // La prova è passata davvero dal secondo file, dopo aver rinominato il primo
    let first = ops
        .renames
        .iter()
        .position(|(from, _)| from == &dir.join("Ricetta – 1.jpg"));
    let second = ops
        .renames
        .iter()
        .position(|(from, _)| from == &dir.join("Ricetta – 2.jpg"));
    assert!(
        matches!((first, second), (Some(a), Some(b)) if a < b),
        "prima il primo file, poi il secondo: {:?}",
        ops.renames
    );
    // Il primo file ha di nuovo il suo nome, nessun file ha il nome nuovo,
    // e l'indice è quello di prima
    assert_eq!(snapshot(&dir), before);
    assert!(!file_names(&dir).iter().any(|n| n.starts_with("Ricetta della nonna")));
    assert_eq!(
        ops.index_writes, 0,
        "l'indice non si scrive se i file non sono rinominati"
    );
    let listed = archive.list().unwrap();
    assert_eq!(listed.iter().find(|e| e.id == ricetta.id), Some(&ricetta));
    let _ = fs::remove_dir_all(&dir);
}

/// T2/AC6
#[test]
fn rename_document_ripristino_indice() {
    let (dir, archive, bolletta, ricetta) = two_docs("rename-restore-index");
    let before = snapshot(&dir);

    // JPEG di tre pagine: tutti i file rinominati, poi l'indice non si scrive
    let mut ops = Faulty::new();
    ops.fail_index = true;
    let result = rename_with(&dir, &ricetta, "Ricetta della nonna", &mut ops);
    assert!(result.is_err());
    assert!(ops.index_writes >= 1, "la scrittura dell'indice è stata tentata");
    for f in &ricetta.files {
        assert!(
            ops.renames.iter().any(|(from, _)| from == &dir.join(f)),
            "{f} è stato rinominato prima dell'indice: {:?}",
            ops.renames
        );
    }
    // Tutti i file hanno di nuovo il nome originale
    assert_eq!(snapshot(&dir), before);
    assert!(!file_names(&dir).iter().any(|n| n.starts_with("Ricetta della nonna")));

    // Lo stesso con il PDF
    let mut ops = Faulty::new();
    ops.fail_index = true;
    assert!(rename_with(&dir, &bolletta, "Bolletta luce", &mut ops).is_err());
    assert!(ops.index_writes >= 1);
    assert!(ops.renames.iter().any(|(from, _)| from == &dir.join("Bolletta.pdf")));
    assert_eq!(snapshot(&dir), before);

    // L'archivio vede i documenti come prima
    let listed = archive.list().unwrap();
    assert_eq!(listed.iter().find(|e| e.id == ricetta.id), Some(&ricetta));
    assert_eq!(listed.iter().find(|e| e.id == bolletta.id), Some(&bolletta));
    let _ = fs::remove_dir_all(&dir);
}
