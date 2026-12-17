//! Condividi: il pannello di condivisione del Mac (`NSSharingServicePicker`)
//! su file veri.
//!
//! - [`prepare`] riceve la busta di `export_document` (vedi
//!   `archive::pages`) e scrive i file in una cartella nuova sotto
//!   `<cache>/condivisi/`, con il nome di `Archive::suggested_file_name` e la
//!   scrittura di `Archive::export_pages`. Il nome della busta non decide mai
//!   dove si scrive: diventa solo il nome di un file dentro quella cartella.
//!   I file restano finché il servizio scelto (Mail, AirDrop…) li ha letti:
//!   li toglie [`clean`] al prossimo avvio, dopo 24 ore;
//! - [`anchor`] legge dalla stessa busta il rettangolo del pulsante;
//! - [`show`] apre il pannello sui file, sopra quel rettangolo. C'è solo sul
//!   Mac e fuori dai test: altrove risponde [`ShareError::Unsupported`].

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::Deserialize;

use crate::archive::{Archive, ArchiveError};

/// La cartella dei file condivisi, nella cache dell'app.
const SHARED: &str = "condivisi";

/// Dopo quanto una condivisione si toglie, all'avvio.
const MAX_AGE: Duration = Duration::from_secs(24 * 60 * 60);

/// Quante cartelle nuove si provano prima di arrendersi.
const MAX_TRIES: u32 = 100;

/// L'intestazione più lunga accettata da [`anchor`], come in
/// `archive::pages`.
const MAX_HEADER: usize = 64 * 1024;

static SEQ: AtomicU32 = AtomicU32::new(0);

/// Il rettangolo del pulsante Condividi, in pixel CSS dall'angolo in alto a
/// sinistra della finestra: il pannello si apre lì.
#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub(crate) struct Anchor {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

impl Anchor {
    /// Il rettangolo con numeri usabili: niente infiniti o NaN, niente
    /// lati negativi.
    pub(crate) fn sanitized(self) -> Anchor {
        let finite = |v: f64| if v.is_finite() { v } else { 0.0 };
        Anchor {
            x: finite(self.x),
            y: finite(self.y),
            width: finite(self.width).max(0.0),
            height: finite(self.height).max(0.0),
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum ShareError {
    /// Il pannello non c'è: fuori dal Mac, o senza la finestra
    #[error("la condivisione non è disponibile qui")]
    Unsupported,
    /// La busta non dice dove aprire il pannello
    #[error("manca il pulsante della condivisione")]
    InvalidAnchor,
    /// Il pannello non si è aperto. Lo apre solo [`show`] del Mac
    #[cfg_attr(not(all(target_os = "macos", not(test))), allow(dead_code))]
    #[error("il pannello di condivisione non si è aperto: {0}")]
    Panel(String),
}

impl ShareError {
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            ShareError::Unsupported => "unsupported",
            ShareError::InvalidAnchor => "invalid-pages",
            ShareError::Panel(_) => "share",
        }
    }
}

/// Scrive il documento della busta in una cartella nuova sotto
/// `<cache>/condivisi/` e restituisce i percorsi scritti. Busta non valida:
/// `InvalidPages`, prima di toccare il disco. Se la scrittura non riesce la
/// cartella nuova si toglie.
pub(crate) fn prepare(cache: &Path, body: &[u8]) -> Result<Vec<PathBuf>, ArchiveError> {
    let (file_name, _) = Archive::export_target(body)?;
    let folder = new_folder(&cache.join(SHARED))?;
    // `suggested_file_name` dà un nome semplice: il file resta nella cartella
    match Archive::export_pages(&folder.join(file_name), body) {
        Ok(paths) => Ok(paths),
        Err(e) => {
            let _ = fs::remove_dir_all(&folder);
            Err(e)
        }
    }
}

/// Una cartella nuova, vuota, dentro `root` (creata se manca): mai una che
/// c'è già.
fn new_folder(root: &Path) -> io::Result<PathBuf> {
    fs::create_dir_all(root)?;
    let now = crate::printer::now_ms();
    for _ in 0..MAX_TRIES {
        let seq = SEQ.fetch_add(1, Ordering::Relaxed);
        let folder = root.join(format!("{now}-{}-{seq}", std::process::id()));
        match fs::create_dir(&folder) {
            Ok(()) => return Ok(folder),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "nessuna cartella libera"))
}

/// Toglie da `<cache>/condivisi/` quello che è più vecchio di 24 ore, dalla
/// data di modifica; il resto resta. Senza la cartella non fa niente. I
/// collegamenti simbolici si tolgono senza seguirli.
pub(crate) fn clean(cache: &Path) {
    let Ok(list) = fs::read_dir(cache.join(SHARED)) else {
        return;
    };
    for item in list.flatten() {
        let path = item.path();
        let Ok(meta) = path.symlink_metadata() else {
            continue;
        };
        let old = meta
            .modified()
            .ok()
            .and_then(|m| m.elapsed().ok())
            .is_some_and(|age| age > MAX_AGE);
        if !old {
            continue;
        }
        let removed = if meta.is_dir() {
            fs::remove_dir_all(&path)
        } else {
            fs::remove_file(&path)
        };
        if let Err(e) = removed {
            eprintln!("PrintDesk non ha tolto la condivisione {}: {e}", path.display());
        }
    }
}

/// L'intestazione di `share_document`: la busta di `export_document` più il
/// rettangolo del pulsante.
#[derive(Deserialize)]
struct AnchorHeader {
    anchor: Anchor,
}

/// Il rettangolo del pulsante, dall'intestazione della busta di
/// `share_document`.
pub(crate) fn anchor(body: &[u8]) -> Result<Anchor, ShareError> {
    let (len, rest) = body.split_first_chunk::<4>().ok_or(ShareError::InvalidAnchor)?;
    let header_len = u32::from_le_bytes(*len) as usize;
    if header_len > MAX_HEADER || header_len > rest.len() {
        return Err(ShareError::InvalidAnchor);
    }
    let header: AnchorHeader = serde_json::from_slice(&rest[..header_len]).map_err(|_| ShareError::InvalidAnchor)?;
    Ok(header.anchor.sanitized())
}

/// Apre il pannello di condivisione sui file, sopra il rettangolo del
/// pulsante nella finestra. Torna quando il pannello è aperto (o non si è
/// potuto aprire), non quando l'utente ha scelto.
#[cfg(all(target_os = "macos", not(test)))]
pub(crate) async fn show(window: &tauri::WebviewWindow, paths: Vec<PathBuf>, anchor: Anchor) -> Result<(), ShareError> {
    let (done_tx, done) = tokio::sync::oneshot::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let result = target
                .ns_view()
                .map_err(|e| ShareError::Panel(e.to_string()))
                .and_then(|view| mac::present(view, &paths, anchor).map_err(|why| ShareError::Panel(why.into())));
            let _ = done_tx.send(result);
        })
        .map_err(|e| ShareError::Panel(e.to_string()))?;
    done.await.map_err(|e| ShareError::Panel(e.to_string()))?
}

