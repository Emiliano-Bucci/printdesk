mod activity;
mod archive;
mod borderless;
mod capabilities;
mod commands;
mod discovery;
mod endpoint;
mod escl;
mod http;
mod incoming;
#[cfg(test)]
mod incoming_tests;
mod ipp;
mod jobs;
mod ledm;
mod maintenance;
mod pdf;
mod pdf_service;
#[cfg(test)]
mod pdf_service_tests;
mod printer;
mod queue;
mod schedule;
#[cfg(test)]
mod schedule_tests;
mod share;
#[cfg(test)]
mod share_tests;
mod stall;
#[cfg(test)]
mod test_support;
mod xml;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent};

use activity::{Activity, Conflict, JobKey, SentName};
use archive::Archive;
use borderless::BorderlessMedia;
use capabilities::Capabilities;
use endpoint::Endpoint;
use escl::{ScannerCapabilities, ScannerStatus};
use incoming::Incoming;
use jobs::JobStatus;
use ledm::PowerSave;
use maintenance::Maintenance;
use printer::{PrinterStatus, StatusError};
use queue::PrinterQueue;
use stall::{Ask, Stalls};

use commands::CommandError;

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
    /// Dettagli e manutenzione, dallo stesso canale (vedi `maintenance`)
    maintenance: Maintenance,
    /// Le carte senza bordi di ogni stampante (indirizzo): la stampa chiede i
    /// margini a zero solo per queste. Si leggono una volta sola, vedi
    /// `borderless`.
    borderless: Mutex<HashMap<String, BorderlessSlot>>,
    /// Chi risponde a ogni indirizzo (`host_key`, uuid): se cambia, quello che
    /// si ricordava era di un'altra stampante (vedi `answered_by`)
    uuids: Mutex<HashMap<String, String>>,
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
    /// `ledm_port`: dove si leggono il risparmio energetico e i dettagli, e
    /// partono i comandi di manutenzione (`None`: mai, come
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
            maintenance: Maintenance::new(ledm_port, stall::BACKOFF),
            borderless: Mutex::new(HashMap::new()),
            uuids: Mutex::new(HashMap::new()),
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
        if let Ok(PrinterStatus { uuid: Some(uuid), .. }) = &result {
            self.answered_by(target, uuid);
        }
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

    /// A questo indirizzo risponde `uuid`. Se prima era un'altra (un'altra rete
    /// con gli stessi indirizzi), le sue carte e i suoi dettagli non valgono più.
    fn answered_by(&self, target: &Endpoint, uuid: &str) {
        let before = {
            let mut uuids = self.uuids.lock().unwrap_or_else(|e| e.into_inner());
            uuids.insert(target.host_key(), uuid.to_owned())
        };
        if before.is_some_and(|b| b != uuid) {
            self.borderless_slots().remove(&target.http_url());
            self.maintenance.replaced(target);
            self.power_save.replaced(target);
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
        // Come per la scansione: durante la manutenzione la stampante non si interroga
        if self.activity.maintaining() {
            return Err(Conflict::Maintenance.into());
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

    /// Quando LEDM non va chiesto: durante una scansione o una manutenzione,
    /// o con la stampa bloccata (vedi `ledm::PowerSave::current`).
    fn busy_for_ledm(&self, target: &Endpoint) -> impl Fn() -> bool + Send + Sync + 'static {
        let (activity, stalls, key) = (self.activity.clone(), self.stalls.clone(), target.stall_key());
        move || activity.scanning() || activity.maintaining() || stalls.waiting_for(&key)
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // Subito, prima della finestra: il Mac può consegnare un file già
        // all'avvio, prima di `setup`
        .manage(Incoming::default())
        .setup(|app| {
            app.manage(AppState::new(http::client()?, Some(ledm::LEDM.port)));
            let dir = app.path().app_data_dir()?.join("scans");
            app.manage(Arc::new(Archive::open(dir)));
            // Le condivisioni di più di 24 ore fa, fuori dal thread
            // principale: la finestra non aspetta il disco
            let cache = app.path().app_cache_dir()?;
            std::thread::spawn(move || share::clean(&cache));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::printer::discover_printers,
            commands::printer::parse_printer_address,
            commands::printer::printer_status,
            commands::printer::printer_capabilities,
            commands::printer::printer_borderless,
            commands::printer::print_page,
            commands::printer::find_print_job,
            commands::printer::print_job_status,
            commands::printer::cancel_print_job,
            commands::printer::printer_details,
            commands::printer::run_maintenance,
            commands::scan::find_scanner,
            commands::scan::scanner_capabilities,
            commands::scan::scanner_status,
            commands::scan::start_scan,
            commands::scan::cancel_scan,
            commands::archive::list_scans,
            commands::archive::list_documents,
            commands::archive::archive_usage,
            commands::archive::prune_prints,
            commands::archive::archive_print,
            commands::archive::scan_preview,
            commands::archive::open_scan,
            commands::archive::reveal_scan,
            commands::archive::delete_scan,
            commands::archive::trash_document,
            commands::archive::rename_document,
            commands::archive::print_settings,
            commands::archive::document_file,
            commands::archive::merge_documents,
            commands::archive::read_document,
            commands::archive::save_pages,
            commands::archive::replace_pages,
            commands::archive::save_composition,
            commands::archive::read_composition,
            commands::archive::export_document,
            commands::mac::take_opened_documents,
            commands::mac::share_document,
            commands::mac::share_archived,
            commands::mac::install_pdf_service,
            commands::mac::pdf_service_installed,
        ])
        .build(tauri::generate_context!());
    match result {
        Ok(app) => app.run(on_event),
        Err(e) => {
            eprintln!("PrintDesk non è riuscita a partire: {e}");
            std::process::exit(1);
        }
    }
}

/// Gli eventi dell'app. I file aperti dal Mac vanno in coda (vedi
/// `incoming`), poi l'interfaccia riceve `document-opened`, senza dati, e
/// li prende con `take_opened_documents`.
fn on_event(app: &AppHandle, event: RunEvent) {
    #[cfg(target_os = "macos")]
    if let RunEvent::Opened { urls } = event {
        use tauri::Emitter;
        app.state::<Incoming>().push(&urls);
        if let Err(e) = app.emit(incoming::DOCUMENT_OPENED, ()) {
            eprintln!("PrintDesk non ha avvisato l'interfaccia di un file aperto: {e}");
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, event);
}

/// Prove contro la stampante vera: `cargo test -- --ignored --nocapture`
#[cfg(test)]
mod live_tests {
    use super::*;
    use archive::{SaveFormat, ScanMeta};
    use escl::ScanSettings;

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
