//! Il canale di gestione delle stampanti HP (LEDM, porta 80). Serve per il
//! risparmio energetico, che né IPP né eSCL dicono: in risparmio la
//! OfficeJet resta `idle` per IPP e `Idle` per eSCL.
//!
//! Lo stato non aspetta LEDM: dice l'ultimo valore letto e, se serve, fa
//! partire una lettura a parte, dalla coda della stampante (vedi
//! [`PowerSave`]). Il valore nuovo arriva al giro dopo; prima della prima
//! lettura il risparmio è "ancora da leggere" (`None`), non "no".

use std::collections::HashMap;
use std::error::Error;
use std::io;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use crate::endpoint::{Defaults, Endpoint};
use crate::http::{BodyError, GetError, get_text};
use crate::queue::PrinterQueue;
use crate::schedule::Schedule;
use crate::stall::{Ask, Backoff};
use crate::xml;

pub(crate) const LEDM: Defaults = Defaults {
    port: 80,
    path: "DevMgmt/ProductStatusDyn.xml",
};

/// Il tetto di un documento LEDM: quello dello stato è di circa 3,6 KB, gli
/// altri (cartucce, rete, vedi `maintenance`) restano sotto qualche decina.
const MAX_BYTES: usize = 64 * 1024;

/// Quanto vale una lettura: si entra dopo 5 minuti ferma, un minuto di
/// ritardo basta e dimezza le richieste.
const FRESH: Duration = Duration::from_secs(60);

/// Quanto vale un "qui LEDM non c'è" (non è una HP): poi si riprova.
const MISSING_FRESH: Duration = Duration::from_secs(30 * 60);

/// Durante un intoppo si mostra ancora l'ultimo valore letto, ma non oltre
/// questo tempo dalla lettura.
const STALE_LIMIT: Duration = Duration::from_secs(5 * 60);

/// LEDM di una stampante HP dove sta di solito: stesso indirizzo, porta e
/// percorso standard.
pub(crate) fn beside(printer: &Endpoint) -> Endpoint {
    Endpoint {
        host: printer.host.clone(),
        port: Some(LEDM.port),
        path: Some(LEDM.path.into()),
    }
}

/// Perché un documento LEDM (il risparmio energetico, i dettagli della
/// manutenzione) non si è letto.
#[derive(Debug, PartialEq)]
pub(crate) enum Unread {
    /// La stampante non ha LEDM: porta che rifiuta la connessione, pagina
    /// assente (404, 405), protetta (401, 403) o rimandata (3xx, per esempio
    /// una HP che manda tutto su HTTPS: i rimandi non si seguono), documento
    /// d'altro tipo, non in UTF-8 o troppo grande (non è una HP)
    Missing,
    /// Un intoppo (tempo scaduto, rete irraggiungibile, errore del server,
    /// risposta interrotta, XML che non si chiude): si riprova
    Failed,
}

/// La stampante è in risparmio energetico? Con il tempo del client: la HP
/// appena svegliata ci mette qualche secondo, e una richiesta abbandonata le
/// costa un posto (vedi `http::client_builder`).
pub(crate) async fn fetch_power_save(client: &reqwest::Client, target: &Endpoint) -> Result<bool, Unread> {
    parse_power_save(&get(client, target.base_url("http", &LEDM)).await?)
}

/// Un documento LEDM come testo; un errore dice se c'è o no (vedi [`Unread`]).
pub(crate) async fn get(client: &reqwest::Client, url: String) -> Result<String, Unread> {
    get_text(client, url, MAX_BYTES).await.map_err(|e| unread(&e))
}

fn unread(e: &GetError) -> Unread {
    match e {
        GetError::Send(e) if refused(e) => Unread::Missing,
        GetError::Status(300..=399 | 401 | 403 | 404 | 405) => Unread::Missing,
        GetError::Body(BodyError::TooLarge(bytes)) => {
            // Non succede con una HP (circa 3,6 KB): se succede, va saputo
            eprintln!("LEDM: risposta di almeno {bytes} byte, oltre i {MAX_BYTES}: non la si legge");
            Unread::Missing
        }
        GetError::NotUtf8 => Unread::Missing,
        _ => Unread::Failed,
    }
}

