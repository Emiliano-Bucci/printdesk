//! Un piccolo server HTTP in-process per i test, che non sa niente di IPP.
//!
//! Ogni richiesta arriva intera a un `Handler`, che decide cosa rispondere:
//! una risposta HTTP vera, byte scelti a mano (anche rotti), la chiusura della
//! connessione, il silenzio. La finta stampante IPP (`fake_printer`) è uno di
//! questi handler, i finti scanner eSCL delle prove di `escl` altri; con
//! [`Router`] stanno sullo stesso server, scelti dal percorso, come sulla
//! OfficeJet vera.
//!
//! Il server conta le richieste in lavorazione nello stesso momento: è il
//! modo di verificare che la coda dell'app non ne mandi mai due insieme.

use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;

use crate::endpoint::Endpoint;

/// Una richiesta ricevuta, già letta tutta.
#[derive(Debug, Clone)]
pub struct Request {
    pub method: String,
    pub path: String,
    /// Nomi come sono arrivati, maiuscole comprese
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    /// Valore di un'intestazione, senza badare alle maiuscole del nome.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    /// C'è l'intestazione scritta esattamente così (la OfficeJet ci bada).
    pub fn has_exact_header(&self, name: &str) -> bool {
        self.headers.iter().any(|(n, _)| n == name)
    }

    /// "POST /eSCL/ScanJobs", come in [`Stats::log`]
    pub fn line(&self) -> String {
        format!("{} {}", self.method, self.path)
    }

    /// Il corpo come testo (XML, JSON…)
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
}

/// Cosa fare con una richiesta.
#[derive(Debug, Clone)]
pub enum Reply {
    /// Risposta HTTP completa, con Content-Length
    Http {
        status: u16,
        content_type: &'static str,
        body: Vec<u8>,
    },
    /// Questi byte esatti, poi chiude: per risposte malformate o tagliate
    Raw(Vec<u8>),
    /// Intestazioni con il Content-Length di `body`, ma solo i primi `sent` byte
    CutBody { body: Vec<u8>, sent: usize },
    /// Chiude la connessione senza rispondere
    Close,
    /// Non risponde mai e tiene aperto, finché il client non se ne va
    Silent,
    /// Aspetta, poi risponde
    After(Duration, Box<Reply>),
    /// Aspetta il segnale della prova (`notify_one`), poi risponde
    Until(Arc<Notify>, Box<Reply>),
}

impl Reply {
    pub fn ok(content_type: &'static str, body: Vec<u8>) -> Reply {
        Reply::Http {
            status: 200,
            content_type,
            body,
        }
    }

    pub fn status(status: u16) -> Reply {
        Reply::Http {
            status,
            content_type: "text/plain",
            body: Vec::new(),
        }
    }

    /// Risposta con Content-Length e intestazioni scelte a mano: `status` è
    /// la riga di stato ("201 Created"), `headers` finisce con "\r\n".
    pub fn raw_http(status: &str, headers: &str, body: &[u8]) -> Reply {
        let mut out = format!("HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\n\r\n", body.len()).into_bytes();
        out.extend_from_slice(body);
        Reply::Raw(out)
    }

    /// Risposta a pezzi (`Transfer-Encoding: chunked`), senza Content-Length.
    pub fn chunked(status: &str, headers: &str, chunks: &[&[u8]]) -> Reply {
        let mut out = format!("HTTP/1.1 {status}\r\n{headers}Transfer-Encoding: chunked\r\n\r\n").into_bytes();
        for chunk in chunks {
            out.extend_from_slice(format!("{:x}\r\n", chunk.len()).as_bytes());
            out.extend_from_slice(chunk);
            out.extend_from_slice(b"\r\n");
        }
        out.extend_from_slice(b"0\r\n\r\n");
        Reply::Raw(out)
    }
}

pub trait Handler: Send + Sync + 'static {
    fn handle(&self, request: &Request) -> Reply;
}

impl<F: Fn(&Request) -> Reply + Send + Sync + 'static> Handler for F {
    fn handle(&self, request: &Request) -> Reply {
        self(request)
    }
}

/// La stessa risposta a ogni richiesta.
impl Handler for Reply {
    fn handle(&self, _: &Request) -> Reply {
        self.clone()
    }
}

/// Più servizi sullo stesso host e sulla stessa porta, scelti dal percorso:
/// per esempio la finta stampante su "/ipp/print" e un finto scanner su
/// "/eSCL". Un percorso che nessuno conosce risponde 404.
#[derive(Default)]
pub struct Router {
    routes: Vec<(String, Box<dyn Handler>)>,
}

impl Router {
    pub fn new() -> Router {
        Router::default()
    }

    /// `prefix` vale per sé e per quello che sta sotto: "/eSCL" prende
    /// "/eSCL/ScanJobs", non "/eSCLx".
    pub fn route(mut self, prefix: &str, handler: impl Handler) -> Router {
        self.routes
            .push((prefix.trim_end_matches('/').to_string(), Box::new(handler)));
        self
    }
}

