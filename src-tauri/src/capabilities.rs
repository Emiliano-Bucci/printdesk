//! Cosa la stampante dichiara di saper fare: formati di documento, carta,
//! tipi di carta, qualità e colore. L'interfaccia offre solo queste opzioni.

use serde::Serialize;

use crate::ipp::{self, Attributes, Value, first_int, strings};
use crate::jobs::{MEDIA_RANGE_HMM, Quality};
use crate::endpoint::Endpoint;
use crate::printer::{StatusError, next_request_id, send_ipp};

const REQUESTED: &[&str] = &[
    "document-format-supported",
    "media-supported",
    "media-default",
    "media-type-supported",
    "media-col-default",
    "print-quality-supported",
    "print-quality-default",
    "print-color-mode-supported",
    "print-color-mode-default",
];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaSize {
    /// Nome IPP, per esempio "iso_a4_210x297mm"
    pub keyword: String,
    /// Centesimi di millimetro
    pub width_hmm: i32,
    pub height_hmm: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    /// La stampante accetta pagine JPEG (`image/jpeg` in document-format-supported)
    pub jpeg: bool,
    /// Formati con misure note, nell'ordine della stampante
    pub media: Vec<MediaSize>,
    pub default_media: Option<String>,
    pub media_types: Vec<String>,
    pub default_media_type: Option<String>,
    pub qualities: Vec<Quality>,
    pub default_quality: Option<Quality>,
    pub color: bool,
    pub monochrome: bool,
}

pub async fn fetch_capabilities(
    client: &reqwest::Client,
    target: &Endpoint,
) -> Result<Capabilities, StatusError> {
    let body = ipp::get_printer_attributes_request(next_request_id(), &target.ipp_uri(), REQUESTED);
    let attrs = send_ipp(client, target, body, None).await?;
    Ok(capabilities_from(&attrs))
}

pub fn capabilities_from(attrs: &Attributes) -> Capabilities {
    let media = strings(attrs, "media-supported")
        .into_iter()
        .filter_map(|keyword| {
            let (width_hmm, height_hmm) = media_size_hmm(&keyword)?;
            // Lo stesso intervallo che print_page accetta: un formato che non
            // si potrebbe stampare non si offre (e non arriva a pagePixels)
            if !MEDIA_RANGE_HMM.contains(&width_hmm) || !MEDIA_RANGE_HMM.contains(&height_hmm) {
                return None;
            }
            Some(MediaSize {
                keyword,
                width_hmm,
                height_hmm,
            })
        })
        .collect();
    let default_media_type = attrs
        .get("media-col-default")
        .and_then(|v| v.first())
        .and_then(|v| match v {
            Value::Collection(c) => c.get("media-type")?.first()?.as_lossy_string(),
            _ => None,
        });
    let qualities = attrs
        .get("print-quality-supported")
        .map(|v| {
            v.iter()
                .filter_map(|q| Quality::from_ipp(q.as_int()?))
                .collect()
        })
        .unwrap_or_default();
    let default_quality = first_int(attrs, "print-quality-default").and_then(Quality::from_ipp);
    let color_modes = strings(attrs, "print-color-mode-supported");

    Capabilities {
        jpeg: strings(attrs, "document-format-supported")
            .iter()
            .any(|f| f.eq_ignore_ascii_case("image/jpeg")),
        media,
        default_media: strings(attrs, "media-default").into_iter().next(),
        // Solo parole chiave valide: sono le sole che jobs.rs rimanda alla stampante
        media_types: strings(attrs, "media-type-supported")
            .into_iter()
            .filter(|t| ipp::is_keyword(t))
            .collect(),
        default_media_type,
        qualities,
        default_quality,
        color: color_modes.iter().any(|m| m == "color"),
        monochrome: color_modes.iter().any(|m| m == "monochrome"),
    }
}