/// Fuori dal Mac, e nei test, il pannello non c'è.
#[cfg(not(all(target_os = "macos", not(test))))]
pub(crate) async fn show(window: &tauri::WebviewWindow, paths: Vec<PathBuf>, anchor: Anchor) -> Result<(), ShareError> {
    let _ = (window, paths, anchor);
    Err(ShareError::Unsupported)
}

#[cfg(all(target_os = "macos", not(test)))]
mod mac {
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::path::PathBuf;

    use objc2::rc::Retained;
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSSharingServicePicker, NSView};
    use objc2_foundation::{NSArray, NSPoint, NSRect, NSRectEdge, NSSize, NSURL};

    use super::Anchor;

    thread_local! {
        /// Il pannello aperto per ultimo: resta vivo finché ne serve uno
        /// nuovo, anche dopo la fine della chiamata che l'ha aperto.
        static PICKER: RefCell<Option<Retained<NSSharingServicePicker>>> = const { RefCell::new(None) };
    }

    /// Apre `NSSharingServicePicker` sui file, sopra il rettangolo
    /// `anchor` di `view`. Va chiamata sul thread principale, con `view` il
    /// puntatore alla vista della finestra (`WebviewWindow::ns_view`).
    pub(super) fn present(view: *mut c_void, paths: &[PathBuf], anchor: Anchor) -> Result<(), &'static str> {
        if MainThreadMarker::new().is_none() {
            return Err("non sono sul thread principale");
        }
        let urls: Vec<Retained<NSURL>> = paths.iter().filter_map(NSURL::from_file_path).collect();
        if urls.is_empty() {
            return Err("nessun file da condividere");
        }
        let items = NSArray::from_retained_slice(&urls);

        // SAFETY: `view` è la vista della finestra che Tauri dà da
        // `ns_view`, viva finché vive la finestra; siamo sul thread
        // principale (controllato sopra), l'unico dove AppKit la usa.
        let Some(view) = (unsafe { view.cast::<NSView>().as_ref() }) else {
            return Err("manca la vista della finestra");
        };
        // L'interfaccia misura dall'alto; una vista non rovesciata dal basso
        let flipped = view.isFlipped();
        let height = view.bounds().size.height;
        let y = if flipped {
            anchor.y
        } else {
            height - anchor.y - anchor.height
        };
        let rect = NSRect::new(NSPoint::new(anchor.x, y), NSSize::new(anchor.width, anchor.height));
        // Sotto il pulsante
        let edge = if flipped { NSRectEdge::MaxY } else { NSRectEdge::MinY };

        // SAFETY: gli elementi sono `NSURL` di file, che rispettano
        // `NSPasteboardWriting` come chiede `initWithItems:`; il cast
        // cambia solo il tipo generico dell'array.
        let picker = unsafe {
            let items: Retained<NSArray> = Retained::cast_unchecked(items);
            NSSharingServicePicker::initWithItems(NSSharingServicePicker::alloc(), &items)
        };
        picker.showRelativeToRect_ofView_preferredEdge(rect, view, edge);
        PICKER.with(|p| *p.borrow_mut() = Some(picker));
        Ok(())
    }
}
