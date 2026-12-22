//! Cosa la stampante dichiara di saper fare: formati di documento, carta,
//! tipi di carta, qualità e colore. L'interfaccia offre solo queste opzioni.

use serde::Serialize;

use crate::borderless::{
    MARGINS_SUPPORTED, MEDIA_RANGE_HMM, Margins, media_size_hmm, printing_margins, zero_margins_supported,
};
use crate::endpoint::Endpoint;
use crate::ipp::{self, Attributes, Value, first_int, strings};
use crate::jobs::Quality;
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
    // Per l'area stampabile e il senza bordi bastano i margini possibili, che costano poco. Il
    // database delle carte si chiede a parte, solo se serve (borderless.rs).
    MARGINS_SUPPORTED[0],
    MARGINS_SUPPORTED[1],
    MARGINS_SUPPORTED[2],
    MARGINS_SUPPORTED[3],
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
    /// La stampante sa togliere i margini (ogni media-*-margin-supported
    /// comprende lo zero). Con quali carte lo dice `borderless::fetch`.
    pub zero_margins: bool,
    /// I margini di una stampa con i bordi: l'area stampabile dei fogli composti
    pub margins: Margins,
}

pub async fn fetch_capabilities(client: &reqwest::Client, target: &Endpoint) -> Result<Capabilities, StatusError> {
    let body = ipp::get_printer_attributes_request(next_request_id(), &target.ipp_uri(), REQUESTED);
    let attrs = send_ipp(client, target, body, None).await?;
    Ok(capabilities_from(&attrs))
}

pub fn capabilities_from(attrs: &Attributes) -> Capabilities {
    let media: Vec<MediaSize> = strings(attrs, "media-supported")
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
        .map(|v| v.iter().filter_map(|q| Quality::from_ipp(q.as_int()?)).collect())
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
        zero_margins: zero_margins_supported(attrs),
        margins: printing_margins(attrs),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    fn text(s: &str) -> Value {
        Value::Text(s.into())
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
            ["auto", "auto-monochrome", "monochrome", "color", "process-monochrome"]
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
        assert_eq!(c.qualities, vec![Quality::Draft, Quality::Normal, Quality::High]);
        assert_eq!(c.default_quality, Some(Quality::Normal));
        assert!(c.color && c.monochrome);
        // Qui mancano i margini possibili: questi attributi non li comprendono
        assert!(!c.zero_margins);
    }

    #[test]
    fn borderless_when_every_margin_can_be_zero() {
        let mut a: Attributes = BTreeMap::new();
        for m in MARGINS_SUPPORTED {
            a.insert(m.into(), vec![Value::Integer(0), Value::Integer(296)]);
        }
        assert!(capabilities_from(&a).zero_margins);
        // Un margine senza lo zero: niente senza bordi
        a.insert("media-left-margin-supported".into(), vec![Value::Integer(296)]);
        assert!(!capabilities_from(&a).zero_margins);
    }

    fn margins(top_hmm: i32, bottom_hmm: i32, left_hmm: i32, right_hmm: i32) -> Margins {
        Margins {
            top_hmm,
            bottom_hmm,
            left_hmm,
            right_hmm,
        }
    }

    #[test]
    fn margins_from_capabilities() {
        // Niente di dichiarato: 3 mm per lato
        let mut a: Attributes = BTreeMap::new();
        assert_eq!(capabilities_from(&a).margins, margins(300, 300, 300, 300));

        // Fra i possibili il più piccolo che non è zero, lato per lato; quello
        // che manca e quello assurdo restano a 3 mm
        a.insert(
            MARGINS_SUPPORTED[0].into(),
            vec![Value::Integer(0), Value::Integer(1270), Value::Integer(296)],
        );
        a.insert(MARGINS_SUPPORTED[1].into(), vec![Value::Integer(1250)]);
        a.insert(MARGINS_SUPPORTED[2].into(), vec![Value::Integer(0), Value::Integer(-5)]);
        a.insert(MARGINS_SUPPORTED[3].into(), vec![Value::Integer(20000)]);
        assert_eq!(capabilities_from(&a).margins, margins(296, 1250, 300, 300));

        // I margini della carta predefinita vincono, tranne lo zero del senza bordi
        let mut col = BTreeMap::new();
        col.insert("media-top-margin".to_string(), vec![Value::Integer(420)]);
        col.insert("media-bottom-margin".to_string(), vec![Value::Integer(0)]);
        col.insert("media-right-margin".to_string(), vec![Value::Integer(340)]);
        a.insert("media-col-default".into(), vec![Value::Collection(col)]);
        assert_eq!(capabilities_from(&a).margins, margins(420, 1250, 300, 340));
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
