//! Una finta OfficeJet che parla IPP, sopra `fake_http`.
//!
//! Conosce le operazioni che l'app usa (Get-Printer-Attributes, Print-Job,
//! Get-Job-Attributes, Get-Jobs, Cancel-Job) e si comporta come la vera:
//! - accetta solo JPEG e un documento per volta;
//! - un lavoro avanza di un passo a ogni lettura: in coda, in stampa, finito;
//! - ignora le richieste con "content-type" in minuscolo e resta zitta.
//!
//! Il test può fermarla, tenere fermi i lavori e programmare guasti per le
//! prossime risposte: IPP tagliato, pagina web al posto di IPP, errori HTTP,
//! corpo interrotto, connessione chiusa, silenzio.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use crate::borderless::{MARGINS, MARGINS_SUPPORTED};
use crate::ipp::{self, Attributes, Out, RequestBuilder, Value};

use super::fake_http::{FakeServer, Reply, Request};

pub const PATH: &str = "/ipp/print";

// Stati della stampante e dei lavori (RFC 8011)
pub const IDLE: i32 = 3;
pub const PROCESSING: i32 = 4;
pub const STOPPED: i32 = 5;
pub const JOB_PENDING: i32 = 3;
pub const JOB_PROCESSING: i32 = 5;
pub const JOB_CANCELED: i32 = 7;
pub const JOB_COMPLETED: i32 = 9;

const STATUS_OK: u16 = 0x0000;
const STATUS_BAD_REQUEST: u16 = 0x0400;
const STATUS_NOT_SUPPORTED_OPERATION: u16 = 0x0501;

pub const MEDIA_TYPES: &[&str] = &[
    "stationery",
    "photographic-glossy",
    "com.hp.specialty-glossy",
    "com.hp.specialty-matte",
];

/// Un guasto per la prossima risposta.
#[derive(Debug, Clone)]
pub enum Fault {
    /// Questo corpo come risposta IPP, qualunque cosa contenga
    Body(Vec<u8>),
    /// Risposta IPP valida tagliata a metà, con un Content-Length coerente
    TruncatedIpp,
    /// Una pagina web al posto dell'IPP
    NotIpp,
    /// Stato HTTP di errore
    Http(u16),
    /// Intestazioni HTTP rotte
    BrokenHttp,
    /// Il corpo si interrompe prima del Content-Length annunciato
    CutBody,
    /// Connessione chiusa senza risposta
    Close,
    /// La richiesta ha effetto (un lavoro entra in coda), poi la connessione
    /// si chiude senza risposta: l'app non sa com'è andata
    CloseAfterEffect,
    /// Nessuna risposta: il client deve scadere
    Silent,
}

#[derive(Debug, Clone)]
pub struct Job {
    pub id: i32,
    pub name: String,
    pub user: String,
    pub state: i32,
    pub media_type: Option<String>,
    pub color_mode: Option<String>,
    pub quality: Option<i32>,
    /// Margini a zero in media-col: senza bordi
    pub borderless: bool,
    pub document: Vec<u8>,
}

impl Job {
    fn finished(&self) -> bool {
        self.state >= JOB_CANCELED
    }
}

struct State {
    printer_state: i32,
    reasons: Vec<String>,
    hold: bool,
    latency: Duration,
    jobs: Vec<Job>,
    faults: VecDeque<Fault>,
    operations: Vec<u16>,
    uuid: &'static str,
}

pub struct FakePrinter {
    state: Mutex<State>,
}

impl FakePrinter {
    /// Una stampante pronta, senza server: per montarla accanto ad altri
    /// handler (un finto eSCL) chiamando `handle` per le richieste IPP.
    pub fn new() -> Arc<FakePrinter> {
        Arc::new(FakePrinter {
            state: Mutex::new(State::ready()),
        })
    }

