//! Stato della stampante via IPP Get-Printer-Attributes, e l'invio dei
//! messaggi IPP che usano anche `capabilities` e `jobs`.

use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::Serialize;

use crate::endpoint::{Defaults, Endpoint};
use crate::http::{self, BodyError, short_error};
use crate::ipp::{self, Attributes, IppError, Value};
use crate::stall::Waiting;

pub(crate) const IPP: Defaults = Defaults {
    port: 631,
    path: "ipp/print",
};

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

/// Gli indirizzi IPP della stampante (porta 631 e `ipp/print` se mancano).
impl Endpoint {
    /// Dove si manda la richiesta: "http://192.168.1.20:631/ipp/print"
    pub(crate) fn http_url(&self) -> String {
        self.base_url("http", &IPP)
    }

    /// La chiave dell'attesa (vedi `stall`): una per apparecchio, comunque
    /// sia scritto il nome ("HP.local." e "hp.local" sono la stessa) o
    /// l'indirizzo ("fd00:0:0::20" e "fd00::20" pure).
    pub(crate) fn stall_key(&self) -> String {
        format!("{}:{}", self.host_key(), self.port.unwrap_or(IPP.port))
    }

    /// Come la stampante si chiama nei messaggi: "ipp://192.168.1.20:631/ipp/print"
    pub(crate) fn ipp_uri(&self) -> String {
        self.base_url("ipp", &IPP)
    }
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
    /// In risparmio energetico (dal canale HP, vedi `ledm`): per IPP resta
    /// `idle`. `None`: ancora da leggere, e chi mostra tiene quello che sa
    pub(crate) power_save: Option<bool>,
    /// Millisecondi dal 1970, momento della lettura
    pub(crate) checked_at: u64,
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum StatusError {
    #[error("la stampante non risponde ({0})")]
    Unreachable(String),
    /// La connessione si è aperta ma la risposta non è arrivata in tempo: la
    /// richiesta può essere arrivata, e la stampa può essere bloccata
    #[error("la stampante non risponde (tempo scaduto)")]
    TimedOut,
    /// La richiesta non è partita: dopo un tempo scaduto la stampa si lascia
    /// in pace per un po' (vedi `stall`)
    #[error("{}", waiting_message(.0))]
    Waiting(Waiting),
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
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            StatusError::Unreachable(_) | StatusError::TimedOut => "unreachable",
            // Accesa (lo scanner risponde), ma la stampa no
            StatusError::Waiting(w) if w.scanner_answers => "stalled",
            // Non partita, come una connessione che non si apre
            StatusError::NotConnected(_) | StatusError::Waiting(_) => "not-connected",
            StatusError::Ipp(e) if e.is_rejection() => "rejected",
            StatusError::Ipp(e) if e.is_busy() => "busy",
            StatusError::Ipp(e) if e.is_not_accepting() => "not-accepting",
            StatusError::Http(_) | StatusError::Redirect(_) | StatusError::Ipp(_) => "protocol",
        }
    }
}

/// Senza l'ora del prossimo tentativo: il messaggio resta a schermo fino ad
/// allora, e l'interfaccia ha già `retry_in` (CommandError::retry_in_ms).
fn waiting_message(w: &Waiting) -> &'static str {
    if w.scanner_answers {
        "la stampante è accesa ma la stampa non risponde"
    } else {
        "la stampante non risponde"
    }
}

static REQUEST_ID: AtomicU32 = AtomicU32::new(1);

pub(crate) fn next_request_id() -> u32 {
    REQUEST_ID.fetch_add(1, Ordering::Relaxed)
}

/// Manda un messaggio IPP già codificato e decodifica la risposta.
/// `timeout` sostituisce quello del client (serve per inviare pagine grandi).
pub(crate) async fn send_ipp(
    client: &reqwest::Client,
    target: &Endpoint,
    body: Vec<u8>,
    timeout: Option<Duration>,
) -> Result<Attributes, StatusError> {
    Ok(send_ipp_response(client, target, body, timeout).await?.attributes)
}

