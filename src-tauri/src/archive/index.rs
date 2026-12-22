//! `index.json`, l'elenco delle scansioni: lettura voce per voce, messa da
//! parte di un file illeggibile e scrittura atomica.

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use super::names::{is_composition_path, is_plain_name, is_print_path, is_scan_file_name, unique};
use super::{ArchiveEntry, DocumentKind};

pub(super) const INDEX: &str = "index.json";
/// Migliaia di scansioni stanno in poche centinaia di KB
const MAX_INDEX: u64 = 4 * 1024 * 1024;

/// L'elenco letto. `dirty`: qualcosa è stato scartato o recuperato, e
/// conviene riscriverlo.
pub(super) struct Loaded {
    pub(super) entries: Vec<ArchiveEntry>,
    pub(super) dirty: bool,
}

/// Legge l'elenco. Un file illeggibile per intero (JSON rotto, troppo
/// grande, non un file) viene messo da parte come `index.json.bad-<ora>`
/// e l'elenco riparte vuoto: i file delle scansioni li ritrova chi chiama.
/// Una voce rotta o manomessa si scarta da sola, senza perdere le altre.
pub(super) fn load(dir: &Path) -> io::Result<Loaded> {
    let path = dir.join(INDEX);
    let meta = match path.symlink_metadata() {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            return Ok(Loaded {
                entries: Vec::new(),
                dirty: false,
            });
        }
        Err(e) => return Err(e),
    };
    if !meta.is_file() || meta.len() > MAX_INDEX {
        return set_aside(dir);
    }
    let mut data = Vec::new();
    fs::File::open(&path)?.take(MAX_INDEX + 1).read_to_end(&mut data)?;
    let Ok(values) = serde_json::from_slice::<Vec<serde_json::Value>>(&data) else {
        return set_aside(dir);
    };
    let total = values.len();
    let entries: Vec<ArchiveEntry> = values
        .into_iter()
        .filter_map(|v| serde_json::from_value::<ArchiveEntry>(v).ok())
        // Solo nomi semplici: un elenco manomesso non deve far aprire o
        // cancellare file fuori dalla cartella dell'archivio
        .filter(|e| is_plain_name(&e.id) && has_valid_files(e))
        .collect();
    let dirty = entries.len() != total;
    Ok(Loaded { entries, dirty })
}

/// I file di una scansione sono nella cartella principale; quello di una
/// stampa, uno solo, nella sua cartella `stampe/<id>/`; di una composizione
/// si nominano i dati, in `composizioni/<id>/`.
fn has_valid_files(entry: &ArchiveEntry) -> bool {
    match entry.kind {
        DocumentKind::Scan => !entry.files.is_empty() && entry.files.iter().all(|f| is_scan_file_name(f)),
        DocumentKind::Print => matches!(entry.files.as_slice(), [file] if is_print_path(&entry.id, file)),
        DocumentKind::Composition => matches!(entry.files.as_slice(), [file] if is_composition_path(&entry.id, file)),
    }
}

/// Rinomina l'elenco illeggibile senza cancellarlo: resta lì per chi vuole
/// guardarci dentro.
fn set_aside(dir: &Path) -> io::Result<Loaded> {
    let aside = dir.join(format!("{INDEX}.bad-{}", unique()));
    fs::rename(dir.join(INDEX), aside)?;
    Ok(Loaded {
        entries: Vec::new(),
        dirty: true,
    })
}

