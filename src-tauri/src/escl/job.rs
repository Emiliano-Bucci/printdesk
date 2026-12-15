//! Il lavoro di scansione completo: creazione, pagine, fine e pulizia.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tokio::sync::Notify;

use super::EsclError;
use super::http::{JobUrl, NextDocument, create_job, delete_job, fetch_status, next_document};
use super::settings::{ResolvedScan, ScanSource, scan_settings_xml};
use super::status::{AdfState, ScannerStatus};
use super::stop::StopReason;
use crate::endpoint::Endpoint;
use crate::queue::PrinterQueue;

/// Oltre questo numero di pagine il lavoro si chiude comunque.
const MAX_PAGES: u32 = 60;
/// Attese, tentativi e tetti; nelle prove sono molto più piccoli.
struct Limits {
    /// Lo scanner che si sta scaldando risponde 503 alla creazione
    busy_retries: u32,
    busy_wait: Duration,
    /// La pagina non ancora pronta risponde 503
    not_ready_retries: u32,
    not_ready_wait: Duration,
    create: Duration,
    /// Una pagina A4 a 1200 dpi può richiedere più di un minuto
    page: Duration,
    /// Richiesta che chiude il lavoro dal vetro, e `DELETE`
    cleanup: Duration,
    /// Spazio su disco per tutte le pagine di una scansione: oltre, la
    /// scansione si ferma e tiene le pagine arrivate (vedi `StopReason::Limit`)
    budget: usize,
}

const LIMITS: Limits = Limits {
    busy_retries: 5,
    busy_wait: Duration::from_secs(2),
    not_ready_retries: 60,
    not_ready_wait: Duration::from_millis(1500),
    create: Duration::from_secs(20),
    page: Duration::from_secs(180),
    cleanup: Duration::from_secs(20),
    budget: 2 << 30,
};

/// Annullamento di una scansione in corso, chiesto da un altro comando.
/// Uno nuovo per ogni scansione (vedi [`crate::scan_slot`]): non si riarma.
#[derive(Default)]
pub(crate) struct CancelToken {
    flag: AtomicBool,
    notify: Notify,
}

impl CancelToken {
    pub(crate) fn cancel(&self) {
        self.flag.store(true, Ordering::SeqCst);
        self.notify.notify_waiters();
    }

    pub(crate) fn is_cancelled(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }

    async fn cancelled(&self) {
        loop {
            let notified = self.notify.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            if self.is_cancelled() {
                return;
            }
            notified.await;
        }
    }

    /// Esegue `work`, ma si ferma subito se arriva l'annullamento.
    async fn guard<T>(&self, work: impl Future<Output = Result<T, EsclError>>) -> Result<T, EsclError> {
        if self.is_cancelled() {
            return Err(EsclError::Cancelled);
        }
        tokio::select! {
            result = work => result,
            _ = self.cancelled() => Err(EsclError::Cancelled),
        }
    }

    async fn sleep(&self, d: Duration) -> Result<(), EsclError> {
        self.guard(async {
            tokio::time::sleep(d).await;
            Ok(())
        })
        .await
    }
}

/// Avanzamento, per l'interfaccia.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "event")]
pub(crate) enum ScanEvent {
    /// Lavoro creato: lo scanner parte
    Started,
    /// Si aspetta la pagina `page` (da 1)
    Scanning { page: u32 },
    /// Pagina arrivata
    PageReceived { page: u32, bytes: u64 },
    /// Pagine finite, si salva il file (lo manda chi salva)
    Saving,
}

/// Com'è finita una scansione riuscita.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ScanOutcome {
    pub(crate) pages: u32,
    /// Fermata prima della fine (inceppamento, annullamento dal pannello,
    /// tetto di spazio): le pagine arrivate valgono comunque
    pub(crate) stop: Option<StopReason>,
}

impl ScanOutcome {
    fn complete(pages: u32) -> Self {
        ScanOutcome { pages, stop: None }
    }

