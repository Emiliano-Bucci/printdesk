//! Unisci: le pagine di più documenti dell'archivio in un PDF nuovo,
//! nell'ordine scelto, aggiunto all'elenco come scansione PDF.
//!
//! - i PDF (scansioni dell'app, stampe di PDF fatti da altri programmi) si
//!   uniscono con `lopdf`, oggetti rinumerati: testo, font e immagini
//!   restano quelli di prima. Quello che una pagina eredita dai nodi
//!   `Pages` (risorse, misure, rotazione) si copia sulla pagina, perché
//!   l'albero delle pagine è nuovo;
//! - i JPEG (scansioni JPEG, stampe JPEG) diventano prima pagine PDF con
//!   [`pdf::write_pdf`], ai dpi della voce o, se valgono 0 come per le
//!   stampe, a quelli del JPEG, con ripiego a `DEFAULT_DPI`.
//!
//! Sotto il lucchetto dell'archivio si leggono l'elenco e il nome, e alla
//! fine si mette il PDF al suo posto e si scrive l'elenco: il PDF si
//! costruisce fuori, perché 200 MB di documenti richiedono tempo. Ogni
//! errore lascia l'archivio com'era, senza file nuovi; i documenti di
//! partenza non si toccano mai.

use std::collections::HashSet;
use std::fs;
use std::io::{self, BufWriter};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use lopdf::{Dictionary, Document, Object, ObjectId};

use super::recover::DEFAULT_DPI;
use super::{
    Archive, ArchiveEntry, ArchiveError, DocumentKind, SEQ, SaveFormat, index, is_present, link_new, name_taken, names,
    read_limited,
};
use crate::escl::ScanColor;
use crate::pdf::{self, PageFile};

/// La somma dei file da unire più grande che si accetta
const MAX_TOTAL: u64 = 200 * 1024 * 1024;
/// Quello che una pagina può ereditare dai nodi `Pages` sopra di lei
const INHERITED: [&str; 4] = ["Resources", "MediaBox", "CropBox", "Rotate"];
/// La versione del PDF unito, se i documenti non ne chiedono una più alta
const MIN_VERSION: &str = "1.4";

/// Un documento da unire, come era nell'elenco.
struct Source {
    paths: Vec<PathBuf>,
    format: SaveFormat,
    resolution: u32,
}

/// Quello che serve dell'elenco per fare il PDF e la sua voce.
struct Plan {
    sources: Vec<Source>,
    resolution: u32,
    color: ScanColor,
    /// L'anteprima del primo documento, che diventa quella del PDF unito
    preview: Option<Vec<u8>>,
}

fn not_mergeable(why: &'static str) -> ArchiveError {
    ArchiveError::NotMergeable(why)
}

impl Archive {
    /// Unisce i documenti `ids`, in quell'ordine, in un PDF nuovo di nome
    /// `name` e lo aggiunge all'elenco come scansione. Restituisce la voce
    /// nuova. Un nome già usato è un errore, mai un suffisso aggiunto da
    /// qui, come per Rinomina.
    pub(crate) fn merge_documents(
        &self,
        ids: &[String],
        name: &str,
        now_ms: u64,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let name = name.trim();
        let file = format!("{name}.pdf");
        if !names::is_document_name(name) || !names::is_scan_file_name(&file) {
            return Err(ArchiveError::InvalidName);
        }
        if ids.len() < 2 {
            return Err(not_mergeable("Servono almeno due documenti da unire"));
        }
        if ids.iter().collect::<HashSet<_>>().len() != ids.len() {
            return Err(not_mergeable("Lo stesso documento è scelto più di una volta"));
        }
        let plan = self.plan(ids, name, &file)?;
        let (mut doc, pages) = build(&plan.sources)?;

        // Come `write_pdf_file`: un file temporaneo, finito e sul disco, che
        // prende il suo nome senza sovrascrivere niente
        let tmp = self.dir.join(names::pdf_temp_name());
        let placed = write_new(&tmp, &mut doc).and_then(|bytes| {
            let entry = ArchiveEntry {
                id: format!("{now_ms}-{}", SEQ.fetch_add(1, Ordering::Relaxed)),
                name: name.to_string(),
                files: vec![file],
                format: SaveFormat::Pdf,
                pages,
                resolution: plan.resolution,
                color: plan.color,
                created_at: now_ms,
                bytes,
                kind: DocumentKind::Scan,
                copies: 1,
            };
            self.add_merged(&tmp, entry, plan.preview.as_deref())
        });
        let _ = fs::remove_file(&tmp);
        placed
    }

