//! Nomi dei file dell'archivio: quelli che si creano e quelli che si
//! accettano dall'elenco o dalla cartella.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static SEQ: AtomicU64 = AtomicU64::new(0);

/// Il nome di una scansione, in byte: resta posto per " (NN)" e
/// l'estensione ben sotto i 255 byte di un nome di file.
pub(super) const MAX_NAME_BYTES: usize = 150;

/// Nomi riservati di Windows, con o senza estensione: anche se l'app gira
/// sul Mac, la cartella può finire su un disco o un backup condiviso.
const RESERVED: [&str; 4] = ["CON", "PRN", "AUX", "NUL"];
const RESERVED_NUMBERED: [&str; 2] = ["COM", "LPT"];

/// Un nome di file sicuro: niente barre, due punti, caratteri di controllo
/// o punti iniziali (file nascosti), niente nomi riservati, al massimo 80
/// caratteri e `MAX_NAME_BYTES` byte.
pub(super) fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                ' '
            } else {
                c
            }
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_start_matches(['.', ' ']).trim();
    // Il disco conta i byte (255 al massimo), non i caratteri: con le emoji
    // 80 caratteri sono 320 byte
    let short: String = trimmed
        .char_indices()
        .take(80)
        .take_while(|(i, c)| i + c.len_utf8() <= MAX_NAME_BYTES)
        .map(|(_, c)| c)
        .collect();
    let short = short.trim_end_matches(['.', ' ']).to_string();
    if short.is_empty() {
        "Scansione".into()
    } else if is_reserved(&short) {
        format!("_{short}")
    } else {
        short
    }
}

/// Un nome di file senza cartelle e senza sorprese: niente separatori, due
/// punti o caratteri di controllo, niente nomi nascosti, riservati o che
/// finiscono con un punto o uno spazio.
pub(super) fn is_plain_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && !name.starts_with('.')
        && !name.ends_with(['.', ' '])
        && !name.chars().any(|c| c.is_control() || matches!(c, '/' | '\\' | ':'))
        && !is_reserved(name)
}

/// Il nome che l'utente dà a un documento (Rinomina), già senza spazi ai
/// lati: semplice e al massimo `MAX_NAME_BYTES` byte, come quelli che crea
/// `safe_name`.
pub(super) fn is_document_name(name: &str) -> bool {
    name.len() <= MAX_NAME_BYTES && is_plain_name(name)
}

/// Un file di scansione: nome semplice con estensione `.pdf` o `.jpg`.
pub(super) fn is_scan_file_name(name: &str) -> bool {
    is_plain_name(name) && scan_extension(name).is_some()
}

/// La cartella delle stampe archiviate, dentro quella dell'archivio
pub(super) const PRINTS: &str = "stampe";
/// Nella cartella di una stampa, accanto alla copia del file
pub(super) const THUMBNAIL: &str = "miniatura.jpg";
pub(super) const SETTINGS: &str = "impostazioni.json";
/// Una cartella ancora in scrittura: `stampe/<id>.tmp/`, e così per le
/// composizioni
pub(super) const TEMP_SUFFIX: &str = ".tmp";

/// La cartella delle composizioni, dentro quella dell'archivio
pub(super) const COMPOSITIONS: &str = "composizioni";
/// Nella cartella di una composizione: i dati, con i nomi dei suoi file
pub(super) const COMPOSITION: &str = "composizione.json";
/// La copia di un file usato in una composizione: `sorgente-<unico>.<est>`
pub(super) const SOURCE_PREFIX: &str = "sorgente-";
const SOURCE_EXTENSIONS: [&str; 5] = ["pdf", "jpg", "png", "webp", "heic"];

/// Il percorso, relativo all'archivio, dei dati di una composizione.
pub(super) fn composition_path(id: &str) -> String {
    format!("{COMPOSITIONS}/{id}/{COMPOSITION}")
}

