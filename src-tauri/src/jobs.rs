//! Lavori di stampa: Print-Job con una pagina JPEG, avanzamento e annullamento.
//!
//! La OfficeJet non accetta più documenti nello stesso lavoro
//! (`multiple-document-jobs-supported = false`) e non legge i PDF: l'interfaccia
//! trasforma ogni pagina in un JPEG già nel formato della carta e la manda
//! come lavoro a sé, aspettando che il precedente sia finito. Le copie sono
//! giri ripetuti di tutte le pagine (1-2-3, 1-2-3), quindi ogni lavoro ha una
//! copia sola.

use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::borderless::{MARGINS, MEDIA_RANGE_HMM, bordered_only};
use crate::endpoint::Endpoint;
use crate::ipp::{self, Attributes, Out};
use crate::printer::{StatusError, next_request_id, send_ipp, send_ipp_response};

/// Nome con cui i lavori compaiono sulla stampante (serve anche per annullarli).
const USER_NAME: &str = "PrintDesk";

/// Una pagina JPEG da 300 dpi può pesare qualche MB: lasciamo tempo all'invio.
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(90);

/// La OfficeJet accetta JPEG fino a 12288 KB (`jpeg-k-octets-supported`).
pub const MAX_PAGE_BYTES: usize = 12288 * 1024;

/// L'intestazione JSON di una pagina: poche centinaia di byte, in uno spazio
/// fisso di questa misura riempito di spazi (api/printer.ts, PAGE_HEADER_BYTES).
const MAX_HEADER_BYTES: usize = 4096;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintOptions {
    /// Misure della carta in centesimi di millimetro (A4: 21000 × 29700)
    pub width_hmm: i32,
    pub height_hmm: i32,
    /// "stationery", "photographic-glossy"… come la stampante li dichiara
    pub media_type: String,
    pub quality: Quality,
    pub color: bool,
    pub job_name: String,
    /// Senza bordi: margini a zero. Solo per le carte che la stampante
    /// dichiara così (borderless.rs), mai per buste e Legal.
    #[serde(default)]
    pub borderless: bool,
}

/// print-quality (RFC 8011 §5.2.13), nelle due direzioni.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Quality {
    Draft,
    Normal,
    High,
}

impl Quality {
    pub fn ipp_enum(self) -> i32 {
        match self {
            Quality::Draft => 3,
            Quality::Normal => 4,
            Quality::High => 5,
        }
    }

