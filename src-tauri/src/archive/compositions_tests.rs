//! Le composizioni nell'archivio (T6): salvataggio e rilettura, salvataggio
//! interrotto a ogni passo, dati e percorsi rifiutati, e quello che vale per
//! ogni documento (rinomina, Cestino, spazio, pulizia delle stampe).
//!
//! Ogni prova lavora su un archivio vero in una cartella temporanea.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};

use super::compositions::Step;
use super::testing::{PAGE, temp_dir};
use super::{Archive, ArchiveEntry, ArchiveError, DocumentKind, STALE, TrashOps};

const PDF: &[u8] = b"%PDF-1.4\n1 0 obj\n<< /Type /Pages /Count 1 >>\nendobj\n%%EOF\n";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\nuna foto";

// ---------------------------------------------------------------------------
// Aiuti

/// Un file della busta: `Some` se si manda, `None` se è già salvato.
type Part<'a> = (&'a str, Option<(&'a str, &'a [u8])>);

/// Una composizione di un foglio per elemento, ognuno dal file dato.
fn composition(sources: &[&str]) -> Value {
    let sheets: Vec<Value> = sources
        .iter()
        .enumerate()
        .map(|(n, source)| {
            json!({ "id": format!("f{n}"), "elements": [{
                "id": format!("e{n}"), "kind": "page", "source": source, "page": 1,
                // Una misura con tutte le cifre di un f64: deve tornare uguale
                "cx": 105.000_000_000_000_01, "cy": 0.1 + 0.2, "width": 88.194_444_444_444_44, "height": 60, "angle": -12.3
            }] })
        })
        .collect();
    json!({
        "paper": { "media": "iso_a4_210x297mm", "width": 210, "height": 297 },
        "landscape": false,
        "sheets": sheets
    })
}

fn framed(header: &Value, parts: &[&[u8]]) -> Vec<u8> {
    let header = header.to_string();
    let mut body = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    body.extend_from_slice(header.as_bytes());
    parts.iter().for_each(|p| body.extend_from_slice(p));
    body
}

