//! Stato della stampante via IPP Get-Printer-Attributes.

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::ipp::{self, Attributes, IppError, Value};

pub const DEFAULT_PORT: u16 = 631;
pub const DEFAULT_PATH: &str = "ipp/print";

const REQUESTED: &[&str] = &[
    "printer-state",
    "printer-state-reasons",
    "printer-state-message",
    "printer-name",
    "printer-info",
    "printer-make-and-model",
    "printer-more-info",
    "printer-uuid",
    "marker-names",
    "marker-levels",
    "marker-colors",
    "marker-types",
    "marker-low-levels",
    "marker-high-levels",
    "media-ready",
    "media-default",
];

/// Dove si trova la stampante.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterTarget {
    pub host: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub path: Option<String>,
}

impl PrinterTarget {
    fn authority(&self) -> String {
        let host = if self.host.contains(':') && !self.host.starts_with('[') {
            format!("[{}]", self.host) // IPv6
        } else {
            self.host.clone()
        };
        format!("{host}:{}", self.port.unwrap_or(DEFAULT_PORT))
    }

    fn path(&self) -> &str {
        self.path.as_deref().unwrap_or(DEFAULT_PATH).trim_start_matches('/')
    }

    pub fn http_url(&self) -> String {
        format!("http://{}/{}", self.authority(), self.path())
    }

    pub fn ipp_uri(&self) -> String {
        format!("ipp://{}/{}", self.authority(), self.path())
    }
}