    /// Sotto il lucchetto: i documenti scelti, tutti nell'elenco e con i
    /// loro file, il nome libero e la misura totale entro `MAX_TOTAL`.
    fn plan(&self, ids: &[String], name: &str, file: &str) -> Result<Plan, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let entries = self.entries()?;
        let chosen = ids
            .iter()
            .map(|id| entries.iter().find(|e| &e.id == id).ok_or(ArchiveError::NotFound))
            .collect::<Result<Vec<_>, _>>()?;
        if chosen.iter().any(|e| e.kind == DocumentKind::Composition) {
            return Err(not_mergeable("Un foglio composto non si può unire ad altri documenti"));
        }
        if name_taken(&self.dir, &entries, None, name, &[file.to_string()])? {
            return Err(ArchiveError::NameTaken);
        }
        let mut total = 0u64;
        let mut sources = Vec::with_capacity(chosen.len());
        for entry in &chosen {
            // Tutti i file della voce, o nessuna unione: con una pagina
            // persa il PDF unito sarebbe incompleto
            if entry.files.is_empty() || !entry.files.iter().all(|f| is_present(&self.dir, f)) {
                return Err(ArchiveError::NotFound);
            }
            let paths: Vec<PathBuf> = entry.files.iter().map(|f| self.dir.join(f)).collect();
            for path in &paths {
                total = total.saturating_add(path.symlink_metadata()?.len());
            }
            if total > MAX_TOTAL {
                return Err(not_mergeable("I documenti scelti superano 200 MB in tutto"));
            }
            sources.push(Source {
                paths,
                format: entry.format,
                resolution: entry.resolution,
            });
        }
        let first = chosen[0];
        Ok(Plan {
            sources,
            resolution: if first.resolution == 0 {
                DEFAULT_DPI
            } else {
                first.resolution
            },
            color: first.color,
            preview: self.preview_of(first).ok(),
        })
    }

    /// Sotto il lucchetto: porta il PDF finito al suo nome e aggiunge la
    /// voce all'elenco. Se l'elenco non si scrive, il PDF e la sua
    /// anteprima spariscono: l'archivio resta com'era.
    fn add_merged(
        &self,
        tmp: &Path,
        entry: ArchiveEntry,
        preview: Option<&[u8]>,
    ) -> Result<ArchiveEntry, ArchiveError> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        // L'elenco e il nome di nuovo: intanto l'archivio può essere cambiato
        let mut entries = self.entries()?;
        if name_taken(&self.dir, &entries, None, &entry.name, &entry.files)? {
            return Err(ArchiveError::NameTaken);
        }
        let path = self.dir.join(&entry.files[0]);
        link_new(tmp, &path).map_err(|e| match e.kind() {
            io::ErrorKind::AlreadyExists => ArchiveError::NameTaken,
            _ => e.into(),
        })?;
        let undo = |archive: &Archive| {
            let _ = fs::remove_file(&path);
            archive.remove_preview(&entry.id);
            index::sync_dir(&archive.dir);
        };
        if let Err(e) = fs::File::open(&path).and_then(|f| f.sync_all()) {
            undo(self);
            return Err(e.into());
        }
        index::sync_dir(&self.dir);
        if let Some(data) = preview {
            let _ = self.write_preview(&entry.id, data);
        }
        entries.push(entry.clone());
        if let Err(e) = index::write(&self.dir, &entries) {
            undo(self);
            return Err(e.into());
        }
        Ok(entry)
    }
}

/// Il PDF unito, in memoria, e le sue pagine.
fn build(sources: &[Source]) -> Result<(Document, u32), ArchiveError> {
    let mut merger = Merger::new();
    // Il limite vale anche per quello che si legge: un file può essere
    // cresciuto dopo il controllo sotto il lucchetto
    let mut budget = MAX_TOTAL;
    for source in sources {
        for path in &source.paths {
            let data = read_limited(path, budget)?;
            budget -= data.len() as u64;
            let doc = match source.format {
                SaveFormat::Pdf => load_pdf(&data)?,
                SaveFormat::Jpeg => jpeg_page(path, &data, source.resolution)?,
            };
            merger.append(doc)?;
        }
    }
    merger.finish()
}

