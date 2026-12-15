//! PDF dalle pagine JPEG della scansione, senza ricomprimerle: ogni JPEG
//! entra così com'è (filtro DCTDecode), su una pagina grande quanto l'area
//! scansionata.
//!
//! Il PDF si scrive man mano su un `Write` (il file finale): le pagine
//! vengono copiate dai loro file a pezzi, senza tenerle in memoria.

use std::fs::File;
use std::io::{self, Read, Write};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct JpegInfo {
    pub(crate) width: u32,
    pub(crate) height: u32,
    /// 1 = grigi, 3 = colori, 4 = CMYK
    pub(crate) components: u8,
    /// Densità dichiarata nell'intestazione JFIF, se in punti per pollice
    /// o per centimetro
    pub(crate) dpi: Option<u32>,
}

/// Una pagina JPEG già sul disco, controllata quando è arrivata.
#[derive(Debug)]
pub(crate) struct PageFile {
    pub(crate) path: PathBuf,
    /// Byte del file: finiscono tali e quali nel `/Length` dell'immagine
    pub(crate) len: u64,
    pub(crate) info: JpegInfo,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum PdfError {
    #[error("nessuna pagina da salvare")]
    Empty,
    #[error("pagina {0}: il file è cambiato durante il salvataggio")]
    PageChanged(usize),
    #[error("scrittura del PDF: {0}")]
    Io(#[from] io::Error),
}

/// Legge misure, canali e densità dalle intestazioni del JPEG. Si ferma al
/// SOF: bastano i primi byte del file.
pub(crate) fn jpeg_info(data: &[u8]) -> Option<JpegInfo> {
    if data.len() < 4 || data[0] != 0xFF || data[1] != 0xD8 {
        return None;
    }
    let mut dpi = None;
    let mut i = 2;
    while i + 4 <= data.len() {
        if data[i] != 0xFF {
            i += 1;
            continue;
        }
        let marker = data[i + 1];
        // Riempitivi e marcatori senza lunghezza
        if marker == 0xFF {
            i += 1;
            continue;
        }
        if marker == 0x01 || (0xD0..=0xD7).contains(&marker) {
            i += 2;
            continue;
        }
        let len = u16::from_be_bytes([data[i + 2], data[i + 3]]) as usize;
        if len < 2 {
            return None;
        }
        if marker == 0xE0 {
            dpi = data.get(i + 4..i + 2 + len).and_then(jfif_dpi);
        }
        // SOF0–SOF15, tranne DHT (C4), JPG (C8) e DAC (CC)
        let is_sof = (0xC0..=0xCF).contains(&marker) && !matches!(marker, 0xC4 | 0xC8 | 0xCC);
        if is_sof {
            let s = data.get(i + 4..i + 2 + len)?;
            if s.len() < 6 {
                return None;
            }
            let height = u16::from_be_bytes([s[1], s[2]]) as u32;
            let width = u16::from_be_bytes([s[3], s[4]]) as u32;
            let components = s[5];
            if width == 0 || height == 0 || !matches!(components, 1 | 3 | 4) {
                return None;
            }
            return Some(JpegInfo {
                width,
                height,
                components,
                dpi,
            });
        }
        if marker == 0xDA {
            return None; // dati dell'immagine prima del SOF: file strano
        }
        i += 2 + len;
    }
    None
}

/// Densità dal segmento APP0 "JFIF": unità 1 = pollici, 2 = centimetri.
fn jfif_dpi(segment: &[u8]) -> Option<u32> {
    let rest = segment.strip_prefix(b"JFIF\0")?;
    let (&units, density) = rest.get(2..6)?.split_first()?;
    let x = u16::from_be_bytes([density[0], density[1]]) as u32;
    let dpi = match units {
        1 => x,
        2 => (x as f64 * 2.54).round() as u32,
        _ => return None,
    };
    (dpi > 0).then_some(dpi)
}

/// Conta i byte scritti: servono per la tabella xref.
struct Counter<W> {
    inner: W,
    written: u64,
}

impl<W: Write> Write for Counter<W> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let n = self.inner.write(buf)?;
        self.written += n as u64;
        Ok(n)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

/// Scrive un PDF con una pagina per JPEG e restituisce i byte scritti.
/// `dpi` serve a dare alla pagina la misura vera dell'area scansionata
/// (2480 punti a 300 dpi = 21 cm).
pub(crate) fn write_pdf(out: impl Write, pages: &[PageFile], dpi: u32) -> Result<u64, PdfError> {
    if pages.is_empty() {
        return Err(PdfError::Empty);
    }
    let dpi = dpi.max(1) as f64;
    let mut out = Counter { inner: out, written: 0 };
    let mut offsets: Vec<u64> = Vec::with_capacity(3 + pages.len() * 3);
    out.write_all(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")?;

    // Oggetti: 1 catalogo, 2 albero delle pagine, 3 informazioni,
    // poi per ogni pagina: pagina, contenuto, immagine.
    let page_obj = |n: usize| 4 + n * 3;
    let kids: Vec<String> = (0..pages.len()).map(|n| format!("{} 0 R", page_obj(n))).collect();

    object(&mut out, &mut offsets, "<< /Type /Catalog /Pages 2 0 R >>")?;
    object(
        &mut out,
        &mut offsets,
        &format!("<< /Type /Pages /Kids [{}] /Count {} >>", kids.join(" "), pages.len()),
    )?;
    object(
        &mut out,
        &mut offsets,
        concat!("<< /Producer (PrintDesk ", env!("CARGO_PKG_VERSION"), ") >>"),
    )?;

    for (n, page) in pages.iter().enumerate() {
        let info = page.info;
        let (pw, ph) = (
            fmt_num(info.width as f64 * 72.0 / dpi),
            fmt_num(info.height as f64 * 72.0 / dpi),
        );
        let content_id = page_obj(n) + 1;
        let image_id = page_obj(n) + 2;

        object(
            &mut out,
            &mut offsets,
            &format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw} {ph}] \
                 /Resources << /XObject << /Im0 {image_id} 0 R >> >> /Contents {content_id} 0 R >>"
            ),
        )?;

        let content = format!("q {pw} 0 0 {ph} 0 0 cm /Im0 Do Q");
        stream_object(
            &mut out,
            &mut offsets,
            &format!("<< /Length {} >>", content.len()),
            |out| Ok(out.write_all(content.as_bytes())?),
        )?;

        let color_space = match info.components {
            1 => "/DeviceGray",
            4 => "/DeviceCMYK",
            _ => "/DeviceRGB",
        };
        let dict = format!(
            "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace {color_space} \
             /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>",
            info.width, info.height, page.len
        );
        stream_object(&mut out, &mut offsets, &dict, |out| {
            // Il JPEG passa a pezzi dal suo file al PDF
            let copied = io::copy(&mut File::open(&page.path)?.take(page.len), out)?;
            if copied == page.len {
                Ok(())
            } else {
                Err(PdfError::PageChanged(n + 1))
            }
        })?;
    }

