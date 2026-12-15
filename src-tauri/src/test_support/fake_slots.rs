//! Una finta OfficeJet con i suoi pochi posti per le connessioni, e il suo
//! difetto: un posto si perde se il client chiude per primo.
//!
//! Sulla stampante vera (15/12/2026) la porta 631 accettava il TCP ma non
//! rispondeva più, e sul Mac restavano connessioni in `FIN_WAIT_2`: il Mac
//! aveva chiuso, la stampante no. Il suo server IPP, dopo una risposta,
//! aspetta la richiesta successiva sulla stessa connessione (keep-alive) e non
//! si accorge che il client se n'è andato. Il posto resta occupato e, finiti
//! i posti, le connessioni nuove restano in fila senza risposta.
//!
//! Questo server fa lo stesso:
//! - serve al massimo `slots` connessioni insieme; le altre aspettano in fila,
//!   senza che nessuno le legga;
//! - una richiesta con `Connection: close` riceve la risposta, poi il server
//!   chiude per primo e il posto si libera;
//! - senza, il server aspetta un'altra richiesta: se il client chiude, il
//!   posto è perso per sempre (come quando il client abbandona una risposta
//!   che non arriva, `Reply::Silent`);
//! - una connessione rimasta in fila e già chiusa dal client prende un posto
//!   quando si libera, e lo perde: così una stampante bloccata non si sblocca
//!   da sola se le si continua a chiedere.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{OwnedSemaphorePermit, Semaphore, mpsc};

use super::fake_http::{Handler, Request, read_request, write_reply};
use crate::endpoint::Endpoint;

#[derive(Default)]
pub struct SlotStats {
    connections: AtomicUsize,
    max_taken: AtomicUsize,
    leaked: AtomicUsize,
    received: Mutex<Vec<Request>>,
}

impl SlotStats {
    /// Connessioni TCP aperte dal client (servite o rimaste in fila)
    pub fn connections(&self) -> usize {
        self.connections.load(Ordering::SeqCst)
    }

    /// Il massimo di posti occupati nello stesso momento, persi compresi
    pub fn max_taken(&self) -> usize {
        self.max_taken.load(Ordering::SeqCst)
    }

    /// Posti persi per sempre
    pub fn leaked(&self) -> usize {
        self.leaked.load(Ordering::SeqCst)
    }

    pub fn received(&self) -> Vec<Request> {
        self.received.lock().map(|l| l.clone()).unwrap_or_default()
    }
}

pub struct SlotServer {
    pub port: u16,
    pub stats: Arc<SlotStats>,
}

impl SlotServer {
    pub async fn start(slots: usize, handler: impl Handler) -> SlotServer {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("porta libera");
        let port = listener.local_addr().expect("indirizzo").port();
        let stats = Arc::new(SlotStats::default());
        let handler = Arc::new(handler);
        let semaphore = Arc::new(Semaphore::new(slots));

        // La fila: le connessioni accettate dal sistema, in ordine d'arrivo
        let (queue, mut waiting) = mpsc::unbounded_channel::<TcpStream>();
        let accepted = stats.clone();
        tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                accepted.connections.fetch_add(1, Ordering::SeqCst);
                if queue.send(socket).is_err() {
                    return;
                }
            }
        });
        let served = stats.clone();
        tokio::spawn(async move {
            while let Some(socket) = waiting.recv().await {
                let Ok(permit) = semaphore.clone().acquire_owned().await else {
                    return;
                };
                let taken = slots - semaphore.available_permits();
                served.max_taken.fetch_max(taken, Ordering::SeqCst);
                tokio::spawn(serve(socket, permit, handler.clone(), served.clone()));
            }
        });
        SlotServer { port, stats }
    }

    /// La stampante su questo server, con il percorso IPP di default.
    pub fn target(&self) -> Endpoint {
        Endpoint {
            host: "127.0.0.1".into(),
            port: Some(self.port),
            path: None,
        }
    }

    /// Lo scanner su questo server, sul percorso eSCL di default.
    pub fn scanner_target(&self) -> Endpoint {
        Endpoint {
            path: Some(crate::escl::ESCL.path.into()),
            ..self.target()
        }
    }
}

async fn serve(mut socket: TcpStream, slot: OwnedSemaphorePermit, handler: Arc<impl Handler>, stats: Arc<SlotStats>) {
    loop {
        // Il client che chiude mentre il server aspetta una richiesta (fra due
        // richieste, o prima della prima): la OfficeJet non se ne accorge
        let Some(request) = read_request(&mut socket, Duration::ZERO).await else {
            return leak(slot, &stats);
        };
        if let Ok(mut received) = stats.received.lock() {
            received.push(request.clone());
        }
        let close = request
            .header("Connection")
            .is_some_and(|v| v.eq_ignore_ascii_case("close"));
        if !write_reply(&mut socket, handler.handle(&request), !close).await {
            return leak(slot, &stats);
        }
        if close {
            let _ = socket.shutdown().await;
            return;
        }
    }
}

fn leak(slot: OwnedSemaphorePermit, stats: &SlotStats) {
    slot.forget();
    stats.leaked.fetch_add(1, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::fake_http::Reply;

    fn ok(_: &Request) -> Reply {
        Reply::ok("text/plain", b"ok".to_vec())
    }

    fn quick(builder: reqwest::ClientBuilder) -> reqwest::Client {
        builder.timeout(Duration::from_millis(300)).build().unwrap()
    }

    /// Il difetto riprodotto: un client che tiene le connessioni in keep-alive
    /// e le chiude per primo consuma un posto a richiesta, poi la stampante
    /// smette di rispondere, anche se il TCP si apre ancora.
    #[tokio::test]
    async fn a_keep_alive_client_that_closes_first_uses_up_the_slots() {
        let server = SlotServer::start(2, ok).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let client = quick(reqwest::Client::builder().pool_max_idle_per_host(0));
        for _ in 0..2 {
            assert!(client.get(&url).send().await.unwrap().text().await.is_ok());
        }
        let stuck = client.get(&url).send().await.unwrap_err();
        assert!(stuck.is_timeout(), "{stuck:?}");
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(server.stats.leaked(), 2);
        assert_eq!(server.stats.connections(), 3, "il TCP si apre ancora");
    }

    /// Con `Connection: close` il server chiude per primo e il posto torna libero.
    #[tokio::test]
    async fn connection_close_gives_the_slot_back() {
        let server = SlotServer::start(1, ok).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let client = quick(reqwest::Client::builder().pool_max_idle_per_host(0));
        for _ in 0..5 {
            let body = client
                .get(&url)
                .header("Connection", "close")
                .send()
                .await
                .unwrap()
                .text()
                .await
                .unwrap();
            assert_eq!(body, "ok");
        }
        assert_eq!(server.stats.leaked(), 0);
        assert_eq!(server.stats.max_taken(), 1);
    }

    /// Una risposta che non arriva: il client se ne va e il posto è perso.
    #[tokio::test]
    async fn an_abandoned_request_loses_its_slot() {
        let server = SlotServer::start(2, |_: &Request| Reply::Silent).await;
        let url = format!("http://127.0.0.1:{}/", server.port);
        let client = quick(reqwest::Client::builder());
        assert!(client.get(&url).header("Connection", "close").send().await.is_err());
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert_eq!(server.stats.leaked(), 1);
    }
}
