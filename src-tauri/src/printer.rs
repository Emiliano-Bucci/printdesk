//! Stato della stampante via IPP Get-Printer-Attributes.

use std::net::{Ipv4Addr, Ipv6Addr};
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

/// Dove si trova la stampante. Arriva dall'interfaccia: la deserializzazione
/// passa da `TryFrom<RawTarget>`, così un host o un percorso strano non
/// finisce mai in un URL.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", try_from = "RawTarget")]
pub struct PrinterTarget {
    pub host: String,
    pub port: Option<u16>,
    pub path: Option<String>,
}

#[derive(Deserialize)]
struct RawTarget {
    host: String,
    #[serde(default)]
    port: Option<u16>,
    #[serde(default)]
    path: Option<String>,
}

#[derive(Debug, thiserror::Error)]
#[error("indirizzo della stampante non valido")]
pub struct InvalidTarget;

/// Nome, IPv4 o IPv6 (anche con la zona, "fe80::1%en0")
fn valid_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-:%".contains(&b))
}

/// Solo la rete di casa: IPv4 privati (10/8, 172.16/12, 192.168/16) e
/// link-local (169.254/16), IPv6 link-local (fe80::/10, anche con la zona) e
/// ULA (fc00::/7), oppure un nome mDNS che finisce in ".local". Così un
/// indirizzo arrivato dall'interfaccia non fa mai uscire richieste su Internet
/// né verso servizi della macchina stessa (127.0.0.1).
fn is_lan_host(host: &str) -> bool {
    if let Ok(v4) = host.parse::<Ipv4Addr>() {
        return v4.is_private() || v4.is_link_local();
    }
    let (addr, zone) = match host.split_once('%') {
        Some((a, z)) => (a, Some(z)),
        None => (host, None),
    };
    if let Ok(v6) = addr.parse::<Ipv6Addr>() {
        let first = v6.segments()[0];
        let link_local = first & 0xffc0 == 0xfe80;
        let unique_local = first & 0xfe00 == 0xfc00;
        let zone_ok =
            zone.is_none_or(|z| !z.is_empty() && z.bytes().all(|b| b.is_ascii_alphanumeric()));
        return (link_local || unique_local) && zone_ok;
    }
    let name = host.strip_suffix('.').unwrap_or(host);
    let suffix = ".local";
    name.len() > suffix.len()
        && name[name.len() - suffix.len()..].eq_ignore_ascii_case(suffix)
        && !name.contains([':', '%'])
        && !name.starts_with('.')
        && !name.contains("..")
}

/// "ipp/print" e simili: niente spazi, query o frammenti
fn valid_path(path: &str) -> bool {
    path.len() <= 128
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/-_.".contains(&b))
}

impl TryFrom<RawTarget> for PrinterTarget {
    type Error = InvalidTarget;

