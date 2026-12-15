//! Il trasporto HTTP verso la stampante, uguale per IPP e eSCL: il client
//! adatto al suo piccolo server web, l'invio di un messaggio IPP e la lettura
//! di un corpo con un tetto. Chi interpreta le risposte (`printer`, `jobs`,
//! `escl`) sta sopra.

use std::io;
use std::net::{SocketAddr, ToSocketAddrs};
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};

use crate::endpoint::{OwnAddr, is_lan_ip, is_own, own_addrs};

/// Quanto aspettare che la connessione si apra: sulla LAN bastano
/// millisecondi. Conta anche la risoluzione del nome (reqwest la mette
/// dentro lo stesso tempo): un ".local" che nessuno annuncia non tiene
/// ferma la coda della stampante.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);

/// Quanto aspettare una risposta intera. La OfficeJet appena svegliata ci
/// mette qualche secondo; oltre, una richiesta abbandonata è peggio di una
/// attesa (vedi sotto): i casi lunghi (una pagina, una scansione) hanno il
/// loro tempo.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

/// Le impostazioni di [`client`], da completare (i test accorciano i tempi).
pub(crate) fn client_builder() -> reqwest::ClientBuilder {
    // La OfficeJet ha pochissimi posti per le connessioni, e ne perde uno
    // ogni volta che il client chiude per primo: dopo una risposta tiene la
    // connessione in attesa della richiesta successiva (keep-alive) e non si
    // accorge che il Mac se n'è andato. Finiti i posti, la porta 631 accetta
    // il TCP ma non risponde più, finché la stampante non si spegne.
    // Con "Connection: close" la stampante chiude per prima dopo ogni
    // risposta e il posto si libera subito (test_support::fake_slots).
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        reqwest::header::CONNECTION,
        reqwest::header::HeaderValue::from_static("close"),
    );
    reqwest::Client::builder()
        .default_headers(headers)
        // Un proxy preso dall'ambiente (HTTP_PROXY, ALL_PROXY) risolverebbe
        // i nomi al posto di `LanResolver`: si parla solo con la rete di casa
        .no_proxy()
        // Il server IPP della OfficeJet ignora le intestazioni in minuscolo
        // ("content-type"), che sono il default di reqwest: resta in attesa
        // e la richiesta scade. Con "Content-Type" risponde subito.
        .http1_title_case_headers()
        // E dal lato del Mac nessuna connessione resta aperta ad aspettare.
        .pool_max_idle_per_host(0)
        // Un dispositivo sulla LAN potrebbe rimandare altrove, anche verso
        // 127.0.0.1, e con 307/308 il POST verrebbe rinviato là: mai seguire.
        // Un 3xx resta una risposta, e chi chiama la tratta come errore.
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("PrintDesk/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        // Un nome ".local" passa il controllo dell'indirizzo, ma chi risponde
        // in rete (mDNS o DNS) può mandarlo su 127.0.0.1, su Internet o su
        // questo Mac (il suo stesso nome ".local"), anche dopo, a ogni nuova
        // connessione: si guarda l'IP a ogni risoluzione. Gli indirizzi IP
        // scritti a mano non passano di qui (endpoint.rs).
        .dns_resolver(LanResolver)
}

type BoxError = Box<dyn std::error::Error + Send + Sync>;

/// Il resolver del sistema, che tiene solo gli indirizzi della rete di casa
/// che non sono di questo Mac.
struct LanResolver;

impl Resolve for LanResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_owned();
        // Nome e indirizzi del Mac sono chiamate di sistema bloccanti: su un
        // thread a parte. Il tempo massimo è quello della connessione
        Box::pin(async move { tokio::task::spawn_blocking(move || lan_only(lookup(&host)?, &own_addrs())).await? })
    }
}

/// Il nome nel resolver del sistema. Un IPv6 link-local torna con la sua
/// interfaccia nello `scope_id`.
fn lookup(host: &str) -> io::Result<Vec<SocketAddr>> {
    Ok((host, 0).to_socket_addrs()?.collect())
}

fn lan_only(found: impl IntoIterator<Item = SocketAddr>, own: &[OwnAddr]) -> Result<Addrs, BoxError> {
    let lan: Vec<SocketAddr> = found.into_iter().filter(|a| is_lan_ip(a.ip())).collect();
    if lan.is_empty() {
        return Err("il nome non porta a un indirizzo della rete di casa".into());
    }
    let others: Vec<SocketAddr> = lan
        .into_iter()
        .filter(|a| !is_own(a.ip(), scope_of_addr(a), own))
        .collect();
    if others.is_empty() {
        return Err("il nome porta a questo Mac, non a una stampante".into());
    }
    Ok(Box::new(others.into_iter()))
}

