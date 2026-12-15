//! Le richieste eSCL, una per funzione. Il turno lo prende chi chiama.

use std::time::Duration;

use reqwest::Url;
use reqwest::header::{CONTENT_TYPE, LOCATION};

use super::capabilities::{ScannerCapabilities, parse_capabilities};
use super::settings::JPEG;
use super::status::{ScannerStatus, parse_status};
use super::{ESCL, EsclError};
use crate::endpoint::Endpoint;
use crate::http::{read_body, short_error};
use crate::xml;

fn unreachable(e: reqwest::Error) -> EsclError {
    EsclError::Unreachable(short_error(&e))
}

fn base_url(target: &Endpoint) -> String {
    target.base_url("http", &ESCL)
}

/// L'indirizzo di un lavoro, sempre sullo scanner che l'ha creato.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct JobUrl(Url);

impl JobUrl {
    /// Dal `Location` di `POST ScanJobs` si prendono solo percorso e query:
    /// host e porta restano quelli dello scanner. Così un `Location` con un
    /// altro host (un nome invece dell'IP, un altro indirizzo della stessa
    /// stampante) funziona, e nessuna richiesta esce dallo scanner.
    fn from_location(target: &Endpoint, location: &str) -> Result<Self, EsclError> {
        // La barra finale fa risolvere "ScanJobs/1" dentro il percorso eSCL
        let base = Url::parse(&format!("{}/", base_url(target))).map_err(|_| EsclError::BadLocation)?;
        let joined = base.join(location).map_err(|_| EsclError::BadLocation)?;
        let path = joined.path().trim_end_matches('/');
        if joined.cannot_be_a_base() || path.is_empty() {
            return Err(EsclError::BadLocation);
        }
        let mut url = base;
        url.set_path(path);
        url.set_query(joined.query());
        Ok(JobUrl(url))
    }

    fn next_document(&self) -> Url {
        let mut url = self.0.clone();
        url.set_path(&format!("{}/NextDocument", self.0.path()));
        url
    }

    /// "/eSCL/ScanJobs/<id>", come compare in `JobUri` dello stato.
    pub(super) fn path(&self) -> &str {
        self.0.path()
    }

    /// L'ultimo pezzo del percorso, che per eSCL è l'UUID del lavoro.
    pub(super) fn uuid(&self) -> &str {
        self.0.path().rsplit('/').next().unwrap_or_default()
    }
}

/// `GET` di un documento XML, entro `xml::MAX_BYTES`.
async fn get_xml(client: &reqwest::Client, url: String) -> Result<String, EsclError> {
    let response = client.get(url).send().await.map_err(unreachable)?;
    // Senza reindirizzamenti (vedi `crate::http::client`) anche un 3xx finisce qui
    if !response.status().is_success() {
        return Err(EsclError::Http(response.status().as_u16()));
    }
    let body = read_body(response, xml::MAX_BYTES).await?;
    String::from_utf8(body).map_err(|_| EsclError::Xml("testo non in UTF-8".into()))
}

pub(crate) async fn fetch_capabilities(
    client: &reqwest::Client,
    target: &Endpoint,
) -> Result<ScannerCapabilities, EsclError> {
    parse_capabilities(&get_xml(client, format!("{}/ScannerCapabilities", base_url(target))).await?)
}

pub(crate) async fn fetch_status(client: &reqwest::Client, target: &Endpoint) -> Result<ScannerStatus, EsclError> {
    parse_status(&get_xml(client, format!("{}/ScannerStatus", base_url(target))).await?)
}

/// Quanto aspettare lo scanner quando serve solo sapere se c'è.
const PROBE_TIMEOUT: Duration = Duration::from_secs(3);

/// Lo scanner risponde ed è pronto (2xx)? Serve a capire se la stampante è
/// accesa quando la stampa (IPP) non risponde: l'interfaccia propone di
/// scansionare, che con un 404 o un 503 non andrebbe.
pub(crate) async fn answers(client: &reqwest::Client, target: &Endpoint) -> bool {
    let request = client
        .get(format!("{}/ScannerStatus", base_url(target)))
        .timeout(PROBE_TIMEOUT);
    let Ok(response) = request.send().await else {
        return false;
    };
    let ok = response.status().is_success();
    // Letta fino in fondo: è lo scanner a chiudere la connessione
    let _ = read_body(response, xml::MAX_BYTES).await;
    ok
}

/// Crea il lavoro. `503` diventa `Busy`; gli altri codici, compreso il
/// `409`, restano `Http` e li interpreta chi chiama.
pub(super) async fn create_job(
    client: &reqwest::Client,
    target: &Endpoint,
    settings_xml: &str,
    timeout: Duration,
) -> Result<JobUrl, EsclError> {
    let response = client
        .post(format!("{}/ScanJobs", base_url(target)))
        .header("Content-Type", "text/xml")
        .body(settings_xml.to_string())
        .timeout(timeout)
        .send()
        .await
        .map_err(unreachable)?;
    match response.status().as_u16() {
        200 | 201 => {}
        503 => return Err(EsclError::Busy),
        code => return Err(EsclError::Http(code)),
    }
    let location = response
        .headers()
        .get(LOCATION)
        .and_then(|v| v.to_str().ok())
        .ok_or(EsclError::BadLocation)?;
    JobUrl::from_location(target, location)
}