/// Misure da un nome PWG: "iso_a4_210x297mm" → (21000, 29700),
/// "na_letter_8.5x11in" → (21590, 27940). Niente per i "custom_min/max".
pub fn media_size_hmm(keyword: &str) -> Option<(i32, i32)> {
    if keyword.starts_with("custom_") {
        return None;
    }
    let dims = keyword.rsplit('_').next()?;
    let (numbers, per_unit) = if let Some(d) = dims.strip_suffix("mm") {
        (d, 100.0)
    } else {
        (dims.strip_suffix("in")?, 2540.0)
    };
    let (w, h) = numbers.split_once('x')?;
    let w: f64 = w.parse().ok()?;
    let h: f64 = h.parse().ok()?;
    if !(w > 0.0 && h > 0.0) {
        return None;
    }
    Some(((w * per_unit).round() as i32, (h * per_unit).round() as i32))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn text(s: &str) -> Value {
        Value::Text(s.into())
    }

    #[test]
    fn media_sizes_from_names() {
        assert_eq!(media_size_hmm("iso_a4_210x297mm"), Some((21000, 29700)));
        assert_eq!(media_size_hmm("na_letter_8.5x11in"), Some((21590, 27940)));
        assert_eq!(media_size_hmm("na_index-4x6_4x6in"), Some((10160, 15240)));
        assert_eq!(
            media_size_hmm("na_number-10_4.125x9.5in"),
            Some((10478, 24130))
        );
        assert_eq!(
            media_size_hmm("om_small-photo_100x150mm"),
            Some((10000, 15000))
        );
        assert_eq!(media_size_hmm("custom_max_8.5x14in"), None);
        assert_eq!(media_size_hmm("a4"), None);
    }

    #[test]
    fn officejet_3830_capabilities() {
        // Valori letti dalla HP OfficeJet 3833 vera con ipptool (2026-12-15)
        let mut a: Attributes = BTreeMap::new();
        a.insert(
            "document-format-supported".into(),
            [
                "application/vnd.hp-PCL",
                "image/jpeg",
                "application/PCLm",
                "image/urf",
                "image/pwg-raster",
            ]
            .map(text)
            .to_vec(),
        );
        a.insert(
            "media-supported".into(),
            [
                "na_letter_8.5x11in",
                "iso_a4_210x297mm",
                "iso_dl_110x220mm",
                "custom_min_3x5in",
            ]
            .map(text)
            .to_vec(),
        );
        a.insert("media-default".into(), vec![text("iso_a4_210x297mm")]);
        a.insert(
            "media-type-supported".into(),
            [
                "stationery",
                "photographic-glossy",
                "com.hp.specialty-glossy",
                "com.hp.specialty-matte",
            ]
            .map(text)
            .to_vec(),
        );
        let mut col = BTreeMap::new();
        col.insert("media-type".to_string(), vec![text("stationery")]);
        a.insert("media-col-default".into(), vec![Value::Collection(col)]);
        a.insert(
            "print-quality-supported".into(),
            vec![Value::Enum(3), Value::Enum(4), Value::Enum(5)],
        );
        a.insert("print-quality-default".into(), vec![Value::Enum(4)]);
        a.insert(
            "print-color-mode-supported".into(),
            [
                "auto",
                "auto-monochrome",
                "monochrome",
                "color",
                "process-monochrome",
            ]
            .map(text)
            .to_vec(),
        );

        let c = capabilities_from(&a);
        assert!(c.jpeg);
        assert_eq!(c.media.len(), 3);
        assert_eq!(
            c.media[1],
            MediaSize {
                keyword: "iso_a4_210x297mm".into(),
                width_hmm: 21000,
                height_hmm: 29700
            }
        );
        assert_eq!(c.default_media.as_deref(), Some("iso_a4_210x297mm"));
        assert_eq!(c.media_types.len(), 4);
        assert_eq!(c.default_media_type.as_deref(), Some("stationery"));
        assert_eq!(
            c.qualities,
            vec![Quality::Draft, Quality::Normal, Quality::High]
        );
        assert_eq!(c.default_quality, Some(Quality::Normal));
        assert!(c.color && c.monochrome);
    }

    #[test]
    fn missing_attributes_mean_nothing_offered() {
        let c = capabilities_from(&BTreeMap::new());
        assert!(!c.jpeg && !c.color && !c.monochrome);
        assert!(c.media.is_empty() && c.qualities.is_empty());
    }

    #[test]
    fn implausible_media_sizes_are_not_offered() {
        let mut a: Attributes = BTreeMap::new();
        a.insert(
            "media-supported".into(),
            vec![
                text("iso_a4_210x297mm"),
                text("tiny_1x1mm"),
                text("huge_9999x9999in"),
                text("strip_100x900mm"),
                text("na_index-3x5_3x5in"),
            ],
        );
        let c = capabilities_from(&a);
        let names: Vec<&str> = c.media.iter().map(|m| m.keyword.as_str()).collect();
        assert_eq!(names, ["iso_a4_210x297mm", "na_index-3x5_3x5in"]);
    }
}
