//! Dettagli e manutenzione dal canale HP (LEDM, porta 80, come `ledm`):
//! cartucce, pagine stampate, rete, firmware, risparmio e spegnimento; e le
//! pagine interne della stampante (pulizia delle testine, allineamento,
//! pagina di prova).
//!
//! HP non documenta queste risorse: i nomi sono quelli delle HP che le
//! pubblicano, e non tutte le stampanti le hanno. Una risorsa che manca
//! (porta chiusa, 404, documento d'altro tipo, dato assente) è «non
//! disponibile», mai un errore. Un comando parte solo se la stampante lo
//! dichiara fra le sue pagine interne (`InternalPrintCap`): niente tentativi
//! a caso.
//!
//! Tutto passa dalla coda della stampante, come lo stato. I comandi passano
//! anche da `Activity`, che li esclude da stampa e scansione e tiene occupata
//! la stampante per il tempo che il comando le prende.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::AppState;
use crate::activity::Conflict;
use crate::endpoint::Endpoint;
use crate::http::read_body;
use crate::ledm::{self, LEDM, Unread};
use crate::queue::PrinterQueue;
use crate::schedule::Schedule;
use crate::stall::{Ask, Backoff};
use crate::xml::Node;

const CONSUMABLES: &str = "DevMgmt/ConsumableConfigDyn.xml";
const USAGE: &str = "DevMgmt/ProductUsageDyn.xml";
const CONFIG: &str = "DevMgmt/ProductConfigDyn.xml";
const ADAPTERS: &str = "IoMgmt/Adapters";
const PRINT_CAP: &str = "DevMgmt/InternalPrintCap.xml";
const PRINT_DYN: &str = "DevMgmt/InternalPrintDyn.xml";

/// Quanto valgono i dettagli letti: cambiano poco (le pagine stampate, ma
/// quelle si aggiornano dal pulsante).
const FRESH: Duration = Duration::from_secs(10 * 60);

/// Quanto vale «niente da leggere» (non è una HP, o non ha LEDM): come
/// `ledm::MISSING_FRESH`.
const MISSING_FRESH: Duration = Duration::from_secs(30 * 60);

/// Il corpo della risposta a un comando: di solito vuoto.
const MAX_REPLY: usize = 16 * 1024;

/// Una lettura dei dettagli: il valore, «non disponibile» (la stampante non
/// lo dice), o un intoppo (si riprova).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", content = "value", rename_all = "camelCase")]
pub(crate) enum Read<T> {
    Ok(T),
    Unavailable,
    Failed,
}

