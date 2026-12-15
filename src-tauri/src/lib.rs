mod activity;
mod archive;
mod borderless;
mod capabilities;
mod discovery;
mod endpoint;
mod escl;
mod http;
mod ipp;
mod jobs;
mod ledm;
mod pdf;
mod printer;
mod queue;
mod stall;
#[cfg(test)]
mod test_support;
mod xml;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use activity::{Activity, Conflict, JobKey, SentName};
use archive::{Archive, ArchiveEntry, SaveFormat, ScanMeta, SpoolError};
use borderless::BorderlessMedia;
use capabilities::Capabilities;
use discovery::FoundPrinter;
use endpoint::{Endpoint, InvalidEndpoint};
use escl::{ScanEvent, ScanSettings, ScannerCapabilities, ScannerStatus, StopReason};
use jobs::JobStatus;
use ledm::PowerSave;
use printer::{PrinterStatus, StatusError};
use queue::PrinterQueue;
use stall::{Ask, Stalls};

struct AppState {
    /// Tutte le richieste alla stampante passano da qui, una alla volta:
    /// stampa (IPP) e scansione (eSCL) parlano con la stessa macchina.
    /// Condivisa con le letture del risparmio energetico, che vanno a parte.
    printer: Arc<PrinterQueue>,
    /// I lavori creati da questa app: (indirizzo della stampante, job-id).
    /// Si leggono e si annullano solo questi, mai quelli di altri computer.
    jobs: Mutex<HashSet<JobKey>>,
    /// I nomi dei lavori mandati (indirizzo, nome), ciascuno con il numero di
    /// lavoro più alto noto su quella stampante prima dell'invio: una pagina
    /// persa si cerca solo con questi nomi, e solo fra i numeri più alti.
    sent: Mutex<HashMap<(String, String), i32>>,
    /// Una scansione alla volta, annullabile da un altro comando, e mai
    /// insieme a una stampa (vedi `activity`). Condivisa con le letture del
    /// risparmio energetico, che durante una scansione non partono
    activity: Arc<Activity>,
    /// Le stampanti la cui stampa non risponde: le richieste IPP aspettano
    stalls: Arc<Stalls>,
    /// Dove cercare lo scanner quando la stampa non risponde (i test lo spostano)
    scanner_port: u16,
    /// Il risparmio energetico, dal canale HP (vedi `ledm`)
    power_save: PowerSave,
    /// Le carte senza bordi di ogni stampante (indirizzo): la stampa chiede i
    /// margini a zero solo per queste. Si leggono una volta sola, vedi
    /// `borderless`.
    borderless: Mutex<HashMap<String, BorderlessSlot>>,
    /// Il tempo per leggerle (i test lo accorciano)
    borderless_timeout: Duration,
}

/// Le carte senza bordi lette da una stampante, o una lettura fallita da poco
enum BorderlessRead {
    Media(Vec<BorderlessMedia>),
    Failed { at: Instant, timed_out: bool },
}

/// Una lettura per indirizzo: chi chiede mentre è in corso aspetta la stessa
type BorderlessSlot = Arc<tokio::sync::Mutex<Option<BorderlessRead>>>;

/// Un lavoro che questa app non ha creato (o un numero impossibile).
#[derive(Debug, thiserror::Error)]
#[error("questo lavoro non è stato mandato da PrintDesk")]
pub struct UnknownJob;