    /// Una stampante pronta, con il suo server.
    pub async fn start() -> (Arc<FakePrinter>, FakeServer) {
        let printer = FakePrinter::new();
        let handler = printer.clone();
        let server = FakeServer::start(move |r: &Request| handler.handle(r)).await;
        (printer, server)
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        // Un test fallito a metà avvelena il Mutex: lo stato resta leggibile
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Allo stesso indirizzo ora risponde un'altra stampante.
    pub fn becomes(&self, uuid: &'static str) {
        self.lock().uuid = uuid;
    }

    /// Ferma la stampante con un motivo, per esempio "media-empty-error".
    pub fn stop(&self, reason: &str) {
        let mut s = self.lock();
        s.printer_state = STOPPED;
        s.reasons = vec![reason.to_string()];
    }

    /// In stampa, per esempio un lavoro di un altro computer.
    pub fn busy(&self) {
        self.lock().printer_state = PROCESSING;
    }

    pub fn resume(&self) {
        let mut s = self.lock();
        s.printer_state = IDLE;
        s.reasons.clear();
    }

    /// Tiene i lavori dove sono, come una stampante che scalda le testine.
    pub fn hold_jobs(&self, hold: bool) {
        self.lock().hold = hold;
    }

    /// Il tempo che passa prima di ogni risposta.
    pub fn set_latency(&self, latency: Duration) {
        self.lock().latency = latency;
    }

    pub fn fail_next(&self, fault: Fault) {
        self.lock().faults.push_back(fault);
    }

    pub fn jobs(&self) -> Vec<Job> {
        self.lock().jobs.clone()
    }

    /// Le operazioni IPP ricevute, nell'ordine (guasti esclusi).
    pub fn operations(&self) -> Vec<u16> {
        self.lock().operations.clone()
    }

    pub fn handle(&self, request: &Request) -> Reply {
        let reply = self.answer(request);
        match self.lock().latency {
            Duration::ZERO => reply,
            latency => Reply::After(latency, Box::new(reply)),
        }
    }

    fn answer(&self, request: &Request) -> Reply {
        if request.method != "POST" || request.path != PATH {
            return Reply::status(404);
        }
        // La OfficeJet non risponde se l'intestazione non è scritta così
        if !request.has_exact_header("Content-Type") {
            return Reply::Silent;
        }
        let mut s = self.lock();
        let fault = s.faults.pop_front();
        let after_effect = matches!(fault, Some(Fault::CloseAfterEffect));
        if let Some(fault) = fault.filter(|_| !after_effect) {
            return fault_reply(fault);
        }
        let Ok(message) = ipp::parse_message(&request.body) else {
            return ipp_reply(response(STATUS_BAD_REQUEST, 0));
        };
        s.operations.push(message.code);
        let id = message.request_id;
        let attrs = &message.attributes;
        let body = match message.code {
            ipp::OP_GET_PRINTER_ATTRIBUTES => printer_attributes(response(STATUS_OK, id), &s),
            ipp::OP_PRINT_JOB => s.print_job(id, attrs, message.document),
            ipp::OP_GET_JOB_ATTRIBUTES => s.job_attributes(id, attrs),
            ipp::OP_CANCEL_JOB => s.cancel_job(id, attrs),
            ipp::OP_GET_JOBS => s.get_jobs(id, attrs),
            _ => response(STATUS_NOT_SUPPORTED_OPERATION, id),
        };
        if after_effect {
            return Reply::Close;
        }
        ipp_reply(body)
    }
}

impl State {
    fn ready() -> State {
        State {
            printer_state: IDLE,
            reasons: Vec::new(),
            hold: false,
            latency: Duration::ZERO,
            jobs: Vec::new(),
            faults: VecDeque::new(),
            operations: Vec::new(),
            uuid: "urn:uuid:00000000-0000-0000-0000-000000003830",
        }
    }

    fn print_job(&mut self, id: u32, attrs: &Attributes, document: &[u8]) -> RequestBuilder {
        let format = ipp::first_text(attrs, "document-format");
        if format.as_deref() != Some("image/jpeg") || !document.starts_with(&[0xFF, 0xD8]) {
            return response(ipp::STATUS_FORMAT_NOT_SUPPORTED, id);
        }
        let media_type = member(attrs, "media-col", "media-type");
        if media_type.as_deref().is_some_and(|t| !MEDIA_TYPES.contains(&t)) {
            return response(ipp::STATUS_ATTRIBUTES_NOT_SUPPORTED, id);
        }
        if self.printer_state == STOPPED {
            return response(ipp::STATUS_NOT_ACCEPTING_JOBS, id);
        }
        // Un documento per volta: il precedente deve essere finito
        if self.jobs.iter().any(|j| !j.finished()) {
            return response(ipp::STATUS_BUSY, id);
        }
        let job = Job {
            id: self.jobs.len() as i32 + 1,
            name: ipp::first_text(attrs, "job-name").unwrap_or_default(),
            user: ipp::first_text(attrs, "requesting-user-name").unwrap_or_default(),
            state: JOB_PENDING,
            media_type,
            color_mode: ipp::first_text(attrs, "print-color-mode"),
            quality: ipp::first_int(attrs, "print-quality"),
            borderless: zero_margins(attrs),
            document: document.to_vec(),
        };
        let reply = response(STATUS_OK, id)
            .job_group()
            .attr("job-id", Out::Integer(job.id))
            .attr("job-state", Out::Enum(job.state));
        self.jobs.push(job);
        reply
    }

