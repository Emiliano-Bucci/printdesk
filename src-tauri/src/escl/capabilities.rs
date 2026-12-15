//! Capacità dello scanner (`ScannerCapabilities`).

use serde::Serialize;

use super::EsclError;
use super::settings::{A4_HEIGHT, A4_WIDTH, ScanSource};
use crate::xml::{self, Node};

/// Quello che una sorgente (vetro o alimentatore) sa fare. All'interfaccia
/// vanno solo modi colore e risoluzioni; il resto serve a [`super::resolve`].
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InputCaps {
    /// Misure in trecentesimi di pollice
    #[serde(skip_serializing)]
    pub(super) min_width: u32,
    #[serde(skip_serializing)]
    pub(super) max_width: u32,
    #[serde(skip_serializing)]
    pub(super) min_height: u32,
    #[serde(skip_serializing)]
    pub(super) max_height: u32,
    /// "RGB24", "Grayscale8", "BlackAndWhite1"
    pub(super) color_modes: Vec<String>,
    /// "image/jpeg", "application/pdf", …
    #[serde(skip_serializing)]
    pub(super) document_formats: Vec<String>,
    /// Risoluzioni in dpi, in ordine crescente
    pub(super) resolutions: Vec<u32>,
    /// "Document", "Photo", "Preview", "TextAndGraphic"
    #[serde(skip_serializing)]
    pub(super) intents: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScannerCapabilities {
    pub(super) platen: Option<InputCaps>,
    /// Alimentatore, solo fronte
    pub(super) adf: Option<InputCaps>,
}

impl ScannerCapabilities {
    pub(super) fn input(&self, source: ScanSource) -> Option<&InputCaps> {
        match source {
            ScanSource::Platen => self.platen.as_ref(),
            ScanSource::Feeder => self.adf.as_ref(),
        }
    }
}

pub(super) fn parse_capabilities(xml: &str) -> Result<ScannerCapabilities, EsclError> {
    let doc = xml::parse(xml)?;
    let root = doc.root();
    if root.name() != "ScannerCapabilities" {
        return Err(EsclError::Xml(format!(
            "atteso ScannerCapabilities, arrivato {}",
            root.name()
        )));
    }
    Ok(ScannerCapabilities {
        platen: root
            .child("Platen")
            .and_then(|p| p.child("PlatenInputCaps"))
            .map(parse_input_caps),
        adf: root
            .child("Adf")
            .and_then(|a| a.child("AdfSimplexInputCaps"))
            .map(parse_input_caps),
    })
}

/// Risoluzioni comuni da offrire quando lo scanner dichiara un intervallo
const COMMON_RESOLUTIONS: &[u32] = &[75, 100, 150, 200, 240, 300, 400, 600, 1200];

fn parse_input_caps(node: Node) -> InputCaps {
    let mut resolutions: Vec<u32> = Vec::new();
    for d in node.descendants().filter(|n| n.name() == "DiscreteResolution") {
        let x = d.child_u32("XResolution");
        let y = d.child_u32("YResolution");
        // Solo risoluzioni quadrate: le altre deformerebbero la pagina
        if let Some(x) = x.filter(|x| y.is_none_or(|y| y == *x)) {
            resolutions.push(x);
        }
    }
    for r in node.descendants().filter(|n| n.name() == "XResolutionRange") {
        if let (Some(min), Some(max)) = (r.child_u32("Min"), r.child_u32("Max")) {
            resolutions.extend(COMMON_RESOLUTIONS.iter().filter(|v| (min..=max).contains(*v)));
        }
    }
    resolutions.sort_unstable();
    resolutions.dedup();

    InputCaps {
        min_width: node.child_u32("MinWidth").unwrap_or(1),
        max_width: node.child_u32("MaxWidth").unwrap_or(A4_WIDTH),
        min_height: node.child_u32("MinHeight").unwrap_or(1),
        max_height: node.child_u32("MaxHeight").unwrap_or(A4_HEIGHT),
        color_modes: node.texts(&["ColorMode"]),
        document_formats: node.texts(&["DocumentFormat", "DocumentFormatExt"]),
        resolutions,
        intents: node
            .child("SupportedIntents")
            .map(|n| n.texts(&["Intent"]))
            .unwrap_or_default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::escl::testing::{CAPS, STATUS_IDLE};

    #[test]
    fn officejet_capabilities() {
        let caps = parse_capabilities(CAPS).unwrap();
        let platen = caps.platen.as_ref().unwrap();
        assert_eq!((platen.max_width, platen.max_height), (2550, 3508));
        assert_eq!(platen.resolutions, vec![75, 100, 200, 300, 600, 1200]);
        assert_eq!(platen.color_modes, vec!["Grayscale8", "RGB24"]);
        assert_eq!(
            platen.document_formats,
            vec!["application/octet-stream", "image/jpeg", "application/pdf"]
        );
        assert_eq!(platen.intents, vec!["Document", "Photo", "Preview", "TextAndGraphic"]);
        let adf = caps.adf.as_ref().unwrap();
        assert_eq!(adf.resolutions, vec![75, 100, 200, 300, 600]);
        assert_eq!(adf.max_height, 4200);
    }

    /// Il contratto con l'interfaccia: solo sorgenti, modi colore e risoluzioni.
    #[test]
    fn json_for_the_interface() {
        let caps = parse_capabilities(CAPS).unwrap();
        let json = serde_json::to_value(&caps).unwrap();
        assert_eq!(
            json["platen"],
            serde_json::json!({ "colorModes": ["Grayscale8", "RGB24"], "resolutions": [75, 100, 200, 300, 600, 1200] })
        );
        assert_eq!(json.as_object().unwrap().len(), 2);
        assert_eq!(json["adf"].as_object().unwrap().len(), 2);
    }

    #[test]
    fn resolution_ranges_and_missing_adf() {
        let xml = r#"<scan:ScannerCapabilities xmlns:scan="s" xmlns:pwg="p">
            <scan:Platen><scan:PlatenInputCaps>
              <scan:SettingProfiles><scan:SettingProfile>
                <scan:SupportedResolutions>
                  <scan:XResolutionRange><scan:Min>100</scan:Min><scan:Max>600</scan:Max><scan:Normal>300</scan:Normal><scan:Step>1</scan:Step></scan:XResolutionRange>
                  <scan:YResolutionRange><scan:Min>100</scan:Min><scan:Max>600</scan:Max></scan:YResolutionRange>
                </scan:SupportedResolutions>
              </scan:SettingProfile></scan:SettingProfiles>
            </scan:PlatenInputCaps></scan:Platen>
          </scan:ScannerCapabilities>"#;
        let caps = parse_capabilities(xml).unwrap();
        assert!(caps.adf.is_none());
        let platen = caps.platen.unwrap();
        assert_eq!(platen.resolutions, vec![100, 150, 200, 240, 300, 400, 600]);
        assert_eq!((platen.max_width, platen.max_height), (A4_WIDTH, A4_HEIGHT));
    }

    #[test]
    fn wrong_or_malformed_documents_are_errors() {
        assert!(matches!(parse_capabilities(STATUS_IDLE), Err(EsclError::Xml(_))));
        for bad in [
            "",
            "<",
            "<scan:ScannerCapabilities",
            "\u{0}\u{1}",
            "<a><b></a>",
            &"<a>".repeat(10_000),
        ] {
            assert!(matches!(parse_capabilities(bad), Err(EsclError::Xml(_))), "{bad:.20}");
        }
        let big = format!("<a>{}</a>", " ".repeat(xml::MAX_BYTES));
        assert!(matches!(parse_capabilities(&big), Err(EsclError::TooLarge)));
    }
}