/// Gli errori dei comandi sui lavori: il lavoro non è nostro, c'è una
/// scansione in corso, o la stampante ha risposto male.
#[derive(Debug, thiserror::Error)]
enum JobError {
    #[error(transparent)]
    Unknown(#[from] UnknownJob),
    #[error(transparent)]
    Conflict(#[from] Conflict),
    #[error(transparent)]
    Printer(#[from] StatusError),
}

/// Quello che fanno i comandi, sempre dalla coda. I test d'integrazione
/// (`test_support::printer_tests`) li chiamano così, senza Tauri.
impl AppState {
    /// `ledm_port`: dove si legge il risparmio energetico (`None`: mai, come
    /// nelle prove che non lo usano e in quelle sulla stampante vera).
    fn new(client: reqwest::Client, ledm_port: Option<u16>) -> Self {
        AppState {
            printer: Arc::new(PrinterQueue::new(client)),
            jobs: Mutex::new(HashSet::new()),
            sent: Mutex::new(HashMap::new()),
            activity: Arc::default(),
            stalls: Arc::new(Stalls::new(stall::BACKOFF)),
            scanner_port: escl::ESCL.port,
            power_save: PowerSave::new(ledm_port, stall::BACKOFF),
            borderless: Mutex::new(HashMap::new()),
            borderless_timeout: borderless::TIMEOUT,
        }
    }

    /// Una richiesta IPP dalla coda, se la stampa di quella stampante non è
    /// in attesa dopo un tempo scaduto (vedi `stall`); `ask` dice chi chiede.
    async fn ipp<T>(
        &self,
        target: &Endpoint,
        ask: Ask,
        request: impl AsyncFnOnce(&reqwest::Client) -> Result<T, StatusError>,
    ) -> Result<T, StatusError> {
        self.ipp_with(target, ask, true, request).await
    }

    /// Come `ipp`; con `stall_on_timeout` falso un tempo scaduto non mette la
    /// stampa in attesa: per le richieste che possono fallire da sole
    async fn ipp_with<T>(
        &self,
        target: &Endpoint,
        ask: Ask,
        stall_on_timeout: bool,
        request: impl AsyncFnOnce(&reqwest::Client) -> Result<T, StatusError>,
    ) -> Result<T, StatusError> {
        let key = target.stall_key();
        let result = self
            .printer
            .run(async |http| {
                // Al proprio turno: una richiesta rimasta in fila dietro a una
                // scaduta non deve partire lo stesso
                self.stalls.begin(&key, ask).map_err(StatusError::Waiting)?;
                request(http).await
            })
            .await;
        match result {
            Err(StatusError::TimedOut) if stall_on_timeout => {
                self.stalls.timed_out(&key);
            }
            Err(StatusError::TimedOut | StatusError::Waiting(_)) => {}
            _ => self.stalls.answered(&key),
        }
        result
    }

    fn sent(&self) -> MutexGuard<'_, HashMap<(String, String), i32>> {
        self.sent.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Registra il nome prima dell'invio. Il pavimento resta quello del primo
    /// invio con quel nome (un nuovo tentativo dopo "occupata" non lo alza:
    /// la stampante non aveva creato niente).
    fn register_name(&self, target: &Endpoint, job_name: &str) {
        let (url, name) = Self::sent_name(target, job_name);
        let floor = self
            .jobs()
            .iter()
            .filter(|(u, _)| *u == url)
            .map(|(_, id)| *id)
            .max()
            .unwrap_or(0);
        self.sent().entry((url, name)).or_insert(floor);
    }

    /// Una pagina mandata a quella stampante, come la conoscono `sent` e `activity`.
    fn sent_name(target: &Endpoint, job_name: &str) -> SentName {
        (target.http_url(), ipp::name_value(job_name).to_owned())
    }

    fn jobs(&self) -> MutexGuard<'_, HashSet<JobKey>> {
        // Il registro resta valido anche se un'altra richiesta è andata in panic
        self.jobs.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Un lavoro su quella stampante, come lo conoscono `jobs` e `activity`.
    fn job_key(target: &Endpoint, job_id: i32) -> JobKey {
        (target.http_url(), job_id)
    }

    /// Il lavoro diventa uno dei nostri, e finché non finisce la stampa è in corso.
    fn remember(&self, target: &Endpoint, job_id: i32) {
        let key = Self::job_key(target, job_id);
        self.jobs().insert(key.clone());
        self.activity.job_seen(key);
    }

    fn check_job(&self, target: &Endpoint, job_id: i32) -> Result<(), UnknownJob> {
        let known = job_id > 0 && self.jobs().contains(&Self::job_key(target, job_id));
        known.then_some(()).ok_or(UnknownJob)
    }

    /// Lo stato della stampante. Se non risponde in tempo, si guarda se
    /// risponde lo scanner: se sì, la stampante è accesa ed è la stampa a
    /// essere bloccata, e l'errore lo dice (`stalled`).
    /// Il risparmio energetico arriva da LEDM senza aspettarlo (vedi `ledm`).
    async fn status(&self, target: &Endpoint, manual: bool) -> Result<PrinterStatus, StatusError> {
        let ask = if manual { Ask::Retry } else { Ask::Auto };
        let mut result = self
            .ipp(target, ask, async |http| printer::fetch_status(http, target).await)
            .await;
        // Conta solo da ferma, dove IPP dice `idle`; ogni altro stato vuol dire sveglia
        match &mut result {
            Ok(status) if status.state == "idle" => {
                let busy = self.busy_for_ledm(target);
                status.power_save = self.power_save.current(&self.printer, target, ask, busy).await;
            }
            Ok(status) => {
                self.power_save.woke(target);
                status.power_save = Some(false);
            }
            Err(_) => {}
        }
        if !matches!(result, Err(StatusError::TimedOut)) {
            return result;
        }
        let scanner = Endpoint {
            port: Some(self.scanner_port),
            ..escl::beside(target)
        };
        let answers = self.printer.run(async |http| escl::answers(http, &scanner).await).await;
        // Da qui la prossima richiesta aspetta: lo si dice con l'attesa vera
        match self.stalls.scanner_checked(&target.stall_key(), answers) {
            Some(waiting) => Err(StatusError::Waiting(waiting)),
            None => result,
        }
    }

    async fn capabilities(&self, target: &Endpoint) -> Result<Capabilities, StatusError> {
        self.ipp(target, Ask::Auto, async |http| {
            capabilities::fetch_capabilities(http, target).await
        })
        .await
    }

    /// Le carte che la stampante stampa senza bordi, dal suo database: una
    /// richiesta a parte, che può essere lenta. Ha un tempo suo più corto e,
    /// se scade, non ferma la stampa: resta spento solo il senza bordi.
    ///
    /// Ogni richiesta occupa la coda (fino a `borderless::TIMEOUT`), quindi si
    /// fa una volta sola per indirizzo: la risposta resta per tutta la
    /// sessione, un fallimento per `borderless::RETRY_AFTER`. Non si ricorda
    /// un'attesa (`Waiting`): la richiesta non è partita.
    ///
    /// Se il database scade, la stampa non va in attesa subito: ci va alla
    /// prossima richiesta che scade, di solito lo stato, che l'interfaccia
    /// chiede ogni pochi secondi.
    async fn borderless(&self, target: &Endpoint) -> Result<Vec<BorderlessMedia>, StatusError> {
        let slot = Arc::clone(self.borderless_slots().entry(target.http_url()).or_default());
        let mut read = slot.lock().await;
        match &*read {
            Some(BorderlessRead::Media(list)) => return Ok(list.clone()),
            Some(BorderlessRead::Failed { at, timed_out }) if at.elapsed() < borderless::RETRY_AFTER => {
                return Err(if *timed_out {
                    StatusError::TimedOut
                } else {
                    StatusError::Unreachable("le carte senza bordi non si leggono, riprovo fra poco".into())
                });
            }
            _ => {}
        }
        let result = self
            .ipp_with(target, Ask::Auto, false, async |http| {
                borderless::fetch(http, target, self.borderless_timeout).await
            })
            .await;
        match &result {
            Ok(list) => *read = Some(BorderlessRead::Media(list.clone())),
            Err(StatusError::Waiting(_)) => {}
            Err(e) => {
                *read = Some(BorderlessRead::Failed {
                    at: Instant::now(),
                    timed_out: matches!(e, StatusError::TimedOut),
                });
            }
        }
        result
    }

    fn borderless_slots(&self) -> MutexGuard<'_, HashMap<String, BorderlessSlot>> {
        self.borderless.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Il senza bordi si chiede solo per una carta che la stampante ha
    /// dichiarato così, con le sue misure e il suo tipo. Le carte di un
    /// indirizzo mai letto si leggono qui: dopo un cambio d'indirizzo una
    /// ripresa stampa senza ripassare dal modulo.
    async fn check_borderless(&self, target: &Endpoint, options: &jobs::PrintOptions) -> Result<(), CommandError> {
        if !options.borderless {
            return Ok(());
        }
        // Durante una scansione la pagina non parte (vedi `print`): prima ancora
        // di leggere le carte, che occuperebbero la stampante
        if self.activity.scanning() {
            return Err(Conflict::Scanning.into());
        }
        let refused = |e: jobs::OptionsError| CommandError::new("invalid-request", e.to_string());
        let list = match self.borderless(target).await {
            Ok(list) => list,
            // La stampa è in attesa: lo si dice così, come farebbe l'invio
            Err(e @ StatusError::Waiting(_)) => return Err(e.into()),
            // Non si sa se la carta va senza bordi: lo si dice, invece di
            // dare la colpa alla stampante
            Err(_) => return Err(refused(jobs::OptionsError::BorderlessUnread)),
        };
        let allowed = list
            .iter()
            .any(|m| m.allows(options.width_hmm, options.height_hmm, &options.media_type));
        allowed
            .then_some(())
            .ok_or_else(|| refused(jobs::OptionsError::BorderlessNotDeclared))
    }

    /// Quando LEDM non va chiesto: durante una scansione, o con la stampa
    /// bloccata (vedi `ledm::PowerSave::current`).
    fn busy_for_ledm(&self, target: &Endpoint) -> impl Fn() -> bool + Send + Sync + 'static {
        let (activity, stalls, key) = (self.activity.clone(), self.stalls.clone(), target.stall_key());
        move || activity.scanning() || stalls.waiting_for(&key)
    }

    /// Una pagina come lavoro a sé; mai durante una scansione. Se la
    /// risposta non arriva, la pagina può essere partita lo stesso: finché
    /// l'interfaccia la cerca (`find`) la stampa resta in corso.
    async fn print(&self, target: &Endpoint, options: &jobs::PrintOptions, jpeg: &[u8]) -> Result<i32, JobError> {
        let _sending = self.activity.enter_print()?;
        self.register_name(target, &options.job_name);
        // La stampante si sveglia per la pagina: il risparmio letto non vale più
        self.power_save.woke(target);
        let result = self
            .ipp(target, Ask::Auto, async |http| {
                jobs::print_jpeg(http, target, options, jpeg).await
            })
            .await;
        match result {
            Ok(job_id) => {
                self.remember(target, job_id);
                Ok(job_id)
            }
            Err(e) => {
                if matches!(e, StatusError::Unreachable(_) | StatusError::TimedOut) {
                    self.activity.unsure_sent(Self::sent_name(target, &options.job_name));
                }
                Err(e.into())
            }
        }
    }

    /// Cerca il lavoro di una pagina la cui risposta si è persa; se c'è,
    /// diventa uno dei nostri e si può seguire o annullare. Solo per i nomi
    /// mandati da questa app, e mai un lavoro già noto o più vecchio dell'invio.
    async fn find(&self, target: &Endpoint, job_name: &str) -> Result<Option<i32>, JobError> {
        let sent = Self::sent_name(target, job_name);
        let url = sent.0.clone();
        let floor = *self.sent().get(&sent).ok_or(UnknownJob)?;
        // Chi cerca la pagina senza risposta la segue ancora. Anche quando
        // non la trova: l'interfaccia riprova, perché la stampante può
        // elencarla in ritardo, e se smette di cercarla conta fino a `LEASE`
        self.activity.unsure_renew(sent.clone());
        let known: HashSet<i32> = self
            .jobs()
            .iter()
            .filter(|(u, _)| *u == url)
            .map(|(_, id)| *id)
            .collect();
        let accept = |id: i32| id > floor && !known.contains(&id);
        // Un turno della coda per ogni elenco: le letture dello stato non
        // aspettano tutta la ricerca, e dopo un tempo scaduto il secondo
        // elenco non si chiede (vedi `stall`)
        for which in jobs::FIND_IN {
            let found = match self
                .ipp(target, Ask::Auto, async |http| {
                    jobs::find_job(http, target, which, job_name, accept).await
                })
                .await
            {
                Ok(found) => found,
                Err(StatusError::Waiting(waiting)) => {
                    // L'interfaccia riprova quando l'attesa finisce, che può
                    // essere più in là di `LEASE`: fino ad allora la cerca
                    self.activity.unsure_hold(sent, waiting.retry_in);
                    return Err(StatusError::Waiting(waiting).into());
                }
                Err(e) => return Err(e.into()),
            };
            if let Some(job_id) = found {
                // Prima il lavoro, poi via la pagina incerta: in mezzo la
                // scansione non trova la stampante libera
                self.remember(target, job_id);
                self.activity.unsure_done(sent);
                return Ok(Some(job_id));
            }
        }
        self.activity.unsure_renew(sent);
        Ok(None)
    }

    /// Chi chiede lo stato segue ancora il lavoro: finché non è finito, la
    /// stampa resta in corso (vedi `activity::LEASE`).
    async fn job_status(&self, target: &Endpoint, job_id: i32) -> Result<JobStatus, JobError> {
        self.check_job(target, job_id)?;
        let key = Self::job_key(target, job_id);
        // Prima della richiesta inserisce, non rinnova: chi chiede lo stato
        // segue il lavoro, anche se la voce era già scaduta (LEASE passato
        // senza letture, per esempio con l'app in secondo piano) o se il
        // lavoro è stato chiuso altrove. Dopo la risposta invece rinnova
        // soltanto: un annullamento arrivato nel frattempo vince
        self.activity.job_seen(key.clone());
        let result = self
            .ipp(target, Ask::Auto, async |http| {
                jobs::job_status(http, target, job_id).await
            })
            .await;
        // Anche la risposta (o l'errore) conta come seguito: la richiesta
        // può aver aspettato a lungo in coda
        match &result {
            Ok(status) if status.finished => self.activity.job_done(key),
            _ => self.activity.job_renew(key),
        }
        Ok(result?)
    }

    /// `manual`: dal pulsante Annulla, passa anche durante l'attesa (vedi `stall`)
    async fn cancel(&self, target: &Endpoint, job_id: i32, manual: bool) -> Result<(), JobError> {
        self.check_job(target, job_id)?;
        self.ipp(target, if manual { Ask::Cancel } else { Ask::Auto }, async |http| {
            jobs::cancel_job(http, target, job_id).await
        })
        .await?;
        self.activity.job_done(Self::job_key(target, job_id));
        Ok(())
    }

    async fn scanner_capabilities(&self, target: &Endpoint) -> Result<ScannerCapabilities, escl::EsclError> {
        self.printer
            .run(async |http| escl::fetch_capabilities(http, target).await)
            .await
    }

    async fn scanner_status(&self, target: &Endpoint) -> Result<ScannerStatus, escl::EsclError> {
        self.printer
            .run(async |http| escl::fetch_status(http, target).await)
            .await
    }
}

/// Errore mandato all'interfaccia: una categoria e un messaggio leggibile.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandError {
    kind: &'static str,
    message: String,
    /// Fra quanto la stampante accetta un nuovo tentativo (vedi `stall`)
    #[serde(skip_serializing_if = "Option::is_none")]
    retry_in_ms: Option<u64>,
}

impl CommandError {
    fn new(kind: &'static str, message: impl Into<String>) -> Self {
        CommandError {
            kind,
            message: message.into(),
            retry_in_ms: None,
        }
    }
}

impl From<escl::EsclError> for CommandError {
    fn from(e: escl::EsclError) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

impl From<Conflict> for CommandError {
    fn from(e: Conflict) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

impl From<InvalidEndpoint> for CommandError {
    fn from(e: InvalidEndpoint) -> Self {
        CommandError::new("invalid-address", e.to_string())
    }
}

impl From<StatusError> for CommandError {
    fn from(e: StatusError) -> Self {
        let retry_in_ms = match &e {
            StatusError::Waiting(w) => Some(w.retry_in.as_millis() as u64),
            _ => None,
        };
        CommandError {
            retry_in_ms,
            ..CommandError::new(e.kind(), e.to_string())
        }
    }
}

impl From<JobError> for CommandError {
    fn from(e: JobError) -> Self {
        match e {
            JobError::Unknown(e) => CommandError::new("invalid-request", e.to_string()),
            JobError::Conflict(e) => e.into(),
            JobError::Printer(e) => e.into(),
        }
    }
}

impl From<archive::ArchiveError> for CommandError {
    fn from(e: archive::ArchiveError) -> Self {
        CommandError::new(e.kind(), e.to_string())
    }
}

/// Una pagina rotta è colpa dello scanner; un disco pieno, del Mac.
impl From<SpoolError> for escl::EsclError {
    fn from(e: SpoolError) -> Self {
        match e {
            SpoolError::NotJpeg(_) => escl::EsclError::UnexpectedFormat(e.to_string()),
            SpoolError::Io(_) => escl::EsclError::Storage(e.to_string()),
        }
    }
}

fn internal(e: impl std::fmt::Display) -> CommandError {
    CommandError::new("internal", e.to_string())
}

/// Cerca le stampanti in rete per qualche secondo.
#[tauri::command]
async fn discover_printers(timeout_ms: Option<u64>) -> Result<Vec<FoundPrinter>, CommandError> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(4000).clamp(500, 15000));
    tauri::async_runtime::spawn_blocking(move || discovery::discover(timeout))
        .await
        .map_err(internal)?
        .map_err(|e| CommandError::new("discovery", e.to_string()))
}

/// Trasforma un indirizzo scritto a mano in una destinazione.
#[tauri::command]
fn parse_printer_address(input: String) -> Result<Endpoint, CommandError> {
    endpoint::parse_address(&input).map_err(|e| {
        let message = match e {
            endpoint::BadAddress::Invalid => {
                "Indirizzo non valido: serve una stampante della rete di casa, per esempio 192.168.1.20"
            }
            endpoint::BadAddress::LinkLocal => {
                "Gli indirizzi IPv6 fe80:: non si possono usare: scrivi il nome .local della stampante o il suo IPv4."
            }
            endpoint::BadAddress::ThisMac => "Questo è l'indirizzo del Mac, non della stampante.",
        };
        CommandError::new("invalid-address", message)
    })
}

/// Legge stato, avvisi e inchiostro via IPP.
#[tauri::command]
async fn printer_status(
    state: State<'_, AppState>,
    target: Endpoint,
    manual: Option<bool>,
) -> Result<PrinterStatus, CommandError> {
    state
        .status(&target, manual.unwrap_or(false))
        .await
        .map_err(CommandError::from)
}

/// Formati, carta, qualità e colore che la stampante dichiara.
#[tauri::command]
async fn printer_capabilities(state: State<'_, AppState>, target: Endpoint) -> Result<Capabilities, CommandError> {
    state.capabilities(&target).await.map_err(CommandError::from)
}

/// Le carte che la stampante stampa senza bordi. Si chiede solo quando la
/// carta scelta lo rende utile; se fallisce, il senza bordi resta spento.
#[tauri::command]
async fn printer_borderless(
    state: State<'_, AppState>,
    target: Endpoint,
) -> Result<Vec<BorderlessMedia>, CommandError> {
    state.borderless(&target).await.map_err(CommandError::from)
}

/// Manda una pagina JPEG come lavoro a sé e restituisce il numero del lavoro.
/// Il corpo è binario: vedi `jobs::parse_page_request`.
#[tauri::command]
async fn print_page(state: State<'_, AppState>, request: Request<'_>) -> Result<i32, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError::new("invalid-request", "manca la pagina da stampare"));
    };
    let (header, jpeg) =
        jobs::parse_page_request(body).map_err(|e| CommandError::new("invalid-request", e.to_string()))?;
    state.check_borderless(&header.target, &header.options).await?;
    state
        .print(&header.target, &header.options, jpeg)
        .await
        .map_err(CommandError::from)
}