    fn job_attributes(&mut self, id: u32, attrs: &Attributes) -> RequestBuilder {
        let (stopped, hold) = (self.printer_state == STOPPED, self.hold);
        let Some(job) = self.job(attrs) else {
            return response(ipp::STATUS_NOT_FOUND, id);
        };
        if !hold && !stopped {
            job.state = match job.state {
                JOB_PENDING => JOB_PROCESSING,
                JOB_PROCESSING => JOB_COMPLETED,
                other => other,
            };
        }
        let state = job.state;
        // Come la OfficeJet vera: i motivi del lavoro restano "none" anche
        // quando è fermo; solo l'annullamento ne ha uno
        let reason = if state == JOB_CANCELED {
            "job-canceled-by-user"
        } else {
            "none"
        };
        let reply = response(STATUS_OK, id)
            .job_group()
            .attr("job-state", Out::Enum(state))
            .attr("job-state-reasons", Out::Keyword(reason));
        if stopped && !job.finished() {
            reply.attr("job-state-message", Out::Name("Carta esaurita"))
        } else {
            reply
        }
    }

    /// Un gruppo per lavoro, i più recenti prima, come la vera.
    fn get_jobs(&self, id: u32, attrs: &Attributes) -> RequestBuilder {
        let completed = ipp::first_text(attrs, "which-jobs").as_deref() == Some("completed");
        let mut reply = response(STATUS_OK, id);
        for job in self.jobs.iter().rev().filter(|j| j.finished() == completed) {
            reply = reply
                .new_job_group()
                .attr("job-id", Out::Integer(job.id))
                .attr("job-name", Out::Name(&job.name))
                .attr("job-originating-user-name", Out::Name(&job.user))
                .attr("job-state", Out::Enum(job.state));
        }
        reply
    }

    fn cancel_job(&mut self, id: u32, attrs: &Attributes) -> RequestBuilder {
        let Some(job) = self.job(attrs) else {
            return response(ipp::STATUS_NOT_FOUND, id);
        };
        if job.finished() {
            return response(ipp::STATUS_NOT_POSSIBLE, id);
        }
        job.state = JOB_CANCELED;
        response(STATUS_OK, id)
    }