#[derive(Debug, PartialEq)]
pub(super) enum NextDocument {
    Page(Vec<u8>),
    /// 404 (o una risposta vuota): non ci sono altre pagine
    Done,
    /// 503: la pagina non è ancora pronta
    NotReady,
}

/// La pagina successiva, entro `max_bytes`. Una pagina è accettata solo se
/// lo scanner dice che è un JPEG.
pub(super) async fn next_document(
    client: &reqwest::Client,
    job: &JobUrl,
    timeout: Duration,
    max_bytes: usize,
) -> Result<NextDocument, EsclError> {
    let response = client
        .get(job.next_document())
        .timeout(timeout)
        .send()
        .await
        .map_err(unreachable)?;
    match response.status().as_u16() {
        200 => {}
        404 => return Ok(NextDocument::Done),
        503 => return Ok(NextDocument::NotReady),
        code => return Err(EsclError::Http(code)),
    }
    if response.content_length() == Some(0) {
        return Ok(NextDocument::Done);
    }
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    let mime = content_type.split(';').next().unwrap_or_default().trim();
    if !mime.eq_ignore_ascii_case(JPEG) {
        let shown = if mime.is_empty() { "tipo non indicato" } else { mime };
        return Err(EsclError::UnexpectedFormat(shown.chars().take(64).collect()));
    }
    let page = read_body(response, max_bytes).await?;
    Ok(if page.is_empty() {
        NextDocument::Done
    } else {
        NextDocument::Page(page)
    })
}