    let xref_at = out.written;
    write!(out, "xref\n0 {}\n0000000000 65535 f \n", offsets.len() + 1)?;
    for off in &offsets {
        writeln!(out, "{off:010} 00000 n ")?;
    }
    write!(
        out,
        "trailer\n<< /Size {} /Root 1 0 R /Info 3 0 R >>\nstartxref\n{xref_at}\n%%EOF\n",
        offsets.len() + 1
    )?;
    out.flush()?;
    Ok(out.written)
}

/// Un oggetto senza flusso.
fn object<W: Write>(out: &mut Counter<W>, offsets: &mut Vec<u64>, dict: &str) -> io::Result<()> {
    offsets.push(out.written);
    write!(out, "{} 0 obj\n{dict}\nendobj\n", offsets.len())
}

/// Un oggetto con il flusso scritto da `body` direttamente nell'uscita.
fn stream_object<W: Write>(
    out: &mut Counter<W>,
    offsets: &mut Vec<u64>,
    dict: &str,
    body: impl FnOnce(&mut Counter<W>) -> Result<(), PdfError>,
) -> Result<(), PdfError> {
    offsets.push(out.written);
    write!(out, "{} 0 obj\n{dict}\nstream\n", offsets.len())?;
    body(out)?;
    out.write_all(b"\nendstream\nendobj\n")?;
    Ok(())
}