/// Dopo un invio senza risposta: il numero del lavoro, se la pagina è
/// entrata in coda lo stesso.
#[tauri::command]
async fn find_print_job(
    state: State<'_, AppState>,
    target: Endpoint,
    job_name: String,
) -> Result<Option<i32>, CommandError> {
    state.find(&target, &job_name).await.map_err(CommandError::from)
}

/// Avanzamento di un lavoro mandato con `print_page`.
#[tauri::command]
async fn print_job_status(
    state: State<'_, AppState>,
    target: Endpoint,
    job_id: i32,
) -> Result<JobStatus, CommandError> {
    state.job_status(&target, job_id).await.map_err(CommandError::from)
}

#[tauri::command]
async fn cancel_print_job(
    state: State<'_, AppState>,
    target: Endpoint,
    job_id: i32,
    manual: Option<bool>,
) -> Result<(), CommandError> {
    state
        .cancel(&target, job_id, manual.unwrap_or(false))
        .await
        .map_err(CommandError::from)
}

/// Lo scanner della stampante.
#[derive(Debug, Serialize)]
struct ScannerLocation {
    target: Endpoint,
}

/// Cerca lo scanner `_uscan._tcp` della stampante (stesso indirizzo IP) e ne
/// prende porta e percorso, con l'host della stampante; se
/// mDNS non lo trova, ripiega sull'indirizzo della stampante con porta e
/// percorso standard.
#[tauri::command]
async fn find_scanner(printer: Endpoint) -> Result<ScannerLocation, CommandError> {
    let found = tauri::async_runtime::spawn_blocking(|| discovery::discover_scanners(Duration::from_millis(2500)))
        .await
        .map_err(internal)?
        .unwrap_or_default();
    let target = match discovery::scanner_endpoint(&found, &printer) {
        Some(target) => target,
        None => Endpoint::new(printer.host, Some(escl::ESCL.port), Some(escl::ESCL.path.into())),
    }?;
    Ok(ScannerLocation { target })
}