/// L'interfaccia di un IPv6 risolto, per numero; nessuna se il sistema non la dà.
fn scope_of_addr(addr: &SocketAddr) -> Option<u32> {
    match addr {
        SocketAddr::V6(v6) if v6.scope_id() != 0 => Some(v6.scope_id()),
        _ => None,
    }
}

/// Client HTTP adatto al piccolo server web della stampante.
pub(crate) fn client() -> Result<reqwest::Client, reqwest::Error> {
    client_builder().build()
}

/// `POST` di un messaggio IPP già codificato. `timeout` sostituisce quello
/// del client (serve per inviare pagine grandi).
pub(crate) async fn post_ipp(
    client: &reqwest::Client,
    url: String,
    body: Vec<u8>,
    timeout: Option<Duration>,
) -> Result<reqwest::Response, reqwest::Error> {
    let mut request = client.post(url).header("Content-Type", "application/ipp").body(body);
    if let Some(t) = timeout {
        request = request.timeout(t);
    }
    request.send().await
}

/// Lettura di un corpo con un limite di dimensione.
#[derive(Debug, thiserror::Error)]
pub(crate) enum BodyError {
    /// Oltre il tetto, annunciato da Content-Length o scoperto leggendo:
    /// i byte annunciati, o quelli arrivati fin lì
    #[error("risposta troppo grande")]
    TooLarge(u64),
    /// La connessione si è interrotta durante la lettura
    #[error("risposta interrotta ({0})")]
    Interrupted(String),
    /// Il corpo non è arrivato in tempo
    #[error("risposta interrotta (tempo scaduto)")]
    TimedOut,
}