/// La connessione è stata rifiutata (sulla porta non ascolta nessuno)? Una
/// rete irraggiungibile (Wi-Fi addormentato) è solo un intoppo.
fn refused(e: &(dyn Error + 'static)) -> bool {
    let mut cause = Some(e);
    while let Some(e) = cause {
        if e.downcast_ref::<io::Error>()
            .is_some_and(|e| e.kind() == io::ErrorKind::ConnectionRefused)
        {
            return true;
        }
        cause = e.source();
    }
    false
}

/// Un documento LEDM con la radice `root`. Un documento d'altro tipo, o una
/// risposta senza elementi (vuota, solo testo), vuol dire che la risorsa non
/// c'è. Il documento giusto che non si legge, o uno che si ferma prima della
/// radice (troncato: senza `Content-Length` sembra intero), è un intoppo.
pub(crate) fn document(text: &str, root: &str) -> Result<xml::Document, Unread> {
    let doc = xml::parse(text).map_err(|_| match xml::root_name(text) {
        Some(name) if name != root => Unread::Missing,
        None if !text.contains('<') => Unread::Missing,
        _ => Unread::Failed,
    })?;
    if doc.root().name() != root {
        return Err(Unread::Missing);
    }
    Ok(doc)
}

/// `inPowerSave` fra gli stati correnti (`Status/StatusCategory`) di
/// `ProductStatusDyn`. Lo storico degli avvisi (`AlertTable`) non conta.
fn parse_power_save(text: &str) -> Result<bool, Unread> {
    let doc = document(text, "ProductStatusDyn")?;
    Ok(doc
        .root()
        .children()
        .filter(|n| n.name() == "Status")
        .any(|n| n.child_text("StatusCategory") == Some("inPowerSave")))
}

/// Il risparmio energetico di una stampante, come lo si sa.
#[derive(Debug)]
struct Reading {
    /// L'ultimo valore letto (o "sveglia", vedi `woke`), e quando
    last: Option<(bool, Instant)>,
    /// LEDM non c'è: non in risparmio, per quanto se ne sa
    missing: bool,
    /// Dalla prima richiesta: senza valori, fino a `STALE_LIMIT` da qui il
    /// risparmio è "ancora da leggere"
    since: Instant,
    /// Quando rileggere (valore fresco, LEDM assente, pausa dopo un intoppo o
    /// dopo il risveglio), intoppi di fila e ultimo tentativo
    schedule: Schedule,
    /// Quante volte si è svegliata: una lettura partita prima del risveglio
    /// non vale più (vedi `finish`)
    wakes: u64,
}

impl Reading {
    /// Una voce nuova: da leggere subito, con il tentativo segnato adesso (il
    /// Riprova subito dopo un risveglio aspetta `manual_gap`).
    fn new(now: Instant) -> Self {
        let mut schedule = Schedule::new(now);
        schedule.attempt(now);
        Reading {
            last: None,
            missing: false,
            since: now,
            schedule,
            wakes: 0,
        }
    }
}

/// Una lettura partita (vedi [`Readings::begin`]).
#[derive(Clone, Copy, Debug)]
pub(crate) struct Started {
    wakes: u64,
}

/// Quello che si sa del risparmio energetico, per stampante. L'ora la dà
/// chi chiama: le prove la scelgono senza aspettare.
///
/// Dopo un intoppo si riprova con pause crescenti (`Backoff`), come per IPP
/// ma con i conti suoi: `stall::Stalls` resta solo della stampa.
#[derive(Debug)]
pub(crate) struct Readings {
    backoff: Backoff,
    by_printer: HashMap<String, Reading>,
}

impl Readings {
    pub(crate) fn new(backoff: Backoff) -> Self {
        Readings {
            backoff,
            by_printer: HashMap::new(),
        }
    }

    /// Il valore da mostrare: l'ultimo letto, anche scaduto (durante un
    /// intoppo), finché non è più vecchio di `STALE_LIMIT`. `None`: ancora
    /// da leggere (chi mostra tiene quello che sapeva già).
    pub(crate) fn value(&self, key: &str, now: Instant) -> Option<bool> {
        let r = self.by_printer.get(key)?;
        if r.missing {
            return Some(false);
        }
        let recent = |at: Instant| now.saturating_duration_since(at) <= STALE_LIMIT;
        match r.last {
            Some((value, at)) => Some(value && recent(at)),
            // Un intoppo dopo l'altro: oltre il limite, non si sa più niente
            None => (!recent(r.since)).then_some(false),
        }
    }

    /// Serve una lettura? Il pulsante Riprova (`Ask::Retry`) salta il valore
    /// fresco e la pausa, ma non più spesso di `manual_gap`.
    pub(crate) fn due(&self, key: &str, now: Instant, ask: Ask) -> bool {
        let Some(r) = self.by_printer.get(key) else {
            return true;
        };
        match ask {
            Ask::Auto => r.schedule.due(now),
            Ask::Retry | Ask::Cancel => r.schedule.manual_ok(now, self.backoff.manual_gap),
        }
    }

    /// Quante volte la stampante si è svegliata: una lettura chiesta prima e
    /// non ancora partita, se il numero cambia, non serve più.
    pub(crate) fn wakes(&self, key: &str) -> u64 {
        self.by_printer.get(key).map_or(0, |r| r.wakes)
    }

    /// Una lettura parte adesso, se serve ancora; il risultato va a `finish`.
    pub(crate) fn begin(&mut self, key: &str, now: Instant, ask: Ask) -> Option<Started> {
        if !self.due(key, now, ask) {
            return None;
        }
        let reading = self
            .by_printer
            .entry(key.to_owned())
            .or_insert_with(|| Reading::new(now));
        reading.schedule.attempt(now);
        Some(Started { wakes: reading.wakes })
    }

    /// Com'è andata la lettura partita con `begin`. Un valore o un intoppo
    /// letti mentre la stampante si svegliava non contano: vale il risveglio.
    pub(crate) fn finish(&mut self, key: &str, now: Instant, started: Started, read: Result<bool, Unread>) {
        let Some(r) = self.by_printer.get_mut(key) else {
            return;
        };
        // Il Riprova conta la pausa dalla fine: con richieste lunghe ripartirebbe subito
        r.schedule.attempt(now);
        match read {
            Ok(_) if r.wakes != started.wakes => r.schedule.clear_hitches(),
            Ok(value) => {
                r.last = Some((value, now));
                r.missing = false;
                r.schedule.answered(now, FRESH);
            }
            Err(Unread::Missing) => {
                r.last = None;
                r.missing = true;
                r.schedule.answered(now, MISSING_FRESH);
            }
            // Partita prima del risveglio: la stampante intanto lavora, non è un intoppo
            Err(Unread::Failed) if r.wakes != started.wakes => {}
            // La pausa del risveglio, se più lunga, resta
            Err(Unread::Failed) => {
                r.schedule.hitch(now, &self.backoff);
            }
        }
    }

    /// La stampante è sveglia (stampa, scansiona, è ferma con un problema):
    /// non è in risparmio, e per un minuto non si rilegge, perché nel
    /// frattempo lavora. Un "LEDM non c'è" o una pausa più lunga restano.
    pub(crate) fn woke(&mut self, key: &str, now: Instant) {
        let r = self
            .by_printer
            .entry(key.to_owned())
            .or_insert_with(|| Reading::new(now));
        r.wakes += 1;
        if r.missing {
            return;
        }
        r.last = Some((false, now));
        r.schedule.hold_until(now + FRESH);
    }
}

/// Quanto lo stato chiesto a mano aspetta la lettura di LEDM: oltre, dice
/// quello che sa e il valore nuovo arriva al giro dopo.
const MANUAL_WAIT: Duration = Duration::from_secs(2);

/// Il risparmio energetico delle stampanti, letto da LEDM senza far
/// aspettare lo stato.
pub(crate) struct PowerSave {
    /// La porta di LEDM (80; nelle prove un finto server). `None`: non si
    /// legge mai, come nelle prove che non lo usano
    port: Option<u16>,
    readings: Arc<Mutex<Readings>>,
    /// Le letture partite, che le prove aspettano con `settled`
    #[cfg(test)]
    pending: Mutex<Vec<tokio::task::JoinHandle<()>>>,
}

fn lock(readings: &Mutex<Readings>) -> MutexGuard<'_, Readings> {
    readings.lock().unwrap_or_else(|e| e.into_inner())
}

