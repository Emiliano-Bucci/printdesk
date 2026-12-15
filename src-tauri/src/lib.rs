mod capabilities;
mod discovery;
mod ipp;
mod jobs;
mod printer;
mod queue;
#[cfg(test)]
mod test_support;

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::State;
use tauri::ipc::{InvokeBody, Request};

use capabilities::Capabilities;
use discovery::FoundPrinter;
use jobs::JobStatus;
use printer::{PrinterStatus, PrinterTarget, StatusError};
use queue::DeviceQueue;

struct AppState {
    /// Tutte le richieste alla stampante passano da qui, una alla volta.
    printer: DeviceQueue<reqwest::Client>,
    /// I lavori creati da questa app: (indirizzo della stampante, job-id).
    /// Si leggono e si annullano solo questi, mai quelli di altri computer.
    jobs: Mutex<HashSet<(String, i32)>>,
    /// I nomi dei lavori mandati (indirizzo, nome), ciascuno con il numero di
    /// lavoro più alto noto su quella stampante prima dell'invio: una pagina
    /// persa si cerca solo con questi nomi, e solo fra i numeri più alti.
    sent: Mutex<HashMap<(String, String), i32>>,
}

/// Un lavoro che questa app non ha creato (o un numero impossibile).
#[derive(Debug, thiserror::Error)]
#[error("questo lavoro non è stato mandato da PrintDesk")]
pub struct UnknownJob;

/// Gli errori dei comandi sui lavori: il lavoro non è nostro, o la stampante
/// ha risposto male.
#[derive(Debug, thiserror::Error)]
enum JobError {
    #[error(transparent)]
    Unknown(#[from] UnknownJob),
    #[error(transparent)]
    Printer(#[from] StatusError),
}

/// Quello che fanno i comandi, sempre dalla coda. I test d'integrazione
/// (`test_support::printer_tests`) li chiamano così, senza Tauri.
impl AppState {
    fn new(client: reqwest::Client) -> Self {
        AppState {
            printer: DeviceQueue::new(client),
            jobs: Mutex::new(HashSet::new()),
            sent: Mutex::new(HashMap::new()),
        }
    }

    fn sent(&self) -> MutexGuard<'_, HashMap<(String, String), i32>> {
        self.sent.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Registra il nome prima dell'invio. Il pavimento resta quello del primo
    /// invio con quel nome (un nuovo tentativo dopo "occupata" non lo alza:
    /// la stampante non aveva creato niente).
    fn register_name(&self, target: &PrinterTarget, job_name: &str) {
        let url = target.http_url();
        let floor = self
            .jobs()
            .iter()
            .filter(|(u, _)| *u == url)
            .map(|(_, id)| *id)
            .max()
            .unwrap_or(0);
        self.sent()
            .entry((url, ipp::name_value(job_name).to_owned()))
            .or_insert(floor);
    }

    fn jobs(&self) -> MutexGuard<'_, HashSet<(String, i32)>> {
        // Il registro resta valido anche se un'altra richiesta è andata in panic
        self.jobs.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn remember(&self, target: &PrinterTarget, job_id: i32) {
        self.jobs().insert((target.http_url(), job_id));
    }

    fn check_job(&self, target: &PrinterTarget, job_id: i32) -> Result<(), UnknownJob> {
        let known = job_id > 0 && self.jobs().contains(&(target.http_url(), job_id));
        known.then_some(()).ok_or(UnknownJob)
    }

    async fn status(&self, target: &PrinterTarget) -> Result<PrinterStatus, StatusError> {
        self.printer
            .run(async |http| printer::fetch_status(http, target).await)
            .await
    }

    async fn capabilities(&self, target: &PrinterTarget) -> Result<Capabilities, StatusError> {
        self.printer
            .run(async |http| capabilities::fetch_capabilities(http, target).await)
            .await
    }

    async fn print(
        &self,
        target: &PrinterTarget,
        options: &jobs::PrintOptions,
        jpeg: &[u8],
    ) -> Result<i32, StatusError> {
        self.register_name(target, &options.job_name);
        let job_id = self
            .printer
            .run(async |http| jobs::print_jpeg(http, target, options, jpeg).await)
            .await?;
        self.remember(target, job_id);
        Ok(job_id)
    }

    /// Cerca il lavoro di una pagina la cui risposta si è persa; se c'è,
    /// diventa uno dei nostri e si può seguire o annullare. Solo per i nomi
    /// mandati da questa app, e mai un lavoro già noto o più vecchio dell'invio.
    async fn find(&self, target: &PrinterTarget, job_name: &str) -> Result<Option<i32>, JobError> {
        let url = target.http_url();
        let floor = *self
            .sent()
            .get(&(url.clone(), ipp::name_value(job_name).to_owned()))
            .ok_or(UnknownJob)?;
        let known: HashSet<i32> = self
            .jobs()
            .iter()
            .filter(|(u, _)| *u == url)
            .map(|(_, id)| *id)
            .collect();
        let accept = |id: i32| id > floor && !known.contains(&id);
        let found = self
            .printer
            .run(async |http| jobs::find_job(http, target, job_name, accept).await)
            .await?;
        if let Some(job_id) = found {
            self.remember(target, job_id);
        }
        Ok(found)
    }

    async fn job_status(&self, target: &PrinterTarget, job_id: i32) -> Result<JobStatus, JobError> {
        self.check_job(target, job_id)?;
        Ok(self
            .printer
            .run(async |http| jobs::job_status(http, target, job_id).await)
            .await?)
    }

    async fn cancel(&self, target: &PrinterTarget, job_id: i32) -> Result<(), JobError> {
        self.check_job(target, job_id)?;
        Ok(self
            .printer
            .run(async |http| jobs::cancel_job(http, target, job_id).await)
            .await?)
    }
}

/// Errore mandato all'interfaccia: una categoria e un messaggio leggibile.
#[derive(Debug, Serialize)]
struct CommandError {
    kind: &'static str,
    message: String,
}

/// Cerca le stampanti in rete per qualche secondo.
#[tauri::command]
async fn discover_printers(timeout_ms: Option<u64>) -> Result<Vec<FoundPrinter>, CommandError> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(4000).clamp(500, 15000));
    tauri::async_runtime::spawn_blocking(move || discovery::discover(timeout))
        .await
        .map_err(|e| CommandError {
            kind: "internal",
            message: e.to_string(),
        })?
        .map_err(|e| CommandError {
            kind: "discovery",
            message: e.to_string(),
        })
}