/// Legge il corpo di una risposta un pezzo alla volta e si ferma oltre `max`
/// byte: un dispositivo che manda all'infinito non riempie la memoria. Vale
/// anche senza `Content-Length` (risposta a pezzi).
pub(crate) async fn read_body(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, BodyError> {
    let announced = response.content_length();
    if let Some(n) = announced.filter(|&n| n > max as u64) {
        return Err(BodyError::TooLarge(n));
    }
    // Content-Length già controllato: si può riservare senza fidarsi di altro
    let mut body = Vec::with_capacity(announced.unwrap_or(0) as usize);
    while let Some(chunk) = response.chunk().await.map_err(|e| {
        if e.is_timeout() {
            BodyError::TimedOut
        } else {
            BodyError::Interrupted(short_error(&e))
        }
    })? {
        if body.len() + chunk.len() > max {
            return Err(BodyError::TooLarge((body.len() + chunk.len()) as u64));
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

/// Perché la GET di un documento non è andata.
#[derive(Debug, thiserror::Error)]
pub(crate) enum GetError {
    /// La richiesta non è arrivata, o la risposta non è arrivata in tempo
    #[error("{}", short_error(.0))]
    Send(reqwest::Error),
    /// Un codice diverso da 2xx (anche un 3xx: i rimandi non si seguono)
    #[error("risposta HTTP {0}")]
    Status(u16),
    #[error(transparent)]
    Body(#[from] BodyError),
    #[error("testo non in UTF-8")]
    NotUtf8,
}

/// La GET di un documento di testo, con un tetto. Il corpo si legge sempre
/// fino in fondo, anche con un codice d'errore: così chiude la stampante e
/// il posto si libera (vedi [`client_builder`]).
pub(crate) async fn get_text(client: &reqwest::Client, url: String, max: usize) -> Result<String, GetError> {
    let response = client.get(url).send().await.map_err(GetError::Send)?;
    let status = response.status();
    let body = read_body(response, max).await;
    if !status.is_success() {
        return Err(GetError::Status(status.as_u16()));
    }
    String::from_utf8(body?).map_err(|_| GetError::NotUtf8)
}

/// Il motivo di un errore di rete, in breve e in italiano.
pub(crate) fn short_error(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        "tempo scaduto".into()
    } else if e.is_connect() {
        "connessione rifiutata o rete irraggiungibile".into()
    } else {
        e.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::fake_http::{FakeServer, Reply, Request};

    /// Un nome che porta fuori dalla rete di casa (qui "localhost", cioè
    /// 127.0.0.1) non si collega: il servizio in ascolto non vede nessuno.
    #[tokio::test]
    async fn a_name_outside_the_home_network_is_not_reached() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let err = client()
            .unwrap()
            .get(format!("http://localhost:{port}/"))
            .send()
            .await
            .unwrap_err();
        assert!(err.is_connect(), "{err:?}");
        let accepted = tokio::time::timeout(Duration::from_millis(100), listener.accept()).await;
        assert!(accepted.is_err(), "nessuna connessione");
    }

    #[test]
    fn only_home_addresses_are_kept() {
        let addr = |s: &str| s.parse::<SocketAddr>().unwrap();
        let kept: Vec<_> = lan_only(
            [
                addr("127.0.0.1:0"),
                addr("8.8.8.8:0"),
                addr("192.168.1.20:0"),
                addr("[::1]:0"),
                addr("[fe80::1%4]:0"),
            ],
            &[],
        )
        .unwrap()
        .collect();
        assert_eq!(kept, [addr("192.168.1.20:0"), addr("[fe80::1%4]:0")]);
        assert!(lan_only([addr("127.0.0.1:0"), addr("1.1.1.1:0")], &[]).is_err());
    }

    /// Il nome ".local" di questo Mac porta ai suoi indirizzi: mai una
    /// richiesta là, nemmeno sul link-local della sua interfaccia.
    #[test]
    fn this_macs_own_name_is_not_reached() {
        let addr = |s: &str| s.parse::<SocketAddr>().unwrap();
        let own = [
            OwnAddr {
                ip: "192.168.1.5".parse().unwrap(),
                index: Some(4),
            },
            OwnAddr {
                ip: "fe80::5".parse().unwrap(),
                index: Some(4),
            },
        ];
        let err = lan_only([addr("192.168.1.5:0"), addr("[fe80::5%4]:0")], &own)
            .err()
            .unwrap();
        assert_eq!(err.to_string(), "il nome porta a questo Mac, non a una stampante");
        // Lo stesso link-local su un'altra interfaccia è un altro apparecchio
        let kept: Vec<_> = lan_only([addr("192.168.1.5:0"), addr("[fe80::5%7]:0")], &own)
            .unwrap()
            .collect();
        assert_eq!(kept, [addr("[fe80::5%7]:0")]);
    }

    /// Un resolver che non risponde non tiene ferma la richiesta: il tempo
    /// della connessione comprende la risoluzione del nome.
    #[tokio::test]
    async fn a_slow_lookup_gives_up() {
        struct Slow;
        impl Resolve for Slow {
            fn resolve(&self, _: Name) -> Resolving {
                Box::pin(async {
                    tokio::time::sleep(Duration::from_secs(5)).await;
                    Err("mai".into())
                })
            }
        }
        let started = std::time::Instant::now();
        let err = client_builder()
            .connect_timeout(Duration::from_millis(50))
            .dns_resolver(Slow)
            .build()
            .unwrap()
            .get("http://lenta.local/")
            .send()
            .await
            .unwrap_err();
        assert!(err.is_connect() || err.is_timeout(), "{err:?}");
        assert!(started.elapsed() < Duration::from_millis(1000));
    }

    /// Senza `Content-Length` (risposta a pezzi) il limite vale lo stesso.
    #[tokio::test]
    async fn chunked_body_without_length() {
        let server = FakeServer::start(|_: &Request| Reply::chunked("200 OK", "", &[b"uno-", b"due-", b"tre"])).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let client = client().unwrap();

        let response = client.get(&url).send().await.unwrap();
        assert_eq!(response.content_length(), None);
        assert_eq!(read_body(response, 11).await.unwrap(), b"uno-due-tre");

        let response = client.get(&url).send().await.unwrap();
        assert!(matches!(read_body(response, 10).await, Err(BodyError::TooLarge(_))));
    }

    /// Un `Content-Length` oltre il tetto si rifiuta prima di leggere.
    #[tokio::test]
    async fn announced_length_over_the_limit() {
        let server = FakeServer::start(|_: &Request| Reply::ok("text/plain", vec![b'x'; 11])).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let response = client().unwrap().get(&url).send().await.unwrap();
        assert!(matches!(read_body(response, 10).await, Err(BodyError::TooLarge(_))));

        // Content-Length enorme, corpo minuscolo: leggendo si vedrebbe solo
        // una connessione interrotta, il rifiuto arriva prima
        let lie = b"HTTP/1.1 200 OK\r\nContent-Length: 4294967296\r\n\r\nxx".to_vec();
        let server = FakeServer::start(Reply::Raw(lie)).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let response = client().unwrap().get(&url).send().await.unwrap();
        assert!(matches!(read_body(response, 10).await, Err(BodyError::TooLarge(_))));
    }
}