impl PowerSave {
    pub(crate) fn new(port: Option<u16>, backoff: Backoff) -> Self {
        PowerSave {
            port,
            readings: Arc::new(Mutex::new(Readings::new(backoff))),
            #[cfg(test)]
            pending: Mutex::new(Vec::new()),
        }
    }

    /// Il valore che si sa adesso (`None`: ancora da leggere). Se serve una
    /// lettura, parte a parte dalla coda della stampante (`queue`): un giro
    /// automatico non la aspetta, e il valore nuovo arriva al giro dopo; il
    /// Riprova (`ask`) la aspetta fino a `MANUAL_WAIT`.
    ///
    /// La lettura non parte, né subito né al suo turno, se `busy` dice che la
    /// stampante lavora o non risponde (una scansione, la stampa bloccata):
    /// LEDM la disturberebbe e basta. Al suo turno non parte neanche se nel
    /// frattempo la stampante si è svegliata.
    pub(crate) async fn current(
        &self,
        queue: &Arc<PrinterQueue>,
        printer: &Endpoint,
        ask: Ask,
        busy: impl Fn() -> bool + Send + Sync + 'static,
    ) -> Option<bool> {
        let Some(port) = self.port else {
            return Some(false);
        };
        let key = printer.host_key();
        let (value, due) = {
            let readings = lock(&self.readings);
            let now = Instant::now();
            (readings.value(&key, now), readings.due(&key, now, ask))
        };
        if !due || busy() {
            return value;
        }
        let seen = lock(&self.readings).wakes(&key);
        let target = Endpoint {
            port: Some(port),
            ..beside(printer)
        };
        let (queue, readings) = (queue.clone(), self.readings.clone());
        let (done, finished) = tokio::sync::oneshot::channel();
        let task_key = key.clone();
        let task = tokio::spawn(async move {
            queue
                .run(async |http| {
                    if busy() {
                        return;
                    }
                    // Al proprio turno: un'altra lettura può essere appena finita
                    let started = {
                        let mut readings = lock(&readings);
                        if readings.wakes(&task_key) != seen {
                            return;
                        }
                        readings.begin(&task_key, Instant::now(), ask)
                    };
                    let Some(started) = started else {
                        return;
                    };
                    let read = fetch_power_save(http, &target).await;
                    lock(&readings).finish(&task_key, Instant::now(), started, read);
                })
                .await;
            let _ = done.send(());
        });
        #[cfg(test)]
        self.pending.lock().unwrap().push(task);
        #[cfg(not(test))]
        drop(task);
        if ask == Ask::Auto {
            return value;
        }
        let _ = tokio::time::timeout(MANUAL_WAIT, finished).await;
        lock(&self.readings).value(&key, Instant::now())
    }