    /// Con almeno una pagina la scansione è incompleta ma riuscita; senza
    /// pagine il motivo diventa un errore.
    fn stopped(pages: u32, stop: StopReason) -> Result<Self, EsclError> {
        if pages > 0 {
            return Ok(ScanOutcome {
                pages,
                stop: Some(stop),
            });
        }
        Err(match stop {
            StopReason::Feeder(problem) => EsclError::Feeder(problem),
            StopReason::CancelledAtDevice => EsclError::Cancelled,
            StopReason::Limit => EsclError::TooLarge,
        })
    }
}

/// Scansiona tutte le pagine e le passa a `on_page` una alla volta, appena
/// arrivano: qui non se ne tiene nessuna. Se qualcosa va storto (anche in
/// `on_page`), o se arriva l'annullamento, il lavoro sulla stampante viene
/// cancellato; se lo scanner si ferma a metà, le pagine arrivate valgono.
pub(crate) async fn run_scan(
    queue: &PrinterQueue,
    target: &Endpoint,
    scan: &ResolvedScan,
    cancel: &CancelToken,
    on_event: impl FnMut(ScanEvent),
    on_page: impl FnMut(Vec<u8>) -> Result<(), EsclError>,
) -> Result<ScanOutcome, EsclError> {
    Job {
        queue,
        target,
        scan,
        cancel,
        limits: &LIMITS,
    }
    .run(on_event, on_page)
    .await
}

struct Job<'a> {
    queue: &'a PrinterQueue,
    target: &'a Endpoint,
    scan: &'a ResolvedScan,
    cancel: &'a CancelToken,
    limits: &'a Limits,
}

