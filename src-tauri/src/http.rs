//! Il trasporto HTTP verso la stampante, uguale per IPP e eSCL: il client
//! adatto al suo piccolo server web, l'invio di un messaggio IPP e la lettura
//! di un corpo con un tetto. Chi interpreta le risposte (`printer`, `jobs`,
//! `escl`) sta sopra.

use std::time::Duration;

/// Le impostazioni di [`client`], da completare (i test accorciano i tempi).
pub(crate) fn client_builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        // Il server IPP della OfficeJet ignora le intestazioni in minuscolo
        // ("content-type"), che sono il default di reqwest: resta in attesa
        // e la richiesta scade. Con "Content-Type" risponde subito.
        .http1_title_case_headers()
        // Ha pochi posti per le connessioni: niente connessioni tenute aperte.
        .pool_max_idle_per_host(0)
        // Un dispositivo sulla LAN potrebbe rimandare altrove, anche verso
        // 127.0.0.1, e con 307/308 il POST verrebbe rinviato là: mai seguire.
        // Un 3xx resta una risposta, e chi chiama la tratta come errore.
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("PrintDesk/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(6))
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
    /// Oltre il tetto, annunciato da Content-Length o scoperto leggendo
    #[error("risposta troppo grande")]
    TooLarge,
    /// La connessione si è interrotta o è scaduta durante la lettura
    #[error("risposta interrotta ({0})")]
    Interrupted(String),
}

/// Legge il corpo di una risposta un pezzo alla volta e si ferma oltre `max`
/// byte: un dispositivo che manda all'infinito non riempie la memoria. Vale
/// anche senza `Content-Length` (risposta a pezzi).
pub(crate) async fn read_body(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, BodyError> {
    let announced = response.content_length();
    if announced.is_some_and(|n| n > max as u64) {
        return Err(BodyError::TooLarge);
    }
    // Content-Length già controllato: si può riservare senza fidarsi di altro
    let mut body = Vec::with_capacity(announced.unwrap_or(0) as usize);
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
        assert!(matches!(read_body(response, 10).await, Err(BodyError::TooLarge)));
    }

    /// Un `Content-Length` oltre il tetto si rifiuta prima di leggere.
    #[tokio::test]
    async fn announced_length_over_the_limit() {
        let server = FakeServer::start(|_: &Request| Reply::ok("text/plain", vec![b'x'; 11])).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let response = client().unwrap().get(&url).send().await.unwrap();
        assert!(matches!(read_body(response, 10).await, Err(BodyError::TooLarge)));

        // Content-Length enorme, corpo minuscolo: leggendo si vedrebbe solo
        // una connessione interrotta, il rifiuto arriva prima
        let lie = b"HTTP/1.1 200 OK\r\nContent-Length: 4294967296\r\n\r\nxx".to_vec();
        let server = FakeServer::start(Reply::Raw(lie)).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let response = client().unwrap().get(&url).send().await.unwrap();
        assert!(matches!(read_body(response, 10).await, Err(BodyError::TooLarge)));
    }
}
