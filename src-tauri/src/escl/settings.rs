//! Impostazioni della scansione: quello che chiede l'interfaccia, controllato
//! contro le capacità, e il corpo di `POST ScanJobs`.

use serde::{Deserialize, Serialize};

use super::EsclError;
use super::capabilities::ScannerCapabilities;

/// A4 in trecentesimi di pollice (l'unità di eSCL): 210 × 297 mm.
pub(super) const A4_WIDTH: u32 = 2480;
pub(super) const A4_HEIGHT: u32 = 3508;

pub(super) const JPEG: &str = "image/jpeg";

/// Una pagina JPEG non supera mai questo limite (un A4 a 600 dpi a colori
/// non compresso sarebbe 100 MB; in JPEG sta sotto i 10).
const MAX_PAGE_BYTES: u64 = 64 << 20;
/// Lato massimo di una pagina: 17 pollici (A3 e tabloid ci stanno), in
/// trecentesimi di pollice. Uno scanner che dichiara minimi più grandi
/// mente, e non deve far esplodere i conti.
const MAX_SIDE: u32 = 17 * 300;
/// Lato massimo in pixel: 17 pollici a 1200 dpi.
const MAX_SIDE_PIXELS: u32 = 17 * 1200;
/// Margine sulla pagina non compressa: un JPEG di qualità alta su
/// un'immagine molto rumorosa può superarla di poco.
const PAGE_MARGIN: u64 = 64 << 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ScanSource {
    Platen,
    Feeder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ScanColor {
    Color,
    Gray,
}

/// Quello che chiede l'interfaccia.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScanSettings {
    pub(crate) source: ScanSource,
    /// dpi; se lo scanner non la offre si usa la più vicina
    pub(crate) resolution: u32,
    pub(crate) color: ScanColor,
}

/// Impostazioni controllate contro le capacità, pronte da mandare.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ResolvedScan {
    pub(crate) source: ScanSource,
    pub(crate) resolution: u32,
    pub(crate) color: ScanColor,
    color_mode: &'static str,
    /// Lo scanner dichiara l'intento "Document"
    document_intent: bool,
    /// Area in trecentesimi di pollice
    width: u32,
    height: u32,
}

impl ResolvedScan {
    /// Larghezza e altezza attese della pagina, in pixel, alla risoluzione
    /// scelta; ogni lato entro `MAX_SIDE_PIXELS`.
    pub(crate) fn page_pixels(&self) -> (u32, u32) {
        let pixels = |size: u32| {
            let px = u64::from(size).saturating_mul(u64::from(self.resolution)) / 300;
            u32::try_from(px).unwrap_or(u32::MAX).min(MAX_SIDE_PIXELS)
        };
        (pixels(self.width), pixels(self.height))
    }

    /// Il massimo per una pagina: l'immagine non compressa (larghezza ×
    /// altezza × componenti) più un margine, entro `MAX_PAGE_BYTES`.
    pub(super) fn page_limit(&self) -> usize {
        let (width, height) = self.page_pixels();
        let components = match self.color {
            ScanColor::Color => 3,
            ScanColor::Gray => 1,
        };
        // Con i lati limitati il prodotto sta largo in un u64
        let raw = u64::from(width) * u64::from(height) * components;
        let limit = (raw + raw / 8 + PAGE_MARGIN).min(MAX_PAGE_BYTES);
        usize::try_from(limit).unwrap_or(usize::MAX)
    }
}

/// Controlla le impostazioni: la sorgente deve esistere, colore e JPEG
/// devono essere offerti; la risoluzione diventa la più vicina disponibile;
/// l'area è un A4, ristretta ai limiti della sorgente.
pub(crate) fn resolve(settings: &ScanSettings, caps: &ScannerCapabilities) -> Result<ResolvedScan, EsclError> {
    let input = caps.input(settings.source).ok_or_else(|| {
        EsclError::Unsupported(match settings.source {
            ScanSource::Platen => "Questo scanner non ha il vetro.".into(),
            ScanSource::Feeder => "Questo scanner non ha l'alimentatore.".into(),
        })
    })?;
    if !input.document_formats.iter().any(|f| f.eq_ignore_ascii_case(JPEG)) {
        return Err(EsclError::Unsupported(
            "Lo scanner non sa produrre immagini JPEG.".into(),
        ));
    }
    let color_mode = match settings.color {
        ScanColor::Color => "RGB24",
        ScanColor::Gray => "Grayscale8",
    };
    if !input.color_modes.is_empty() && !input.color_modes.iter().any(|m| m == color_mode) {
        return Err(EsclError::Unsupported(match settings.color {
            ScanColor::Color => "Lo scanner non scansiona a colori.".into(),
            ScanColor::Gray => "Lo scanner non scansiona in scala di grigi.".into(),
        }));
    }
    let resolution = nearest(&input.resolutions, settings.resolution)
        .ok_or_else(|| EsclError::Unsupported("Lo scanner non dichiara nessuna risoluzione.".into()))?;
    Ok(ResolvedScan {
        source: settings.source,
        resolution,
        color: settings.color,
        color_mode,
        document_intent: input.intents.iter().any(|i| i == "Document"),
        width: side(A4_WIDTH, input.min_width, input.max_width),
        height: side(A4_HEIGHT, input.min_height, input.max_height),
    })
}