/// Trasforma un indirizzo scritto a mano in una destinazione.
#[tauri::command]
fn parse_printer_address(input: String) -> Result<PrinterTarget, CommandError> {
    printer::parse_address(&input).ok_or_else(|| CommandError {
        kind: "invalid-address",
        message:
            "Indirizzo non valido: serve una stampante della rete di casa, per esempio 192.168.1.20"
                .into(),
    })
}

/// Legge stato, avvisi e inchiostro via IPP.
#[tauri::command]
async fn printer_status(
    state: State<'_, AppState>,
    target: PrinterTarget,
) -> Result<PrinterStatus, CommandError> {
    state.status(&target).await.map_err(CommandError::from)
}

/// Formati, carta, qualità e colore che la stampante dichiara.
#[tauri::command]
async fn printer_capabilities(
    state: State<'_, AppState>,
    target: PrinterTarget,
) -> Result<Capabilities, CommandError> {
    state
        .capabilities(&target)
        .await
        .map_err(CommandError::from)
}

/// Manda una pagina JPEG come lavoro a sé e restituisce il numero del lavoro.
/// Il corpo è binario: vedi `jobs::parse_page_request`.
#[tauri::command]
async fn print_page(state: State<'_, AppState>, request: Request<'_>) -> Result<i32, CommandError> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(CommandError {
            kind: "invalid-request",
            message: "manca la pagina da stampare".into(),
        });
    };
    let (header, jpeg) = jobs::parse_page_request(body).map_err(|e| CommandError {
        kind: "invalid-request",
        message: e.to_string(),
    })?;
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
    target: PrinterTarget,
    job_name: String,
) -> Result<Option<i32>, CommandError> {
    state
        .find(&target, &job_name)
        .await
        .map_err(CommandError::from)
}

/// Avanzamento di un lavoro mandato con `print_page`.
#[tauri::command]
async fn print_job_status(
    state: State<'_, AppState>,
    target: PrinterTarget,
    job_id: i32,
) -> Result<JobStatus, CommandError> {
    state
        .job_status(&target, job_id)
        .await
        .map_err(CommandError::from)
}

#[tauri::command]
async fn cancel_print_job(
    state: State<'_, AppState>,
    target: PrinterTarget,
    job_id: i32,
) -> Result<(), CommandError> {
    state
        .cancel(&target, job_id)
        .await
        .map_err(CommandError::from)
}

impl From<JobError> for CommandError {
    fn from(e: JobError) -> Self {
        match e {
            JobError::Unknown(e) => CommandError {
                kind: "invalid-request",
                message: e.to_string(),
            },
            JobError::Printer(e) => e.into(),
        }
    }
}

impl From<StatusError> for CommandError {
    fn from(e: StatusError) -> Self {
        CommandError {
            kind: e.kind(),
            message: e.to_string(),
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::new(printer::http_client()))
        .invoke_handler(tauri::generate_handler![
            discover_printers,
            parse_printer_address,
            printer_status,
            printer_capabilities,
            print_page,
            find_print_job,
            print_job_status,
            cancel_print_job,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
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
        let target = PrinterTarget {
            host: first.address.clone(),
            port: Some(first.port),
            path: Some(first.path.clone()),
        };
        let status = printer::fetch_status(&printer::http_client(), &target)
            .await
            .unwrap();
        println!("stato: {status:#?}");
        assert!(!status.markers.is_empty());
    }
}