impl Job<'_> {
    async fn run(
        &self,
        mut on_event: impl FnMut(ScanEvent),
        mut on_page: impl FnMut(Vec<u8>) -> Result<(), EsclError>,
    ) -> Result<ScanOutcome, EsclError> {
        let job = self.create().await?;
        on_event(ScanEvent::Started);
        let result = self.collect(&job, &mut on_event, &mut on_page).await;
        if result.is_err() {
            // Pulizia: anche dopo l'annullamento, mai lasciare un lavoro aperto
            self.delete(&job).await;
        }
        result
    }

    async fn create(&self) -> Result<JobUrl, EsclError> {
        let xml = scan_settings_xml(self.scan);
        let mut attempts = 0;
        loop {
            if self.cancel.is_cancelled() {
                return Err(EsclError::Cancelled);
            }
            // La creazione non si interrompe: la stampante potrebbe aver già
            // creato il lavoro, e senza il suo indirizzo non si potrebbe più
            // cancellarlo
            let created = self
                .queue
                .run(async |c| create_job(c, self.target, &xml, self.limits.create).await)
                .await;
            match created {
                Ok(job) if self.cancel.is_cancelled() => {
                    self.delete(&job).await;
                    return Err(EsclError::Cancelled);
                }
                Ok(job) => return Ok(job),
                Err(EsclError::Busy) if attempts < self.limits.busy_retries => {
                    attempts += 1;
                    self.cancel.sleep(self.limits.busy_wait).await?;
                }
                Err(EsclError::Http(409)) => return Err(self.conflict().await),
                Err(e) => return Err(e),
            }
        }
    }

    /// `409` alla creazione: lo stato dice se l'alimentatore è vuoto, ha un
    /// problema o se lo scanner è solo occupato.
    async fn conflict(&self) -> EsclError {
        let Some(status) = self.status().await else {
            return EsclError::Http(409);
        };
        match (self.scan.source, status.adf) {
            (ScanSource::Feeder, Some(adf)) => adf.problem().unwrap_or(EsclError::Busy),
            _ => EsclError::Busy,
        }
    }

    async fn collect(
        &self,
        job: &JobUrl,
        on_event: &mut impl FnMut(ScanEvent),
        on_page: &mut impl FnMut(Vec<u8>) -> Result<(), EsclError>,
    ) -> Result<ScanOutcome, EsclError> {
        let mut pages = 0;
        let mut used = 0;
        let mut not_ready = 0;
        loop {
            let page = pages + 1;
            on_event(ScanEvent::Scanning { page });
            let max = self.page_max(used);
            let next = self
                .cancel
                .guard(
                    self.queue
                        .run(async |c| next_document(c, job, self.limits.page, max).await),
                )
                .await;
            match next {
                Ok(NextDocument::Page(bytes)) => {
                    not_ready = 0;
                    pages = page;
                    used += bytes.len();
                    on_event(ScanEvent::PageReceived {
                        page,
                        bytes: bytes.len() as u64,
                    });
                    on_page(bytes)?;
                    if self.scan.source == ScanSource::Platen {
                        self.drain(job, used).await;
                        return Ok(ScanOutcome::complete(pages));
                    }
                    if pages >= MAX_PAGES {
                        self.delete(job).await;
                        return Ok(ScanOutcome::complete(pages));
                    }
                }
                Ok(NextDocument::Done) => {
                    return match self.scan.source {
                        ScanSource::Platen => Err(EsclError::NoPages),
                        ScanSource::Feeder => self.feeder_end(job, pages).await,
                    };
                }
                Ok(NextDocument::NotReady) if not_ready < self.limits.not_ready_retries => {
                    not_ready += 1;
                    self.cancel.sleep(self.limits.not_ready_wait).await?;
                }
                Ok(NextDocument::NotReady) => return Err(EsclError::Busy),
                // Oltre il limite della scansione, non della pagina: ci si
                // ferma e le pagine arrivate valgono
                Err(EsclError::TooLarge) if pages > 0 && max < self.scan.page_limit() => {
                    self.delete(job).await;
                    return ScanOutcome::stopped(pages, StopReason::Limit);
                }
                Err(EsclError::Http(code)) if self.scan.source == ScanSource::Feeder => {
                    let adf = self.status().await.and_then(|s| s.adf);
                    // Un guasto a metà: le pagine già arrivate valgono
                    if let Some(problem) = adf.as_ref().and_then(AdfState::feeder_problem)
                        && pages > 0
                    {
                        self.delete(job).await;
                        return ScanOutcome::stopped(pages, StopReason::Feeder(problem));
                    }
                    return Err(adf.and_then(|a| a.problem()).unwrap_or(EsclError::Http(code)));
                }
                Err(e) => return Err(e),
            }
        }
    }

    /// Il massimo per la prossima pagina: il suo limite, entro quello che
    /// resta del tetto della scansione.
    fn page_max(&self, used: usize) -> usize {
        self.scan.page_limit().min(self.limits.budget.saturating_sub(used))
    }

    /// Dal vetro c'è una pagina sola; la richiesta successiva (404) chiude il
    /// lavoro sulla stampante. Se non arriva il 404, il lavoro si cancella.
    async fn drain(&self, job: &JobUrl, used: usize) {
        let max = self.page_max(used);
        let drained = self
            .queue
            .run(async |c| next_document(c, job, self.limits.cleanup, max).await)
            .await;
        if !matches!(drained, Ok(NextDocument::Done)) {
            self.delete(job).await;
        }
    }

    /// Il 404 chiude il lavoro dall'alimentatore sia quando i fogli sono
    /// finiti sia quando lo scanner lo interrompe (inceppamento, annullamento
    /// dal pannello): lo stato del lavoro dice quale dei due.
    async fn feeder_end(&self, job: &JobUrl, pages: u32) -> Result<ScanOutcome, EsclError> {
        let status = self.status().await;
        let adf = status.as_ref().and_then(|s| s.adf.as_ref());
        // Lavoro concluso, non trovato o stato illeggibile: il 404 è la fine
        // normale. Lo scanner elenca solo gli ultimi lavori e può averlo già
        // tolto; un lavoro interrotto, invece, resta in elenco come Aborted.
        if let Some(info) = status.as_ref().and_then(|s| s.job(job.path(), job.uuid()))
            && info.interrupted()
        {
            return ScanOutcome::stopped(pages, info.stop_reason(adf));
        }
        if pages > 0 {
            return Ok(ScanOutcome::complete(pages));
        }
        // Nessuna pagina: l'alimentatore dice perché (di solito è vuoto)
        Err(adf.and_then(AdfState::problem).unwrap_or(EsclError::NoPages))
    }

    async fn status(&self) -> Option<ScannerStatus> {
        self.queue.run(async |c| fetch_status(c, self.target).await).await.ok()
    }

    async fn delete(&self, job: &JobUrl) {
        self.queue
            .run(async |c| delete_job(c, job, self.limits.cleanup).await)
            .await;
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use super::*;
    use crate::escl::capabilities::parse_capabilities;
    use crate::escl::settings::{ScanColor, ScanSettings, resolve};
    use crate::escl::stop::FeederProblem;
    use crate::escl::testing::{CAPS, PAGE, STATUS_IDLE, fake_scanner, queue, status_xml};
    use crate::test_support::fake_http::{Reply, Request, Stats};

    const FAST: Limits = Limits {
        busy_retries: 3,
        busy_wait: Duration::from_millis(10),
        not_ready_retries: 3,
        not_ready_wait: Duration::from_millis(10),
        create: Duration::from_secs(2),
        page: Duration::from_secs(2),
        cleanup: Duration::from_millis(300),
        budget: 2 << 30,
    };

    const JPEG: &str = "Content-Type: image/jpeg\r\n";
    const XML: &str = "Content-Type: text/xml\r\n";
    const POST: &str = "POST /eSCL/ScanJobs";
    const NEXT: &str = "GET /eSCL/ScanJobs/job/NextDocument";
    const STATUS: &str = "GET /eSCL/ScannerStatus";
    const DELETE: &str = "DELETE /eSCL/ScanJobs/job";

    /// L'errore atteso in una tabella di casi
    type Expected = fn(&EsclError) -> bool;

    fn scan(source: ScanSource, color: ScanColor) -> ResolvedScan {
        let caps = parse_capabilities(CAPS).unwrap();
        resolve(
            &ScanSettings {
                source,
                resolution: 75,
                color,
            },
            &caps,
        )
        .unwrap()
    }

    /// Esito, pagine ricevute e righe di richiesta di una scansione.
    struct Outcome {
        result: Result<ScanOutcome, EsclError>,
        pages: Vec<Vec<u8>>,
        events: Vec<ScanEvent>,
        log: Arc<Stats>,
    }

    /// Un finto scanner che crea sempre il lavoro "job": `next` risponde a
    /// `NextDocument` (con il numero della richiesta, da 1), `status` a
    /// `ScannerStatus`; `DELETE` risponde 200.
    async fn scan_with(
        source: ScanSource,
        next: impl Fn(u32) -> Reply + Send + Sync + 'static,
        status: Option<String>,
    ) -> Outcome {
        scan_full(scan(source, ScanColor::Color), &FAST, next, status, |_| Ok(())).await
    }

    async fn scan_full(
        scan: ResolvedScan,
        limits: &Limits,
        next: impl Fn(u32) -> Reply + Send + Sync + 'static,
        status: Option<String>,
        mut on_page: impl FnMut(&[u8]) -> Result<(), EsclError>,
    ) -> Outcome {
        let served = Mutex::new(0);
        let (target, log) = fake_scanner(move |req: &Request| {
            let line = req.line();
            if line == POST {
                Reply::raw_http("201 Created", "Location: /eSCL/ScanJobs/job\r\n", b"")
            } else if line == NEXT {
                let mut n = served.lock().unwrap();
                *n += 1;
                next(*n)
            } else if line == STATUS {
                status.as_ref().map_or_else(
                    || Reply::raw_http("500 X", "", b""),
                    |s| Reply::raw_http("200 OK", XML, s.as_bytes()),
                )
            } else if line == DELETE {
                Reply::raw_http("200 OK", "", b"")
            } else {
                Reply::raw_http("500 X", "", b"")
            }
        })
        .await;
        let mut pages = Vec::new();
        let mut events = Vec::new();
        let job = Job {
            queue: &queue(),
            target: &target,
            scan: &scan,
            cancel: &CancelToken::default(),
            limits,
        };
        let result = job
            .run(
                |e| events.push(e),
                |p| {
                    on_page(&p)?;
                    pages.push(p);
                    Ok(())
                },
            )
            .await;
        Outcome {
            result,
            pages,
            events,
            log,
        }
    }

    fn not_found() -> Reply {
        Reply::raw_http("404 Not Found", "", b"")
    }

    fn page(body: &[u8]) -> Reply {
        Reply::raw_http("200 OK", JPEG, body)
    }

    fn complete(pages: u32) -> ScanOutcome {
        ScanOutcome { pages, stop: None }
    }

    fn incomplete(pages: u32, stop: StopReason) -> ScanOutcome {
        ScanOutcome {
            pages,
            stop: Some(stop),
        }
    }

    /// Due pagine, poi il 404 che chiude il lavoro.
    fn two_pages(n: u32) -> Reply {
        match n {
            1 => page(b"p1"),
            2 => page(b"p2"),
            _ => not_found(),
        }
    }

    fn job_status(adf: &str, state: &str, reason: &str) -> Option<String> {
        Some(status_xml(adf, Some(("/eSCL/ScanJobs/job", state, reason))))
    }

    #[tokio::test]
    async fn platen_scan_like_the_officejet() {
        let out = scan_with(
            ScanSource::Platen,
            |n| if n == 1 { page(PAGE) } else { not_found() },
            None,
        )
        .await;
        assert_eq!(out.result.unwrap(), complete(1));
        assert_eq!(out.pages, vec![PAGE.to_vec()]);
        assert_eq!(
            out.events,
            vec![
                ScanEvent::Started,
                ScanEvent::Scanning { page: 1 },
                ScanEvent::PageReceived {
                    page: 1,
                    bytes: PAGE.len() as u64
                },
            ]
        );
        // POST, pagina, poi la richiesta che chiude il lavoro; nessun DELETE
        assert_eq!(out.log.log(), vec![POST, NEXT, NEXT]);
        // La OfficeJet vuole le intestazioni con le maiuscole
        let post = &out.log.received()[0];
        assert!(post.has_exact_header("Content-Type"), "{post:?}");
        assert_eq!(post.header("Content-Type"), Some("text/xml"));
        let xml = post.text();
        assert!(xml.contains("<pwg:InputSource>Platen</pwg:InputSource>"), "{xml}");
        assert!(xml.contains("<scan:Intent>Document</scan:Intent>"), "{xml}");
    }

    /// Un vetro che non risponde 404 dopo la pagina: il lavoro si chiude con DELETE.
    #[tokio::test]
    async fn platen_job_without_404_is_deleted() {
        for second in [
            Reply::raw_http("503 Service Unavailable", "", b""),
            Reply::Silent,
            page(b"again"),
        ] {
            let out = scan_with(
                ScanSource::Platen,
                move |n| if n == 1 { page(PAGE) } else { second.clone() },
                None,
            )
            .await;
            assert_eq!(out.result.unwrap(), complete(1));
            assert_eq!(out.log.log(), vec![POST, NEXT, NEXT, DELETE]);
        }
    }

    #[tokio::test]
    async fn empty_platen_answer_is_no_pages() {
        let out = scan_with(ScanSource::Platen, |_| not_found(), None).await;
        assert!(matches!(out.result, Err(EsclError::NoPages)), "{:?}", out.result.err());
    }

    #[tokio::test]
    async fn feeder_scans_until_404() {
        let done = status_xml(
            "ScannerAdfEmpty",
            Some(("/eSCL/ScanJobs/job", "Completed", "JobCompletedSuccessfully")),
        );
        let out = scan_with(
            ScanSource::Feeder,
            |n| match n {
                1 => Reply::raw_http("503 Service Unavailable", "", b""),
                2 => page(b"page-one"),
                // Senza Content-Length, a pezzi
                3 => Reply::chunked("200 OK", JPEG, &[b"page-", b"two"]),
                _ => not_found(),
            },
            Some(done),
        )
        .await;
        assert_eq!(out.result.unwrap(), complete(2));
        assert_eq!(out.pages, vec![b"page-one".to_vec(), b"page-two".to_vec()]);
        assert_eq!(out.log.log(), vec![POST, NEXT, NEXT, NEXT, NEXT, STATUS]);
    }

    /// Un inceppamento a metà: le pagine arrivate si salvano, con il motivo.
    #[tokio::test]
    async fn feeder_jam_keeps_the_pages() {
        let jam = |p| StopReason::Feeder(p);
        for (adf, state, stop) in [
            ("ScannerAdfJam", "Aborted", jam(FeederProblem::Jam)),
            ("ScannerAdfMispick", "Aborted", jam(FeederProblem::Mispick)),
            ("ScannerAdfMultipickDetected", "Canceled", jam(FeederProblem::Multipick)),
        ] {
            let out = scan_with(ScanSource::Feeder, two_pages, job_status(adf, state, "JobFailed")).await;
            assert_eq!(out.result.unwrap(), incomplete(2, stop), "{adf}");
            assert_eq!(out.pages, vec![b"p1".to_vec(), b"p2".to_vec()]);
            // Il 404 ha già chiuso il lavoro: niente DELETE
            assert_eq!(out.log.log(), vec![POST, NEXT, NEXT, NEXT, STATUS]);
        }
    }

    /// Senza pagine l'interruzione resta un errore, con il testo tradotto.
    #[tokio::test]
    async fn feeder_jam_without_pages_is_an_error() {
        let out = scan_with(
            ScanSource::Feeder,
            |_| not_found(),
            job_status("ScannerAdfJam", "Aborted", "JobFailed"),
        )
        .await;
        let err = out.result.unwrap_err();
        assert!(matches!(err, EsclError::Feeder(FeederProblem::Jam)), "{err:?}");
        assert_eq!(err.to_string(), "un foglio si è inceppato nell'alimentatore");
        let status = job_status("ScannerAdfLoaded", "Aborted", "SomethingNew");
        let out = scan_with(ScanSource::Feeder, |_| not_found(), status).await;
        let err = out.result.unwrap_err();
        assert_eq!(
            (err.kind(), err.to_string().as_str()),
            ("feeder", "problema con l'alimentatore")
        );
    }

    /// Annullata dal pannello: senza pagine è un annullamento, con pagine è
    /// una scansione incompleta.
    #[tokio::test]
    async fn cancelled_at_the_device() {
        for reason in ["JobCanceledByUser", "JobCanceledAtDevice"] {
            let status = job_status("ScannerAdfLoaded", "Canceled", reason);
            let out = scan_with(ScanSource::Feeder, |_| not_found(), status.clone()).await;
            assert!(
                matches!(out.result, Err(EsclError::Cancelled)),
                "{reason}: {:?}",
                out.result
            );
            let out = scan_with(ScanSource::Feeder, two_pages, status).await;
            assert_eq!(
                out.result.unwrap(),
                incomplete(2, StopReason::CancelledAtDevice),
                "{reason}"
            );
            assert_eq!(out.pages.len(), 2);
        }
    }

    /// Un errore HTTP a metà con l'alimentatore inceppato: le pagine valgono.
    #[tokio::test]
    async fn feeder_http_error_after_pages() {
        let status = Some(status_xml("ScannerAdfJam", None));
        let out = scan_with(
            ScanSource::Feeder,
            |n| {
                if n == 1 {
                    page(b"p1")
                } else {
                    Reply::raw_http("500 X", "", b"")
                }
            },
            status,
        )
        .await;
        assert_eq!(
            out.result.unwrap(),
            incomplete(1, StopReason::Feeder(FeederProblem::Jam))
        );
        assert_eq!(out.log.log(), vec![POST, NEXT, NEXT, STATUS, DELETE]);
    }

    #[tokio::test]
    async fn feeder_end_without_job_in_status() {
        // Lavoro non più in elenco, o stato illeggibile: le pagine arrivate valgono
        for status in [Some(status_xml("ScannerAdfEmpty", None)), None] {
            let out = scan_with(
                ScanSource::Feeder,
                |n| if n == 1 { page(b"p1") } else { not_found() },
                status,
            )
            .await;
            assert_eq!(out.result.unwrap(), complete(1));
        }
    }

    /// Zero pagine non vuol dire sempre "vuoto": decide `AdfState`.
    #[tokio::test]
    async fn feeder_without_pages() {
        let cases: [(Option<&str>, Expected); 4] = [
            (Some("ScannerAdfEmpty"), |e| matches!(e, EsclError::FeederEmpty)),
            (Some("ScannerAdfHatchOpen"), |e| matches!(e, EsclError::Feeder(_))),
            (Some("ScannerAdfLoaded"), |e| matches!(e, EsclError::NoPages)),
            (None, |e| matches!(e, EsclError::NoPages)),
        ];
        for (adf, expected) in cases {
            let status = adf.map(|adf| status_xml(adf, None));
            let out = scan_with(ScanSource::Feeder, |_| not_found(), status).await;
            let err = out.result.unwrap_err();
            assert!(expected(&err), "{adf:?}: {err:?}");
        }
    }

    #[tokio::test]
    async fn feeder_http_error_reads_the_feeder() {
        let jam = Some(status_xml("ScannerAdfJam", None));
        let out = scan_with(ScanSource::Feeder, |_| Reply::raw_http("500 X", "", b""), jam).await;
        assert!(
            matches!(out.result, Err(EsclError::Feeder(FeederProblem::Jam))),
            "{:?}",
            out.result.err()
        );
        let out = scan_with(ScanSource::Feeder, |_| Reply::raw_http("500 X", "", b""), None).await;
        assert!(
            matches!(out.result, Err(EsclError::Http(500))),
            "{:?}",
            out.result.err()
        );
        assert_eq!(out.log.log(), vec![POST, NEXT, STATUS, DELETE]);
    }

    #[tokio::test]
    async fn page_never_ready_is_busy() {
        let out = scan_with(
            ScanSource::Platen,
            |_| Reply::raw_http("503 Service Unavailable", "", b""),
            None,
        )
        .await;
        assert!(matches!(out.result, Err(EsclError::Busy)), "{:?}", out.result.err());
        // Il primo tentativo e i tre di riserva, poi la pulizia
        assert_eq!(out.log.log(), vec![POST, NEXT, NEXT, NEXT, NEXT, DELETE]);
    }

    #[tokio::test]
    async fn storage_failure_deletes_the_job() {
        let scan = scan(ScanSource::Feeder, ScanColor::Color);
        let out = scan_full(
            scan,
            &FAST,
            |n| if n < 3 { page(b"p") } else { not_found() },
            None,
            |_| Err(EsclError::Storage("disco pieno".into())),
        )
        .await;
        assert!(matches!(&out.result, Err(EsclError::Storage(r)) if r == "disco pieno"));
        assert_eq!(out.result.unwrap_err().kind(), "storage");
        assert_eq!(out.log.log(), vec![POST, NEXT, DELETE]);
    }

    #[tokio::test]
    async fn page_over_its_limit_is_refused() {
        // A 75 dpi in grigio una pagina sta sotto il MB
        let scan = scan(ScanSource::Platen, ScanColor::Gray);
        let big = vec![0u8; scan.page_limit() + 1];
        let out = scan_full(scan, &FAST, move |_| page(&big), None, |_| Ok(())).await;
        assert!(matches!(out.result, Err(EsclError::TooLarge)), "{:?}", out.result.err());
        assert_eq!(out.log.log(), vec![POST, NEXT, DELETE]);
    }

    #[test]
    fn budget_limits_the_next_page() {
        let scan = scan(ScanSource::Feeder, ScanColor::Color);
        let job = Job {
            queue: &queue(),
            target: &Endpoint {
                host: "h".into(),
                port: None,
                path: None,
            },
            scan: &scan,
            cancel: &CancelToken::default(),
            limits: &LIMITS,
        };
        // Il testo di `StopReason::Limit` dice 2 GB
        assert_eq!(LIMITS.budget, 2 << 30);
        assert_eq!(job.page_max(0), scan.page_limit());
        assert_eq!(job.page_max(LIMITS.budget - 10), 10);
        assert_eq!(job.page_max(LIMITS.budget + 10), 0);
    }

    /// Oltre il tetto della scansione: DELETE, e le pagine arrivate valgono.
    #[tokio::test]
    async fn budget_stops_the_scan() {
        let limits = Limits { budget: 20, ..FAST };
        let next = |n| match n {
            1 => page(b"page-one"),
            2 => page(b"page-two"),
            _ => page(b"page-three"),
        };
        let out = scan_full(scan(ScanSource::Feeder, ScanColor::Color), &limits, next, None, |_| {
            Ok(())
        })
        .await;
        assert_eq!(out.result.unwrap(), incomplete(2, StopReason::Limit));
        assert_eq!(out.pages, vec![b"page-one".to_vec(), b"page-two".to_vec()]);
        assert_eq!(out.log.log(), vec![POST, NEXT, NEXT, NEXT, DELETE]);
    }

    /// Creazione: 503 si riprova, poi si arrende.
    #[tokio::test]
    async fn busy_on_create_is_retried() {
        let tries = Arc::new(Mutex::new(0));
        let counter = tries.clone();
        let (target, log) = fake_scanner(move |req: &Request| {
            let line = req.line();
            if line == POST {
                let mut n = counter.lock().unwrap();
                *n += 1;
                if *n < 3 {
                    Reply::raw_http("503 Service Unavailable", "", b"")
                } else {
                    Reply::raw_http("201 Created", "Location: /eSCL/ScanJobs/job\r\n", b"")
                }
            } else {
                not_found()
            }
        })
        .await;
        let scan = scan(ScanSource::Platen, ScanColor::Color);
        let job = Job {
            queue: &queue(),
            target: &target,
            scan: &scan,
            cancel: &CancelToken::default(),
            limits: &FAST,
        };
        assert!(job.create().await.is_ok());
        assert_eq!(log.log(), vec![POST, POST, POST]);

        let (target, log) = fake_scanner(|_: &Request| Reply::raw_http("503 Service Unavailable", "", b"")).await;
        let job = Job { target: &target, ..job };
        assert!(matches!(job.create().await, Err(EsclError::Busy)));
        assert_eq!(log.log().len(), 1 + FAST.busy_retries as usize);
    }

    /// 409 alla creazione: decide lo stato dell'alimentatore.
    #[tokio::test]
    async fn conflict_on_create() {
        let cases: [(ScanSource, Option<String>, Expected); 6] = [
            (ScanSource::Feeder, Some(STATUS_IDLE.into()), |e| {
                matches!(e, EsclError::FeederEmpty)
            }),
            (ScanSource::Feeder, Some(status_xml("ScannerAdfLoaded", None)), |e| {
                matches!(e, EsclError::Busy)
            }),
            (
                ScanSource::Feeder,
                Some(status_xml("ScannerAdfProcessing", None)),
                |e| matches!(e, EsclError::Busy),
            ),
            (ScanSource::Feeder, Some(status_xml("ScannerAdfJam", None)), |e| {
                matches!(e, EsclError::Feeder(FeederProblem::Jam))
            }),
            (ScanSource::Platen, Some(STATUS_IDLE.into()), |e| {
                matches!(e, EsclError::Busy)
            }),
            (ScanSource::Feeder, None, |e| matches!(e, EsclError::Http(409))),
        ];
        for (source, status, expected) in cases {
            let (target, log) = fake_scanner(move |req: &Request| {
                let line = req.line();
                match (line.as_str(), &status) {
                    (POST, _) => Reply::raw_http("409 Conflict", "", b""),
                    (STATUS, Some(s)) => Reply::raw_http("200 OK", XML, s.as_bytes()),
                    _ => Reply::raw_http("500 X", "", b""),
                }
            })
            .await;
            let scan = scan(source, ScanColor::Color);
            let err = run_scan(&queue(), &target, &scan, &CancelToken::default(), |_| {}, |_| Ok(()))
                .await
                .unwrap_err();
            assert!(expected(&err), "{source:?}: {err:?}");
            assert_eq!(log.log(), vec![POST, STATUS]);
        }
    }

    #[tokio::test]
    async fn cancel_deletes_the_job() {
        let (target, log) = fake_scanner(move |req: &Request| {
            let line = req.line();
            match line.as_str() {
                POST => Reply::raw_http("201 Created", "Location: /eSCL/ScanJobs/job\r\n", b""),
                // Lo scanner "lavora": la pagina non arriva
                NEXT => Reply::Silent,
                DELETE => Reply::raw_http("200 OK", "", b""),
                _ => Reply::raw_http("500 X", "", b""),
            }
        })
        .await;
        let scan = scan(ScanSource::Platen, ScanColor::Color);
        let cancel = Arc::new(CancelToken::default());
        let canceller = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(100)).await;
            canceller.cancel();
        });
        let err = run_scan(&queue(), &target, &scan, &cancel, |_| {}, |_| Ok(()))
            .await
            .unwrap_err();
        assert!(matches!(err, EsclError::Cancelled), "{err:?}");
        assert_eq!(log.log(), vec![POST, NEXT, DELETE]);
    }
}