/// Cancella il lavoro, senza badare alla risposta: è solo pulizia, e un
/// lavoro già concluso risponde comunque 404.
pub(super) async fn delete_job(client: &reqwest::Client, job: &JobUrl, timeout: Duration) {
    let _ = client.delete(job.0.clone()).timeout(timeout).send().await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::escl::testing::{PAGE, fake_scanner};
    use crate::test_support::fake_http::{Reply, Request};

    const WAIT: Duration = Duration::from_secs(2);

    fn target(host: &str, port: Option<u16>, path: Option<&str>) -> Endpoint {
        Endpoint {
            host: host.into(),
            port,
            path: path.map(String::from),
        }
    }

    #[test]
    fn locations_are_rebuilt_on_the_scanner() {
        let t = target("192.168.1.33", None, None);
        let url = |location| JobUrl::from_location(&t, location).map(|j| j.0.to_string());
        for (location, expected) in [
            (
                "http://192.168.1.33:8080/eSCL/ScanJobs/abc",
                "http://192.168.1.33:8080/eSCL/ScanJobs/abc",
            ),
            ("/eSCL/ScanJobs/abc/", "http://192.168.1.33:8080/eSCL/ScanJobs/abc"),
            ("ScanJobs/abc", "http://192.168.1.33:8080/eSCL/ScanJobs/abc"),
            // Altro host, porta, schema o credenziali: resta solo il percorso
            (
                "http://10.0.0.9:8080/eSCL/ScanJobs/abc",
                "http://192.168.1.33:8080/eSCL/ScanJobs/abc",
            ),
            (
                "https://user:pw@printer.local:9999/eSCL/ScanJobs/abc?x=1",
                "http://192.168.1.33:8080/eSCL/ScanJobs/abc?x=1",
            ),
        ] {
            assert_eq!(url(location).ok().as_deref(), Some(expected), "{location}");
        }
        for bad in ["/", "mailto:x@y", "data:text/plain,x"] {
            assert!(matches!(url(bad), Err(EsclError::BadLocation)), "{bad}");
        }

        let job = JobUrl::from_location(&t, "/eSCL/ScanJobs/1c86?x=1").unwrap();
        assert_eq!(
            job.next_document().as_str(),
            "http://192.168.1.33:8080/eSCL/ScanJobs/1c86/NextDocument?x=1"
        );
        assert_eq!((job.path(), job.uuid()), ("/eSCL/ScanJobs/1c86", "1c86"));

        // La porta 80 è quella predefinita di http e non compare
        let v6 = target("fe80::1", Some(80), Some("/"));
        let job = JobUrl::from_location(&v6, "http://[fe80::2]/ScanJobs/x").unwrap();
        assert_eq!(job.0.as_str(), "http://[fe80::1]/ScanJobs/x");
    }

    #[tokio::test]
    async fn create_job_answers() {
        let client = crate::http::client().unwrap();
        let (t, _) = fake_scanner(|_: &Request| Reply::raw_http("503 Service Unavailable", "", b"")).await;
        assert!(matches!(
            create_job(&client, &t, "<x/>", WAIT).await,
            Err(EsclError::Busy)
        ));
        let (t, _) = fake_scanner(|_: &Request| Reply::raw_http("201 Created", "", b"")).await;
        assert!(matches!(
            create_job(&client, &t, "<x/>", WAIT).await,
            Err(EsclError::BadLocation)
        ));
        // Un reindirizzamento non si segue
        let redirect =
            |_: &Request| Reply::raw_http("307 Temporary Redirect", "Location: http://127.0.0.1:1/x\r\n", b"");
        let (t, log) = fake_scanner(redirect).await;
        assert!(matches!(
            create_job(&client, &t, "<x/>", WAIT).await,
            Err(EsclError::Http(307))
        ));
        assert_eq!(log.log(), vec!["POST /eSCL/ScanJobs"]);
    }

    /// Il `Location` della stampante vera usa il suo nome: il lavoro resta
    /// sull'indirizzo dello scanner.
    #[tokio::test]
    async fn location_on_another_host_stays_on_the_scanner() {
        let (t, log) = fake_scanner(|req: &Request| {
            if req.method == "POST" {
                Reply::raw_http(
                    "201 Created",
                    "Location: http://officejet.example:8080/eSCL/ScanJobs/x\r\n",
                    b"",
                )
            } else {
                Reply::raw_http("404 Not Found", "", b"")
            }
        })
        .await;
        let client = crate::http::client().unwrap();
        let job = create_job(&client, &t, "<x/>", WAIT).await.unwrap();
        assert_eq!(job.0.host_str(), Some("127.0.0.1"));
        assert_eq!(
            next_document(&client, &job, WAIT, 1 << 20).await.unwrap(),
            NextDocument::Done
        );
        assert_eq!(
            log.log(),
            vec!["POST /eSCL/ScanJobs", "GET /eSCL/ScanJobs/x/NextDocument"]
        );
    }

    #[tokio::test]
    async fn pages_must_be_jpeg_and_fit() {
        let (t, _) = fake_scanner(|req: &Request| {
            if req.path.contains("/html/") {
                Reply::raw_http("200 OK", "Content-Type: text/html\r\n", b"<html>")
            } else if req.path.contains("/untyped/") {
                Reply::raw_http("200 OK", "", b"bytes")
            } else {
                Reply::raw_http("200 OK", "Content-Type: image/JPEG; charset=binary\r\n", PAGE)
            }
        })
        .await;
        let client = crate::http::client().unwrap();
        let job = |id: &str| JobUrl::from_location(&t, &format!("ScanJobs/{id}")).unwrap();
        let page = next_document(&client, &job("ok"), WAIT, PAGE.len()).await.unwrap();
        assert_eq!(page, NextDocument::Page(PAGE.to_vec()));
        let err = next_document(&client, &job("ok"), WAIT, PAGE.len() - 1)
            .await
            .unwrap_err();
        assert!(matches!(err, EsclError::TooLarge), "{err:?}");
        let err = next_document(&client, &job("html"), WAIT, 1 << 20).await.unwrap_err();
        assert!(
            matches!(&err, EsclError::UnexpectedFormat(t) if t == "text/html"),
            "{err:?}"
        );
        assert_eq!(err.kind(), "protocol");
        let err = next_document(&client, &job("untyped"), WAIT, 1 << 20)
            .await
            .unwrap_err();
        assert!(matches!(err, EsclError::UnexpectedFormat(_)), "{err:?}");
    }

    #[tokio::test]
    async fn next_document_timeout_and_end() {
        let (t, _) = fake_scanner(|req: &Request| {
            if req.path.contains("/slow/") {
                Reply::Silent
            } else {
                Reply::raw_http("404 Not Found", "", b"")
            }
        })
        .await;
        let client = crate::http::client().unwrap();
        let job = |id: &str| JobUrl::from_location(&t, &format!("ScanJobs/{id}")).unwrap();
        assert_eq!(
            next_document(&client, &job("done"), WAIT, 1).await.unwrap(),
            NextDocument::Done
        );
        let err = next_document(&client, &job("slow"), Duration::from_millis(200), 1)
            .await
            .unwrap_err();
        assert!(matches!(err, EsclError::Unreachable(_)), "{err:?}");
    }

    #[tokio::test]
    async fn oversized_malformed_and_redirected_xml() {
        let client = crate::http::client().unwrap();
        let big = vec![b'a'; xml::MAX_BYTES + 1];
        let (t, _) = fake_scanner(move |_: &Request| Reply::raw_http("200 OK", "", &big)).await;
        assert!(matches!(fetch_status(&client, &t).await, Err(EsclError::TooLarge)));

        let (t, _) = fake_scanner(|_: &Request| Reply::raw_http("200 OK", "", b"<scan:ScannerStatus><oops")).await;
        assert!(matches!(fetch_status(&client, &t).await, Err(EsclError::Xml(_))));

        let moved = |_: &Request| Reply::raw_http("301 Moved Permanently", "Location: http://127.0.0.1:1/\r\n", b"");
        let (t, _) = fake_scanner(moved).await;
        assert!(matches!(
            fetch_capabilities(&client, &t).await,
            Err(EsclError::Http(301))
        ));
    }
}
