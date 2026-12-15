//! Anteprima della prima pagina: un JPEG piccolo (lato lungo di 800 punti)
//! al posto della pagina intera, che a 300 dpi pesa diversi MB.
//!
//! Decodificare un A4 a 300 dpi a colori (2480 × 3508) occupa circa 26 MB:
//! si fa una volta, al salvataggio, fuori dai thread asincroni.

use std::fs::File;
use std::io::BufReader;

use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat, ImageReader, Limits};

use crate::pdf::PageFile;

/// Lato lungo dell'anteprima
pub(super) const PREVIEW_SIDE: u32 = 800;
const QUALITY: u8 = 80;
/// Tetto alla memoria del decodificatore: un A4 a 600 dpi a colori in
/// chiaro sta sotto (104 MB); oltre, niente anteprima.
const MAX_ALLOC: u64 = 128 * 1024 * 1024;

#[derive(Debug, thiserror::Error)]
pub(super) enum PreviewError {
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Image(#[from] image::ImageError),
    #[error("pagina più grande di quella chiesta allo scanner")]
    Oversized,
}

/// L'anteprima JPEG della pagina. Le misure dichiarate dalla pagina non
/// bastano come limite (le sceglie chi la manda): si confrontano con
/// quelle della pagina chiesta allo scanner, `expected` in pixel, con un
/// po' di margine per gli arrotondamenti.
pub(super) fn make(page: &PageFile, expected: (u32, u32)) -> Result<Vec<u8>, PreviewError> {
    let allowed = |side: u32| side.saturating_add(side / 8).saturating_add(64);
    let (max_width, max_height) = (allowed(expected.0), allowed(expected.1));
    if page.info.width > max_width || page.info.height > max_height {
        return Err(PreviewError::Oversized);
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(max_width);
    limits.max_image_height = Some(max_height);
    limits.max_alloc = Some(MAX_ALLOC);
    let mut reader = ImageReader::new(BufReader::new(File::open(&page.path)?));
    reader.set_format(ImageFormat::Jpeg);
    reader.limits(limits);
    let image = reader.decode()?;

    let small = if image.width().max(image.height()) > PREVIEW_SIDE {
        image.resize(PREVIEW_SIDE, PREVIEW_SIDE, FilterType::Triangle)
    } else {
        image
    };
    // Il codificatore JPEG vuole grigi o RGB a 8 bit
    let small = match small {
        DynamicImage::ImageLuma8(_) | DynamicImage::ImageRgb8(_) => small,
        other => DynamicImage::ImageRgb8(other.to_rgb8()),
    };
    let mut out = Vec::new();
    small.write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, QUALITY))?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::archive::testing::temp_dir;
    use crate::pdf::jpeg_info;

    /// Una pagina grande come un A4 a 150 dpi, scritta su disco.
    fn big_page(dir: &std::path::Path) -> PageFile {
        let image = image::RgbImage::from_fn(1240, 1754, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 128]));
        let mut data = Vec::new();
        DynamicImage::ImageRgb8(image)
            .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut data, 70))
            .unwrap();
        std::fs::create_dir_all(dir).unwrap();
        let path = dir.join("1.jpg");
        std::fs::write(&path, &data).unwrap();
        PageFile {
            path,
            len: data.len() as u64,
            info: jpeg_info(&data).unwrap(),
        }
    }

    #[test]
    fn preview_is_at_most_800_on_the_long_side() {
        let dir = temp_dir("preview");
        let page = big_page(&dir);
        let preview = make(&page, (1240, 1754)).unwrap();
        let info = jpeg_info(&preview).unwrap();
        assert_eq!(info.height, PREVIEW_SIDE);
        assert!(info.width < PREVIEW_SIDE);
        assert!(preview.len() < page.len as usize);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_page_bigger_than_declared_is_refused() {
        let dir = temp_dir("preview-limits");
        let mut page = big_page(&dir);
        page.info.width = 100;
        assert!(matches!(make(&page, (100, 1754)), Err(PreviewError::Image(_))));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Una pagina molto più grande di quella chiesta non si decodifica:
    /// i limiti vengono dalla scansione, non dalla pagina.
    #[test]
    fn a_page_bigger_than_requested_is_not_decoded() {
        let dir = temp_dir("preview-requested");
        let page = big_page(&dir);
        assert!(matches!(make(&page, (620, 877)), Err(PreviewError::Oversized)));
        // Gli arrotondamenti dello scanner passano
        assert!(make(&page, (1200, 1700)).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