/// Interpreta un indirizzo scritto a mano: "192.168.1.20",
/// "stampante.local", "192.168.1.20:631" oppure "ipp://host/ipp/print".
pub fn parse_address(input: &str) -> Option<PrinterTarget> {
    let mut rest = input.trim();
    for scheme in ["ipp://", "ipps://", "http://", "https://"] {
        if rest.len() >= scheme.len() && rest[..scheme.len()].eq_ignore_ascii_case(scheme) {
            rest = &rest[scheme.len()..];
            break;
        }
    }
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], Some(rest[i + 1..].trim_end_matches('/'))),
        None => (rest, None),
    };
    let (host, port) = if let Some(stripped) = authority.strip_prefix('[') {
        // [IPv6]:porta
        let end = stripped.find(']')?;
        let port = stripped[end + 1..].strip_prefix(':').and_then(|p| p.parse().ok());
        (&stripped[..end], port)
    } else if authority.matches(':').count() == 1 {
        let (h, p) = authority.split_once(':')?;
        (h, Some(p.parse().ok()?))
    } else {
        (authority, None)
    };
    let host = host.trim();
    if host.is_empty() || host.contains(char::is_whitespace) {
        return None;
    }
    Some(PrinterTarget {
        host: host.to_string(),
        port,
        path: path.filter(|p| !p.is_empty()).map(String::from),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reason {
    /// Parola chiave senza suffisso, per esempio "media-empty"
    pub keyword: String,
    /// "report", "warning", "error" oppure "" se la stampante non lo dice
    pub severity: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Marker {
    pub name: String,
    /// "black", "color" (tricromia) oppure "other"
    pub kind: String,
    /// Colori in formato #RRGGBB
    pub colors: Vec<String>,
    /// Percentuale 0–100; `None` se la stampante non lo sa
    pub level: Option<i32>,
    pub low_level: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterStatus {
    /// "idle", "processing", "stopped" oppure "unknown"
    pub state: String,
    pub reasons: Vec<Reason>,
    pub message: Option<String>,
    pub markers: Vec<Marker>,
    pub media_ready: Vec<String>,
    /// Formato carta predefinito, già leggibile ("A4")
    pub default_media: Option<String>,
    pub name: Option<String>,
    pub model: Option<String>,
    pub more_info_url: Option<String>,
    pub uuid: Option<String>,
    pub uri: String,
    /// Millisecondi dal 1970, momento della lettura
    pub checked_at: u64,
}

#[derive(Debug, thiserror::Error)]
pub enum StatusError {
    #[error("la stampante non risponde ({0})")]
    Unreachable(String),
    #[error("risposta HTTP {0} dalla stampante")]
    Http(u16),
    #[error(transparent)]
    Ipp(#[from] IppError),
}

impl StatusError {
    /// Categoria semplice per l'interfaccia.
    pub fn kind(&self) -> &'static str {
        match self {
            StatusError::Unreachable(_) => "unreachable",
            StatusError::Http(_) | StatusError::Ipp(_) => "protocol",
        }
    }
}

/// Client HTTP adatto al piccolo server web della stampante.
pub fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        // Il server IPP della OfficeJet ignora le intestazioni in minuscolo
        // ("content-type"), che sono il default di reqwest: resta in attesa
        // e la richiesta scade. Con "Content-Type" risponde subito.
        .http1_title_case_headers()
        // Ha pochi posti per le connessioni: niente connessioni tenute aperte.
        .pool_max_idle_per_host(0)
        .user_agent(concat!("PrintDesk/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(6))
        .build()
        .expect("client HTTP")
}

static REQUEST_ID: AtomicU32 = AtomicU32::new(1);

pub async fn fetch_status(
    client: &reqwest::Client,
    target: &PrinterTarget,
) -> Result<PrinterStatus, StatusError> {
    let uri = target.ipp_uri();
    let id = REQUEST_ID.fetch_add(1, Ordering::Relaxed);
    let body = ipp::get_printer_attributes_request(id, &uri, REQUESTED);

    let response = client
        .post(target.http_url())
        .header("Content-Type", "application/ipp")
        .body(body)
        .send()
        .await
        .map_err(|e| StatusError::Unreachable(short_error(&e)))?;
    if !response.status().is_success() {
        return Err(StatusError::Http(response.status().as_u16()));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| StatusError::Unreachable(short_error(&e)))?;
    let parsed = ipp::parse_response(&bytes)?;
    Ok(status_from_attributes(&parsed.attributes, uri))
}

fn short_error(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "tempo scaduto".into()
    } else if e.is_connect() {
        "connessione rifiutata o rete irraggiungibile".into()
    } else {
        e.to_string()
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn status_from_attributes(attrs: &Attributes, uri: String) -> PrinterStatus {
    let first_str = |name: &str| {
        attrs
            .get(name)
            .and_then(|v| v.first())
            .and_then(Value::as_lossy_string)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let strings = |name: &str| -> Vec<String> {
        attrs
            .get(name)
            .map(|v| v.iter().filter_map(Value::as_lossy_string).collect())
            .unwrap_or_default()
    };
    let ints = |name: &str| -> Vec<Option<i32>> {
        attrs
            .get(name)
            .map(|v| v.iter().map(Value::as_int).collect())
            .unwrap_or_default()
    };

    let state = match attrs.get("printer-state").and_then(|v| v.first()).and_then(Value::as_int) {
        Some(3) => "idle",
        Some(4) => "processing",
        Some(5) => "stopped",
        _ => "unknown",
    };

    let reasons = strings("printer-state-reasons")
        .into_iter()
        .filter(|r| r != "none")
        .map(|r| split_reason(&r))
        .collect();

    let names = strings("marker-names");
    let colors = strings("marker-colors");
    let types = strings("marker-types");
    let levels = ints("marker-levels");
    let lows = ints("marker-low-levels");
    let markers = names
        .iter()
        .enumerate()
        .filter(|(i, _)| types.get(*i).is_none_or(|t| t.contains("ink") || t.contains("toner")))
        .map(|(i, name)| {
            let colors = split_colors(colors.get(i).map(String::as_str).unwrap_or(""));
            Marker {
                kind: marker_kind(name, &colors).into(),
                name: name.clone(),
                colors,
                // -1 = sconosciuto, -2 = non so ma c'è, -3 = non vuoto: niente percentuale
                level: levels.get(i).copied().flatten().filter(|l| (0..=100).contains(l)),
                low_level: lows.get(i).copied().flatten().filter(|l| *l >= 0),
            }
        })
        .collect();

    PrinterStatus {
        state: state.into(),
        reasons,
        message: first_str("printer-state-message"),
        markers,
        media_ready: strings("media-ready"),
        default_media: first_str("media-default").map(|m| media_label(&m)),
        name: first_str("printer-info").or_else(|| first_str("printer-name")),
        model: first_str("printer-make-and-model"),
        more_info_url: first_str("printer-more-info"),
        uuid: first_str("printer-uuid"),
        uri,
        checked_at: now_ms(),
    }
}

fn split_reason(raw: &str) -> Reason {
    for severity in ["report", "warning", "error"] {
        if let Some(keyword) = raw.strip_suffix(&format!("-{severity}")) {
            return Reason { keyword: keyword.into(), severity: severity.into() };
        }
    }
    Reason { keyword: raw.into(), severity: String::new() }
}

/// "#00FFFF#FF00FF#FFFF00" → ["#00FFFF", "#FF00FF", "#FFFF00"]
fn split_colors(raw: &str) -> Vec<String> {
    raw.split('#')
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .map(|c| format!("#{}", c.to_ascii_uppercase()))
        .collect()
}

fn marker_kind(name: &str, colors: &[String]) -> &'static str {
    let lower = name.to_ascii_lowercase();
    if colors.len() > 1 || lower.contains("tri-color") || lower.contains("color") {
        "color"
    } else if lower.contains("black") || colors.first().is_some_and(|c| c == "#000000") {
        "black"
    } else {
        "other"
    }
}

/// "iso_a4_210x297mm" → "A4", "na_letter_8.5x11in" → "Letter"
fn media_label(keyword: &str) -> String {
    let mut parts = keyword.split('_');
    let _class = parts.next();
    match parts.next() {
        Some(name) if !name.is_empty() => {
            let lower = name.to_ascii_lowercase();
            if lower.len() <= 3 && lower.starts_with(['a', 'b', 'c']) {
                lower.to_ascii_uppercase()
            } else {
                let mut c = lower.chars();
                c.next().map(|f| f.to_ascii_uppercase().to_string() + c.as_str()).unwrap_or_default()
            }
        }
        _ => keyword.to_string(),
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
    fn officejet_3830_attributes() {
        // Valori letti dalla HP OfficeJet 3833 vera con ipptool
        let mut a: Attributes = BTreeMap::new();
        a.insert("printer-state".into(), vec![Value::Enum(3)]);
        a.insert("printer-state-reasons".into(), vec![text("media-empty-report")]);
        a.insert("marker-names".into(), vec![text("tri-color ink"), text("black ink")]);
        a.insert("marker-colors".into(), vec![text("#00FFFF#FF00FF#FFFF00"), text("#000000")]);
        a.insert("marker-types".into(), vec![text("ink-cartridge"), text("ink-cartridge")]);
        a.insert("marker-levels".into(), vec![Value::Integer(20), Value::Integer(30)]);
        a.insert("media-default".into(), vec![text("iso_a4_210x297mm")]);

        let s = status_from_attributes(&a, "ipp://x/ipp/print".into());
        assert_eq!(s.state, "idle");
        assert_eq!(s.reasons.len(), 1);
        assert_eq!(s.reasons[0].keyword, "media-empty");
        assert_eq!(s.reasons[0].severity, "report");
        assert_eq!(s.markers[0].kind, "color");
        assert_eq!(s.markers[0].colors.len(), 3);
        assert_eq!(s.markers[0].level, Some(20));
        assert_eq!(s.markers[1].kind, "black");
        assert_eq!(s.markers[1].level, Some(30));
        assert_eq!(s.default_media.as_deref(), Some("A4"));
    }

    #[test]
    fn unknown_levels_are_none() {
        let mut a: Attributes = BTreeMap::new();
        a.insert("marker-names".into(), vec![text("black ink")]);
        a.insert("marker-levels".into(), vec![Value::Integer(-3)]);
        let s = status_from_attributes(&a, String::new());
        assert_eq!(s.markers[0].level, None);
        assert_eq!(s.state, "unknown");
    }

    #[test]
    fn manual_addresses() {
        let t = parse_address(" 192.168.1.20 ").unwrap();
        assert_eq!((t.host.as_str(), t.port, t.path.as_deref()), ("192.168.1.20", None, None));
        assert_eq!(t.http_url(), "http://192.168.1.20:631/ipp/print");

        let t = parse_address("ipp://HPC8D9D2670E03.local:631/ipp/print").unwrap();
        assert_eq!(t.host, "HPC8D9D2670E03.local");
        assert_eq!(t.port, Some(631));
        assert_eq!(t.path.as_deref(), Some("ipp/print"));

        let t = parse_address("[fe80::1]:631").unwrap();
        assert_eq!(t.ipp_uri(), "ipp://[fe80::1]:631/ipp/print");

        assert!(parse_address("").is_none());
        assert!(parse_address("192.168.1.20:abc").is_none());
    }

    /// La OfficeJet risponde solo a intestazioni scritte come "Content-Type".
    #[tokio::test]
    async fn request_headers_are_title_case() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 4096];
            let n = sock.read(&mut buf).await.unwrap();
            let _ = sock.write_all(b"HTTP/1.1 500 X\r\nContent-Length: 0\r\n\r\n").await;
            String::from_utf8_lossy(&buf[..n]).into_owned()
        });
        let target = PrinterTarget { host: "127.0.0.1".into(), port: Some(port), path: None };
        let _ = fetch_status(&http_client(), &target).await;
        let raw = server.await.unwrap();
        assert!(raw.starts_with("POST /ipp/print HTTP/1.1\r\n"), "{raw}");
        assert!(raw.contains("\r\nContent-Type: application/ipp\r\n"), "{raw}");
        assert!(raw.contains("\r\nContent-Length: "), "{raw}");
        assert!(raw.contains("\r\nHost: 127.0.0.1:"), "{raw}");
    }

    #[test]
    fn media_labels() {
        assert_eq!(media_label("iso_a4_210x297mm"), "A4");
        assert_eq!(media_label("na_letter_8.5x11in"), "Letter");
        assert_eq!(media_label("na_legal_8.5x14in"), "Legal");
    }
}