/// L'unico percorso accettato dall'elenco per la composizione `id`.
pub(super) fn is_composition_path(id: &str, path: &str) -> bool {
    is_plain_name(id) && !id.ends_with(TEMP_SUFFIX) && path == composition_path(id)
}

/// L'estensione della copia di un file di una composizione. `None` se il
/// nome non è uno di quelli che si creano: niente cartelle né altri file.
pub(super) fn source_extension(name: &str) -> Option<&'static str> {
    let (_, ext) = name.strip_prefix(SOURCE_PREFIX)?.rsplit_once('.')?;
    let known = SOURCE_EXTENSIONS.into_iter().find(|known| *known == ext)?;
    is_plain_name(name).then_some(known)
}

/// La copia del file di una stampa, dentro la sua cartella: un file di
/// scansione che non prende il posto della miniatura.
pub(super) fn is_print_file_name(name: &str) -> bool {
    is_scan_file_name(name) && !name.eq_ignore_ascii_case(THUMBNAIL)
}

/// Il percorso, relativo all'archivio, della copia di una stampa.
pub(super) fn print_path(id: &str, file: &str) -> String {
    format!("{PRINTS}/{id}/{file}")
}

/// Un percorso di stampa accettato dall'elenco: esattamente
/// `stampe/<id>/<file>`, con l'id della voce, nomi semplici e niente
/// cartelle in più. Niente `..` né percorsi assoluti.
pub(super) fn is_print_path(id: &str, path: &str) -> bool {
    is_plain_name(id)
        && !id.ends_with(TEMP_SUFFIX)
        && path
            .strip_prefix(PRINTS)
            .and_then(|rest| rest.strip_prefix('/'))
            .and_then(|rest| rest.strip_prefix(id))
            .and_then(|rest| rest.strip_prefix('/'))
            .is_some_and(is_print_file_name)
}

/// L'estensione di un file di scansione, in minuscolo.
pub(super) fn scan_extension(name: &str) -> Option<&'static str> {
    let (_, ext) = name.rsplit_once('.')?;
    ["pdf", "jpg"].into_iter().find(|known| ext.eq_ignore_ascii_case(known))
}

/// Un pezzo di nome mai usato prima: `<pid>-<ns>-<n>`. Serve ai file
/// temporanei e ai depositi, creati comunque senza sovrascrivere.
pub(super) fn unique() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    format!("{}-{nanos}-{}", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed))
}

/// Il nome temporaneo di un PDF mentre si scrive: nascosto e con
/// un'estensione che nessuno apre, così un PDF tagliato da un crash non
/// passa mai per una scansione. Senza il nome della scansione, che è già
/// lungo fino a 80 caratteri.
pub(super) fn pdf_temp_name() -> String {
    format!(".scan-{}{PDF_TEMP_SUFFIX}", unique())
}

pub(super) fn is_pdf_temp_name(name: &str) -> bool {
    name.starts_with('.') && name.ends_with(PDF_TEMP_SUFFIX)
}

const PDF_TEMP_SUFFIX: &str = ".pdf.tmp";

