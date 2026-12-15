//! Stato della stampante via IPP Get-Printer-Attributes, e il client HTTP
//! condiviso con la scansione.

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::Serialize;

use crate::endpoint::{Defaults, Endpoint};
use crate::ipp::{self, Attributes, IppError, Value};

pub(crate) const IPP: Defaults = Defaults {
    port: 631,
    path: "ipp/print",
};

/// La risposta a Get-Printer-Attributes sta in pochi KB
const MAX_IPP_BYTES: usize = 1 << 20;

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

/// Interpreta un indirizzo scritto a mano: "192.168.1.20",
/// "stampante.local", "192.168.1.20:631" oppure "ipp://host/ipp/print".
pub(crate) fn parse_address(input: &str) -> Option<Endpoint> {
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
    Some(Endpoint {
        host: host.to_string(),
        port,
        path: path.filter(|p| !p.is_empty()).map(String::from),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Reason {
    /// Parola chiave senza suffisso, per esempio "media-empty"
    pub(crate) keyword: String,
    /// "report", "warning", "error" oppure "" se la stampante non lo dice
    pub(crate) severity: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Marker {
    pub(crate) name: String,
    /// "black", "color" (tricromia) oppure "other"
    pub(crate) kind: String,
    /// Colori in formato #RRGGBB
    pub(crate) colors: Vec<String>,
    /// Percentuale 0–100; `None` se la stampante non lo sa
    pub(crate) level: Option<i32>,
    pub(crate) low_level: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PrinterStatus {
    /// "idle", "processing", "stopped" oppure "unknown"
    pub(crate) state: String,
    pub(crate) reasons: Vec<Reason>,
    pub(crate) message: Option<String>,
    pub(crate) markers: Vec<Marker>,
    pub(crate) media_ready: Vec<String>,
    /// Formato carta predefinito, già leggibile ("A4")
    pub(crate) default_media: Option<String>,
    pub(crate) name: Option<String>,
    pub(crate) model: Option<String>,
    pub(crate) more_info_url: Option<String>,
    pub(crate) uuid: Option<String>,
    pub(crate) uri: String,
    /// Millisecondi dal 1970, momento della lettura
    pub(crate) checked_at: u64,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum StatusError {
    #[error("la stampante non risponde ({0})")]
    Unreachable(String),
    #[error("risposta HTTP {0} dalla stampante")]
    Http(u16),
    #[error(transparent)]
    Body(#[from] BodyError),
    #[error(transparent)]
    Ipp(#[from] IppError),
}

impl StatusError {
    /// Categoria semplice per l'interfaccia.
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            StatusError::Unreachable(_) | StatusError::Body(BodyError::Interrupted(_)) => "unreachable",
            StatusError::Http(_) | StatusError::Body(BodyError::TooLarge) | StatusError::Ipp(_) => "protocol",
        }
    }
}

/// Client HTTP adatto al piccolo server web della stampante.
pub(crate) fn http_client() -> Result<reqwest::Client, reqwest::Error> {
    reqwest::Client::builder()
        // Il server IPP della OfficeJet ignora le intestazioni in minuscolo
        // ("content-type"), che sono il default di reqwest: resta in attesa
        // e la richiesta scade. Con "Content-Type" risponde subito.
        .http1_title_case_headers()
        // Ha pochi posti per le connessioni: niente connessioni tenute aperte.
        .pool_max_idle_per_host(0)
        // Un reindirizzamento porterebbe le richieste fuori dalla stampante:
        // un 3xx resta una risposta, e chi chiama la tratta come errore.
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("PrintDesk/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(6))
        .build()
}

/// Lettura di un corpo con un limite di dimensione.
#[derive(Debug, thiserror::Error)]
pub(crate) enum BodyError {
    #[error("risposta troppo grande")]
    TooLarge,
    #[error("risposta interrotta ({0})")]
    Interrupted(String),
}

/// Legge il corpo a pezzi, fermandosi oltre `max` byte. Vale anche senza
/// `Content-Length` (risposta a pezzi).
pub(crate) async fn read_body(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, BodyError> {
    let declared = response.content_length().unwrap_or(0);
    if declared > max as u64 {
        return Err(BodyError::TooLarge);
    }
    let mut body = Vec::with_capacity(declared as usize);
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| BodyError::Interrupted(short_error(&e)))?
    {
        if body.len() + chunk.len() > max {
            return Err(BodyError::TooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

static REQUEST_ID: AtomicU32 = AtomicU32::new(1);

pub(crate) async fn fetch_status(
    client: &reqwest::Client,
    target: &Endpoint,
) -> Result<PrinterStatus, StatusError> {
    let uri = target.base_url("ipp", &IPP);
    let id = REQUEST_ID.fetch_add(1, Ordering::Relaxed);
    let body = ipp::get_printer_attributes_request(id, &uri, REQUESTED);

    let response = client
        .post(target.base_url("http", &IPP))
        .header("Content-Type", "application/ipp")
        .body(body)
        .send()
        .await
        .map_err(|e| StatusError::Unreachable(short_error(&e)))?;
    if !response.status().is_success() {
        return Err(StatusError::Http(response.status().as_u16()));
    }
    let bytes = read_body(response, MAX_IPP_BYTES).await?;
    let parsed = ipp::parse_response(&bytes)?;
    Ok(status_from_attributes(&parsed.attributes, uri))
}

pub(crate) fn short_error(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "tempo scaduto".into()
    } else if e.is_connect() {
        "connessione rifiutata o rete irraggiungibile".into()
    } else {
        e.to_string()
    }
}

pub(crate) fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn status_from_attributes(attrs: &Attributes, uri: String) -> PrinterStatus {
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
    use crate::fake_http::{chunked, reply, serve};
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
        assert_eq!(t.base_url("http", &IPP), "http://192.168.1.20:631/ipp/print");

        let t = parse_address("ipp://HPC8D9D2670E03.local:631/ipp/print").unwrap();
        assert_eq!(t.host, "HPC8D9D2670E03.local");
        assert_eq!(t.port, Some(631));
        assert_eq!(t.path.as_deref(), Some("ipp/print"));

        let t = parse_address("[fe80::1]:631").unwrap();
        assert_eq!(t.base_url("ipp", &IPP), "ipp://[fe80::1]:631/ipp/print");

        assert!(parse_address("").is_none());
        assert!(parse_address("192.168.1.20:abc").is_none());
    }

    fn local(port: u16) -> Endpoint {
        Endpoint {
            host: "127.0.0.1".into(),
            port: Some(port),
            path: None,
        }
    }

    /// La OfficeJet risponde solo a intestazioni scritte come "Content-Type".
    #[tokio::test]
    async fn request_headers_are_title_case() {
        let (port, log) = serve(|_| reply("500 X", "", b"")).await;
        let _ = fetch_status(&http_client().unwrap(), &local(port)).await;
        let raw = log.requests().concat();
        assert!(raw.starts_with("POST /ipp/print HTTP/1.1\r\n"), "{raw}");
        assert!(raw.contains("\r\nContent-Type: application/ipp\r\n"), "{raw}");
        assert!(raw.contains("\r\nContent-Length: "), "{raw}");
        assert!(raw.contains("\r\nHost: 127.0.0.1:"), "{raw}");
    }

    /// Un reindirizzamento non si segue: resta un errore, e nessuna
    /// richiesta parte verso l'indirizzo indicato.
    #[tokio::test]
    async fn redirects_are_errors() {
        let (other, other_log) = serve(|_| reply("200 OK", "", b"")).await;
        let location = format!("Location: http://127.0.0.1:{other}/ipp/print\r\n");
        let (port, log) = serve(move |_| reply("307 Temporary Redirect", &location, b"")).await;
        let err = fetch_status(&http_client().unwrap(), &local(port)).await.unwrap_err();
        assert!(matches!(err, StatusError::Http(307)), "{err:?}");
        assert_eq!(log.requests().len(), 1);
        assert!(other_log.requests().is_empty());
    }

    #[tokio::test]
    async fn ipp_body_is_limited() {
        let big = vec![0u8; MAX_IPP_BYTES + 1];
        let (port, _) = serve(move |_| reply("200 OK", "Content-Type: application/ipp\r\n", &big)).await;
        let err = fetch_status(&http_client().unwrap(), &local(port)).await.unwrap_err();
        assert!(matches!(err, StatusError::Body(BodyError::TooLarge)), "{err:?}");
        assert_eq!(err.kind(), "protocol");
    }

    /// Senza `Content-Length` (risposta a pezzi) il limite vale lo stesso.
    #[tokio::test]
    async fn chunked_body_without_length() {
        let (port, _) = serve(|_| chunked("200 OK", "", &[b"uno-", b"due-", b"tre"])).await;
        let url = format!("http://127.0.0.1:{port}/");
        let client = http_client().unwrap();

        let response = client.get(&url).send().await.unwrap();
        assert_eq!(response.content_length(), None);
        assert_eq!(read_body(response, 11).await.unwrap(), b"uno-due-tre");

        let response = client.get(&url).send().await.unwrap();
        assert!(matches!(read_body(response, 10).await, Err(BodyError::TooLarge)));
    }

    #[test]
    fn media_labels() {
        assert_eq!(media_label("iso_a4_210x297mm"), "A4");
        assert_eq!(media_label("na_letter_8.5x11in"), "Letter");
        assert_eq!(media_label("na_legal_8.5x14in"), "Legal");
    }
}