impl Handler for Router {
    fn handle(&self, request: &Request) -> Reply {
        let path = request.path.split('?').next().unwrap_or_default();
        let under = |prefix: &str| {
            path.strip_prefix(prefix)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        match self.routes.iter().find(|(prefix, _)| under(prefix)) {
            Some((_, handler)) => handler.handle(request),
            None => Reply::status(404),
        }
    }
}

#[derive(Default)]
pub struct Stats {
    requests: AtomicUsize,
    busy: AtomicUsize,
    max_busy: AtomicUsize,
    /// Condivise, senza copiare i corpi (anche pagine da qualche MB)
    received: Mutex<Vec<Arc<Request>>>,
    /// Pausa dopo ogni pezzo di corpo letto, in millisecondi: un upload lento
    read_pause_ms: AtomicU64,
}

impl Stats {
    /// Richieste lette per intero
    pub fn requests(&self) -> usize {
        self.requests.load(Ordering::SeqCst)
    }

    /// Il massimo di richieste in lavorazione nello stesso momento
    pub fn max_concurrent(&self) -> usize {
        self.max_busy.load(Ordering::SeqCst)
    }

    /// Legge i corpi a pezzi con una pausa fra l'uno e l'altro, come una
    /// stampante che riceve una pagina grande in Wi-Fi.
    pub fn slow_reads(&self, pause: Duration) {
        self.read_pause_ms.store(pause.as_millis() as u64, Ordering::SeqCst);
    }

    /// "POST /ipp/print" per ogni richiesta, nell'ordine di arrivo
    pub fn log(&self) -> Vec<String> {
        self.received
            .lock()
            .map(|l| l.iter().map(|r| r.line()).collect())
            .unwrap_or_default()
    }

    /// Le richieste intere, intestazioni e corpo, nell'ordine di arrivo
    pub fn received(&self) -> Vec<Arc<Request>> {
        self.received.lock().map(|l| l.clone()).unwrap_or_default()
    }
}

/// Tiene il conto di una richiesta in lavorazione finché esiste.
struct Busy<'a>(&'a Stats);

impl<'a> Busy<'a> {
    fn start(stats: &'a Stats) -> Self {
        let now = stats.busy.fetch_add(1, Ordering::SeqCst) + 1;
        stats.max_busy.fetch_max(now, Ordering::SeqCst);
        Busy(stats)
    }
}

impl Drop for Busy<'_> {
    fn drop(&mut self) {
        self.0.busy.fetch_sub(1, Ordering::SeqCst);
    }
}

pub struct FakeServer {
    pub port: u16,
    pub stats: Arc<Stats>,
}

impl FakeServer {
    /// Apre il server su una porta libera di 127.0.0.1. Vive quanto il test.
    pub async fn start(handler: impl Handler) -> FakeServer {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("porta libera");
        let port = listener.local_addr().expect("indirizzo").port();
        let stats = Arc::new(Stats::default());
        let handler = Arc::new(handler);
        let server_stats = stats.clone();
        tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                tokio::spawn(serve(socket, handler.clone(), server_stats.clone()));
            }
        });
        FakeServer { port, stats }
    }

    /// La stampante "che sta" su questo server, con il percorso IPP di default.
    pub fn target(&self) -> Endpoint {
        Endpoint {
            host: "127.0.0.1".into(),
            port: Some(self.port),
            path: None,
        }
    }

    /// Lo scanner "che sta" su questo server, sul percorso eSCL di default.
    pub fn scanner_target(&self) -> Endpoint {
        Endpoint {
            host: "127.0.0.1".into(),
            port: Some(self.port),
            path: Some(crate::escl::ESCL.path.into()),
        }
    }
}

/// Le richieste dei test sono piccole: una pagina JPEG sta sotto i 12 MB.
const MAX_BODY: usize = 32 * 1024 * 1024;

async fn serve(mut socket: TcpStream, handler: Arc<impl Handler>, stats: Arc<Stats>) {
    // In lavorazione dal primo byte finché la risposta non è scritta tutta:
    // anche un upload ancora in corso conta. Una coda che lasciasse il turno
    // prima della fine si vedrebbe come sovrapposizione. Una connessione
    // aperta senza dati (il client che si prepara) non conta.
    if !matches!(socket.peek(&mut [0u8; 1]).await, Ok(n) if n > 0) {
        return;
    }
    let busy = Busy::start(&stats);
    let pause = Duration::from_millis(stats.read_pause_ms.load(Ordering::SeqCst));
    let Some(request) = read_request(&mut socket, pause).await else {
        return;
    };
    let request = Arc::new(request);
    stats.requests.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut received) = stats.received.lock() {
        received.push(request.clone());
    }
    if !write_reply(&mut socket, handler.handle(&request), false).await {
        return;
    }
    drop(busy);
    let _ = socket.shutdown().await;
}