/// Il lato dell'A4 entro i limiti della sorgente, e comunque entro `MAX_SIDE`.
fn side(a4: u32, min: u32, max: u32) -> u32 {
    let min = min.min(MAX_SIDE);
    a4.clamp(min, max.clamp(min, MAX_SIDE))
}

/// La risoluzione disponibile più vicina; a parità, la più alta.
fn nearest(available: &[u32], wanted: u32) -> Option<u32> {
    available
        .iter()
        .copied()
        .min_by_key(|r| (r.abs_diff(wanted), u32::MAX - r))
}

/// Il corpo di `POST ScanJobs`.
pub(super) fn scan_settings_xml(scan: &ResolvedScan) -> String {
    let source = match scan.source {
        ScanSource::Platen => "Platen",
        ScanSource::Feeder => "Feeder",
    };
    let intent = if scan.document_intent {
        "<scan:Intent>Document</scan:Intent>"
    } else {
        ""
    };
    format!(
        concat!(
            r#"<?xml version="1.0" encoding="UTF-8"?>"#,
            r#"<scan:ScanSettings xmlns:scan="http://schemas.hp.com/imaging/escl/2011/05/03" xmlns:pwg="http://www.pwg.org/schemas/2010/12/sm">"#,
            "<pwg:Version>2.5</pwg:Version>",
            "{intent}",
            "<pwg:ScanRegions><pwg:ScanRegion>",
            "<pwg:Height>{h}</pwg:Height><pwg:Width>{w}</pwg:Width>",
            "<pwg:XOffset>0</pwg:XOffset><pwg:YOffset>0</pwg:YOffset>",
            "<pwg:ContentRegionUnits>escl:ThreeHundredthsOfInches</pwg:ContentRegionUnits>",
            "</pwg:ScanRegion></pwg:ScanRegions>",
            "<pwg:InputSource>{source}</pwg:InputSource>",
            "<pwg:DocumentFormat>{jpeg}</pwg:DocumentFormat>",
            "<scan:DocumentFormatExt>{jpeg}</scan:DocumentFormatExt>",
            "<scan:ColorMode>{color}</scan:ColorMode>",
            "<scan:XResolution>{res}</scan:XResolution><scan:YResolution>{res}</scan:YResolution>",
            "</scan:ScanSettings>"
        ),
        intent = intent,
        h = scan.height,
        w = scan.width,
        source = source,
        jpeg = JPEG,
        color = scan.color_mode,
        res = scan.resolution,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::escl::capabilities::parse_capabilities;
    use crate::escl::testing::CAPS;

    fn settings(source: ScanSource, resolution: u32, color: ScanColor) -> ScanSettings {
        ScanSettings {
            source,
            resolution,
            color,
        }
    }

    #[test]
    fn settings_for_the_officejet() {
        let caps = parse_capabilities(CAPS).unwrap();
        // 150 dpi non c'è: si usa 200 (a parità di distanza da 100, la più alta)
        let r = resolve(&settings(ScanSource::Platen, 150, ScanColor::Gray), &caps).unwrap();
        assert_eq!(r.resolution, 200);
        assert_eq!((r.width, r.height), (2480, 3508));
        let xml = scan_settings_xml(&r);
        // Deve essere XML valido, con i valori giusti
        let doc = crate::xml::parse(&xml).unwrap();
        let root = doc.root();
        assert_eq!(root.name(), "ScanSettings");
        assert_eq!(root.child_text("InputSource"), Some("Platen"));
        assert_eq!(root.child_text("ColorMode"), Some("Grayscale8"));
        assert_eq!(root.child_text("XResolution"), Some("200"));
        assert_eq!(root.child_text("DocumentFormat"), Some("image/jpeg"));
        assert_eq!(root.child_text("Intent"), Some("Document"));
        let region = root.child("ScanRegions").and_then(|r| r.child("ScanRegion")).unwrap();
        assert_eq!(region.child_text("Width"), Some("2480"));
        assert_eq!(region.child_text("Height"), Some("3508"));

        let r = resolve(&settings(ScanSource::Feeder, 1200, ScanColor::Color), &caps).unwrap();
        assert_eq!(r.resolution, 600, "l'alimentatore arriva a 600 dpi");
        assert!(scan_settings_xml(&r).contains("<pwg:InputSource>Feeder</pwg:InputSource>"));
    }

    #[test]
    fn limits_of_a_minimal_scanner() {
        let xml = r#"<scan:ScannerCapabilities xmlns:scan="s" xmlns:pwg="p">
            <scan:Platen><scan:PlatenInputCaps>
              <scan:MaxWidth>2550</scan:MaxWidth><scan:MaxHeight>3300</scan:MaxHeight>
              <scan:SettingProfiles><scan:SettingProfile>
                <scan:ColorModes><scan:ColorMode>RGB24</scan:ColorMode></scan:ColorModes>
                <scan:DocumentFormats><pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat></scan:DocumentFormats>
                <scan:SupportedResolutions><scan:DiscreteResolutions><scan:DiscreteResolution>
                  <scan:XResolution>300</scan:XResolution><scan:YResolution>300</scan:YResolution>
                </scan:DiscreteResolution></scan:DiscreteResolutions></scan:SupportedResolutions>
              </scan:SettingProfile></scan:SettingProfiles>
            </scan:PlatenInputCaps></scan:Platen>
          </scan:ScannerCapabilities>"#;
        let caps = parse_capabilities(xml).unwrap();
        // Letter: l'A4 viene accorciato all'altezza massima; nessun intento dichiarato
        let r = resolve(&settings(ScanSource::Platen, 300, ScanColor::Color), &caps).unwrap();
        assert_eq!((r.width, r.height), (2480, 3300));
        assert!(!scan_settings_xml(&r).contains("Intent"));
        for bad in [
            settings(ScanSource::Feeder, 300, ScanColor::Color),
            settings(ScanSource::Platen, 300, ScanColor::Gray),
        ] {
            assert_eq!(resolve(&bad, &caps).unwrap_err().kind(), "unsupported");
        }
    }

    #[test]
    fn page_limit_follows_resolution_and_color() {
        let caps = parse_capabilities(CAPS).unwrap();
        let limit = |resolution, color| {
            resolve(&settings(ScanSource::Platen, resolution, color), &caps)
                .unwrap()
                .page_limit()
        };
        // A4 a 75 dpi in grigio: 620 × 877 pixel
        let raw = 620 * 877;
        assert_eq!(limit(75, ScanColor::Gray), raw + raw / 8 + (64 << 10));
        assert!(limit(75, ScanColor::Color) > 2 * limit(75, ScanColor::Gray));
        assert!(crate::escl::testing::PAGE.len() < limit(75, ScanColor::Color));
        // A 600 dpi a colori si arriva al tetto
        assert_eq!(limit(600, ScanColor::Color), 64 << 20);
        // Un A4 a 75 dpi
        let r = resolve(&settings(ScanSource::Platen, 75, ScanColor::Gray), &caps).unwrap();
        assert_eq!(r.page_pixels(), (620, 877));
    }

    /// Misure assurde dichiarate dallo scanner: nessun overflow, lati limitati.
    #[test]
    fn hostile_sizes_do_not_overflow() {
        let huge = ResolvedScan {
            source: ScanSource::Platen,
            resolution: u32::MAX,
            color: ScanColor::Color,
            color_mode: "RGB24",
            document_intent: false,
            width: u32::MAX,
            height: u32::MAX,
        };
        assert_eq!(huge.page_pixels(), (MAX_SIDE_PIXELS, MAX_SIDE_PIXELS));
        assert_eq!(huge.page_limit(), 64 << 20);

        let xml = format!(
            r#"<scan:ScannerCapabilities xmlns:scan="s" xmlns:pwg="p"><scan:Platen><scan:PlatenInputCaps>
              <scan:MinWidth>{max}</scan:MinWidth><scan:MinHeight>{max}</scan:MinHeight>
              <scan:SettingProfiles><scan:SettingProfile>
                <scan:DocumentFormats><pwg:DocumentFormat>image/jpeg</pwg:DocumentFormat></scan:DocumentFormats>
                <scan:SupportedResolutions><scan:DiscreteResolutions><scan:DiscreteResolution>
                  <scan:XResolution>{max}</scan:XResolution>
                </scan:DiscreteResolution></scan:DiscreteResolutions></scan:SupportedResolutions>
              </scan:SettingProfile></scan:SettingProfiles>
            </scan:PlatenInputCaps></scan:Platen></scan:ScannerCapabilities>"#,
            max = u32::MAX
        );
        let caps = parse_capabilities(&xml).unwrap();
        let r = resolve(&settings(ScanSource::Platen, 300, ScanColor::Color), &caps).unwrap();
        assert_eq!((r.width, r.height), (MAX_SIDE, MAX_SIDE));
        assert_eq!(r.page_limit(), 64 << 20);
    }
}