    fn job(&mut self, attrs: &Attributes) -> Option<&mut Job> {
        let wanted = ipp::first_int(attrs, "job-id")?;
        self.jobs.iter_mut().find(|j| j.id == wanted)
    }
}

/// Un membro di una collezione: media-col → media-type.
fn member(attrs: &Attributes, collection: &str, name: &str) -> Option<String> {
    match attrs.get(collection)?.first()? {
        Value::Collection(c) => c.get(name)?.first()?.as_lossy_string(),
        _ => None,
    }
}

/// media-col chiede i quattro margini a zero: senza bordi.
fn zero_margins(attrs: &Attributes) -> bool {
    let Some(Value::Collection(c)) = attrs.get("media-col").and_then(|v| v.first()) else {
        return false;
    };
    MARGINS
        .iter()
        .all(|m| c.get(*m).and_then(|v| v.first()).and_then(Value::as_int) == Some(0))
}

/// Le risposte si scrivono con lo stesso costruttore delle richieste: al posto
/// dell'operazione va l'esito. Il lettore dell'app unisce i gruppi, quindi
/// qui basta il gruppo del lavoro, e i testi vanno come `Name`.
fn response(status: u16, request_id: u32) -> RequestBuilder {
    RequestBuilder::new(status, request_id, "ipp://127.0.0.1/ipp/print")
}

fn printer_attributes(reply: RequestBuilder, s: &State) -> RequestBuilder {
    let reasons: Vec<Out> = if s.reasons.is_empty() {
        vec![Out::Keyword("none")]
    } else {
        s.reasons.iter().map(|r| Out::Keyword(r)).collect()
    };
    let reply = reply
        .job_group()
        .attr("printer-state", Out::Enum(s.printer_state))
        .attr_set("printer-state-reasons", &reasons)
        .attr("printer-info", Out::Name("OfficeJet finta"))
        .attr("printer-make-and-model", Out::Name("HP OfficeJet 3830 series"))
        .attr("printer-uuid", Out::Keyword(s.uuid))
        .attr_set("marker-names", &[Out::Name("Black ink"), Out::Name("Tri-color ink")])
        .attr_set(
            "marker-types",
            &[Out::Keyword("ink-cartridge"), Out::Keyword("ink-cartridge")],
        )
        .attr_set(
            "marker-colors",
            &[Out::Name("#000000"), Out::Name("#00FFFF#FF00FF#FFFF00")],
        )
        .attr_set("marker-levels", &[Out::Integer(80), Out::Integer(70)])
        .attr_set("marker-low-levels", &[Out::Integer(10), Out::Integer(10)])
        .attr("media-default", Out::Keyword("iso_a4_210x297mm"))
        .attr("media-ready", Out::Keyword("iso_a4_210x297mm"))
        .attr_set(
            "media-supported",
            &[
                Out::Keyword("iso_a4_210x297mm"),
                Out::Keyword("iso_a5_148x210mm"),
                Out::Keyword("na_letter_8.5x11in"),
                Out::Keyword("na_index-4x6_4x6in"),
                Out::Keyword("custom_min_76.2x127mm"),
            ],
        )
        .attr_set(
            "media-type-supported",
            &MEDIA_TYPES.iter().map(|t| Out::Keyword(t)).collect::<Vec<_>>(),
        )
        .attr(
            "media-col-default",
            Out::Collection(vec![("media-type", Out::Keyword("stationery"))]),
        )
        // Senza bordi solo il 10 × 15 su carta fotografica; l'A4 con i
        // margini soliti. La stampante finta manda tutto a ogni richiesta.
        .attr_set(
            "media-col-database",
            &[
                media_entry(21000, 29700, 296, "stationery"),
                media_entry(10160, 15240, 296, "stationery"),
                media_entry(10160, 15240, 0, "photographic-glossy"),
            ],
        )
        .attr_set(
            "document-format-supported",
            &[Out::MimeType("application/octet-stream"), Out::MimeType("image/jpeg")],
        )
        .attr_set("print-quality-supported", &[Out::Enum(3), Out::Enum(4), Out::Enum(5)])
        .attr("print-quality-default", Out::Enum(4))
        .attr_set(
            "print-color-mode-supported",
            &[Out::Keyword("monochrome"), Out::Keyword("color")],
        );
    // Ogni margine si può togliere, o lasciare di 3 mm
    MARGINS_SUPPORTED
        .iter()
        .fold(reply, |reply, m| reply.attr_set(m, MARGIN_VALUES))
}

const MARGIN_VALUES: &[Out<'static>] = &[Out::Integer(0), Out::Integer(296)];

fn media_entry(width: i32, height: i32, margin: i32, media_type: &'static str) -> Out<'static> {
    let size = Out::Collection(vec![
        ("x-dimension", Out::Integer(width)),
        ("y-dimension", Out::Integer(height)),
    ]);
    let mut members = vec![("media-size", size), ("media-type", Out::Keyword(media_type))];
    for m in MARGINS {
        members.push((m, Out::Integer(margin)));
    }
    Out::Collection(members)
}

fn ipp_reply(message: RequestBuilder) -> Reply {
    Reply::ok("application/ipp", message.finish(&[]))
}

/// La risposta a Get-Printer-Attributes di una stampante pronta, intera.
pub fn valid_status_body() -> Vec<u8> {
    printer_attributes(response(STATUS_OK, 1), &State::ready()).finish(&[])
}

fn fault_reply(fault: Fault) -> Reply {
    let valid = valid_status_body;
    match fault {
        Fault::Body(body) => Reply::ok("application/ipp", body),
        Fault::TruncatedIpp => {
            let mut body = valid();
            body.truncate(body.len() / 2);
            Reply::ok("application/ipp", body)
        }
        Fault::NotIpp => Reply::ok("text/html", b"<html><body>HP OfficeJet</body></html>".to_vec()),
        Fault::Http(status) => Reply::status(status),
        Fault::BrokenHttp => Reply::Raw(b"HTTP/1.1 banana\r\n\r\n".to_vec()),
        Fault::CutBody => {
            let body = valid();
            let sent = body.len() / 3;
            Reply::CutBody { body, sent }
        }
        Fault::Close | Fault::CloseAfterEffect => Reply::Close,
        Fault::Silent => Reply::Silent,
    }
}