    pub fn from_ipp(n: i32) -> Option<Quality> {
        match n {
            3 => Some(Quality::Draft),
            4 => Some(Quality::Normal),
            5 => Some(Quality::High),
            _ => None,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum OptionsError {
    #[error("formato carta non valido")]
    Media,
    #[error("tipo di carta non valido")]
    MediaType,
    #[error("buste e Legal si stampano solo con i bordi")]
    Borderless,
    #[error("la stampante non ha dichiarato il senza bordi per questa carta")]
    BorderlessNotDeclared,
    #[error("non riesco a leggere le carte senza bordi: riprova fra qualche minuto, o stampa con i bordi")]
    BorderlessUnread,
}

impl PrintOptions {
    /// L'interfaccia offre solo i valori che la stampante dichiara; qui si
    /// controlla soltanto che siano plausibili prima di metterli nella richiesta.
    pub fn validate(&self) -> Result<(), OptionsError> {
        if !MEDIA_RANGE_HMM.contains(&self.width_hmm) || !MEDIA_RANGE_HMM.contains(&self.height_hmm) {
            return Err(OptionsError::Media);
        }
        if !ipp::is_keyword(&self.media_type) {
            return Err(OptionsError::MediaType);
        }
        // Qui solo buste e Legal: se la stampante permette il senza bordi con
        // questa carta lo controlla AppState::check_borderless, con quello che
        // la stampante ha dichiarato
        if self.borderless && bordered_only(None, self.width_hmm, self.height_hmm, &self.media_type) {
            return Err(OptionsError::Borderless);
        }
        Ok(())
    }
}

/// Una pagina come arriva dall'interfaccia, in un solo blocco binario per non
/// trasformare megabyte di JPEG in JSON: 4 byte con la lunghezza
/// dell'intestazione (little endian), l'intestazione JSON, poi il JPEG.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageHeader {
    pub target: Endpoint,
    pub options: PrintOptions,
}

#[derive(Debug, thiserror::Error)]
pub enum PageError {
    #[error("richiesta di stampa malformata")]
    Malformed,
    #[error("la pagina non è un'immagine JPEG")]
    NotJpeg,
    #[error("pagina troppo grande ({0} MB): la stampante accetta al massimo 12 MB")]
    TooLarge(usize),
    #[error(transparent)]
    Options(#[from] OptionsError),
}

pub fn parse_page_request(body: &[u8]) -> Result<(PageHeader, &[u8]), PageError> {
    let (len_bytes, rest) = body.split_first_chunk::<4>().ok_or(PageError::Malformed)?;
    let header_len = u32::from_le_bytes(*len_bytes) as usize;
    if header_len > MAX_HEADER_BYTES || header_len > rest.len() {
        return Err(PageError::Malformed);
    }
    let (header, jpeg) = rest.split_at(header_len);
    let header: PageHeader = serde_json::from_slice(header).map_err(|_| PageError::Malformed)?;
    header.options.validate()?;
    // Un JPEG comincia con FF D8 FF
    if !jpeg.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Err(PageError::NotJpeg);
    }
    if jpeg.len() > MAX_PAGE_BYTES {
        return Err(PageError::TooLarge(jpeg.len().div_ceil(1024 * 1024)));
    }
    Ok((header, jpeg))
}

/// Costruisce il Print-Job con la pagina JPEG in coda.
pub fn print_job_request(id: u32, uri: &str, opts: &PrintOptions, jpeg: &[u8]) -> Vec<u8> {
    let job_name = if opts.job_name.trim().is_empty() {
        USER_NAME
    } else {
        opts.job_name.trim()
    };
    let mut media_col = vec![
        (
            "media-size",
            Out::Collection(vec![
                ("x-dimension", Out::Integer(opts.width_hmm)),
                ("y-dimension", Out::Integer(opts.height_hmm)),
            ]),
        ),
        ("media-type", Out::Keyword(&opts.media_type)),
        ("media-source", Out::Keyword("main")),
    ];
    if opts.borderless {
        for margin in MARGINS {
            media_col.push((margin, Out::Integer(0)));
        }
    }
    ipp::RequestBuilder::new(ipp::OP_PRINT_JOB, id, uri)
        .attr("requesting-user-name", Out::Name(USER_NAME))
        .attr("job-name", Out::Name(job_name))
        .attr("document-format", Out::MimeType("image/jpeg"))
        .job_group()
        .attr("media-col", Out::Collection(media_col))
        .attr("print-quality", Out::Enum(opts.quality.ipp_enum()))
        .attr(
            "print-color-mode",
            Out::Keyword(if opts.color { "color" } else { "monochrome" }),
        )
        // La pagina è già nel formato della carta: la stampante la adatta
        // solo all'area stampabile (circa 3 mm di margine, nessuno senza bordi).
        .attr("print-scaling", Out::Keyword("fit"))
        .attr("orientation-requested", Out::Enum(3)) // verticale
        .finish(jpeg)
}

/// Manda una pagina e restituisce il numero del lavoro.
pub async fn print_jpeg(
    client: &reqwest::Client,
    target: &Endpoint,
    opts: &PrintOptions,
    jpeg: &[u8],
) -> Result<i32, StatusError> {
    let body = print_job_request(next_request_id(), &target.ipp_uri(), opts, jpeg);
    let attrs = send_ipp(client, target, body, Some(UPLOAD_TIMEOUT)).await?;
    ipp::first_int(&attrs, "job-id").ok_or(StatusError::Ipp(ipp::IppError::Malformed("manca job-id")))
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JobStatus {
    /// pending, held, processing, stopped, canceled, aborted, completed,
    /// gone (la stampante non lo conosce più: è finito da tempo), unknown
    pub state: &'static str,
    pub message: Option<String>,
    /// job-state-reasons senza "none", per esempio "job-printing" o
    /// "printer-stopped": dicono perché un lavoro è fermo
    pub reasons: Vec<String>,
    /// Il lavoro non avanzerà più: completato, annullato, interrotto o sparito
    pub finished: bool,
}

const GONE: JobStatus = JobStatus {
    state: "gone",
    message: None,
    reasons: Vec::new(),
    finished: true,
};

/// Più motivi di così non servono all'interfaccia.
const MAX_JOB_REASONS: usize = 16;

/// Richiesta su un lavoro già mandato (Get-Job-Attributes, Cancel-Job).
fn job_request(operation: u16, target: &Endpoint, job_id: i32) -> ipp::RequestBuilder {
    ipp::RequestBuilder::new(operation, next_request_id(), &target.ipp_uri())
        .attr("job-id", Out::Integer(job_id))
        .attr("requesting-user-name", Out::Name(USER_NAME))
}

/// Il lavoro non c'è più nella cronologia della stampante.
fn is_gone(e: &StatusError) -> bool {
    matches!(
        e,
        StatusError::Ipp(ipp::IppError::Status(ipp::STATUS_NOT_FOUND | ipp::STATUS_GONE))
    )
}

pub async fn job_status(client: &reqwest::Client, target: &Endpoint, job_id: i32) -> Result<JobStatus, StatusError> {
    let body = job_request(ipp::OP_GET_JOB_ATTRIBUTES, target, job_id)
        .keywords(
            "requested-attributes",
            &["job-state", "job-state-message", "job-state-reasons"],
        )
        .finish(&[]);
    match send_ipp(client, target, body, None).await {
        Ok(attrs) => Ok(job_status_from(&attrs)),
        Err(e) if is_gone(&e) => Ok(GONE),
        Err(e) => Err(e),
    }
}

pub async fn cancel_job(client: &reqwest::Client, target: &Endpoint, job_id: i32) -> Result<(), StatusError> {
    let body = job_request(ipp::OP_CANCEL_JOB, target, job_id).finish(&[]);
    match send_ipp(client, target, body, None).await {
        Ok(_) => Ok(()),
        // Il lavoro era già finito, annullato o sparito: non resta niente da fermare
        Err(StatusError::Ipp(ipp::IppError::Status(ipp::STATUS_NOT_POSSIBLE))) => Ok(()),
        Err(e) if is_gone(&e) => Ok(()),
        Err(e) => Err(e),
    }
}

pub fn job_status_from(attrs: &Attributes) -> JobStatus {
    let state = match ipp::first_int(attrs, "job-state") {
        Some(3) => "pending",
        Some(4) => "held",
        Some(5) => "processing",
        Some(6) => "stopped",
        Some(7) => "canceled",
        Some(8) => "aborted",
        Some(9) => "completed",
        _ => "unknown",
    };
    let reasons = ipp::strings(attrs, "job-state-reasons")
        .into_iter()
        .filter(|r| r != "none" && ipp::is_keyword(r))
        .take(MAX_JOB_REASONS)
        .collect();
    JobStatus {
        state,
        message: ipp::first_text(attrs, "job-state-message"),
        reasons,
        finished: matches!(state, "canceled" | "aborted" | "completed"),
    }
}

/// Quali lavori elenca un Get-Jobs (`which-jobs`).
#[derive(Debug, Clone, Copy)]
pub(crate) enum WhichJobs {
    NotCompleted,
    Completed,
}

impl WhichJobs {
    fn keyword(self) -> &'static str {
        match self {
            WhichJobs::NotCompleted => "not-completed",
            WhichJobs::Completed => "completed",
        }
    }
}

/// Dove cercare una pagina persa, in ordine: prima tra i lavori aperti, poi
/// tra i finiti (una pagina sola esce in pochi secondi).
pub(crate) const FIND_IN: [WhichJobs; 2] = [WhichJobs::NotCompleted, WhichJobs::Completed];

/// Ritrova un lavoro di PrintDesk dal nome fra i lavori `which` (vedi
/// [`FIND_IN`]), quando la risposta al Print-Job si è persa: la pagina può
/// essere entrata in coda lo stesso. `accept` scarta i numeri che non
/// possono essere quella pagina (già noti, o più vecchi dell'invio); fra gli
/// altri prende il più recente.
pub(crate) async fn find_job(
    client: &reqwest::Client,
    target: &Endpoint,
    which: WhichJobs,
    job_name: &str,
    accept: impl Fn(i32) -> bool,
) -> Result<Option<i32>, StatusError> {
    let body = ipp::RequestBuilder::new(ipp::OP_GET_JOBS, next_request_id(), &target.ipp_uri())
        .attr("requesting-user-name", Out::Name(USER_NAME))
        .attr("which-jobs", Out::Keyword(which.keyword()))
        .attr("my-jobs", Out::Boolean(true))
        .keywords(
            "requested-attributes",
            &["job-id", "job-name", "job-originating-user-name"],
        )
        .finish(&[]);
    let response = send_ipp_response(client, target, body, None).await?;
    Ok(job_named(&response.jobs, job_name, accept))
}

/// Il lavoro più recente di PrintDesk con quel nome esatto, fra quelli che
/// `accept` ammette. Un lavoro di un altro utente non conta, anche se la
/// stampante ignora `my-jobs`.
pub(crate) fn job_named(jobs: &[Attributes], job_name: &str, accept: impl Fn(i32) -> bool) -> Option<i32> {
    let wanted = ipp::name_value(job_name);
    jobs.iter()
        .filter(|job| ipp::first_text(job, "job-name").as_deref() == Some(wanted))
        .filter(|job| ipp::first_text(job, "job-originating-user-name").as_deref() == Some(USER_NAME))
        .filter_map(|job| ipp::first_int(job, "job-id"))
        .filter(|id| *id > 0 && accept(*id))
        .max()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::ipp::Value;

    pub(crate) fn options() -> PrintOptions {
        PrintOptions {
            width_hmm: 21000,
            height_hmm: 29700,
            media_type: "stationery".into(),
            quality: Quality::Normal,
            color: false,
            job_name: "Contratto_affitto.pdf · pagina 1".into(),
            borderless: false,
        }
    }

    #[test]
    fn borderless_only_where_allowed() {
        let photo = PrintOptions {
            width_hmm: 10160,
            height_hmm: 15240,
            borderless: true,
            ..options()
        };
        assert!(photo.validate().is_ok());
        // Legal e buste, anche in orizzontale
        // Kaku 2 e C6/C5 comprese: prima passavano
        for (w, h) in [
            (21590, 35560),
            (22000, 11000),
            (10478, 24130),
            (24000, 33200),
            (11400, 22900),
        ] {
            let o = PrintOptions {
                width_hmm: w,
                height_hmm: h,
                ..photo.clone()
            };
            assert!(matches!(o.validate(), Err(OptionsError::Borderless)), "{w}×{h}");
            assert!(PrintOptions { borderless: false, ..o }.validate().is_ok());
        }
        let envelope = PrintOptions {
            media_type: "envelope".into(),
            ..photo.clone()
        };
        assert!(matches!(envelope.validate(), Err(OptionsError::Borderless)));
    }

    #[test]
    fn borderless_job_asks_for_zero_margins() {
        let margins = |borderless: bool| {
            let opts = PrintOptions {
                borderless,
                ..options()
            };
            let mut req = print_job_request(5, "ipp://h/ipp/print", &opts, &[]);
            req[2..4].copy_from_slice(&[0, 0]);
            let attrs = ipp::parse_response(&req).unwrap().attributes;
            let Value::Collection(col) = &attrs["media-col"][0] else {
                panic!("media-col non è una collezione")
            };
            MARGINS.map(|m| col.get(m).and_then(|v| v.first()).and_then(Value::as_int))
        };
        assert_eq!(margins(true), [Some(0); 4]);
        assert_eq!(margins(false), [None; 4]);
    }

    #[test]
    fn validates_options() {
        assert!(options().validate().is_ok());
        let mut o = options();
        o.width_hmm = 100;
        assert!(matches!(o.validate(), Err(OptionsError::Media)));
        let mut o = options();
        o.media_type = "matte; rm -rf".into();
        assert!(matches!(o.validate(), Err(OptionsError::MediaType)));
        // Un tipo che solo questa stampante dichiara passa
        o.media_type = "com.hp.advanced-photo".into();
        assert!(o.validate().is_ok());
    }

    #[test]
    fn print_job_carries_attributes_and_document() {
        let jpeg = [0xFF, 0xD8, 0xFF, 0xD9];
        let req = print_job_request(5, "ipp://192.168.1.20:631/ipp/print", &options(), &jpeg);
        assert_eq!(&req[2..4], &ipp::OP_PRINT_JOB.to_be_bytes());
        assert!(req.ends_with(&[0x03, 0xFF, 0xD8, 0xFF, 0xD9]));
        let mut head = req[..req.len() - jpeg.len()].to_vec();
        head[2..4].copy_from_slice(&[0, 0]);
        let attrs = ipp::parse_response(&head).unwrap().attributes;
        assert_eq!(attrs["document-format"], vec![Value::Text("image/jpeg".into())]);
        assert!(!attrs.contains_key("copies"), "le copie sono giri ripetuti");
        assert_eq!(attrs["print-quality"], vec![Value::Enum(4)]);
        assert_eq!(attrs["print-color-mode"], vec![Value::Text("monochrome".into())]);
        assert_eq!(
            attrs["job-name"],
            vec![Value::Text("Contratto_affitto.pdf · pagina 1".into())]
        );
    }

    fn framed(header: &str, jpeg: &[u8]) -> Vec<u8> {
        let mut body = (header.len() as u32).to_le_bytes().to_vec();
        body.extend_from_slice(header.as_bytes());
        body.extend_from_slice(jpeg);
        body
    }

    const HEADER: &str = r#"{"target":{"host":"192.168.1.20","port":631,"path":"ipp/print"},
        "options":{"widthHmm":21000,"heightHmm":29700,
        "mediaType":"stationery","quality":"high","color":true,"jobName":"Foto.jpg"}}"#;

    #[test]
    fn parses_framed_page_requests() {
        let jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3];
        let body = framed(HEADER, &jpeg);
        let (header, page) = parse_page_request(&body).unwrap();
        assert_eq!(header.target.host, "192.168.1.20");
        assert_eq!(header.options.quality, Quality::High);
        assert!(header.options.color);
        assert_eq!(page, &jpeg);

        assert!(matches!(parse_page_request(&body[..2]), Err(PageError::Malformed)));
        // Lunghezza dichiarata oltre la fine del corpo, o assurda
        assert!(matches!(parse_page_request(&body[..20]), Err(PageError::Malformed)));
        let mut lying = body.clone();
        lying[..4].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(matches!(parse_page_request(&lying), Err(PageError::Malformed)));
        assert!(matches!(
            parse_page_request(&framed(HEADER, &[])),
            Err(PageError::NotJpeg)
        ));
        assert!(matches!(
            parse_page_request(&framed("{}", &jpeg)),
            Err(PageError::Malformed)
        ));
        assert!(matches!(
            parse_page_request(&framed(HEADER, b"%PDF-1.7")),
            Err(PageError::NotJpeg)
        ));
        // L'intestazione nel suo spazio fisso, riempito di spazi (api/printer.ts)
        let padded = format!("{HEADER}{}", " ".repeat(MAX_HEADER_BYTES - HEADER.len()));
        assert_eq!(parse_page_request(&framed(&padded, &jpeg)).unwrap().1, &jpeg);
        let bad = HEADER.replace("stationery", "plain paper");
        assert!(matches!(
            parse_page_request(&framed(&bad, &jpeg)),
            Err(PageError::Options(_))
        ));
        let mut huge = vec![0xFF, 0xD8, 0xFF];
        huge.resize(MAX_PAGE_BYTES + 1, 0);
        assert!(matches!(
            parse_page_request(&framed(HEADER, &huge)),
            Err(PageError::TooLarge(13))
        ));
    }