    /// La stampante si è svegliata, o le si è appena chiesto di lavorare.
    pub(crate) fn woke(&self, printer: &Endpoint) {
        lock(&self.readings).woke(&printer.host_key(), Instant::now());
    }

    /// A quell'indirizzo ora c'è un'altra stampante: di lei non si sa niente.
    pub(crate) fn replaced(&self, printer: &Endpoint) {
        lock(&self.readings).by_printer.remove(&printer.host_key());
    }

    /// Aspetta le letture partite (solo nelle prove).
    #[cfg(test)]
    pub(crate) async fn settled(&self) {
        loop {
            let tasks = std::mem::take(&mut *self.pending.lock().unwrap());
            if tasks.is_empty() {
                return;
            }
            for task in tasks {
                task.await.unwrap();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::fake_http::{FakeServer, Reply};

    // Risposte vere della OfficeJet 3830 (15/12/2026)
    const SCANNING: &str = include_str!("../tests/fixtures/ledm/officejet3830-status-scanning.xml");
    const POWER_SAVE: &str = include_str!("../tests/fixtures/ledm/officejet3830-status-power-save.xml");
    const READY: &str = include_str!("../tests/fixtures/ledm/officejet3830-status-ready.xml");
    // La stessa, modificata a mano: inPowerSave solo nello storico
    const ALERT_ONLY: &str = include_str!("../tests/fixtures/ledm/officejet3830-status-alert-only.xml");

    const QUICK: Backoff = Backoff {
        first: Duration::from_secs(15),
        max: Duration::from_secs(60),
        manual_gap: Duration::from_secs(10),
    };

    const SEC: Duration = Duration::from_secs(1);

    #[test]
    fn power_save_is_read_from_the_current_status() {
        assert_eq!(parse_power_save(POWER_SAVE), Ok(true));
        assert_eq!(parse_power_save(SCANNING), Ok(false));
        assert_eq!(parse_power_save(READY), Ok(false));
        assert_eq!(parse_power_save(ALERT_ONLY), Ok(false), "lo storico non conta");
    }

    /// Un documento d'altro tipo, anche scritto male: LEDM non c'è.
    #[test]
    fn another_document_means_no_ledm() {
        assert_eq!(parse_power_save("<html><body>EWS</body></html>"), Err(Unread::Missing));
        let html = "<!DOCTYPE html><html><body><br>EWS</body></html>";
        assert_eq!(parse_power_save(html), Err(Unread::Missing));
    }

    /// Un ProductStatusDyn che non si chiude (troncato: senza `Content-Length`
    /// sembra intero), o un documento fermo prima della radice: un intoppo,
    /// si riprova.
    #[test]
    fn an_unreadable_document_is_a_hitch() {
        let cut = &POWER_SAVE[..POWER_SAVE.len() / 2];
        assert_eq!(parse_power_save(cut), Err(Unread::Failed));
        assert_eq!(parse_power_save(&POWER_SAVE[..10]), Err(Unread::Failed));
        assert_eq!(parse_power_save("non è XML <"), Err(Unread::Failed));
    }

    /// Una risposta senza elementi (vuota, solo testo): LEDM non c'è.
    #[test]
    fn an_answer_without_elements_means_no_ledm() {
        assert_eq!(parse_power_save(""), Err(Unread::Missing));
        assert_eq!(parse_power_save("  \r\n"), Err(Unread::Missing));
        assert_eq!(parse_power_save("OK"), Err(Unread::Missing));
    }

    /// Chi risponde con un codice o un documento sbagliato LEDM non ce l'ha;
    /// un errore del server o il silenzio sono intoppi.
    #[tokio::test]
    async fn each_answer_is_either_no_ledm_or_a_hitch() {
        let client = crate::http::client_builder()
            .timeout(Duration::from_millis(300))
            .build()
            .unwrap();
        let cases = [
            (Reply::status(301), Err(Unread::Missing)),
            (Reply::status(401), Err(Unread::Missing)),
            (Reply::status(403), Err(Unread::Missing)),
            (Reply::status(404), Err(Unread::Missing)),
            (Reply::status(405), Err(Unread::Missing)),
            (Reply::ok("text/xml", b"<a>non chiuso".to_vec()), Err(Unread::Missing)),
            (
                Reply::ok("text/xml", b"<ProductStatusDyn><Status>".to_vec()),
                Err(Unread::Failed),
            ),
            // Troncato a metà, senza Content-Length: la connessione chiusa sembra la fine
            (
                Reply::Raw(
                    [
                        b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n",
                        &POWER_SAVE.as_bytes()[..1500],
                    ]
                    .concat(),
                ),
                Err(Unread::Failed),
            ),
            (Reply::ok("text/xml", vec![0xFF, 0xFE, b'<']), Err(Unread::Missing)),
            (Reply::ok("text/xml", vec![b' '; MAX_BYTES + 1]), Err(Unread::Missing)),
            (Reply::status(500), Err(Unread::Failed)),
            (Reply::status(503), Err(Unread::Failed)),
            (Reply::Silent, Err(Unread::Failed)),
            (Reply::Close, Err(Unread::Failed)),
            (Reply::ok("text/xml", POWER_SAVE.as_bytes().to_vec()), Ok(true)),
        ];
        for (reply, expected) in cases {
            let what = format!("{reply:?}").chars().take(60).collect::<String>();
            let server = FakeServer::start(reply).await;
            let target = Endpoint {
                port: Some(server.port),
                ..beside(&server.target())
            };
            assert_eq!(fetch_power_save(&client, &target).await, expected, "{what}");
            let paths: Vec<_> = server.stats.received().iter().map(|r| r.path.clone()).collect();
            assert_eq!(paths, ["/DevMgmt/ProductStatusDyn.xml"]);
        }
    }

    /// Nessuno in ascolto sulla porta: LEDM non c'è.
    #[tokio::test]
    async fn a_refused_connection_means_no_ledm() {
        let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = closed.local_addr().unwrap().port();
        drop(closed);
        let target = Endpoint {
            host: "127.0.0.1".into(),
            port: Some(port),
            path: None,
        };
        let read = fetch_power_save(&crate::http::client().unwrap(), &target).await;
        assert_eq!(read, Err(Unread::Missing));
    }

    /// Un errore dentro l'altro, come fanno reqwest e hyper.
    #[derive(Debug, thiserror::Error)]
    #[error("connessione non riuscita")]
    struct Wrapped(#[source] io::Error);

    #[test]
    fn only_a_refused_connection_counts_as_refused() {
        let refused_io = || io::Error::from(io::ErrorKind::ConnectionRefused);
        assert!(refused(&refused_io()));
        assert!(refused(&Wrapped(refused_io())));
        for kind in [
            io::ErrorKind::HostUnreachable,
            io::ErrorKind::NetworkUnreachable,
            io::ErrorKind::TimedOut,
        ] {
            assert!(!refused(&Wrapped(io::Error::from(kind))), "{kind:?}");
        }
    }

    /// Una lettura intera, da `begin` a `finish`, tutta adesso.
    fn read(r: &mut Readings, key: &str, now: Instant, ask: Ask, result: Result<bool, Unread>) {
        let started = r.begin(key, now, ask).expect("lettura non dovuta");
        r.finish(key, now, started, result);
    }

    #[test]
    fn nothing_read_yet_is_not_a_no() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        assert_eq!(r.value("hp", t0), None, "mai chiesto");
        let started = r.begin("hp", t0, Ask::Auto).unwrap();
        assert_eq!(r.value("hp", t0 + SEC), None, "lettura in corso");
        r.finish("hp", t0 + SEC, started, Err(Unread::Failed));
        assert_eq!(r.value("hp", t0 + 2 * SEC), None, "un intoppo non dice niente");
        assert_eq!(r.value("hp", t0 + STALE_LIMIT + SEC), Some(false), "ma non per sempre");
    }

    #[test]
    fn a_value_is_read_again_after_a_minute() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        read(&mut r, "hp", t0, Ask::Auto, Ok(true));
        assert_eq!(r.value("hp", t0 + 59 * SEC), Some(true));
        assert!(!r.due("hp", t0 + 59 * SEC, Ask::Auto));
        assert!(r.begin("hp", t0 + 59 * SEC, Ask::Auto).is_none());
        assert!(r.due("hp", t0 + FRESH, Ask::Auto));
        assert!(r.due("altra", t0, Ask::Auto), "ogni stampante per conto suo");
    }

    #[test]
    fn no_ledm_is_asked_again_after_half_an_hour() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        read(&mut r, "hp", t0, Ask::Auto, Err(Unread::Missing));
        assert_eq!(r.value("hp", t0), Some(false));
        assert!(!r.due("hp", t0 + 29 * 60 * SEC, Ask::Auto));
        assert!(r.due("hp", t0 + MISSING_FRESH, Ask::Auto));
    }

    #[test]
    fn after_a_hitch_the_wait_doubles_and_an_answer_resets_it() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        let mut now = t0;
        for wait in [15, 30, 60, 60] {
            read(&mut r, "hp", now, Ask::Auto, Err(Unread::Failed));
            assert!(!r.due("hp", now + (wait - 1) * SEC, Ask::Auto), "{wait} s");
            now += wait * SEC;
            assert!(r.due("hp", now, Ask::Auto), "{wait} s");
        }
        read(&mut r, "hp", now, Ask::Auto, Ok(false));
        read(&mut r, "hp", now + FRESH, Ask::Auto, Err(Unread::Failed));
        assert!(r.due("hp", now + FRESH + QUICK.first, Ask::Auto), "si riparte da capo");
    }