#[tauri::command]
async fn scanner_capabilities(
    state: State<'_, AppState>,
    target: Endpoint,
) -> Result<ScannerCapabilities, CommandError> {
    Ok(state.scanner_capabilities(&target).await?)
}

#[tauri::command]
async fn scanner_status(state: State<'_, AppState>, target: Endpoint) -> Result<ScannerStatus, CommandError> {
    Ok(state.scanner_status(&target).await?)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanRequest {
    settings: ScanSettings,
    format: SaveFormat,
    /// Nome del file senza estensione, scelto dall'interfaccia
    name: String,
}

/// La scansione salvata e, se lo scanner si è fermato prima della fine,
/// perché: `{ entry, incomplete: null | { pages, reason } }`.
#[derive(Debug, Serialize)]
struct ScanResult {
    entry: ArchiveEntry,
    incomplete: Option<Incomplete>,
}

#[derive(Debug, Serialize)]
struct Incomplete {
    pages: u32,
    /// Frammento in italiano, minuscolo: "Scansione incompleta: {reason}"
    reason: StopReason,
}

/// Scansiona, salva nell'archivio e restituisce la scansione salvata.
/// L'avanzamento arriva su `on_event`.
#[tauri::command]
async fn start_scan(
    state: State<'_, AppState>,
    archive: State<'_, Arc<Archive>>,
    target: Endpoint,
    request: ScanRequest,
    on_event: Channel<ScanEvent>,
) -> Result<ScanResult, CommandError> {
    state
        .scan(&archive, &target, request, |e| {
            let _ = on_event.send(e);
        })
        .await
}

impl AppState {
    /// Quello che fa `start_scan`, senza Tauri (lo chiamano anche i test).
    async fn scan(
        &self,
        archive: &Arc<Archive>,
        target: &Endpoint,
        request: ScanRequest,
        mut on_event: impl FnMut(ScanEvent),
    ) -> Result<ScanResult, CommandError> {
        // Il posto si prende prima di qualsiasi attesa: un annullamento che
        // arriva durante la preparazione trova già il segnale di questa scansione.
        // Con una stampa in corso la scansione non parte (vedi `activity`)
        let turn = self.activity.enter_scan()?;
        // La stampante si sveglia per la scansione, anche se IPP resta `idle`
        self.power_save.woke(target);

        let caps = self.scanner_capabilities(target).await?;
        let scan = escl::resolve(&request.settings, &caps)?;
        // Le pagine vanno su disco man mano che arrivano; il deposito sparisce
        // comunque finisca (salvataggio, errore, annullamento)
        let mut spool = archive.spool().map_err(|e| escl::EsclError::Storage(e.to_string()))?;
        let outcome = escl::run_scan(&self.printer, target, &scan, turn.token(), &mut on_event, |page| {
            Ok(spool.add(&page)?)
        })
        .await?;
        // Lo scanner ha finito: il salvataggio (anche lungo, un PDF di molte
        // pagine) non tiene ferma la stampa. Il salvataggio non guarda
        // l'annullamento: non lo guardava nemmeno prima
        drop(turn);
        let incomplete = outcome.stop.map(|reason| Incomplete {
            pages: outcome.pages,
            reason,
        });

        on_event(ScanEvent::Saving);
        let meta = ScanMeta {
            name: request.name,
            format: request.format,
            resolution: scan.resolution,
            color: scan.color,
            page_pixels: scan.page_pixels(),
        };
        // PDF e file anche di decine di MB: fuori dai thread asincroni
        let now = printer::now_ms();
        let entry = on_archive(archive, move |a| a.save(spool, &meta, now)).await?;
        Ok(ScanResult { entry, incomplete })
    }
}

#[tauri::command]
fn cancel_scan(state: State<'_, AppState>) {
    state.activity.cancel_scan();
}

/// Il lavoro sull'archivio (disco, PDF) fuori dai thread dell'interfaccia
/// e da quelli asincroni.
async fn on_archive<T: Send + 'static>(
    archive: &Arc<Archive>,
    work: impl FnOnce(&Archive) -> Result<T, archive::ArchiveError> + Send + 'static,
) -> Result<T, CommandError> {
    let archive = archive.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || work(&archive))
        .await
        .map_err(internal)??)
}