    use crate::printer::test_server;
    use crate::test_support::fake_http::{FakeServer, Reply};

    #[tokio::test]
    async fn printer_errors_on_job_operations() {
        // Lavoro uscito dalla cronologia: finito
        let target = FakeServer::start(Reply::Raw(test_server::ipp_reply(0x0406, &[])))
            .await
            .target();
        let s = job_status(&crate::http::client().unwrap(), &target, 42).await.unwrap();
        assert_eq!((s.state, s.finished), ("gone", true));
        // Annullare un lavoro già finito o sparito non è un errore
        for code in [ipp::STATUS_NOT_POSSIBLE, ipp::STATUS_NOT_FOUND, ipp::STATUS_GONE] {
            let target = FakeServer::start(Reply::Raw(test_server::ipp_reply(code, &[])))
                .await
                .target();
            assert!(cancel_job(&crate::http::client().unwrap(), &target, 42).await.is_ok());
        }
        // Altri rifiuti invece sì
        let target = FakeServer::start(Reply::Raw(test_server::ipp_reply(0x0400, &[])))
            .await
            .target();
        assert!(cancel_job(&crate::http::client().unwrap(), &target, 42).await.is_err());
        // Stampante occupata: l'errore arriva con il suo codice
        let target = FakeServer::start(Reply::Raw(test_server::ipp_reply(0x0507, &[])))
            .await
            .target();
        let err = print_jpeg(
            &crate::http::client().unwrap(),
            &target,
            &options(),
            &[0xFF, 0xD8, 0xFF],
        )
        .await
        .unwrap_err();
        assert!(matches!(err, StatusError::Ipp(ipp::IppError::Status(0x0507))));
        // Print-Job riuscito ma senza job-id
        let target = FakeServer::start(Reply::Raw(test_server::ipp_reply(0x0000, &[])))
            .await
            .target();
        let err = print_jpeg(
            &crate::http::client().unwrap(),
            &target,
            &options(),
            &[0xFF, 0xD8, 0xFF],
        )
        .await
        .unwrap_err();
        assert!(matches!(err, StatusError::Ipp(ipp::IppError::Malformed(_))));
        // Risposta IPP troncata
        let mut cut = test_server::ipp_reply(0x0000, &[]);
        cut.truncate(cut.len() - 3);
        let target = FakeServer::start(Reply::Raw(cut)).await.target();
        assert!(job_status(&crate::http::client().unwrap(), &target, 42).await.is_err());
    }

    #[test]
    fn unknown_or_missing_job_state() {
        let s = job_status_from(&Attributes::new());
        assert_eq!(s.state, "unknown");
        assert!(!s.finished);
        let mut attrs = Attributes::new();
        attrs.insert("job-state".into(), vec![Value::Text("processing".into())]);
        attrs.insert("job-state-message".into(), vec![Value::Text("   ".into())]);
        let s = job_status_from(&attrs);
        assert_eq!(s.state, "unknown");
        assert_eq!(s.message, None);
        attrs.insert("job-state".into(), vec![Value::Enum(8)]);
        assert!(job_status_from(&attrs).finished, "aborted è finale");
    }

    #[test]
    fn reads_job_state() {
        let mut attrs = Attributes::new();
        attrs.insert("job-state".into(), vec![Value::Enum(5)]);
        attrs.insert(
            "job-state-message".into(),
            vec![Value::Text(" Stampa in corso ".into())],
        );
        let s = job_status_from(&attrs);
        assert_eq!(s.state, "processing");
        assert_eq!(s.message.as_deref(), Some("Stampa in corso"));
        assert!(!s.finished);
        attrs.insert("job-state".into(), vec![Value::Enum(9)]);
        assert!(job_status_from(&attrs).finished);
    }
}