/// Un PDF da unire: leggibile, non cifrato, con almeno una pagina.
fn load_pdf(data: &[u8]) -> Result<Document, ArchiveError> {
    let unreadable = || not_mergeable("Uno dei PDF non si legge");
    let doc = Document::load_mem(data).map_err(|_| unreadable())?;
    // Anche quando `lopdf` lo apre con la password vuota: unirlo
    // toglierebbe le protezioni che il suo autore ha voluto
    if doc.is_encrypted() || doc.was_encrypted() {
        return Err(not_mergeable("Uno dei PDF è protetto da password"));
    }
    if doc.get_pages().is_empty() {
        return Err(unreadable());
    }
    Ok(doc)
}

/// Un file JPEG come PDF di una pagina, fatto da `pdf::write_pdf`: ai dpi
/// della voce, o se valgono 0 a quelli del JPEG, con ripiego a
/// `DEFAULT_DPI`.
fn jpeg_page(path: &Path, data: &[u8], resolution: u32) -> Result<Document, ArchiveError> {
    let info = pdf::jpeg_info(data).ok_or_else(|| not_mergeable("Una delle immagini non si legge"))?;
    let dpi = match resolution {
        0 => info.dpi.unwrap_or(DEFAULT_DPI),
        dpi => dpi,
    };
    let page = PageFile {
        path: path.to_path_buf(),
        len: data.len() as u64,
        info,
    };
    let mut out = Vec::new();
    pdf::write_pdf(&mut out, &[page], dpi)?;
    Document::load_mem(&out).map_err(|e| ArchiveError::Io(io::Error::other(e)))
}

/// Il PDF unito mentre si costruisce: le pagine dei documenti, in ordine,
/// sotto un albero `Pages` nuovo.
struct Merger {
    doc: Document,
    pages_id: ObjectId,
    pages: Vec<ObjectId>,
}

impl Merger {
    fn new() -> Self {
        let mut doc = Document::with_version(MIN_VERSION);
        let pages_id = doc.new_object_id();
        Merger {
            doc,
            pages_id,
            pages: Vec::new(),
        }
    }

    /// Aggiunge in fondo le pagine di `source` con tutto quello che usano.
    fn append(&mut self, mut source: Document) -> Result<(), ArchiveError> {
        // Quello che le pagine ereditano va copiato prima di rinumerare:
        // l'albero vecchio non entra nel PDF unito
        for page in source.get_pages().into_values() {
            let mut dict = source.get_dictionary(page).map_err(pdf_error)?.clone();
            for key in INHERITED {
                if !dict.has(key.as_bytes())
                    && let Some(value) = inherited(&source, page, key.as_bytes())
                {
                    dict.set(key, value);
                }
            }
            source.objects.insert(page, Object::Dictionary(dict));
        }
        source.renumber_objects_with(self.doc.max_id + 1);
        // `get_pages` segue l'albero vecchio, ancora presente: l'ordine è
        // quello del documento. Solo ora, a numeri nuovi, le pagine passano
        // al nodo `Pages` nuovo
        let order: Vec<ObjectId> = source.get_pages().into_values().collect();
        for page in &order {
            source
                .get_dictionary_mut(*page)
                .map_err(pdf_error)?
                .set("Parent", self.pages_id);
        }
        let pages: HashSet<ObjectId> = order.iter().copied().collect();
        self.pages.extend(order);
        if newer(&source.version, &self.doc.version) {
            self.doc.version = source.version.clone();
        }
        for (id, object) in source.objects {
            // Il catalogo e l'albero vecchi restano fuori; le pagine puntano
            // già al nodo `Pages` nuovo
            let old_tree = match &object {
                Object::Dictionary(dict) => !pages.contains(&id) && is_tree_node(dict),
                _ => false,
            };
            if !old_tree {
                self.doc.objects.insert(id, object);
            }
        }
        self.doc.max_id = self.doc.max_id.max(source.max_id);
        Ok(())
    }

    /// Chiude l'albero delle pagine e il catalogo, e toglie gli oggetti che
    /// nessuno usa più (i vecchi `/Info`, le strutture appese ai cataloghi
    /// vecchi).
    fn finish(mut self) -> Result<(Document, u32), ArchiveError> {
        let count = u32::try_from(self.pages.len()).map_err(|_| not_mergeable("Troppe pagine"))?;
        let kids: Vec<Object> = self.pages.iter().map(|id| Object::Reference(*id)).collect();
        let mut tree = Dictionary::new();
        tree.set("Type", Object::Name(b"Pages".to_vec()));
        tree.set("Kids", kids);
        tree.set("Count", i64::from(count));
        self.doc.objects.insert(self.pages_id, Object::Dictionary(tree));
        let mut catalog = Dictionary::new();
        catalog.set("Type", Object::Name(b"Catalog".to_vec()));
        catalog.set("Pages", self.pages_id);
        let catalog_id = self.doc.add_object(catalog);
        let mut info = Dictionary::new();
        info.set(
            "Producer",
            Object::string_literal(concat!("PrintDesk ", env!("CARGO_PKG_VERSION"))),
        );
        let info_id = self.doc.add_object(info);
        self.doc.trailer = Dictionary::new();
        self.doc.trailer.set("Root", catalog_id);
        self.doc.trailer.set("Info", info_id);
        self.doc.prune_objects();
        Ok((self.doc, count))
    }
}