/// Scrive l'elenco in un file temporaneo nuovo, lo porta sul disco e lo
/// rinomina: un'interruzione a metà lascia l'elenco vecchio o quello nuovo,
/// mai uno tagliato.
pub(super) fn write(dir: &Path, entries: &[ArchiveEntry]) -> io::Result<()> {
    let data = serde_json::to_vec_pretty(entries).map_err(io::Error::other)?;
    let tmp = temp_path(dir);
    let result = (|| {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        file.write_all(&data)?;
        file.sync_all()?;
        fs::rename(&tmp, dir.join(INDEX))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result?;
    sync_dir(dir);
    Ok(())
}

/// Porta sul disco anche il nome nuovo. Dove aprire una cartella non si
/// può, ci si accontenta.
pub(super) fn sync_dir(dir: &Path) {
    if let Ok(d) = fs::File::open(dir) {
        let _ = d.sync_all();
    }
}

/// `index.json.<pid>-<ns>-<n>.tmp`
fn temp_path(dir: &Path) -> PathBuf {
    dir.join(format!("{INDEX}.{}.tmp", unique()))
}

/// I file temporanei dell'elenco rimasti da un'interruzione.
pub(super) fn is_temp_name(name: &str) -> bool {
    name.strip_prefix(INDEX)
        .is_some_and(|rest| rest.starts_with('.') && rest.ends_with(".tmp"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive::testing::temp_dir;

    fn entry_json(id: &str, file: &str) -> serde_json::Value {
        serde_json::json!({
            "id": id, "name": "x", "files": [file], "format": "pdf", "pages": 1,
            "resolution": 300, "color": "color", "createdAt": 1, "bytes": 1
        })
    }

    fn bad_files(dir: &Path) -> Vec<String> {
        fs::read_dir(dir)
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .filter(|n| n.starts_with("index.json.bad-"))
            .collect()
    }

    #[test]
    fn one_bad_entry_does_not_drop_the_others() {
        let dir = temp_dir("index-entries");
        fs::create_dir_all(&dir).unwrap();
        let list = serde_json::json!([
            entry_json("a", "A.pdf"),
            {"id": "b", "files": 3},
            entry_json("c", "../fuori.pdf"),
            entry_json("d", "index.json"),
            entry_json("e", "CON.pdf"),
            entry_json("f", "F.jpg"),
            // Le voci vecchie avevano anche "source": si ignora
            serde_json::json!({
                "id": "g", "name": "x", "files": ["G.pdf"], "format": "pdf", "pages": 1, "resolution": 300,
                "color": "color", "source": "platen", "createdAt": 1, "bytes": 1
            }),
        ]);
        fs::write(dir.join(INDEX), list.to_string()).unwrap();
        let loaded = load(&dir).unwrap();
        assert_eq!(
            loaded.entries.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(),
            ["a", "f", "g"]
        );
        assert!(loaded.dirty);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unreadable_index_is_set_aside() {
        let dir = temp_dir("index-corrupt");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(INDEX), b"[{\"id\": tagliato").unwrap();
        let loaded = load(&dir).unwrap();
        assert!(loaded.entries.is_empty() && loaded.dirty);
        let bad = bad_files(&dir);
        assert_eq!(bad.len(), 1);
        assert_eq!(fs::read(dir.join(&bad[0])).unwrap(), b"[{\"id\": tagliato");
        assert!(!dir.join(INDEX).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn oversized_index_is_set_aside() {
        let dir = temp_dir("index-big");
        fs::create_dir_all(&dir).unwrap();
        fs::File::create(dir.join(INDEX))
            .unwrap()
            .set_len(MAX_INDEX + 1)
            .unwrap();
        assert!(load(&dir).unwrap().entries.is_empty());
        assert_eq!(bad_files(&dir).len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_index_is_not_followed() {
        let dir = temp_dir("index-link");
        fs::create_dir_all(&dir).unwrap();
        let outside = dir.with_extension("index-target");
        fs::write(&outside, serde_json::json!([entry_json("a", "A.pdf")]).to_string()).unwrap();
        std::os::unix::fs::symlink(&outside, dir.join(INDEX)).unwrap();
        assert!(load(&dir).unwrap().entries.is_empty());
        assert!(outside.exists(), "il file puntato resta dov'è");
        let _ = fs::remove_file(&outside);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_is_atomic_and_leaves_no_temp_files() {
        let dir = temp_dir("index-write");
        fs::create_dir_all(&dir).unwrap();
        write(&dir, &[]).unwrap();
        write(&dir, &[]).unwrap();
        let names: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok()?.file_name().into_string().ok())
            .collect();
        assert_eq!(names, [INDEX]);
        assert!(is_temp_name("index.json.12-34-0.tmp"));
        assert!(!is_temp_name("index.json") && !is_temp_name("index.json.bad-1"));
        let _ = fs::remove_dir_all(&dir);
    }
}