fn header(id: Option<&str>, name: &str, composition: &Value, sources: &[Part<'_>]) -> Value {
    let sources: Vec<Value> = sources
        .iter()
        .map(|(id, file)| match file {
            Some((name, data)) => json!({ "id": id, "fileName": name, "bytes": data.len() }),
            None => json!({ "id": id }),
        })
        .collect();
    json!({ "id": id, "name": name, "composition": composition, "sources": sources, "thumbnailBytes": PAGE.len() })
}

fn body(id: Option<&str>, name: &str, composition: &Value, sources: &[Part<'_>]) -> Vec<u8> {
    let mut parts: Vec<&[u8]> = sources.iter().filter_map(|(_, f)| f.map(|(_, data)| data)).collect();
    parts.push(PAGE);
    framed(&header(id, name, composition, sources), &parts)
}

/// Una composizione con un PDF e una foto, già salvata.
fn saved(archive: &Archive, name: &str, now: u64) -> ArchiveEntry {
    let sources = [("a", Some(("Bolletta.pdf", PDF))), ("b", Some(("gatto/1.png", PNG)))];
    archive
        .save_composition(&body(None, name, &composition(&["a", "b"]), &sources), now)
        .unwrap()
}

type Read = (Value, Vec<Vec<u8>>);

fn read(archive: &Archive, id: &str) -> Read {
    let body = archive.read_composition(id).unwrap();
    let len = u32::from_le_bytes(body[..4].try_into().unwrap()) as usize;
    let header: Value = serde_json::from_slice(&body[4..4 + len]).unwrap();
    let mut rest = &body[4 + len..];
    let files = header["sources"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| {
            let (file, tail) = rest.split_at(s["bytes"].as_u64().unwrap() as usize);
            rest = tail;
            file.to_vec()
        })
        .collect();
    assert!(rest.is_empty());
    (header, files)
}

fn folder(dir: &Path, id: &str) -> PathBuf {
    dir.join("composizioni").join(id)
}

/// I file sotto `dir`, con il contenuto. Senza i collegamenti.
fn tree(dir: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut out = BTreeMap::new();
    for item in fs::read_dir(dir).into_iter().flatten().flatten() {
        let kind = item.file_type().unwrap();
        if kind.is_dir() {
            out.extend(tree(&item.path()));
        } else if kind.is_file() {
            out.insert(item.path(), fs::read(item.path()).unwrap());
        }
    }
    out
}

fn size(dir: &Path) -> u64 {
    tree(dir).values().map(|data| data.len() as u64).sum()
}

fn is_invalid<T>(result: Result<T, ArchiveError>) -> bool {
    matches!(result, Err(ArchiveError::InvalidComposition(_)))
}

// ---------------------------------------------------------------------------
// AC1

#[test]
fn composition_round_trip() {
    let lib = include_str!("../lib.rs");
    for command in ["save_composition", "read_composition"] {
        assert!(
            lib.contains(&format!("commands::archive::{command}")),
            "{command} non registrato"
        );
    }

    let dir = temp_dir("comp-round");
    let archive = Archive::open(dir.clone());
    let entry = saved(&archive, "Biglietti", 1000);
    assert_eq!(
        (entry.kind, entry.pages, entry.created_at),
        (DocumentKind::Composition, 2, 1000)
    );
    assert_eq!(serde_json::to_value(&entry).unwrap()["kind"], "composition");

    // Anche dopo la riapertura dell'app
    let archive = Archive::open(dir.clone());
    let (header, files) = read(&archive, &entry.id);
    assert_eq!(header["name"], "Biglietti");
    assert_eq!(header["composition"], composition(&["a", "b"]));
    assert_eq!(files, [PDF, PNG]);
    assert_eq!(
        header["sources"],
        json!([
            { "id": "a", "fileName": "Bolletta.pdf", "mime": "application/pdf", "bytes": PDF.len() },
            { "id": "b", "fileName": "gatto/1.png", "mime": "image/png", "bytes": PNG.len() }
        ])
    );
    assert_eq!(archive.preview(&entry.id).unwrap(), PAGE);

    // Risalvata: un file resta senza mandarlo, uno se ne va, uno arriva
    let sources = [("c", Some(("Foto.jpg", PAGE))), ("a", None)];
    let again = body(Some(&entry.id), "ignorato", &composition(&["a", "c", "a"]), &sources);
    let updated = archive.save_composition(&again, 2000).unwrap();
    assert_eq!(
        (updated.id.as_str(), updated.name.as_str()),
        (entry.id.as_str(), "Biglietti")
    );
    assert_eq!((updated.pages, updated.created_at), (3, 2000));
    let (header, files) = read(&archive, &entry.id);
    assert_eq!(header["composition"], composition(&["a", "c", "a"]));
    assert_eq!(files, [PAGE, PDF]);
    // La foto tolta non resta sul disco: dati, miniatura e due file
    assert_eq!(tree(&folder(&dir, &entry.id)).len(), 4);
    assert_eq!(archive.list_documents().unwrap(), [updated]);

    // Un nome già usato prende un numero; senza nome ce n'è uno
    assert_eq!(saved(&archive, "biglietti", 3000).name, "biglietti 2");
    assert_eq!(saved(&archive, " ", 3000).name, "Composizione");
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// AC2

#[test]
fn composition_save_is_atomic() {
    // Un errore a un passo, o l'app che si chiude lì (un panico salta tutta
    // la pulizia)
    for crash in [false, true] {
        for step in [Step::Write, Step::Place, Step::Index, Step::Commit] {
            let dir = temp_dir(&format!("comp-atomic-{crash}-{step:?}"));
            let archive = Archive::open(dir.clone());
            let entry = saved(&archive, "Biglietti", 1000);
            let before = read(&archive, &entry.id);
            let files = tree(&dir);

            let stop = |at: Step| {
                if at != step {
                    return Ok(());
                }
                if crash {
                    std::panic::resume_unwind(Box::new("chiusa"));
                }
                Err(io::Error::other("disco pieno"))
            };
            let new = composition(&["c"]);
            let again = body(Some(&entry.id), "", &new, &[("c", Some(("Foto.jpg", PAGE)))]);
            let result = catch_unwind(AssertUnwindSafe(|| archive.save_composition_with(&again, 2000, &stop)));

            // Come al riavvio
            let archive = Archive::open(dir.clone());
            if step == Step::Commit {
                // Già salvata: quello che manca è solo pulizia
                assert!(crash || result.unwrap().is_ok());
                let (header, files) = read(&archive, &entry.id);
                assert_eq!((&header["composition"], files), (&new, vec![PAGE.to_vec()]));
            } else {
                assert!(crash || result.unwrap().is_err());
                assert_eq!(read(&archive, &entry.id), before, "{step:?}");
                if !crash {
                    assert_eq!(tree(&dir), files, "{step:?}: tutto com'era");
                }
            }

            // Il salvataggio dopo riesce e toglie gli avanzi
            archive.save_composition(&again, 3000).unwrap();
            assert_eq!(read(&archive, &entry.id).0["composition"], new);
            assert_eq!(tree(&folder(&dir, &entry.id)).len(), 3, "{step:?}");
            let _ = fs::remove_dir_all(&dir);
        }
    }

    // La prima volta: o c'è tutta, o non c'è
    for step in [Step::Write, Step::Place] {
        let dir = temp_dir(&format!("comp-atomic-new-{step:?}"));
        let archive = Archive::open(dir.clone());
        let stop = |at: Step| {
            if at == step {
                Err(io::Error::other("no"))
            } else {
                Ok(())
            }
        };
        let new = body(None, "X", &composition(&["a"]), &[("a", Some(("A.pdf", PDF)))]);
        assert!(archive.save_composition_with(&new, 1, &stop).is_err());
        assert!(archive.list_documents().unwrap().is_empty());
        assert!(tree(&dir.join("composizioni")).is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}

#[test]
fn composition_leftovers_are_removed() {
    let dir = temp_dir("comp-stale");
    let archive = Archive::open(dir.clone());
    let entry = saved(&archive, "Biglietti", 1);
    let (old, new) = (folder(&dir, "1-9.tmp"), folder(&dir, "2-9.tmp"));
    for path in [&old, &new] {
        fs::create_dir(path).unwrap();
    }
    let long_ago = SystemTime::now() - STALE - Duration::from_secs(60);
    fs::File::open(&old).unwrap().set_modified(long_ago).unwrap();
    fs::File::open(folder(&dir, &entry.id))
        .unwrap()
        .set_modified(long_ago)
        .unwrap();
    let archive = Archive::open(dir.clone());
    assert!(!old.exists() && new.exists());
    read(&archive, &entry.id);
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// AC3

#[test]
fn composition_rejects_bad_input() {
    let dir = temp_dir("comp-bad");
    let archive = Archive::open(dir.clone());
    let entry = saved(&archive, "Biglietti", 1);
    let before = tree(&dir);
    let one = composition(&["a"]);
    let a: Part<'_> = ("a", Some(("A.pdf", PDF)));
    let good = header(None, "X", &one, &[a]);
    let with = |key: &str, value: Value| {
        let mut h = good.clone();
        h[key] = value;
        framed(&h, &[PDF, PAGE])
    };

    let mut long = body(None, "X", &one, &[a]);
    long.push(0);
    let mut lying = body(None, "X", &one, &[a]);
    lying[..4].copy_from_slice(&u32::MAX.to_le_bytes());
    let huge = 200 * 1024 * 1024 + 1;
    let sent = |sources: Value| with("sources", sources);
    let element = |key: &str, value: Value| {
        let mut c = one.clone();
        c["sheets"][0]["elements"][0][key] = value;
        with("composition", c)
    };
    let paper = |value: Value| {
        let mut c = one.clone();
        c["paper"] = value;
        with("composition", c)
    };
    let many: Vec<Value> = (0..201).map(|n| json!({ "id": format!("{n}") })).collect();
    let half = 190 * 1024 * 1024;
    let three: Vec<Value> = (0..3)
        .map(|n| json!({ "id": n.to_string(), "fileName": "x", "bytes": half }))
        .collect();
    let mut not_jpeg = good.clone();
    not_jpeg["thumbnailBytes"] = json!(PNG.len());
    // Ognuna con il suo motivo: un'altra regola non deve coprirne una tolta
    for (what, why, bad) in [
        ("vuota", "corta", vec![]),
        ("byte in più", "non tornano", long),
        ("byte in meno", "non tornano", framed(&good, &[PDF])),
        ("intestazione lunga quanto vuole", "troppo lunga", lying),
        (
            "intestazione troppo grande",
            "troppo lunga",
            with("name", json!("x".repeat(2 * 1024 * 1024))),
        ),
        ("senza fogli", "numero di fogli", with("composition", composition(&[]))),
        (
            "troppi fogli",
            "numero di fogli",
            with("composition", composition(&["a"; 101])),
        ),
        (
            "elenchi al posto dei dati",
            "dati non validi",
            with("composition", json!([[[[]]]])),
        ),
        ("senza carta", "dati non validi", paper(Value::Null)),
        (
            "carta senza misura",
            "dati non validi",
            paper(json!({ "media": "a4", "width": 0, "height": 297 })),
        ),
        ("elemento senza misura", "dati non validi", element("width", json!(-1))),
        (
            "posizione che non è un numero",
            "dati non validi",
            element("cx", json!("10")),
        ),
        (
            "elemento sconosciuto",
            "dati non validi",
            element("kind", json!("video")),
        ),
        ("pagina zero", "dati non validi", element("page", json!(0))),
        ("un file che non c'è", "file che non c'è", element("source", json!("z"))),
        (
            "file troppo grande",
            "un file è troppo grande",
            sent(json!([{ "id": "a", "fileName": "A.pdf", "bytes": huge }])),
        ),
        ("troppo in tutto", "500 MB", {
            let mut h = good.clone();
            h["composition"] = composition(&["0"]);
            h["sources"] = json!(three);
            framed(&h, &[PDF, PAGE])
        }),
        ("troppi file", "elenco dei file", sent(json!(many))),
        (
            "id di un file troppo lungo",
            "elenco dei file",
            sent(json!([{ "id": "x".repeat(101) }])),
        ),
        (
            "lunghezza negativa",
            "intestazione non valida",
            sent(json!([{ "id": "a", "fileName": "A.pdf", "bytes": -1 }])),
        ),
        (
            "file senza nome",
            "elenco dei file",
            sent(json!([{ "id": "a", "bytes": PDF.len() }])),
        ),
        (
            "nome troppo lungo",
            "nome di un file",
            sent(json!([{ "id": "a", "fileName": "x".repeat(1025), "bytes": PDF.len() }])),
        ),
        ("file ripetuto", "due volte", body(None, "X", &one, &[a, a])),
        (
            "né PDF né foto",
            "PDF o una foto",
            body(None, "X", &one, &[("a", Some(("A.pdf", b"<html>")))]),
        ),
        (
            "miniatura troppo grande",
            "miniatura troppo",
            with("thumbnailBytes", json!(3 * 1024 * 1024)),
        ),
        (
            "miniatura che non è un JPEG",
            "non è un JPEG",
            framed(&not_jpeg, &[PDF, PNG]),
        ),
    ] {
        match archive.save_composition(&bad, 2) {
            Err(ArchiveError::InvalidComposition(found)) => assert!(found.contains(why), "{what}: {found}"),
            other => panic!("{what}: {other:?}"),
        }
    }
    for bad in [
        body(None, "X", &one, &[("a", None)]),
        body(Some(&entry.id), "X", &composition(&["z"]), &[("z", None)]),
    ] {
        assert!(matches!(
            archive.save_composition(&bad, 2),
            Err(ArchiveError::MissingSource)
        ));
    }
    // Gli id sono nomi dell'elenco, mai percorsi; e solo di composizioni
    for id in ["../stampe", "/etc", "", "1-9", "composizioni"] {
        let bad = body(Some(id), "X", &one, &[a]);
        assert!(
            matches!(archive.save_composition(&bad, 2), Err(ArchiveError::NotFound)),
            "{id}"
        );
        assert!(
            matches!(archive.read_composition(id), Err(ArchiveError::NotFound)),
            "{id}"
        );
    }
    assert_eq!(tree(&dir), before, "niente di scritto");

    // `composizione.json` manomesso: un file fuori dalla cartella
    let manifest = folder(&dir, &entry.id).join("composizione.json");
    let good_manifest = fs::read_to_string(&manifest).unwrap();
    let file = serde_json::from_str::<Value>(&good_manifest).unwrap()["sources"][0]["file"]
        .as_str()
        .unwrap()
        .to_string();
    for bad in [
        "../../index.json",
        "sorgente-/../../../x.pdf",
        "miniatura.jpg",
        "/etc/hosts",
    ] {
        fs::write(&manifest, good_manifest.replace(&file, bad)).unwrap();
        assert!(is_invalid(archive.read_composition(&entry.id)), "{bad}");
    }
    // I byte dichiarati contano anche per i file già salvati: da soli, e con
    // quelli che arrivano
    let limit = 500 * 1024 * 1024;
    let declared = |bytes: u64| {
        let mut m: Value = serde_json::from_str(&good_manifest).unwrap();
        m["sources"][0]["bytes"] = json!(bytes);
        fs::write(&manifest, m.to_string()).unwrap();
    };
    declared(limit + 1);
    assert!(is_invalid(archive.read_composition(&entry.id)));
    declared(limit - PNG.len() as u64);
    let more = body(
        Some(&entry.id),
        "",
        &one,
        &[("a", None), ("b", None), ("c", Some(("C.jpg", PAGE)))],
    );
    match archive.save_composition(&more, 2) {
        Err(ArchiveError::InvalidComposition(why)) => assert!(why.contains("500 MB"), "{why}"),
        other => panic!("{other:?}"),
    }
    fs::write(&manifest, "{ rotto").unwrap();
    assert!(is_invalid(archive.read_composition(&entry.id)));
    fs::write(&manifest, &good_manifest).unwrap();
    read(&archive, &entry.id);

    // Un file tolto a mano: non si legge, e per risalvare va rimandato
    fs::remove_file(folder(&dir, &entry.id).join(&file)).unwrap();
    assert!(matches!(
        archive.read_composition(&entry.id),
        Err(ArchiveError::NotFound)
    ));
    let kept = body(Some(&entry.id), "", &one, &[("a", None)]);
    assert!(matches!(
        archive.save_composition(&kept, 3),
        Err(ArchiveError::MissingSource)
    ));
    archive
        .save_composition(&body(Some(&entry.id), "", &one, &[a]), 3)
        .unwrap();
    assert_eq!(read(&archive, &entry.id).1, [PDF]);
    let _ = fs::remove_dir_all(&dir);
}

/// Un foglio con un elemento solo, ritagliato così.
fn cropped(crop: Value) -> Value {
    let mut c = composition(&["a"]);
    c["sheets"][0]["elements"][0]["crop"] = crop;
    c
}

#[test]
fn composition_keeps_crop() {
    let dir = temp_dir("comp-crop");
    let archive = Archive::open(dir.clone());
    let a: Part<'_> = ("a", Some(("A.png", PNG)));
    let cut = cropped(json!({ "x": 0.1, "y": 0.0, "width": 0.7333333333333333, "height": 0.8 }));
    let entry = archive.save_composition(&body(None, "X", &cut, &[a]), 1).unwrap();
    let (header, files) = read(&Archive::open(dir), &entry.id);
    assert_eq!(header["composition"], cut);
    // Il file resta intero: il ritaglio si può riaprire
    assert_eq!(files, [PNG]);
}

#[test]
fn composition_rejects_bad_crop() {
    let archive = Archive::open(temp_dir("comp-bad-crop"));
    let a: Part<'_> = ("a", Some(("A.png", PNG)));
    let save = |crop: Value| archive.save_composition(&body(None, "X", &cropped(crop), &[a]), 1);
    let rect = |x: f64, y: f64, w: f64, h: f64| json!({ "x": x, "y": y, "width": w, "height": h });
    for bad in [
        Value::Null,
        json!("tutto"),
        json!({ "x": 0, "y": 0, "width": 1 }),
        json!({ "x": "0", "y": 0, "width": 1, "height": 1 }),
        rect(0.0, 0.0, 0.0, 0.5),
        rect(0.0, 0.0, 0.5, -0.5),
        rect(-0.1, 0.0, 0.5, 0.5),
        rect(0.0, -0.1, 0.5, 0.5),
        rect(0.6, 0.0, 0.5, 0.5),
        rect(0.0, 0.6, 0.5, 0.5),
    ] {
        assert!(is_invalid(save(bad.clone())), "{bad}");
    }
    // L'arrotondamento dei conti non è uscire dalla pagina
    assert!(save(rect(0.3, 0.0, 0.7000000000000001, 1.0)).is_ok());
    assert!(save(rect(0.0, -1.4e-16, 1.0, 1.0000000000000002)).is_ok());
}

#[cfg(unix)]
#[test]
fn composition_does_not_follow_links() {
    use std::os::unix::fs::symlink;
    let dir = temp_dir("comp-link");
    let outside = dir.with_extension("comp-fuori");
    let _ = fs::remove_dir_all(&outside);
    let archive = Archive::open(dir.clone());
    let one = composition(&["a"]);
    let again = |id: &str| body(Some(id), "", &one, &[("a", None)]);

    // Un file della composizione è un collegamento
    let entry = saved(&archive, "Uno", 1);
    let inside = folder(&dir, &entry.id);
    let pdf = tree(&inside).into_iter().find(|(_, data)| data == PDF).unwrap().0;
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("segreto.pdf"), PDF).unwrap();
    fs::remove_file(&pdf).unwrap();
    symlink(outside.join("segreto.pdf"), &pdf).unwrap();
    assert!(archive.read_composition(&entry.id).is_err());
    assert!(matches!(
        archive.save_composition(&again(&entry.id), 2),
        Err(ArchiveError::MissingSource)
    ));

    // Tutta la cartella è un collegamento: niente si legge, si scrive o si cancella di là
    fs::rename(&inside, outside.join("cartella")).unwrap();
    symlink(outside.join("cartella"), &inside).unwrap();
    let before = tree(&outside);
    assert!(archive.read_composition(&entry.id).is_err());
    assert!(archive.save_composition(&again(&entry.id), 2).is_err());
    let _ = archive.delete(&entry.id);
    assert_eq!(tree(&outside), before);

    // Anche `composizioni/`
    fs::remove_dir_all(dir.join("composizioni")).unwrap();
    symlink(&outside, dir.join("composizioni")).unwrap();
    let new = body(None, "Due", &one, &[("a", Some(("A.pdf", PDF)))]);
    assert!(archive.save_composition(&new, 3).is_err());
    assert_eq!(tree(&outside), before);
    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&outside);
}

// ---------------------------------------------------------------------------
// INV1

struct Bin(PathBuf);

impl TrashOps for Bin {
    fn trash(&mut self, paths: &[PathBuf]) -> io::Result<()> {
        paths
            .iter()
            .try_for_each(|p| fs::rename(p, self.0.join(p.file_name().unwrap())))
    }
}

#[test]
fn composition_in_index() {
    let dir = temp_dir("comp-index");
    let bin = dir.with_extension("comp-cestino");
    let _ = fs::remove_dir_all(&bin);
    fs::create_dir_all(&bin).unwrap();
    let archive = Archive::open(dir.clone());
    let first = saved(&archive, "Biglietti", 1);
    let second = saved(&archive, "Etichette", 2);
    let inside = folder(&dir, &first.id);

    // Nell'elenco dei documenti, non fra le scansioni
    assert_eq!(archive.list_documents().unwrap(), [second.clone(), first.clone()]);
    assert!(archive.list().unwrap().is_empty());
    // Lo spazio è quello di tutta la cartella, e non è delle stampe
    assert_eq!(first.bytes, size(&inside));
    assert_eq!(archive.usage().unwrap().bytes, 0);

    // Rinomina: cambia la voce, non i file
    let before = tree(&inside);
    let renamed = archive.rename(&first.id, "Inviti").unwrap();
    assert_eq!((renamed.name.as_str(), &renamed.files), ("Inviti", &first.files));
    assert_eq!(tree(&inside), before);
    assert_eq!(read(&archive, &first.id).0["name"], "Inviti");
    assert!(matches!(
        archive.rename(&first.id, "etichette"),
        Err(ArchiveError::NameTaken)
    ));
    assert!(matches!(
        archive.rename(&first.id, "a/b"),
        Err(ArchiveError::InvalidName)
    ));

    // La pulizia delle stampe vecchie non la tocca, per quanto vecchia
    let pruned = archive.prune_prints(1, 1_000 * 24 * 3_600_000).unwrap();
    assert_eq!(pruned.removed, 0);
    assert_eq!(archive.list_documents().unwrap().len(), 2);

    // Quello che lavora su PDF e JPEG la rifiuta
    assert!(matches!(
        archive.read_document(&first.id),
        Err(ArchiveError::IsComposition)
    ));
    assert!(matches!(archive.paths(&first.id), Err(ArchiveError::IsComposition)));
    assert_eq!(archive.reveal_path(&first.id).unwrap(), inside);

    let both = [first.id.clone(), second.id.clone()];
    assert!(matches!(
        archive.merge_documents(&both, "Tutto", 3),
        Err(ArchiveError::NotMergeable(_))
    ));

    // Cestino ed eliminazione portano via tutta la cartella
    archive.trash_with(&first.id, &mut Bin(bin.clone())).unwrap();
    assert!(!inside.exists());
    assert_eq!(tree(&bin.join(&first.id)).len(), before.len());
    archive.delete(&second.id).unwrap();
    assert!(tree(&dir.join("composizioni")).is_empty());
    assert!(archive.list_documents().unwrap().is_empty());
    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&bin);
}