impl<T> Read<T> {
    /// Da un documento letto: `None` dal parser vuol dire dato assente.
    fn from(read: Result<Option<T>, Unread>) -> Self {
        match read {
            Ok(Some(value)) => Read::Ok(value),
            Ok(None) | Err(Unread::Missing) => Read::Unavailable,
            Err(Unread::Failed) => Read::Failed,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Cartridge {
    /// "black", "color" (tricromia) oppure "other", come `printer::Marker`
    pub(crate) kind: &'static str,
    /// Il numero da comprare ("302"), se la stampante lo dice
    pub(crate) number: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Network {
    /// "wifi" oppure "ethernet"
    pub(crate) kind: Option<&'static str>,
    /// Il nome della rete Wi-Fi
    pub(crate) ssid: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Firmware {
    pub(crate) version: String,
}

/// Un tempo di attesa della stampante: dopo quanti minuti, o mai.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Timer {
    After { minutes: u32 },
    Never,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PowerSettings {
    /// Dopo quanto va in risparmio energetico
    pub(crate) sleep: Option<Timer>,
    /// Dopo quanto si spegne da sola
    pub(crate) off: Option<Timer>,
}

/// I comandi di manutenzione: ciascuno è una pagina interna della stampante.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Command {
    /// Pulizia delle testine (stampa una pagina alla fine)
    Clean,
    /// Allineamento delle cartucce (stampa una pagina da controllare)
    Align,
    /// Pagina di prova della qualità di stampa
    TestPage,
}

impl Command {
    const ALL: [Command; 3] = [Command::Clean, Command::Align, Command::TestPage];

    /// Il nome della pagina interna in LEDM
    fn job_type(self) -> &'static str {
        match self {
            Command::Clean => "cleaningPage",
            Command::Align => "alignmentPage",
            Command::TestPage => "pqDiagnosticsPage",
        }
    }

    /// Quanto la stampante resta occupata: non dice quando ha finito, e una
    /// stampa o una scansione in mezzo la disturberebbero. Per eccesso.
    pub(crate) fn busy(self) -> Duration {
        match self {
            Command::Clean => Duration::from_secs(150),
            Command::Align => Duration::from_secs(90),
            Command::TestPage => Duration::from_secs(60),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Details {
    pub(crate) cartridges: Read<Vec<Cartridge>>,
    /// Pagine stampate dalla prima accensione
    pub(crate) pages: Read<u32>,
    pub(crate) network: Read<Network>,
    pub(crate) firmware: Read<Firmware>,
    pub(crate) power: Read<PowerSettings>,
    /// I comandi che la stampante dichiara
    pub(crate) commands: Read<Vec<Command>>,
}

impl Details {
    /// Niente da leggere: la stampante non ha LEDM (o le prove non lo usano).
    fn unavailable() -> Details {
        Details {
            cartridges: Read::Unavailable,
            pages: Read::Unavailable,
            network: Read::Unavailable,
            firmware: Read::Unavailable,
            power: Read::Unavailable,
            commands: Read::Unavailable,
        }
    }

    /// Almeno una lettura è riuscita o ha detto «non disponibile»: la
    /// stampante risponde.
    fn answered(&self) -> bool {
        !(self.cartridges.failed()
            && self.pages.failed()
            && self.network.failed()
            && self.firmware.failed()
            && self.power.failed()
            && self.commands.failed())
    }

    /// Almeno una lettura è stata un intoppo.
    fn any_failed(&self) -> bool {
        self.cartridges.failed()
            || self.pages.failed()
            || self.network.failed()
            || self.firmware.failed()
            || self.power.failed()
            || self.commands.failed()
    }

    /// Dove questa lettura ha avuto un intoppo, il valore di quella prima.
    fn keep_known(&mut self, known: &Details) {
        fn keep<T: Clone>(read: &mut Read<T>, known: &Read<T>) {
            if read.failed() {
                *read = known.clone();
            }
        }
        keep(&mut self.cartridges, &known.cartridges);
        keep(&mut self.pages, &known.pages);
        keep(&mut self.network, &known.network);
        keep(&mut self.firmware, &known.firmware);
        keep(&mut self.power, &known.power);
        keep(&mut self.commands, &known.commands);
    }
}

impl<T> Read<T> {
    fn failed(&self) -> bool {
        matches!(self, Read::Failed)
    }
}

/// Perché i dettagli non si sono letti o un comando non è partito.
#[derive(Debug, thiserror::Error)]
pub(crate) enum MaintenanceError {
    #[error(transparent)]
    Conflict(#[from] Conflict),
    /// Non risponde: si riprova fra `retry_in`
    #[error("la stampante non risponde")]
    Waiting { retry_in: Duration },
    /// Lavora (vedi `AppState::printer_details`), o ha risposto «occupata»
    #[error("la stampante è occupata: riprova tra poco")]
    Busy,
    #[error("questa stampante non lo permette dall'app")]
    Unavailable,
    /// La stampante ha risposto con un errore
    #[error("la stampante non l'ha accettato (risposta HTTP {0})")]
    Refused(u16),
    /// La richiesta è partita ma la risposta no: il comando può essere
    /// partito, e la stampante resta occupata per `busy`
    #[error("la stampante non ha risposto: il comando potrebbe essere partito lo stesso")]
    Unsure { busy: Duration },
}

impl MaintenanceError {
    pub(crate) fn kind(&self) -> &'static str {
        match self {
            MaintenanceError::Conflict(c) => c.kind(),
            MaintenanceError::Waiting { .. } => "unreachable",
            MaintenanceError::Busy => "busy",
            MaintenanceError::Unavailable => "unavailable",
            MaintenanceError::Refused(_) => "refused",
            MaintenanceError::Unsure { .. } => "unsure",
        }
    }
}

/// Quello che si sa dei dettagli di una stampante.
struct Known {
    /// L'ultima lettura, e fino a quando è fresca
    details: Option<(Details, Instant)>,
    /// L'ultimo giro non ha avuto nessuna risposta: durante la pausa lo si
    /// dice ancora, invece di rendere i valori vecchi come se fossero nuovi
    silent: bool,
    /// Giri falliti di fila, pausa dopo un intoppo e ultimo tentativo finito
    /// (per la pausa del pulsante Aggiorna)
    schedule: Schedule,
}

impl Known {
    fn new(now: Instant) -> Self {
        Known {
            details: None,
            silent: false,
            schedule: Schedule::new(now),
        }
    }
}

/// Dettagli e comandi di manutenzione, per stampante.
pub(crate) struct Maintenance {
    /// La porta di LEDM (80; nelle prove un finto server). `None`: tutto
    /// «non disponibile», senza richieste
    port: Option<u16>,
    backoff: Backoff,
    known: Mutex<HashMap<String, Known>>,
}

impl Maintenance {
    pub(crate) fn new(port: Option<u16>, backoff: Backoff) -> Self {
        Maintenance {
            port,
            backoff,
            known: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<String, Known>> {
        self.known.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// I dettagli ancora freschi, o `None` se serve una lettura. Durante la
    /// pausa dopo un intoppo, l'attesa che resta (`Err`); il pulsante
    /// Aggiorna (`Ask::Retry`) salta il valore fresco e la pausa, ma non più
    /// spesso di `manual_gap`.
    fn cached(&self, key: &str, now: Instant, ask: Ask) -> Result<Option<Details>, Duration> {
        let known = self.lock();
        let Some(k) = known.get(key) else {
            return Ok(None);
        };
        let fresh = k.details.as_ref().filter(|(_, until)| now < *until);
        let gap = self.backoff.manual_gap;
        match ask {
            Ask::Auto if !k.schedule.due(now) => match &k.details {
                Some((details, _)) if !k.silent => Ok(Some(details.clone())),
                // Qui la pausa c'è solo dopo un intoppo
                _ => Err(k.schedule.pause(now).unwrap_or(Duration::ZERO)),
            },
            Ask::Auto => Ok(fresh.map(|(d, _)| d.clone())),
            _ if k.schedule.manual_ok(now, gap) => Ok(None),
            // Un Aggiorna dopo l'altro: si tiene quello che si sa
            _ => match &k.details {
                Some((details, _)) => Ok(Some(details.clone())),
                None => Err(k.schedule.manual_wait(now, gap)),
            },
        }
    }

    /// Com'è andato un giro di letture. Con un intoppo i valori buoni del
    /// giro prima restano (un tempo scaduto non cancella quello che si sa),
    /// il risultato non è fresco e si rilegge dopo la pausa.
    fn finish(&self, key: &str, now: Instant, mut details: Details) -> Result<Details, MaintenanceError> {
        let mut known = self.lock();
        let k = known.entry(key.to_owned()).or_insert_with(|| Known::new(now));
        k.schedule.attempt(now);
        if !details.any_failed() {
            k.silent = false;
            k.schedule.answered(now, Duration::ZERO);
            // Senza niente da leggere (non è una HP) si riprova di rado
            let fresh = if details == Details::unavailable() {
                MISSING_FRESH
            } else {
                FRESH
            };
            k.details = Some((details.clone(), now + fresh));
            return Ok(details);
        }
        let retry_in = k.schedule.hitch(now, &self.backoff);
        let answered = details.answered();
        k.silent = !answered;
        if let Some((known, _)) = &k.details {
            details.keep_known(known);
        }
        if details.answered() {
            k.details = Some((details.clone(), now));
        }
        if answered {
            Ok(details)
        } else {
            Err(MaintenanceError::Waiting { retry_in })
        }
    }

    /// Un intoppo di un comando: come per le letture, si aspetta prima di
    /// chiedere ancora (vedi [`Maintenance::pause`]).
    fn hitch(&self, key: &str) -> MaintenanceError {
        let now = Instant::now();
        let mut known = self.lock();
        let k = known.entry(key.to_owned()).or_insert_with(|| Known::new(now));
        let retry_in = k.schedule.hitch(now, &self.backoff);
        MaintenanceError::Waiting { retry_in }
    }

    /// La pausa che resta dopo un intoppo, se c'è.
    fn pause(&self, key: &str, now: Instant) -> Option<Duration> {
        let known = self.lock();
        known.get(key)?.schedule.pause(now)
    }

    /// Dopo un comando le pagine stampate e le cartucce cambiano.
    /// Il comando è partito: la stampante ha risposto, quindi anche la pausa
    /// dopo un intoppo è finita.
    fn forget(&self, key: &str) {
        if let Some(k) = self.lock().get_mut(key) {
            k.details = None;
            k.silent = false;
            k.schedule.reset(Instant::now());
        }
    }

    /// A quell'indirizzo ora c'è un'altra stampante: di lei non si sa niente.
    pub(crate) fn replaced(&self, printer: &Endpoint) {
        self.lock().remove(&printer.host_key());
    }

    /// I dettagli della stampante, letti dalla coda (`queue`) se non sono
    /// freschi. Niente letture mentre `busy` dice che la stampante lavora o
    /// non risponde alla stampa: allora si tiene quello che si sa.
    pub(crate) async fn details(
        &self,
        queue: &PrinterQueue,
        printer: &Endpoint,
        ask: Ask,
        busy: impl Fn() -> bool,
    ) -> Result<Details, MaintenanceError> {
        let Some(port) = self.port else {
            return Ok(Details::unavailable());
        };
        let key = printer.host_key();
        let waiting = |retry_in| MaintenanceError::Waiting { retry_in };
        if let Some(details) = self.cached(&key, Instant::now(), ask).map_err(waiting)? {
            return Ok(details);
        }
        let reads = Reads {
            maintenance: self,
            queue,
            key: &key,
            ask,
            busy: &busy,
        };
        match reads.all(printer, port).await {
            Ok(details) => self.finish(&key, Instant::now(), details),
            Err(Stop::Known(details)) => Ok(*details),
            Err(Stop::Waiting(retry_in)) => Err(waiting(retry_in)),
            Err(Stop::Busy) => self
                .lock()
                .get(&key)
                .and_then(|k| k.details.as_ref().map(|(d, _)| d.clone()))
                .ok_or(MaintenanceError::Busy),
        }
    }

    /// Fa partire un comando di manutenzione, se la stampante lo dichiara.
    /// Accettato (o forse partito), la stampante resta occupata per
    /// `Command::busy`: stampa e scansione aspettano.
    pub(crate) async fn run(
        &self,
        state: &AppState,
        printer: &Endpoint,
        command: Command,
    ) -> Result<(), MaintenanceError> {
        let Some(port) = self.port else {
            return Err(MaintenanceError::Unavailable);
        };
        let key = printer.host_key();
        if let Some(retry_in) = self.pause(&key, Instant::now()) {
            return Err(MaintenanceError::Waiting { retry_in });
        }
        let turn = state.activity.enter_maintenance()?;
        // La stampa non ha più risposto: non risponde, e si riprova dopo
        let stalled = || {
            state
                .stalls
                .waiting_for(&printer.stall_key())
                .then_some(MaintenanceError::Waiting {
                    retry_in: self.backoff.first,
                })
        };
        if let Some(err) = stalled() {
            return Err(err);
        }
        let sent = state
            .printer
            .run(async |http| {
                // Al proprio turno: la stampa può essersi bloccata nel frattempo
                if let Some(err) = stalled() {
                    return Err(err);
                }
                let declared = read(http, printer, port, PRINT_CAP, "InternalPrintCap", parse_commands).await;
                match declared {
                    Read::Ok(commands) if commands.contains(&command) => {}
                    Read::Ok(_) | Read::Unavailable => return Err(MaintenanceError::Unavailable),
                    Read::Failed => return Err(self.hitch(&key)),
                }
                post(http, &url(printer, port, PRINT_DYN), command)
                    .await
                    .map_err(|e| match e {
                        MaintenanceError::Waiting { .. } => self.hitch(&key),
                        e => e,
                    })
            })
            .await;
        if let Ok(()) | Err(MaintenanceError::Unsure { .. }) = sent {
            turn.keep(command.busy());
            self.forget(&key);
            // La stampante si sveglia per il comando: il risparmio letto non vale più
            state.power_save.woke(printer);
        }
        sent
    }
}

/// Perché un giro di letture si è fermato prima della fine.
enum Stop {
    /// Un altro giro ha finito mentre questo aspettava il turno
    Known(Box<Details>),
    /// La pausa dopo un intoppo di un altro giro
    Waiting(Duration),
    /// La stampante si è messa a lavorare
    Busy,
}

/// Un giro di letture: una risorsa per turno di coda, così stampa e
/// scansione non aspettano tutto il giro. A ogni turno si guarda di nuovo se
/// la stampante lavora, e se un altro giro ha appena finito.
///
/// Due giri partiti insieme (due `printer_details` in contemporanea) si
/// alternano nella coda e fanno ognuno tutte le sue GET: il secondo si ferma
/// solo dopo che il primo ha finito del tutto. È raro (li chiedono la
/// pagina Stampanti, con `usePrinterDetails`, e fuori da lei `useCartridges`,
/// una volta per stampante: insieme solo entrando o uscendo a metà di un giro); se
/// servisse, un giro in corso per stampante da condividere.
struct Reads<'a, B> {
    maintenance: &'a Maintenance,
    queue: &'a PrinterQueue,
    key: &'a str,
    ask: Ask,
    busy: &'a B,
}

impl<B: Fn() -> bool> Reads<'_, B> {
    /// Una lettura al suo turno. Dopo un intoppo (`after` fallita) le altre
    /// non si tentano: la stampante non risponde bene, e ogni richiesta la
    /// carica.
    async fn turn<P, T>(
        &self,
        after: &Read<P>,
        fetch: impl AsyncFnOnce(&reqwest::Client) -> Read<T>,
    ) -> Result<Read<T>, Stop> {
        if after.failed() {
            return Ok(Read::Failed);
        }
        self.queue
            .run(async |http| {
                let cached = self.maintenance.cached(self.key, Instant::now(), self.ask);
                if let Some(details) = cached.map_err(Stop::Waiting)? {
                    return Err(Stop::Known(Box::new(details)));
                }
                if (self.busy)() {
                    return Err(Stop::Busy);
                }
                Ok(fetch(http).await)
            })
            .await
    }

    /// Tutte le letture, una dopo l'altra.
    async fn all(&self, printer: &Endpoint, port: u16) -> Result<Details, Stop> {
        let first: Read<()> = Read::Unavailable;
        let cartridges = self
            .turn(&first, async |http| {
                read(
                    http,
                    printer,
                    port,
                    CONSUMABLES,
                    "ConsumableConfigDyn",
                    parse_cartridges,
                )
                .await
            })
            .await?;
        let pages = self
            .turn(&cartridges, async |http| {
                read(http, printer, port, USAGE, "ProductUsageDyn", parse_pages).await
            })
            .await?;
        let config = self
            .turn(&pages, async |http| {
                read(http, printer, port, CONFIG, "ProductConfigDyn", parse_config).await
            })
            .await?;
        let network = self
            .turn(&config, async |http| {
                read(http, printer, port, ADAPTERS, "Adapters", parse_network).await
            })
            .await?;
        let commands = self
            .turn(&network, async |http| {
                read(http, printer, port, PRINT_CAP, "InternalPrintCap", parse_commands).await
            })
            .await?;
        let (firmware, power) = match config {
            Read::Ok((firmware, power)) => (Read::from(Ok(firmware)), Read::from(Ok(power))),
            Read::Unavailable => (Read::Unavailable, Read::Unavailable),
            Read::Failed => (Read::Failed, Read::Failed),
        };
        Ok(Details {
            cartridges,
            pages,
            network,
            firmware,
            power,
            commands,
        })
    }
}

fn url(printer: &Endpoint, port: u16, path: &str) -> String {
    Endpoint {
        host: printer.host.clone(),
        port: Some(port),
        path: Some(path.into()),
    }
    .base_url("http", &LEDM)
}

/// Una risorsa: il documento con quella radice, poi il parser.
async fn read<T>(
    client: &reqwest::Client,
    printer: &Endpoint,
    port: u16,
    path: &str,
    root: &str,
    parse: impl Fn(Node) -> Option<T>,
) -> Read<T> {
    let text = ledm::get(client, url(printer, port, path)).await;
    Read::from(text.and_then(|text| {
        let doc = ledm::document(&text, root)?;
        Ok(parse(doc.root()))
    }))
}

/// Il comando come lo vuole `InternalPrintDyn`.
fn command_body(command: Command) -> String {
    format!(
        concat!(
            r#"<?xml version="1.0" encoding="UTF-8"?>"#,
            r#"<ipdyn:InternalPrintDyn xmlns:ipdyn="http://www.hp.com/schemas/imaging/con/ledm/internalprintdyn/2008/03/21">"#,
            "<ipdyn:JobType>{}</ipdyn:JobType>",
            "</ipdyn:InternalPrintDyn>"
        ),
        command.job_type()
    )
}

/// Manda il comando. Il corpo della risposta si legge fino in fondo, come in
/// `http::get_text`, perché la stampante chiuda e il posto si liberi.
async fn post(client: &reqwest::Client, url: &str, command: Command) -> Result<(), MaintenanceError> {
    let response = client
        .post(url)
        .header("Content-Type", "text/xml")
        .body(command_body(command))
        .send()
        .await
        .map_err(|e| {
            if e.is_connect() {
                // Non è arrivata: non è partito niente
                MaintenanceError::Waiting {
                    retry_in: Duration::ZERO,
                }
            } else {
                MaintenanceError::Unsure { busy: command.busy() }
            }
        })?;
    let status = response.status().as_u16();
    let _ = read_body(response, MAX_REPLY).await;
    match status {
        200..=299 => Ok(()),
        // Occupata (sta già stampando una pagina interna, o è ferma)
        409 | 503 => Err(MaintenanceError::Busy),
        // La risorsa non c'è, o non accetta comandi
        300..=399 | 404 | 405 | 501 => Err(MaintenanceError::Unavailable),
        _ => Err(MaintenanceError::Refused(status)),
    }
}

/// Il testo del primo discendente con quel nome.
fn find<'a>(node: Node<'a>, name: &str) -> Option<&'a str> {
    node.descendants().find(|n| n.name() == name).and_then(|n| n.text())
}

/// Le cartucce d'inchiostro, dalle voci `ConsumableInfo`. Le testine e gli
/// altri materiali (`ConsumableTypeEnum` diverso da `ink`) non contano.
fn parse_cartridges(root: Node) -> Option<Vec<Cartridge>> {
    let cartridges: Vec<Cartridge> = root
        .descendants()
        .filter(|n| n.name() == "ConsumableInfo")
        .filter(|info| find(*info, "ConsumableTypeEnum").is_none_or(|t| t.eq_ignore_ascii_case("ink")))
        .filter_map(|info| {
            let kind = match find(info, "ConsumableLabelCode")? {
                "K" => "black",
                "CMY" => "color",
                _ => "other",
            };
            Some(Cartridge {
                kind,
                number: find(info, "ConsumableSelectibilityNumber").map(String::from),
            })
        })
        .collect();
    (!cartridges.is_empty()).then_some(cartridges)
}

/// `TotalImpressions` della stampa (`PrinterSubunit`), se c'è; altrimenti il
/// primo del documento.
fn parse_pages(root: Node) -> Option<u32> {
    let printer = root.descendants().find(|n| n.name() == "PrinterSubunit");
    printer
        .and_then(|p| find(p, "TotalImpressions"))
        .or_else(|| find(root, "TotalImpressions"))
        .and_then(|t| t.parse().ok())
}

/// Firmware e impostazioni di risparmio: stanno nello stesso documento.
fn parse_config(root: Node) -> Option<(Option<Firmware>, Option<PowerSettings>)> {
    Some((parse_firmware(root), parse_power(root)))
}

/// La versione del firmware: `Version/Revision`.
fn parse_firmware(root: Node) -> Option<Firmware> {
    let version = root.descendants().find(|n| n.name() == "Version")?;
    Some(Firmware {
        version: find(version, "Revision")?.to_string(),
    })
}

/// Dopo quanto va in risparmio e dopo quanto si spegne. I nomi cambiano da
/// un modello all'altro: si prende il primo che c'è.
fn parse_power(root: Node) -> Option<PowerSettings> {
    let timer = |names: &[&str]| names.iter().find_map(|name| find(root, name)).and_then(parse_timer);
    let settings = PowerSettings {
        sleep: timer(&["SleepTime", "SleepTimeout", "PowerSaveTimeout"]),
        off: timer(&["AutoOffTime", "AutoOffTimeout", "PowerOffTimeout"]),
    };
    (settings.sleep.is_some() || settings.off.is_some()).then_some(settings)
}

/// "15" (minuti), "fifteenMinutes", "twoHours", "never".
fn parse_timer(text: &str) -> Option<Timer> {
    if let Ok(minutes) = text.parse() {
        return Some(Timer::After { minutes });
    }
    let lower = text.to_ascii_lowercase();
    if ["never", "disabled", "off", "none"].contains(&lower.as_str()) {
        return Some(Timer::Never);
    }
    let unit = |plural: &str, minutes: u32| {
        let singular = &plural[..plural.len() - 1];
        let amount = lower.strip_suffix(plural).or_else(|| lower.strip_suffix(singular));
        amount.map(|amount| (amount, minutes))
    };
    let (amount, unit) = unit("minutes", 1).or_else(|| unit("hours", 60))?;
    const WORDS: [(&str, u32); 12] = [
        ("one", 1),
        ("two", 2),
        ("three", 3),
        ("four", 4),
        ("five", 5),
        ("eight", 8),
        ("ten", 10),
        ("twelve", 12),
        ("fifteen", 15),
        ("twenty", 20),
        ("thirty", 30),
        ("sixty", 60),
    ];
    let n = amount
        .parse()
        .ok()
        .or_else(|| WORDS.iter().find(|(word, _)| *word == amount).map(|(_, n)| *n))?;
    Some(Timer::After {
        minutes: n.checked_mul(unit)?,
    })
}

/// La rete: l'adattatore collegato (`IsConnected`), o l'unico che c'è.
fn parse_network(root: Node) -> Option<Network> {
    let adapters: Vec<Node> = root.descendants().filter(|n| n.name() == "Adapter").collect();
    let adapter = match adapters.as_slice() {
        [only] => *only,
        many => *many
            .iter()
            .find(|a| find(**a, "IsConnected").is_some_and(|t| t.eq_ignore_ascii_case("true")))?,
    };
    let kind = find(adapter, "DeviceConnectivityPortType").and_then(|t| {
        let t = t.to_ascii_lowercase();
        if t.contains("wifi") || t.contains("wireless") {
            Some("wifi")
        } else if t.contains("ethernet") || t.contains("wired") {
            Some("ethernet")
        } else {
            None
        }
    });
    let ssid = find(adapter, "SSID").map(ssid_text);
    (kind.is_some() || ssid.is_some()).then_some(Network { kind, ssid })
}

/// Alcune HP scrivono il nome della rete in esadecimale ("4D79..."): se lo
/// è, e diventa testo leggibile, lo si decodifica. Il rischio: una rete che
/// si chiama davvero con sole cifre esadecimali ("CAFE01") può diventare un
/// altro testo, se per caso è UTF-8 leggibile. Il nome arriva dalla rete:
/// niente caratteri di controllo o invisibili (che cambiano il verso del
/// testo), e al massimo 32 byte, come un vero SSID.
fn ssid_text(text: &str) -> String {
    let hidden =
        |c: char| c.is_control() || ('\u{200B}'..='\u{200F}').contains(&c) || ('\u{202A}'..='\u{202E}').contains(&c);
    let hex = text.len() >= 2 && text.len().is_multiple_of(2) && text.bytes().all(|b| b.is_ascii_hexdigit());
    let decoded = hex
        .then(|| {
            (0..text.len())
                .step_by(2)
                .map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok())
                .collect::<Option<Vec<u8>>>()
        })
        .flatten()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .filter(|s| !s.chars().any(hidden));
    let name = decoded.as_deref().unwrap_or(text);
    let mut shown = String::new();
    for c in name.chars().filter(|c| !hidden(*c)) {
        if shown.len() + c.len_utf8() > 32 {
            break;
        }
        shown.push(c);
    }
    shown
}

/// I comandi fra le pagine interne dichiarate (gli elementi `JobType`).
fn parse_commands(root: Node) -> Option<Vec<Command>> {
    let declared: Vec<&str> = root
        .descendants()
        .filter(|n| n.name() == "JobType")
        .filter_map(|n| n.text())
        .collect();
    Some(
        Command::ALL
            .into_iter()
            .filter(|c| declared.contains(&c.job_type()))
            .collect(),
    )
}

impl AppState {
    /// I dettagli della stampante (vedi [`Maintenance::details`]).
    /// Oltre a quando LEDM aspetta, anche durante una stampa: le letture
    /// sono molte, e una pagina in arrivo non deve aspettarle.
    pub(crate) async fn printer_details(&self, target: &Endpoint, manual: bool) -> Result<Details, MaintenanceError> {
        let ask = if manual { Ask::Retry } else { Ask::Auto };
        let busy = self.busy_for_ledm(target);
        let busy = || busy() || self.activity.printing();
        self.maintenance.details(&self.printer, target, ask, busy).await
    }

    /// Un comando di manutenzione (vedi [`Maintenance::run`]).
    pub(crate) async fn run_maintenance(&self, target: &Endpoint, command: Command) -> Result<(), MaintenanceError> {
        self.maintenance.run(self, target, command).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::fake_http::{FakeServer, Reply, Router};
    use std::sync::Arc;

    // Costruite a mano, da sostituire con le risposte vere (vedi i file)
    const CONSUMABLES_XML: &str = include_str!("../tests/fixtures/ledm/handmade-consumables.xml");
    const USAGE_XML: &str = include_str!("../tests/fixtures/ledm/handmade-usage.xml");
    const CONFIG_XML: &str = include_str!("../tests/fixtures/ledm/handmade-config.xml");
    const ADAPTERS_XML: &str = include_str!("../tests/fixtures/ledm/handmade-adapters.xml");
    const PRINT_CAP_XML: &str = include_str!("../tests/fixtures/ledm/handmade-internalprint-cap.xml");

    fn client() -> reqwest::Client {
        crate::http::client_builder()
            .timeout(Duration::from_millis(400))
            .build()
            .unwrap()
    }

    fn xml(text: &'static str) -> Reply {
        Reply::ok("text/xml", text.as_bytes().to_vec())
    }

    /// La stampante finta: ogni risorsa al suo posto, i comandi con `command`.
    fn printer(command: Reply) -> Router {
        Router::new()
            .route(&format!("/{CONSUMABLES}"), xml(CONSUMABLES_XML))
            .route(&format!("/{USAGE}"), xml(USAGE_XML))
            .route(&format!("/{CONFIG}"), xml(CONFIG_XML))
            .route(&format!("/{ADAPTERS}"), xml(ADAPTERS_XML))
            .route(&format!("/{PRINT_CAP}"), xml(PRINT_CAP_XML))
            .route(&format!("/{PRINT_DYN}"), command)
    }

    async fn app(server: &FakeServer) -> (AppState, Endpoint) {
        (AppState::new(client(), Some(server.port)), server.target())
    }

    fn parsed<T>(text: &str, root: &str, parse: fn(Node) -> Option<T>) -> Option<T> {
        parse(ledm::document(text, root).ok()?.root())
    }

    #[test]
    fn the_documents_are_read() {
        let cartridges = parsed(CONSUMABLES_XML, "ConsumableConfigDyn", parse_cartridges).unwrap();
        let number = Some("302".to_string());
        assert_eq!(
            cartridges,
            [
                Cartridge {
                    kind: "black",
                    number: number.clone(),
                },
                Cartridge { kind: "color", number },
            ],
            "le testine non sono cartucce"
        );
        assert_eq!(
            parsed(USAGE_XML, "ProductUsageDyn", parse_pages),
            Some(1284),
            "quelle stampate, non scansionate"
        );
        let (firmware, power) = parsed(CONFIG_XML, "ProductConfigDyn", parse_config).unwrap();
        assert_eq!(
            firmware,
            Some(Firmware {
                version: "FIRMWARE0001".into(),
            })
        );
        assert_eq!(
            power,
            Some(PowerSettings {
                sleep: Some(Timer::After { minutes: 15 }),
                off: Some(Timer::After { minutes: 120 })
            })
        );
        assert_eq!(
            parsed(ADAPTERS_XML, "Adapters", parse_network),
            Some(Network {
                kind: Some("wifi"),
                ssid: Some("Wi-Fi di casa".into())
            }),
            "l'adattatore collegato, col nome decodificato"
        );
        assert_eq!(
            parsed(PRINT_CAP_XML, "InternalPrintCap", parse_commands),
            Some(Command::ALL.to_vec())
        );
    }

    /// Un documento giusto senza il dato: non disponibile.
    #[test]
    fn a_document_without_the_value_has_nothing() {
        let empty = |root: &str| format!("<x:{root} xmlns:x=\"urn:x\"><x:Other>1</x:Other></x:{root}>");
        assert_eq!(
            parsed(&empty("ConsumableConfigDyn"), "ConsumableConfigDyn", parse_cartridges),
            None
        );
        assert_eq!(parsed(&empty("ProductUsageDyn"), "ProductUsageDyn", parse_pages), None);
        assert_eq!(
            parsed(&empty("ProductConfigDyn"), "ProductConfigDyn", parse_firmware),
            None
        );
        assert_eq!(
            parsed(&empty("ProductConfigDyn"), "ProductConfigDyn", parse_power),
            None
        );
        assert_eq!(parsed(&empty("Adapters"), "Adapters", parse_network), None);
        assert_eq!(
            parsed(&empty("InternalPrintCap"), "InternalPrintCap", parse_commands),
            Some(vec![])
        );
        // Due adattatori, nessuno dice se è collegato: non si sa quale
        let two = "<Adapters><Adapter><DeviceConnectivityPortType>wifi</DeviceConnectivityPortType></Adapter>\
                   <Adapter><DeviceConnectivityPortType>ethernet</DeviceConnectivityPortType></Adapter></Adapters>";
        assert_eq!(parsed(two, "Adapters", parse_network), None);
    }

    #[test]
    fn timers_in_every_form() {
        let after = |minutes| Some(Timer::After { minutes });
        assert_eq!(parse_timer("15"), after(15));
        assert_eq!(parse_timer("fifteenMinutes"), after(15));
        assert_eq!(parse_timer("oneHour"), after(60));
        assert_eq!(parse_timer("twoHours"), after(120));
        assert_eq!(parse_timer("8hours"), after(480));
        assert_eq!(parse_timer("never"), Some(Timer::Never));
        assert_eq!(parse_timer("Disabled"), Some(Timer::Never));
        assert_eq!(parse_timer("someday"), None);
        assert_eq!(parse_timer("manyHours"), None);
        assert_eq!(
            parse_timer("99999999hours"),
            None,
            "troppi minuti: niente, non un numero sbagliato"
        );
    }

    #[test]
    fn ssid_in_hex_or_plain() {
        assert_eq!(ssid_text("57692D46692064692063617361"), "Wi-Fi di casa");
        assert_eq!(ssid_text("Casa Rossi"), "Casa Rossi");
        assert_eq!(ssid_text("CAFE"), "CAFE", "non diventa testo: resta com'è");
        assert_eq!(ssid_text("0A0B"), "0A0B", "caratteri di controllo: resta com'è");
        assert_eq!(
            ssid_text("Casa\u{202E}issoR"),
            "CasaissoR",
            "niente caratteri che girano il testo"
        );
        assert_eq!(ssid_text("Rete\u{200B}"), "Rete");
        assert_eq!(ssid_text(&"é".repeat(20)), "é".repeat(16), "al massimo 32 byte");
    }

    /// Tutto letto, una risorsa alla volta; poi i dettagli freschi bastano.
    #[tokio::test]
    async fn details_are_read_once_and_kept() {
        let server = FakeServer::start(printer(Reply::status(500))).await;
        let (state, target) = app(&server).await;
        let details = state.printer_details(&target, false).await.unwrap();
        assert!(matches!(details.cartridges, Read::Ok(ref c) if c.len() == 2));
        assert_eq!(details.pages, Read::Ok(1284));
        assert!(matches!(details.network, Read::Ok(_)));
        assert!(matches!(details.firmware, Read::Ok(_)));
        assert!(matches!(details.power, Read::Ok(_)));
        assert_eq!(details.commands, Read::Ok(Command::ALL.to_vec()));
        assert_eq!(server.stats.requests(), 5);
        assert_eq!(server.stats.max_concurrent(), 1);
        assert!(server.stats.log().iter().all(|line| line.starts_with("GET ")));

        assert_eq!(state.printer_details(&target, false).await.unwrap(), details);
        assert_eq!(server.stats.requests(), 5, "freschi: nessuna richiesta");
        // Il pulsante Aggiorna rilegge (la pausa conta dall'ultimo tentativo)
        state
            .maintenance
            .lock()
            .get_mut(&target.host_key())
            .unwrap()
            .schedule
            .forget_attempt();
        state.printer_details(&target, true).await.unwrap();
        assert_eq!(server.stats.requests(), 10);
    }

    /// Un'altra stampante allo stesso indirizzo: i dettagli si rileggono.
    #[tokio::test]
    async fn another_printer_does_not_keep_the_details() {
        let server = FakeServer::start(printer(Reply::status(500))).await;
        let (state, target) = app(&server).await;
        state.answered_by(&target, "a");
        state.printer_details(&target, false).await.unwrap();
        state.answered_by(&target, "a");
        state.printer_details(&target, false).await.unwrap();
        assert_eq!(server.stats.requests(), 5, "la stessa: freschi");
        state.answered_by(&target, "b");
        state.printer_details(&target, false).await.unwrap();
        assert_eq!(server.stats.requests(), 10);
    }

    /// Una HP senza qualche risorsa, o una stampante senza LEDM: «non
    /// disponibile», senza errori.
    #[tokio::test]
    async fn missing_resources_are_unavailable() {
        let partial = Router::new().route(&format!("/{USAGE}"), xml(USAGE_XML)).route(
            &format!("/{ADAPTERS}"),
            Reply::ok("text/html", b"<html><body>EWS</body></html>".to_vec()),
        );
        let server = FakeServer::start(partial).await;
        let (state, target) = app(&server).await;
        let details = state.printer_details(&target, false).await.unwrap();
        assert_eq!(details.pages, Read::Ok(1284));
        assert_eq!(details.cartridges, Read::Unavailable);
        assert_eq!(details.network, Read::Unavailable, "un documento d'altro tipo");
        assert_eq!(details.firmware, Read::Unavailable);
        assert_eq!(details.power, Read::Unavailable);
        assert_eq!(details.commands, Read::Unavailable);

        // Porta chiusa: non è una HP
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = closed.local_addr().unwrap().port();
        drop(closed);
        let state = AppState::new(client(), Some(port));
        let target = Endpoint {
            port: Some(port),
            ..target
        };
        assert_eq!(
            state.printer_details(&target, false).await.unwrap(),
            Details::unavailable()
        );
    }

    /// Dopo un intoppo le altre letture non partono, e si riprova solo dopo
    /// la pausa: il pulsante Aggiorna non la salta prima di `manual_gap`.
    #[tokio::test]
    async fn a_hitch_waits_before_trying_again() {
        let server = FakeServer::start(Reply::status(500)).await;
        let (state, target) = app(&server).await;
        let Err(MaintenanceError::Waiting { retry_in }) = state.printer_details(&target, false).await else {
            panic!("serve un'attesa");
        };
        assert_eq!(retry_in, crate::stall::BACKOFF.first);
        assert_eq!(
            server.stats.requests(),
            1,
            "dopo il primo intoppo nessun'altra richiesta"
        );
        assert!(matches!(
            state.printer_details(&target, false).await,
            Err(MaintenanceError::Waiting { .. })
        ));
        assert!(matches!(
            state.printer_details(&target, true).await,
            Err(MaintenanceError::Waiting { .. })
        ));
        assert_eq!(server.stats.requests(), 1);
    }

    /// Una lettura che si inceppa a metà non cancella i valori buoni del
    /// giro prima, e non resta fresca: dopo la pausa si rilegge da sola.
    #[tokio::test]
    async fn a_partial_hitch_keeps_what_was_known() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let broken = Arc::new(AtomicBool::new(false));
        let usage = {
            let broken = broken.clone();
            move |_: &crate::test_support::fake_http::Request| {
                if broken.load(Ordering::SeqCst) {
                    Reply::status(500)
                } else {
                    xml(USAGE_XML)
                }
            }
        };
        let router = Router::new()
            .route(&format!("/{CONSUMABLES}"), xml(CONSUMABLES_XML))
            .route(&format!("/{USAGE}"), usage)
            .route(&format!("/{CONFIG}"), xml(CONFIG_XML))
            .route(&format!("/{ADAPTERS}"), xml(ADAPTERS_XML))
            .route(&format!("/{PRINT_CAP}"), xml(PRINT_CAP_XML));
        let server = FakeServer::start(router).await;
        let (state, target) = app(&server).await;
        let good = state.printer_details(&target, false).await.unwrap();

        broken.store(true, Ordering::SeqCst);
        state
            .maintenance
            .lock()
            .get_mut(&target.host_key())
            .unwrap()
            .schedule
            .forget_attempt();
        let partial = state.printer_details(&target, true).await.unwrap();
        assert_eq!(partial, good, "le pagine (e quello dopo) sono quelle di prima");
        assert_eq!(server.stats.requests(), 7, "dopo l'intoppo nessun'altra richiesta");
        {
            let known = state.maintenance.lock();
            let k = &known[&target.host_key()];
            assert_eq!(k.schedule.hitches(), 1);
            assert!(
                k.details.as_ref().is_some_and(|(_, until)| *until <= Instant::now()),
                "non fresca"
            );
        }
        // Durante la pausa si tiene quello che si sa, senza richieste
        assert_eq!(state.printer_details(&target, false).await.unwrap(), good);
        assert_eq!(server.stats.requests(), 7);

        // Finita la pausa, la rilettura automatica
        broken.store(false, Ordering::SeqCst);
        state
            .maintenance
            .lock()
            .get_mut(&target.host_key())
            .unwrap()
            .schedule
            .end_pause(Instant::now());
        assert_eq!(state.printer_details(&target, false).await.unwrap(), good);
        assert_eq!(server.stats.requests(), 12);
        assert_eq!(state.maintenance.lock()[&target.host_key()].schedule.hitches(), 0);
    }

    /// Un giro senza nessuna risposta: anche i giri automatici della pausa
    /// dicono che la stampante non ha risposto, senza rendere i valori vecchi
    /// come nuovi (il frontend mostrerebbe «letto»).
    #[tokio::test]
    async fn a_silent_round_stays_silent_during_the_pause() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let broken = Arc::new(AtomicBool::new(false));
        let consumables = {
            let broken = broken.clone();
            move |_: &crate::test_support::fake_http::Request| {
                if broken.load(Ordering::SeqCst) {
                    Reply::status(500)
                } else {
                    xml(CONSUMABLES_XML)
                }
            }
        };
        let router = Router::new()
            .route(&format!("/{CONSUMABLES}"), consumables)
            .route(&format!("/{USAGE}"), xml(USAGE_XML))
            .route(&format!("/{CONFIG}"), xml(CONFIG_XML))
            .route(&format!("/{ADAPTERS}"), xml(ADAPTERS_XML))
            .route(&format!("/{PRINT_CAP}"), xml(PRINT_CAP_XML));
        let server = FakeServer::start(router).await;
        let (state, target) = app(&server).await;
        let good = state.printer_details(&target, false).await.unwrap();
        let requests = server.stats.requests();

        broken.store(true, Ordering::SeqCst);
        state
            .maintenance
            .lock()
            .get_mut(&target.host_key())
            .unwrap()
            .schedule
            .forget_attempt();
        assert!(matches!(
            state.printer_details(&target, true).await,
            Err(MaintenanceError::Waiting { .. })
        ));
        assert_eq!(server.stats.requests(), requests + 1);
        // Durante la pausa: ancora «non ha risposto», senza richieste
        assert!(matches!(
            state.printer_details(&target, false).await,
            Err(MaintenanceError::Waiting { .. })
        ));
        assert_eq!(server.stats.requests(), requests + 1);

        // Finita la pausa, una risposta fa tornare i valori
        broken.store(false, Ordering::SeqCst);
        state
            .maintenance
            .lock()
            .get_mut(&target.host_key())
            .unwrap()
            .schedule
            .end_pause(Instant::now());
        assert_eq!(state.printer_details(&target, false).await.unwrap(), good);
    }

    /// Un comando partito vuol dire che la stampante ha risposto: gli
    /// intoppi di prima non contano più.
    #[tokio::test]
    async fn a_command_that_starts_clears_the_hitches() {
        let server = FakeServer::start(printer(Reply::status(201))).await;
        let (state, target) = app(&server).await;
        let _ = state.maintenance.hitch(&target.host_key());
        let _ = state.maintenance.hitch(&target.host_key());
        state
            .maintenance
            .lock()
            .get_mut(&target.host_key())
            .unwrap()
            .schedule
            .end_pause(Instant::now());
        state.run_maintenance(&target, Command::Clean).await.unwrap();
        let known = state.maintenance.lock();
        let k = &known[&target.host_key()];
        assert_eq!(k.schedule.hitches(), 0);
        assert!(!k.silent);
    }

    /// Mentre la stampante stampa, scansiona o fa la manutenzione i dettagli
    /// non si leggono.
    #[tokio::test]
    async fn no_reads_while_the_printer_works() {
        let server = FakeServer::start(printer(Reply::status(201))).await;
        let (state, target) = app(&server).await;
        let scan = state.activity.enter_scan().unwrap();
        assert!(matches!(
            state.printer_details(&target, false).await,
            Err(MaintenanceError::Busy)
        ));
        drop(scan);
        let page = state.activity.enter_print().unwrap();
        assert!(matches!(
            state.printer_details(&target, false).await,
            Err(MaintenanceError::Busy)
        ));
        drop(page);
        // Una pagina mandata e non ancora finita conta ancora
        state.activity.job_seen((target.host_key(), 9));
        assert!(matches!(
            state.printer_details(&target, false).await,
            Err(MaintenanceError::Busy)
        ));
        state.activity.job_done((target.host_key(), 9));
        state
            .activity
            .enter_maintenance()
            .unwrap()
            .keep(Duration::from_secs(60));
        assert!(matches!(
            state.printer_details(&target, false).await,
            Err(MaintenanceError::Busy)
        ));
        assert_eq!(server.stats.requests(), 0);
    }

    /// Una stampa che parte a metà giro ferma le letture al turno dopo, e
    /// resta quello che si sapeva.
    #[tokio::test]
    async fn a_print_stops_the_reads_between_turns() {
        let notify = Arc::new(tokio::sync::Notify::new());
        // La prima risposta aspetta il via della prova (le rotte valgono in ordine)
        let router = Router::new()
            .route(
                &format!("/{CONSUMABLES}"),
                Reply::Until(notify.clone(), Box::new(xml(CONSUMABLES_XML))),
            )
            .route("/", printer(Reply::status(201)));
        let server = FakeServer::start(router).await;
        let (state, target) = app(&server).await;
        let reads = state.printer_details(&target, false);
        let print = async {
            while server.stats.requests() == 0 {
                tokio::task::yield_now().await;
            }
            let page = state.activity.enter_print().unwrap();
            notify.notify_one();
            page
        };
        let (result, _page) = tokio::join!(reads, print);
        assert!(matches!(result, Err(MaintenanceError::Busy)));
        assert_eq!(server.stats.requests(), 1, "nessuna lettura dopo l'inizio della stampa");
    }

    /// Un comando dichiarato parte; poi la stampante resta occupata e i
    /// dettagli si rileggono (le cartucce e le pagine cambiano).
    #[tokio::test]
    async fn a_declared_command_starts_and_holds_the_printer() {
        let server = FakeServer::start(printer(Reply::status(201))).await;
        let (state, target) = app(&server).await;
        state.printer_details(&target, false).await.unwrap();
        state.run_maintenance(&target, Command::Clean).await.unwrap();

        let received = server.stats.received();
        let [.., cap, post] = received.as_slice() else {
            panic!("servono due richieste");
        };
        assert_eq!(cap.line(), format!("GET /{PRINT_CAP}"), "prima si guarda se c'è");
        assert_eq!(post.line(), format!("POST /{PRINT_DYN}"));
        assert_eq!(post.header("Content-Type"), Some("text/xml"));
        assert!(post.text().contains("<ipdyn:JobType>cleaningPage</ipdyn:JobType>"));

        assert!(matches!(state.activity.enter_print(), Err(Conflict::Maintenance)));
        assert!(matches!(state.activity.enter_scan(), Err(Conflict::Maintenance)));
        assert!(matches!(
            state.run_maintenance(&target, Command::Align).await,
            Err(MaintenanceError::Conflict(Conflict::Maintenance))
        ));
        assert!(state.maintenance.lock()[&target.host_key()].details.is_none());
    }

    /// Un comando che la stampante non dichiara non si manda.
    #[tokio::test]
    async fn an_undeclared_command_is_not_sent() {
        let only_cleaning = "<InternalPrintCap><JobType>cleaningPage</JobType></InternalPrintCap>";
        let router = Router::new()
            .route(&format!("/{PRINT_CAP}"), xml(only_cleaning))
            .route(&format!("/{PRINT_DYN}"), Reply::status(201));
        let server = FakeServer::start(router).await;
        let (state, target) = app(&server).await;
        assert!(matches!(
            state.run_maintenance(&target, Command::Align).await,
            Err(MaintenanceError::Unavailable)
        ));
        assert_eq!(server.stats.log(), [format!("GET /{PRINT_CAP}")]);
        assert!(!state.activity.maintaining(), "niente è partito");
        assert!(state.activity.enter_print().is_ok());
    }

    /// Rifiutato o con la stampante occupata: niente è partito, e la
    /// stampante torna libera per stampa e scansione.
    #[tokio::test]
    async fn a_refused_command_frees_the_printer() {
        for (reply, expected) in [
            (400, "refused"),
            (500, "refused"),
            (503, "busy"),
            (409, "busy"),
            (301, "unavailable"),
            (404, "unavailable"),
            (405, "unavailable"),
            (501, "unavailable"),
        ] {
            let server = FakeServer::start(printer(Reply::status(reply))).await;
            let (state, target) = app(&server).await;
            let err = state.run_maintenance(&target, Command::TestPage).await.unwrap_err();
            assert_eq!(err.kind(), expected, "risposta {reply}");
            assert!(!state.activity.maintaining());
        }
    }

    /// Durante una scansione (o una stampa) il comando non chiede niente.
    #[tokio::test]
    async fn no_command_while_the_printer_works() {
        let server = FakeServer::start(printer(Reply::status(201))).await;
        let (state, target) = app(&server).await;
        let scan = state.activity.enter_scan().unwrap();
        assert!(matches!(
            state.run_maintenance(&target, Command::Clean).await,
            Err(MaintenanceError::Conflict(Conflict::Scanning))
        ));
        drop(scan);
        let page = state.activity.enter_print().unwrap();
        assert!(matches!(
            state.run_maintenance(&target, Command::Clean).await,
            Err(MaintenanceError::Conflict(Conflict::Printing))
        ));
        drop(page);
        assert_eq!(server.stats.requests(), 0);
    }

    /// Il comando è partito ma la risposta no: può darsi che la stampante
    /// stia pulendo, quindi resta occupata lo stesso.
    #[tokio::test]
    async fn a_command_without_answer_may_have_started() {
        let server = FakeServer::start(printer(Reply::Silent)).await;
        let (state, target) = app(&server).await;
        assert!(matches!(
            state.run_maintenance(&target, Command::Clean).await,
            Err(MaintenanceError::Unsure { .. })
        ));
        assert!(state.activity.maintaining());
        // Fino al tempo del comando, poi la stampante torna libera
        state.activity.age(Command::Clean.busy() - Duration::from_secs(1));
        assert!(matches!(state.activity.enter_print(), Err(Conflict::Maintenance)));
        state.activity.age(Duration::from_secs(1));
        assert!(!state.activity.maintaining());
        assert!(state.activity.enter_scan().is_ok());
    }

    /// Senza connessione il comando non è partito: la stampante resta
    /// libera.
    #[tokio::test]
    async fn a_command_that_cannot_connect_did_not_start() {
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = closed.local_addr().unwrap().port();
        drop(closed);
        let url = format!("http://127.0.0.1:{port}/{PRINT_DYN}");
        assert!(matches!(
            post(&client(), &url, Command::Clean).await,
            Err(MaintenanceError::Waiting { .. })
        ));
    }

    /// Se `InternalPrintCap` non risponde il comando aspetta la pausa, e
    /// prima non chiede niente.
    #[tokio::test]
    async fn a_hitch_pauses_the_commands() {
        let router = Router::new()
            .route(&format!("/{PRINT_CAP}"), Reply::status(500))
            .route(&format!("/{PRINT_DYN}"), Reply::status(201));
        let server = FakeServer::start(router).await;
        let (state, target) = app(&server).await;
        let Err(MaintenanceError::Waiting { retry_in }) = state.run_maintenance(&target, Command::Clean).await else {
            panic!("serve un'attesa");
        };
        assert_eq!(retry_in, crate::stall::BACKOFF.first);
        assert!(!state.activity.maintaining(), "niente è partito");
        assert!(matches!(
            state.run_maintenance(&target, Command::Clean).await,
            Err(MaintenanceError::Waiting { .. })
        ));
        assert_eq!(
            server.stats.log(),
            [format!("GET /{PRINT_CAP}")],
            "nella pausa nessuna richiesta"
        );
    }

    /// Con la stampa bloccata (non ha più risposto) il comando non parte:
    /// la stampante non risponde, non è «occupata».
    #[tokio::test]
    async fn no_command_while_the_printer_does_not_answer() {
        let server = FakeServer::start(printer(Reply::status(201))).await;
        let (state, target) = app(&server).await;
        state.stalls.timed_out(&target.stall_key());
        assert!(matches!(
            state.run_maintenance(&target, Command::Clean).await,
            Err(MaintenanceError::Waiting { .. })
        ));
        assert!(!state.activity.maintaining());
        assert_eq!(server.stats.requests(), 0);
    }

    /// La stampa si blocca mentre il comando aspetta il suo turno in coda:
    /// al suo turno il comando lo vede, e non chiede niente.
    #[tokio::test]
    async fn a_stall_while_queued_stops_the_command() {
        let server = FakeServer::start(printer(Reply::status(201))).await;
        let (state, target) = app(&server).await;
        let (tx, rx) = tokio::sync::oneshot::channel::<()>();
        let hold = state.printer.run(async |_| {
            let _ = rx.await;
        });
        let command = state.run_maintenance(&target, Command::Clean);
        let (stalls, key) = (&state.stalls, target.stall_key());
        let stall = async move {
            tokio::task::yield_now().await;
            stalls.timed_out(&key);
            let _ = tx.send(());
        };
        let ((), result, ()) = tokio::join!(hold, command, stall);
        assert!(matches!(result, Err(MaintenanceError::Waiting { .. })));
        assert!(!state.activity.maintaining());
        assert_eq!(server.stats.requests(), 0);
    }

    /// Senza porta LEDM (prove che non la usano) nessuna richiesta.
    #[tokio::test]
    async fn without_ledm_nothing_is_asked() {
        let state = AppState::new(client(), None);
        let target = Endpoint::new("192.168.1.20".into(), None, None).unwrap();
        assert_eq!(
            state.printer_details(&target, false).await.unwrap(),
            Details::unavailable()
        );
        assert!(matches!(
            state.run_maintenance(&target, Command::Clean).await,
            Err(MaintenanceError::Unavailable)
        ));
        assert!(!state.activity.maintaining());
    }
}