#[tauri::command]
async fn list_scans(archive: State<'_, Arc<Archive>>) -> Result<Vec<ArchiveEntry>, CommandError> {
    on_archive(&archive, |a| a.list()).await
}

/// Prima pagina in JPEG, come byte (l'interfaccia ne fa un Blob).
#[tauri::command]
async fn scan_preview(archive: State<'_, Arc<Archive>>, id: String) -> Result<Response, CommandError> {
    Ok(Response::new(on_archive(&archive, move |a| a.preview(&id)).await?))
}

/// Apre i file della scansione con l'app predefinita (Anteprima).
#[tauri::command]
async fn open_scan(app: AppHandle, archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    for path in on_archive(&archive, move |a| a.paths(&id)).await? {
        app.opener()
            .open_path(path.to_string_lossy(), None::<&str>)
            .map_err(internal)?;
    }
    Ok(())
}

/// Mostra il file nel Finder.
#[tauri::command]
async fn reveal_scan(app: AppHandle, archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    let paths = on_archive(&archive, move |a| a.paths(&id)).await?;
    let first = paths.first().ok_or(archive::ArchiveError::NotFound)?;
    app.opener().reveal_item_in_dir(first).map_err(internal)
}

#[tauri::command]
async fn delete_scan(archive: State<'_, Arc<Archive>>, id: String) -> Result<(), CommandError> {
    on_archive(&archive, move |a| a.delete(&id)).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            app.manage(AppState::new(http::client()?, Some(ledm::LEDM.port)));
            let dir = app.path().app_data_dir()?.join("scans");
            app.manage(Arc::new(Archive::open(dir)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            discover_printers,
            parse_printer_address,
            printer_status,
            printer_capabilities,
            printer_borderless,
            print_page,
            find_print_job,
            print_job_status,
            cancel_print_job,
            find_scanner,
            scanner_capabilities,
            scanner_status,
            start_scan,
            cancel_scan,
            list_scans,
            scan_preview,
            open_scan,
            reveal_scan,
            delete_scan,
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("PrintDesk non è riuscita a partire: {e}");
        std::process::exit(1);
    }
}

/// Prove contro la stampante vera: `cargo test -- --ignored --nocapture`
#[cfg(test)]
mod live_tests {
    use super::*;

    #[tokio::test]
    #[ignore = "serve la stampante in rete"]
    async fn discover_and_read_status() {
        let found = tokio::task::spawn_blocking(|| discovery::discover(Duration::from_secs(4)))
            .await
            .unwrap()
            .unwrap();
        println!("trovate: {found:#?}");
        let first = found.first().expect("nessuna stampante trovata");
        let target = first.endpoint().unwrap();
        let status = printer::fetch_status(&http::client().unwrap(), &target).await.unwrap();
        println!("stato: {status:#?}");
        assert!(!status.markers.is_empty());
    }

    /// Trova lo scanner, legge capacità e stato e fa una scansione a 75 dpi
    /// dal vetro (anche vuoto: non cambia niente sulla stampante).
    #[tokio::test]
    #[ignore = "serve la stampante in rete"]
    async fn discover_and_scan() {
        let found = tokio::task::spawn_blocking(|| discovery::discover_scanners(Duration::from_secs(4)))
            .await
            .unwrap()
            .unwrap();
        println!("scanner: {found:#?}");
        let s = found.first().expect("nessuno scanner trovato");
        let target = s.endpoint().unwrap();
        let state = AppState::new(http::client().unwrap(), None);
        let caps = state.scanner_capabilities(&target).await.unwrap();
        println!("capacità: {caps:#?}");
        let status = state.scanner_status(&target).await.unwrap();
        println!("stato: {status:#?}");
        let settings = ScanSettings {
            source: escl::ScanSource::Platen,
            resolution: 75,
            color: escl::ScanColor::Gray,
        };
        let scan = escl::resolve(&settings, &caps).unwrap();
        let dir = std::env::temp_dir().join("printdesk-prova-archivio");
        let archive = Archive::open(dir.clone());
        let mut spool = archive.spool().unwrap();
        let outcome = escl::run_scan(
            &state.printer,
            &target,
            &scan,
            &escl::CancelToken::default(),
            |e| println!("{e:?}"),
            |page| {
                let info = pdf::jpeg_info(&page).expect("pagina JPEG");
                println!("pagina: {info:?}, {} byte", page.len());
                assert_eq!(info.components, 1, "in scala di grigi");
                Ok(spool.add(&page)?)
            },
        )
        .await
        .unwrap();
        assert_eq!((outcome.pages, outcome.stop), (1, None));
        let meta = ScanMeta {
            name: "Prova".into(),
            format: SaveFormat::Pdf,
            resolution: scan.resolution,
            color: scan.color,
            page_pixels: scan.page_pixels(),
        };
        let entry = archive.save(spool, &meta, printer::now_ms()).unwrap();
        println!("salvata: {entry:?} in {}", dir.display());
    }
}