    /// Durante un intoppo resta l'ultimo valore, ma non per sempre.
    #[test]
    fn during_a_hitch_the_last_value_stays_for_five_minutes() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        read(&mut r, "hp", t0, Ask::Auto, Ok(true));
        read(&mut r, "hp", t0 + FRESH, Ask::Auto, Err(Unread::Failed));
        assert_eq!(r.value("hp", t0 + 4 * 60 * SEC), Some(true));
        assert_eq!(r.value("hp", t0 + STALE_LIMIT), Some(true));
        assert_eq!(r.value("hp", t0 + STALE_LIMIT + SEC), Some(false));
    }

    /// Il Riprova rilegge anche un valore fresco o durante la pausa, ma non
    /// più spesso di `manual_gap`.
    #[test]
    fn a_manual_check_reads_again_but_not_too_often() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        read(&mut r, "hp", t0, Ask::Auto, Ok(true));
        assert!(!r.due("hp", t0 + 9 * SEC, Ask::Retry));
        let then = t0 + QUICK.manual_gap;
        read(&mut r, "hp", then, Ask::Retry, Err(Unread::Failed));
        assert!(!r.due("hp", then + SEC, Ask::Auto));
        assert!(
            r.due("hp", then + QUICK.manual_gap, Ask::Retry),
            "anche durante la pausa"
        );
    }

    /// Sveglia: non è in risparmio, e per un minuto non si rilegge (lavora);
    /// un "LEDM non c'è" o una pausa più lunga dopo un intoppo restano.
    #[test]
    fn waking_up_says_awake_and_pauses_the_reads() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        let awake = t0 + SEC;
        read(&mut r, "letta", t0, Ask::Auto, Ok(true));
        read(&mut r, "assente", t0, Ask::Auto, Err(Unread::Missing));
        for _ in 0..4 {
            let now = r.by_printer.get("intoppo").map_or(t0, |i| i.schedule.due_at());
            read(&mut r, "intoppo", now, Ask::Auto, Err(Unread::Failed));
        }
        let hitch_ends = r.by_printer["intoppo"].schedule.due_at();
        for key in ["letta", "assente", "intoppo", "mai-letta"] {
            r.woke(key, awake);
            assert_eq!(r.value(key, awake), Some(false), "{key}");
        }
        assert!(!r.due("letta", awake + 59 * SEC, Ask::Auto));
        assert!(r.due("letta", awake + FRESH, Ask::Auto));
        assert!(!r.due("mai-letta", awake + 59 * SEC, Ask::Auto));
        assert!(!r.due("assente", awake + FRESH, Ask::Auto), "LEDM non c'è");
        assert_eq!(r.by_printer["intoppo"].schedule.due_at(), hitch_ends.max(awake + FRESH));
    }

    /// Una lettura partita prima del risveglio e finita dopo non riporta il
    /// risparmio: la stampante intanto lavora.
    #[test]
    fn a_read_from_before_waking_up_does_not_count() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        read(&mut r, "hp", t0, Ask::Auto, Ok(true));
        let started = r.begin("hp", t0 + FRESH, Ask::Auto).unwrap();
        r.woke("hp", t0 + FRESH + SEC);
        r.finish("hp", t0 + FRESH + 2 * SEC, started, Ok(true));
        assert_eq!(r.value("hp", t0 + FRESH + 2 * SEC), Some(false));
        assert!(
            !r.due("hp", t0 + FRESH + 30 * SEC, Ask::Auto),
            "la pausa del risveglio resta"
        );
    }

    /// Un intoppo di una lettura partita prima del risveglio non conta; uno
    /// dopo non accorcia la pausa del risveglio.
    #[test]
    fn a_hitch_does_not_shorten_the_pause_after_waking_up() {
        let t0 = Instant::now();
        let mut r = Readings::new(QUICK);
        read(&mut r, "hp", t0, Ask::Auto, Ok(true));
        let started = r.begin("hp", t0 + FRESH, Ask::Auto).unwrap();
        let awake = t0 + FRESH + SEC;
        r.woke("hp", awake);
        r.finish("hp", awake + SEC, started, Err(Unread::Failed));
        assert_eq!(
            r.by_printer["hp"].schedule.hitches(),
            0,
            "la lettura di prima non conta"
        );
        assert_eq!(r.by_printer["hp"].schedule.due_at(), awake + FRESH);

        // Il Riprova durante la pausa: l'intoppo conta, ma la pausa resta
        let retry = awake + SEC + QUICK.manual_gap;
        read(&mut r, "hp", retry, Ask::Retry, Err(Unread::Failed));
        assert_eq!(r.by_printer["hp"].schedule.hitches(), 1);
        assert_eq!(r.by_printer["hp"].schedule.due_at(), awake + FRESH);
        assert_eq!(r.value("hp", retry), Some(false));
    }
}