    fn try_from(raw: RawTarget) -> Result<Self, Self::Error> {
        let path_ok = raw.path.as_deref().is_none_or(valid_path);
        if !valid_host(&raw.host) || !is_lan_host(&raw.host) || !path_ok {
            return Err(InvalidTarget);
        }
        Ok(PrinterTarget {
            host: raw.host,
            port: raw.port,
            path: raw.path,
        })
    }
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
        self.path
            .as_deref()
            .unwrap_or(DEFAULT_PATH)
            .trim_start_matches('/')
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
        // get(): con lettere non ASCII il taglio a metà carattere non esiste
        if rest
            .get(..scheme.len())
            .is_some_and(|p| p.eq_ignore_ascii_case(scheme))
        {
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
        let port = stripped[end + 1..]
            .strip_prefix(':')
            .and_then(|p| p.parse().ok());
        (&stripped[..end], port)
    } else if authority.matches(':').count() == 1 {
        let (h, p) = authority.split_once(':')?;
        (h, Some(p.parse().ok()?))
    } else {
        (authority, None)
    };
    PrinterTarget::try_from(RawTarget {
        host: host.trim().to_string(),
        port,
        path: path.filter(|p| !p.is_empty()).map(String::from),
    })
    .ok()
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
    /// La connessione non si è aperta: la richiesta non è partita
    #[error("la stampante non risponde ({0})")]
    NotConnected(String),
    #[error("risposta HTTP {0} dalla stampante")]
    Http(u16),
    /// Una stampante vera non rimanda altrove: un 3xx non si segue mai
    #[error("la stampante ha risposto con un reindirizzamento (HTTP {0}), che non seguo")]
    Redirect(u16),
    #[error(transparent)]
    Ipp(#[from] IppError),
}

impl StatusError {
    /// Categoria semplice per l'interfaccia.
    pub fn kind(&self) -> &'static str {
        match self {
            StatusError::Unreachable(_) => "unreachable",
            StatusError::NotConnected(_) => "not-connected",
            StatusError::Ipp(e) if e.is_rejection() => "rejected",
            StatusError::Ipp(e) if e.is_busy() => "busy",
            StatusError::Ipp(e) if e.is_not_accepting() => "not-accepting",
            StatusError::Http(_) | StatusError::Redirect(_) | StatusError::Ipp(_) => "protocol",
        }
    }
}

/// Client HTTP adatto al piccolo server web della stampante.
pub fn http_client() -> reqwest::Client {
    http_client_builder().build().expect("client HTTP")
}

/// Le impostazioni di `http_client`, da completare (i test accorciano i tempi).
pub fn http_client_builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        // Il server IPP della OfficeJet ignora le intestazioni in minuscolo
        // ("content-type"), che sono il default di reqwest: resta in attesa
        // e la richiesta scade. Con "Content-Type" risponde subito.
        .http1_title_case_headers()
        // Ha pochi posti per le connessioni: niente connessioni tenute aperte.
        .pool_max_idle_per_host(0)
        // Un dispositivo sulla LAN potrebbe rimandare altrove, anche verso
        // 127.0.0.1, e con 307/308 il POST verrebbe rinviato là: mai seguire.
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("PrintDesk/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(6))
}

static REQUEST_ID: AtomicU32 = AtomicU32::new(1);

pub fn next_request_id() -> u32 {
    REQUEST_ID.fetch_add(1, Ordering::Relaxed)
}

/// Manda un messaggio IPP già codificato e decodifica la risposta.
/// `timeout` sostituisce quello del client (serve per inviare pagine grandi).
pub async fn send_ipp(
    client: &reqwest::Client,
    target: &PrinterTarget,
    body: Vec<u8>,
    timeout: Option<Duration>,
) -> Result<Attributes, StatusError> {
    Ok(send_ipp_response(client, target, body, timeout)
        .await?
        .attributes)
}

/// Come `send_ipp`, ma con i gruppi lavoro separati (per Get-Jobs).
pub async fn send_ipp_response(
    client: &reqwest::Client,
    target: &PrinterTarget,
    body: Vec<u8>,
    timeout: Option<Duration>,
) -> Result<ipp::Response, StatusError> {
    let mut request = client
        .post(target.http_url())
        .header("Content-Type", "application/ipp")
        .body(body);
    if let Some(t) = timeout {
        request = request.timeout(t);
    }
    let response = request.send().await.map_err(|e| {
        if e.is_connect() {
            StatusError::NotConnected(short_error(&e))
        } else {
            StatusError::Unreachable(short_error(&e))
        }
    })?;
    let status = response.status();
    if status.is_redirection() {
        return Err(StatusError::Redirect(status.as_u16()));
    }
    if !status.is_success() {
        return Err(StatusError::Http(status.as_u16()));
    }
    let bytes = read_body_limited(response, MAX_RESPONSE_BYTES)
        .await
        .map_err(|e| match e {
            BodyError::TooLarge => StatusError::Ipp(IppError::Malformed("risposta troppo grande")),
            BodyError::Read(e) => StatusError::Unreachable(short_error(&e)),
        })?;
    Ok(ipp::parse_response(&bytes)?)
}