/// Un nodo dell'albero delle pagine o il catalogo.
fn is_tree_node(dict: &Dictionary) -> bool {
    dict.has_type(b"Pages") || dict.has_type(b"Catalog")
}

/// Il valore di `key` che la pagina eredita dal primo nodo `Pages` sopra
/// di lei che lo ha. Si ferma se l'albero gira in tondo.
fn inherited(doc: &Document, page: ObjectId, key: &[u8]) -> Option<Object> {
    let mut seen = HashSet::from([page]);
    let mut node = doc.get_dictionary(page).ok()?;
    loop {
        let parent = node.get(b"Parent").and_then(Object::as_reference).ok()?;
        if !seen.insert(parent) {
            return None;
        }
        node = doc.get_dictionary(parent).ok()?;
        if let Ok(value) = node.get(key)
            && !matches!(value, Object::Null)
        {
            return Some(value.clone());
        }
    }
}

/// Se la versione `a` ("1.7", "2.0") è più alta di `b`.
fn newer(a: &str, b: &str) -> bool {
    let parse = |v: &str| {
        let (major, minor) = v.trim().split_once('.')?;
        Some((major.parse::<u8>().ok()?, minor.parse::<u8>().ok()?))
    };
    matches!((parse(a), parse(b)), (Some(a), Some(b)) if a > b)
}

fn pdf_error(e: lopdf::Error) -> ArchiveError {
    ArchiveError::Io(io::Error::other(e))
}

/// Scrive il PDF unito in un file nuovo e lo porta sul disco. Restituisce
/// i byte.
fn write_new(path: &Path, doc: &mut Document) -> Result<u64, ArchiveError> {
    let file = fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    let mut out = BufWriter::new(file);
    doc.save_to(&mut out)?;
    let file = out.into_inner().map_err(io::IntoInnerError::into_error)?;
    file.sync_all()?;
    Ok(file.metadata()?.len())
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::super::testing::{PAGE, temp_dir};
    use super::super::{Archive, ArchiveError, SaveFormat, ScanMeta};
    use crate::escl::ScanColor;

    const NOW: u64 = 1_800_000_000_000;

    fn scan(archive: &Archive, pages: usize, name: &str, format: SaveFormat) -> super::ArchiveEntry {
        let mut spool = archive.spool().unwrap();
        for _ in 0..pages {
            spool.add(PAGE).unwrap();
        }
        let meta = ScanMeta {
            name: name.into(),
            format,
            resolution: 75,
            color: ScanColor::Color,
            page_pixels: (620, 877),
        };
        archive.save(spool, &meta, NOW - 1000).unwrap()
    }

    /// Una scansione JPEG che ha perso una pagina sul disco non si unisce:
    /// il PDF unito sarebbe incompleto. L'archivio resta com'era.
    #[test]
    fn merge_con_una_pagina_persa_fallisce() {
        let dir = temp_dir("merge-pagina-persa");
        let archive = Archive::open(dir.clone());
        let photos = scan(&archive, 3, "Foto", SaveFormat::Jpeg);
        let doc = scan(&archive, 1, "Contratto", SaveFormat::Pdf);
        assert_eq!(photos.files.len(), 3);
        fs::remove_file(dir.join(&photos.files[1])).unwrap();
        let before = archive.list_documents().unwrap();
        let mut names_before: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        names_before.sort();

        let ids = vec![photos.id.clone(), doc.id.clone()];
        let result = archive.merge_documents(&ids, "Unione", NOW);
        assert!(matches!(result, Err(ArchiveError::NotFound)), "{result:?}");
        assert_eq!(archive.list_documents().unwrap(), before);
        let mut names_after: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        names_after.sort();
        assert_eq!(names_after, names_before);

        let _ = fs::remove_dir_all(&dir);
    }
}