/// Come `send_ipp`, ma con i gruppi lavoro separati (per Get-Jobs).
pub(crate) async fn send_ipp_response(
    client: &reqwest::Client,
    target: &Endpoint,
    body: Vec<u8>,
    timeout: Option<Duration>,
) -> Result<ipp::Response, StatusError> {
    let response = http::post_ipp(client, target.http_url(), body, timeout)
        .await
        .map_err(|e| {
            // Prima la connessione: anche un `connect_timeout` è un tempo scaduto,
            // ma lì la richiesta non è partita
            if e.is_connect() {
                StatusError::NotConnected(short_error(&e))
            } else if e.is_timeout() {
                StatusError::TimedOut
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
    let bytes = http::read_body(response, MAX_RESPONSE_BYTES)
        .await
        .map_err(|e| match e {
            BodyError::TooLarge(_) => StatusError::Ipp(IppError::Malformed("risposta troppo grande")),
            BodyError::Interrupted(reason) => StatusError::Unreachable(reason),
            BodyError::TimedOut => StatusError::TimedOut,
        })?;
    Ok(ipp::parse_response(&bytes)?)
}

/// Una risposta IPP completa della OfficeJet pesa qualche decina di KB.
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;

pub(crate) async fn fetch_status(client: &reqwest::Client, target: &Endpoint) -> Result<PrinterStatus, StatusError> {
    let uri = target.ipp_uri();
    let body = ipp::get_printer_attributes_request(next_request_id(), &uri, REQUESTED);
    let attributes = send_ipp(client, target, body, None).await?;
    Ok(status_from_attributes(&attributes, uri))
}

pub(crate) fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub(crate) fn status_from_attributes(attrs: &Attributes, uri: String) -> PrinterStatus {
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
        // IPP non lo sa: lo aggiunge `AppState::status`
        power_save: None,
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
        a.insert("printer-state-reasons".into(), vec![text("media-empty-report")]);
        a.insert("marker-names".into(), vec![text("tri-color ink"), text("black ink")]);
        a.insert(
            "marker-colors".into(),
            vec![text("#00FFFF#FF00FF#FFFF00"), text("#000000")],
        );
        a.insert(
            "marker-types".into(),
            vec![text("ink-cartridge"), text("ink-cartridge")],
        );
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
        let _ = fetch_status(&http::client().unwrap(), &server.target()).await;
        let request = seen.lock().unwrap().take().expect("richiesta arrivata");
        assert_eq!((request.method.as_str(), request.path.as_str()), ("POST", "/ipp/print"));
        for name in ["Content-Type", "Content-Length", "Host"] {
            assert!(request.has_exact_header(name), "{name}: {:?}", request.headers);
        }
        assert_eq!(request.header("content-type"), Some("application/ipp"));
    }

    /// Il tetto delle risposte IPP; come si legge un corpo con un tetto lo
    /// provano i test di `http`.
    #[tokio::test]
    async fn oversized_responses_are_refused() {
        use crate::test_support::fake_http::{FakeServer, Reply};
        // Oltre `MAX_RESPONSE_BYTES`, senza Content-Length: si scopre leggendo
        let mut reply = b"HTTP/1.1 200 OK\r\nContent-Type: application/ipp\r\nConnection: close\r\n\r\n".to_vec();
        reply.resize(reply.len() + MAX_RESPONSE_BYTES + 1, 0);
        let target = FakeServer::start(Reply::Raw(reply)).await.target();
        let body = ipp::get_printer_attributes_request(1, &target.ipp_uri(), &[]);
        let err = send_ipp(&http::client().unwrap(), &target, body, None)
            .await
            .unwrap_err();
        assert!(matches!(err, StatusError::Ipp(IppError::Malformed(_))), "{err:?}");
    }

    #[tokio::test]
    async fn redirects_are_never_followed() {
        use crate::test_support::fake_http::{FakeServer, Reply, Request};
        // Dove la finta stampante vorrebbe mandarci: non deve ricevere niente
        let elsewhere = FakeServer::start(|_: &Request| Reply::status(200)).await;
        for code in [301, 302, 303, 307, 308] {
            let location = format!("http://127.0.0.1:{}/ipp/print", elsewhere.port);
            let reply = format!("HTTP/1.1 {code} Moved\r\nLocation: {location}\r\nContent-Length: 0\r\n\r\n");
            let target = FakeServer::start(Reply::Raw(reply.into_bytes())).await.target();
            let body = ipp::get_printer_attributes_request(1, &target.ipp_uri(), &[]);
            let err = send_ipp(&http::client().unwrap(), &target, body, None)
                .await
                .unwrap_err();
            assert!(matches!(err, StatusError::Redirect(c) if c == code), "{code}: {err:?}");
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

/// Risposte IPP fatte a mano, byte per byte, per il server finto di
/// `test_support` (`Reply::Raw`).
#[cfg(test)]
pub(crate) mod test_server {
    /// Risposta HTTP 200 con un corpo IPP minimo e lo stato IPP indicato.
    pub(crate) fn ipp_reply(status: u16, attrs: &[u8]) -> Vec<u8> {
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