/// Una risposta IPP completa della OfficeJet pesa qualche decina di KB.
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;

#[derive(Debug)]
pub enum BodyError {
    /// Oltre il tetto, annunciato da Content-Length o scoperto leggendo
    TooLarge,
    /// La connessione si è interrotta o è scaduta durante la lettura
    Read(reqwest::Error),
}

/// Legge il corpo di una risposta un pezzo alla volta e si ferma oltre `max`
/// byte: un dispositivo che manda all'infinito non riempie la memoria.
/// Serve a IPP e a eSCL.
pub async fn read_body_limited(
    mut response: reqwest::Response,
    max: usize,
) -> Result<Vec<u8>, BodyError> {
    let announced = response.content_length();
    if announced.is_some_and(|n| n > max as u64) {
        return Err(BodyError::TooLarge);
    }
    // Content-Length già controllato: si può riservare senza fidarsi di altro
    let mut bytes = Vec::with_capacity(announced.unwrap_or(0) as usize);
    while let Some(chunk) = response.chunk().await.map_err(BodyError::Read)? {
        if bytes.len() + chunk.len() > max {
            return Err(BodyError::TooLarge);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

pub async fn fetch_status(
    client: &reqwest::Client,
    target: &PrinterTarget,
) -> Result<PrinterStatus, StatusError> {
    let uri = target.ipp_uri();
    let body = ipp::get_printer_attributes_request(next_request_id(), &uri, REQUESTED);
    let attributes = send_ipp(client, target, body, None).await?;
    Ok(status_from_attributes(&attributes, uri))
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
    let first_str = |name: &str| ipp::first_text(attrs, name);
    let strings = |name: &str| ipp::strings(attrs, name);
    let ints = |name: &str| -> Vec<Option<i32>> {
        attrs
            .get(name)
            .map(|v| v.iter().map(Value::as_int).collect())
            .unwrap_or_default()
    };

    let state = match ipp::first_int(attrs, "printer-state") {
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
        .filter(|(i, _)| {
            types
                .get(*i)
                .is_none_or(|t| t.contains("ink") || t.contains("toner"))
        })
        .map(|(i, name)| {
            let colors = split_colors(colors.get(i).map(String::as_str).unwrap_or(""));
            Marker {
                kind: marker_kind(name, &colors).into(),
                name: name.clone(),
                colors,
                // -1 = sconosciuto, -2 = non so ma c'è, -3 = non vuoto: niente percentuale
                level: levels
                    .get(i)
                    .copied()
                    .flatten()
                    .filter(|l| (0..=100).contains(l)),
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
            return Reason {
                keyword: keyword.into(),
                severity: severity.into(),
            };
        }
    }
    Reason {
        keyword: raw.into(),
        severity: String::new(),
    }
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
                c.next()
                    .map(|f| f.to_ascii_uppercase().to_string() + c.as_str())
                    .unwrap_or_default()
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
        a.insert(
            "printer-state-reasons".into(),
            vec![text("media-empty-report")],
        );
        a.insert(
            "marker-names".into(),
            vec![text("tri-color ink"), text("black ink")],
        );
        a.insert(
            "marker-colors".into(),
            vec![text("#00FFFF#FF00FF#FFFF00"), text("#000000")],
        );
        a.insert(
            "marker-types".into(),
            vec![text("ink-cartridge"), text("ink-cartridge")],
        );
        a.insert(
            "marker-levels".into(),
            vec![Value::Integer(20), Value::Integer(30)],
        );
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
        assert_eq!(
            (t.host.as_str(), t.port, t.path.as_deref()),
            ("192.168.1.20", None, None)
        );
        assert_eq!(t.http_url(), "http://192.168.1.20:631/ipp/print");

        let t = parse_address("ipp://HPC8D9D2670E03.local:631/ipp/print").unwrap();
        assert_eq!(t.host, "HPC8D9D2670E03.local");
        assert_eq!(t.port, Some(631));
        assert_eq!(t.path.as_deref(), Some("ipp/print"));

        let t = parse_address("[fe80::1]:631").unwrap();
        assert_eq!(t.ipp_uri(), "ipp://[fe80::1]:631/ipp/print");

        assert!(parse_address("").is_none());
        assert!(parse_address("192.168.1.20:abc").is_none());
        assert!(parse_address("evil.host/ipp/print?x=1").is_none());
        assert!(parse_address("a b").is_none());
        // Lettere non ASCII al posto dello schema: niente panic (in release
        // l'app si chiuderebbe), solo un indirizzo non valido
        for weird in ["abcdeè", "ippè//x", "èèèèèèèè", "ipps:/è", "httpsè://x"] {
            assert!(parse_address(weird).is_none(), "{weird}");
        }
    }

    #[test]
    fn only_home_network_addresses() {
        for ok in [
            "10.0.0.5",
            "172.16.0.1",
            "172.31.255.254",
            "192.168.1.33",
            "169.254.10.20",
            "fe80::1",
            "fe80::1%en0",
            "fd12:3456::1",
            "fc00::1",
            "HPC8D9D2670E03.local",
            "stampante.LOCAL",
            "stampante.local.",
        ] {
            assert!(is_lan_host(ok), "{ok}");
            assert!(parse_address(ok).is_some(), "{ok}");
        }
        for bad in [
            "8.8.8.8",
            "172.32.0.1",
            "127.0.0.1",
            "0.0.0.0",
            "255.255.255.255",
            "::1",
            "::",
            "2001:db8::1",
            "::ffff:192.168.1.1",
            "fe80::1%",
            "example.com",
            "localhost",
            "local",
            ".local",
            "a..local",
            "printer.local.evil.com",
        ] {
            assert!(!is_lan_host(bad), "{bad}");
            assert!(parse_address(bad).is_none(), "{bad}");
        }
        let public: Result<PrinterTarget, _> = serde_json::from_str(r#"{"host":"1.1.1.1"}"#);
        assert!(public.is_err(), "anche dall'interfaccia, non solo a mano");
    }

    #[test]
    fn targets_from_the_interface_are_checked() {
        let ok: PrinterTarget =
            serde_json::from_str(r#"{"host":"fe80::1%en0","port":631,"path":"ipp/print"}"#)
                .unwrap();
        assert_eq!(ok.ipp_uri(), "ipp://[fe80::1%en0]:631/ipp/print");
        for bad in [
            r#"{"host":""}"#,
            r#"{"host":"printer@evil.com"}"#,
            r#"{"host":"192.168.1.33/../x"}"#,
            r#"{"host":"192.168.1.33","path":"ipp/print#x"}"#,
            r#"{"host":"192.168.1.33","path":"ipp print"}"#,
        ] {
            assert!(serde_json::from_str::<PrinterTarget>(bad).is_err(), "{bad}");
        }
    }

    /// La OfficeJet risponde solo a intestazioni scritte come "Content-Type".
    #[tokio::test]
    async fn request_headers_are_title_case() {
        use crate::test_support::fake_http::{FakeServer, Reply, Request};
        let seen = std::sync::Arc::new(std::sync::Mutex::new(None));
        let keep = seen.clone();
        let server = FakeServer::start(move |r: &Request| {
            *keep.lock().unwrap() = Some(r.clone());
            Reply::status(500)
        })
        .await;
        let _ = fetch_status(&http_client(), &server.target()).await;
        let request = seen.lock().unwrap().take().expect("richiesta arrivata");
        assert_eq!(
            (request.method.as_str(), request.path.as_str()),
            ("POST", "/ipp/print")
        );
        for name in ["Content-Type", "Content-Length", "Host"] {
            assert!(
                request.has_exact_header(name),
                "{name}: {:?}",
                request.headers
            );
        }
        assert_eq!(request.header("content-type"), Some("application/ipp"));
    }

    #[tokio::test]
    async fn oversized_responses_are_refused() {
        // Corpo da 2 MB senza Content-Length: si scopre leggendo
        let mut reply =
            b"HTTP/1.1 200 OK\r\nContent-Type: application/ipp\r\nConnection: close\r\n\r\n"
                .to_vec();
        reply.resize(reply.len() + 2 * 1024 * 1024, 0);
        let target = test_server::reply_once(reply).await;
        let body = ipp::get_printer_attributes_request(1, &target.ipp_uri(), &[]);
        let err = send_ipp(&http_client(), &target, body, None)
            .await
            .unwrap_err();
        assert!(
            matches!(err, StatusError::Ipp(IppError::Malformed(_))),
            "{err:?}"
        );
    }

    #[tokio::test]
    async fn announced_oversized_responses_are_refused_before_reading() {
        // Content-Length enorme, corpo minuscolo: si rifiuta senza aspettare
        let reply = b"HTTP/1.1 200 OK\r\nContent-Type: application/ipp\r\nContent-Length: 4294967296\r\n\r\nxx"
            .to_vec();
        let target = test_server::reply_once(reply).await;
        let body = ipp::get_printer_attributes_request(1, &target.ipp_uri(), &[]);
        let err = send_ipp(&http_client(), &target, body, None)
            .await
            .unwrap_err();
        assert!(
            matches!(err, StatusError::Ipp(IppError::Malformed(_))),
            "{err:?}"
        );
    }

    #[tokio::test]
    async fn redirects_are_never_followed() {
        use crate::test_support::fake_http::{FakeServer, Reply, Request};
        // Dove la finta stampante vorrebbe mandarci: non deve ricevere niente
        let elsewhere = FakeServer::start(|_: &Request| Reply::status(200)).await;
        for code in [301, 302, 303, 307, 308] {
            let location = format!("http://127.0.0.1:{}/ipp/print", elsewhere.port);
            let reply = format!(
                "HTTP/1.1 {code} Moved\r\nLocation: {location}\r\nContent-Length: 0\r\n\r\n"
            );
            let target = test_server::reply_once(reply.into_bytes()).await;
            let body = ipp::get_printer_attributes_request(1, &target.ipp_uri(), &[]);
            let err = send_ipp(&http_client(), &target, body, None)
                .await
                .unwrap_err();
            assert!(
                matches!(err, StatusError::Redirect(c) if c == code),
                "{code}: {err:?}"
            );
            assert_eq!(err.kind(), "protocol");
        }
        assert_eq!(elsewhere.stats.requests(), 0);
    }

    #[test]
    fn media_labels() {
        assert_eq!(media_label("iso_a4_210x297mm"), "A4");
        assert_eq!(media_label("na_letter_8.5x11in"), "Letter");
        assert_eq!(media_label("na_legal_8.5x14in"), "Legal");
    }
}

/// Risposte fatte a mano, byte per byte, sul server finto di `test_support`.
#[cfg(test)]
pub(crate) mod test_server {
    use super::PrinterTarget;
    use crate::test_support::fake_http::{FakeServer, Reply, Request};

    pub async fn reply_once(reply: Vec<u8>) -> PrinterTarget {
        FakeServer::start(move |_: &Request| Reply::Raw(reply.clone()))
            .await
            .target()
    }

    /// Risposta HTTP 200 con un corpo IPP minimo e lo stato IPP indicato.
    pub fn ipp_reply(status: u16, attrs: &[u8]) -> Vec<u8> {
        let mut body = vec![0x02, 0x00];
        body.extend_from_slice(&status.to_be_bytes());
        body.extend_from_slice(&[0, 0, 0, 1, 0x01]);
        body.extend_from_slice(attrs);
        body.push(0x03);
        let mut reply = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/ipp\r\nContent-Length: {}\r\n\r\n",
            body.len()
        )
        .into_bytes();
        reply.extend_from_slice(&body);
        reply
    }
}