/// Windows guarda la parte prima del primo punto, senza spazi finali.
fn is_reserved(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).trim_end();
    if RESERVED.iter().any(|r| stem.eq_ignore_ascii_case(r)) {
        return true;
    }
    match (stem.get(..3), stem.get(3..)) {
        (Some(prefix), Some(digit)) => {
            RESERVED_NUMBERED.iter().any(|r| prefix.eq_ignore_ascii_case(r))
                && matches!(digit.as_bytes(), [b'1'..=b'9'])
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe() {
        assert_eq!(safe_name("Scansione 15/12/2026 10:12"), "Scansione 15 12 2026 10 12");
        assert_eq!(safe_name("../../etc/passwd"), "etc passwd");
        assert_eq!(safe_name("  ...  "), "Scansione");
        assert_eq!(safe_name("a\nb"), "a b");
        assert_eq!(safe_name("Fattura..."), "Fattura");
        assert_eq!(safe_name(&"x".repeat(200)).len(), 80);
        // 80 caratteri da 4 byte: si taglia a 150 byte, tra un carattere
        // e l'altro, e il nome è ancora accettato
        let emoji = safe_name(&"📄".repeat(80));
        assert_eq!(emoji, "📄".repeat(37));
        assert!(is_scan_file_name(&format!("{emoji} (99).pdf")));
        // Il nome creato deve poi essere accettato in lettura
        for reserved in ["CON", "nul", "Com1", "lpt9", "aux.txt"] {
            let safe = safe_name(reserved);
            assert!(is_scan_file_name(&format!("{safe}.pdf")), "{reserved} → {safe}");
        }
    }

    #[test]
    fn reserved_names_are_refused() {
        for name in [
            "CON.pdf",
            "con.jpg",
            "Prn.pdf",
            "AUX",
            "nul.tar.pdf",
            "COM1.pdf",
            "lpt9.jpg",
            "CON .pdf",
        ] {
            assert!(!is_plain_name(name), "{name}");
        }
        for name in [
            "COM0.pdf",
            "COM10.pdf",
            "CONSOLE.pdf",
            "Contratto.pdf",
            "LPT.jpg",
            "Comune.pdf",
        ] {
            assert!(is_plain_name(name), "{name}");
        }
    }

    #[test]
    fn odd_names_are_refused() {
        for name in [
            "",
            ".",
            "..",
            ".nascosto.pdf",
            "a/b.pdf",
            "a\\b.pdf",
            "a:b.pdf",
            "a\0.pdf",
            "fine.",
            "fine ",
        ] {
            assert!(!is_plain_name(name), "{name:?}");
        }
        assert!(!is_plain_name(&format!("{}.pdf", "x".repeat(260))));
    }

    #[test]
    fn document_names_follow_the_file_rules() {
        assert!(is_document_name("Ricetta della nonna"));
        assert!(is_document_name(&"x".repeat(MAX_NAME_BYTES)));
        assert!(!is_document_name(&"x".repeat(MAX_NAME_BYTES + 1)));
        // 38 emoji: 152 byte
        assert!(!is_document_name(&"📄".repeat(38)));
        for name in ["", "a/b", "a:b", "a\nb", ".x", "fine.", "fine ", "CON", "aux.txt"] {
            assert!(!is_document_name(name), "{name:?}");
        }
    }

    #[test]
    fn print_paths_stay_in_their_folder() {
        assert_eq!(print_path("1-0", "Doc.pdf"), "stampe/1-0/Doc.pdf");
        assert!(is_print_path("1-0", "stampe/1-0/Doc.pdf"));
        assert!(is_print_path("1-0", "stampe/1-0/Foto.JPG"));
        for (id, path) in [
            ("1-0", "stampe/2-0/Doc.pdf"),
            ("1-0", "stampe/1-0/../2-0/Doc.pdf"),
            ("1-0", "stampe/1-0/sotto/Doc.pdf"),
            ("1-0", "/stampe/1-0/Doc.pdf"),
            ("1-0", "Doc.pdf"),
            ("1-0", "stampe/1-0/miniatura.jpg"),
            ("1-0", "stampe/1-0/impostazioni.json"),
            ("1-0", "stampe/1-0/.Doc.pdf"),
            ("1-0", "stampe/1-0Doc.pdf"),
            ("..", "stampe/../Doc.pdf"),
            ("1-0.tmp", "stampe/1-0.tmp/Doc.pdf"),
        ] {
            assert!(!is_print_path(id, path), "{id} {path}");
        }
    }

    #[test]
    fn only_pdf_and_jpg_are_scan_files() {
        assert!(is_scan_file_name("Ricevuta.pdf"));
        assert!(is_scan_file_name("Ricevuta – 2.JPG"));
        for name in ["index.json", "Ricevuta", "foto.jpeg", "x.pdf.exe", "pdf"] {
            assert!(!is_scan_file_name(name), "{name}");
        }
        assert_eq!(scan_extension("a.PDF"), Some("pdf"));
    }
}