/// Numeri brevi: "595.2", "841.92", "612"
fn fmt_num(v: f64) -> String {
    let s = format!("{v:.2}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    s.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: &[u8] = include_bytes!("../tests/fixtures/escl/officejet3830-platen-75dpi.jpg");
    const INFO: JpegInfo = JpegInfo {
        width: 620,
        height: 877,
        components: 3,
        dpi: Some(75),
    };

    /// La pagina vera in un file temporaneo, come la lascia la scansione.
    fn page_file(tag: &str) -> PageFile {
        let path = std::env::temp_dir().join(format!("printdesk-pdf-{tag}-{}.jpg", std::process::id()));
        std::fs::write(&path, PAGE).unwrap();
        PageFile {
            path,
            len: PAGE.len() as u64,
            info: INFO,
        }
    }

    #[test]
    fn reads_the_officejet_jpeg() {
        // Pagina vera dal vetro a 75 dpi: 620 × 877 punti, a colori
        assert_eq!(jpeg_info(PAGE), Some(INFO));
        assert_eq!(jpeg_info(b"%PDF-1.4"), None);
        assert_eq!(jpeg_info(&PAGE[..20]), None);
    }

    #[test]
    fn jfif_density_units() {
        assert_eq!(jfif_dpi(b"JFIF\0\x01\x01\x01\x01\x2c\x01\x2c"), Some(300));
        assert_eq!(jfif_dpi(b"JFIF\0\x01\x01\x02\x00\x76\x00\x76"), Some(300)); // 118 punti/cm
        assert_eq!(jfif_dpi(b"JFIF\0\x01\x01\x00\x00\x01\x00\x01"), None); // solo proporzioni
        assert_eq!(jfif_dpi(b"JFIF\0\x01"), None);
    }

    #[test]
    fn pdf_structure_is_consistent() {
        let pages = [page_file("structure-1"), page_file("structure-2")];
        let mut pdf = Vec::new();
        let written = write_pdf(&mut pdf, &pages, 75).unwrap();
        pages.iter().for_each(|p| std::fs::remove_file(&p.path).unwrap());
        assert_eq!(written, pdf.len() as u64);
        let text = String::from_utf8_lossy(&pdf);
        assert!(pdf.starts_with(b"%PDF-1.4\n"));
        assert!(text.ends_with("%%EOF\n"));
        assert!(text.contains("/Count 2"));
        assert!(text.contains("/Kids [4 0 R 7 0 R]"));
        // 620 punti a 75 dpi = 595.2 pt (21 cm)
        assert!(text.contains("/MediaBox [0 0 595.2 841.92]"), "{}", &text[..600]);
        assert!(text.contains(&format!(
            "/Width 620 /Height 877 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {}",
            PAGE.len()
        )));

        // Ogni voce della tabella xref punta all'oggetto giusto
        // (offset in byte: il testo "lossy" ha i JPEG allargati, quindi si
        // lavora sulla coda dopo l'ultima immagine, che è tutta ASCII)
        let start: usize = text
            .rsplit("startxref\n")
            .next()
            .unwrap()
            .lines()
            .next()
            .unwrap()
            .parse()
            .unwrap();
        let tail = std::str::from_utf8(&pdf[start..]).unwrap();
        assert!(tail.starts_with("xref\n0 10\n"));
        for (i, line) in tail.lines().skip(3).take(9).enumerate() {
            assert_eq!(line.len(), 19, "voce xref di 20 byte con l'a capo");
            let off: usize = line[..10].parse().unwrap();
            let expected = format!("{} 0 obj\n", i + 1);
            assert_eq!(
                &pdf[off..off + expected.len()],
                expected.as_bytes(),
                "oggetto {}",
                i + 1
            );
        }
        // Il JPEG è dentro intero, subito dopo "stream"
        let image = pdf.windows(PAGE.len()).position(|w| w == PAGE).unwrap();
        assert_eq!(&pdf[image - 7..image], b"stream\n");
        assert_eq!(&pdf[image + PAGE.len()..image + PAGE.len() + 10], b"\nendstream");
    }

    #[test]
    fn empty_or_changed_pages_are_refused() {
        assert!(matches!(write_pdf(Vec::new(), &[], 300), Err(PdfError::Empty)));
        // Il file è più corto di quanto registrato all'arrivo
        let mut pages = [page_file("ok"), page_file("changed")];
        pages[1].len += 10;
        assert!(matches!(
            write_pdf(Vec::new(), &pages, 300),
            Err(PdfError::PageChanged(2))
        ));
        pages.iter().for_each(|p| std::fs::remove_file(&p.path).unwrap());
    }

    #[test]
    fn numbers() {
        assert_eq!(fmt_num(595.2), "595.2");
        assert_eq!(fmt_num(612.0), "612");
        assert_eq!(fmt_num(841.92), "841.92");
    }
}