/// Scrive la risposta. `false` se era [`Reply::Silent`]: il client se n'è
/// andato senza risposta. Con `keep_alive` una [`Reply::Http`] non annuncia
/// `Connection: close`, come la OfficeJet a chi non lo chiede.
pub(super) async fn write_reply(socket: &mut TcpStream, mut reply: Reply, keep_alive: bool) -> bool {
    let reply = loop {
        match reply {
            Reply::After(delay, next) => {
                tokio::time::sleep(delay).await;
                reply = *next;
            }
            Reply::Until(gate, next) => {
                gate.notified().await;
                reply = *next;
            }
            ready => break ready,
        }
    };
    match reply {
        Reply::Http {
            status,
            content_type,
            body,
        } => {
            let close = if keep_alive { "" } else { "Connection: close\r\n" };
            let head = format!(
                "HTTP/1.1 {status} {}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n{close}\r\n",
                reason(status),
                body.len()
            );
            let _ = socket.write_all(head.as_bytes()).await;
            let _ = socket.write_all(&body).await;
        }
        Reply::Raw(bytes) => {
            let _ = socket.write_all(&bytes).await;
        }
        Reply::CutBody { body, sent } => {
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/ipp\r\nContent-Length: {}\r\n\r\n",
                body.len()
            );
            let _ = socket.write_all(head.as_bytes()).await;
            let _ = socket.write_all(&body[..sent.min(body.len())]).await;
        }
        Reply::Close => {}
        Reply::Silent => {
            // Occupato finché il client non chiude per conto suo. Il server se
            // ne accorge un attimo dopo il client: chi misura la coda dopo un
            // tempo scaduto conta dal lato del client (vedi printer_tests).
            let mut sink = [0u8; 1024];
            while matches!(socket.read(&mut sink).await, Ok(n) if n > 0) {}
            return false;
        }
        Reply::After(..) | Reply::Until(..) => unreachable!("risolto sopra"),
    }
    true
}

fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        400 => "Bad Request",
        404 => "Not Found",
        411 => "Length Required",
        500 => "Internal Server Error",
        503 => "Service Unavailable",
        _ => "Status",
    }
}

/// Legge intestazioni e corpo (solo con Content-Length, come manda reqwest).
pub(super) async fn read_request(socket: &mut TcpStream, pause: Duration) -> Option<Request> {
    let mut buf = Vec::with_capacity(8 * 1024);
    let head_end = loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i + 4;
        }
        if buf.len() > 64 * 1024 {
            return None;
        }
        let mut chunk = [0u8; 8 * 1024];
        let n = socket.read(&mut chunk).await.ok()?;
        if n == 0 {
            return None;
        }
        buf.extend_from_slice(&chunk[..n]);
    };
    let head = std::str::from_utf8(&buf[..head_end]).ok()?;
    let mut lines = head.split("\r\n");
    let mut request_line = lines.next()?.split(' ');
    let method = request_line.next()?.to_string();
    let path = request_line.next()?.to_string();
    let headers: Vec<(String, String)> = lines
        .filter_map(|l| l.split_once(':'))
        .map(|(n, v)| (n.to_string(), v.trim().to_string()))
        .collect();
    let mut request = Request {
        method,
        path,
        headers,
        body: buf[head_end..].to_vec(),
    };
    let length: usize = request
        .header("Content-Length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if length > MAX_BODY {
        return None;
    }
    let body = &mut request.body;
    while body.len() < length {
        let mut chunk = vec![0u8; (length - body.len()).min(256 * 1024)];
        let n = socket.read(&mut chunk).await.ok()?;
        if n == 0 {
            return None;
        }
        body.extend_from_slice(&chunk[..n]);
        if !pause.is_zero() {
            tokio::time::sleep(pause).await;
        }
    }
    body.truncate(length);
    Some(request)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn counts_requests_that_overlap() {
        // Senza coda, richieste lente insieme si sovrappongono: il server lo vede
        let server = FakeServer::start(|_: &Request| {
            Reply::After(
                Duration::from_millis(80),
                Box::new(Reply::ok("text/plain", b"ok".to_vec())),
            )
        })
        .await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let client = reqwest::Client::new();
        let (a, b, c) = tokio::join!(
            client.get(&url).send(),
            client.get(&url).send(),
            client.get(&url).send()
        );
        assert!(a.is_ok() && b.is_ok() && c.is_ok());
        assert_eq!(server.stats.requests(), 3);
        assert!(server.stats.max_concurrent() > 1, "{}", server.stats.max_concurrent());
    }

    #[tokio::test]
    async fn one_after_the_other_is_not_an_overlap() {
        let server = FakeServer::start(|_: &Request| Reply::ok("text/plain", b"ok".to_vec())).await;
        let url = format!("http://127.0.0.1:{}/scan", server.port);
        let client = crate::http::client().unwrap();
        for _ in 0..5 {
            let body = client.get(&url).send().await.unwrap().bytes().await.unwrap();
            assert_eq!(&body[..], b"ok");
        }
        assert_eq!(server.stats.max_concurrent(), 1);
        assert_eq!(server.stats.log(), vec!["GET /scan"; 5]);
    }
}
