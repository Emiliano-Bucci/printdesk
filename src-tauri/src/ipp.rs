//! Codifica e decodifica minima del protocollo IPP (RFC 8010 / 8011).
//!
//! Un messaggio IPP è binario: versione, codice operazione, id richiesta,
//! poi gruppi di attributi (tag, nome, valore) e un tag di fine.
//! Qui c'è solo quello che serve per parlare con la stampante.

use std::collections::BTreeMap;

use thiserror::Error;

pub(crate) const OP_GET_PRINTER_ATTRIBUTES: u16 = 0x000B;

// Tag di delimitazione dei gruppi
const TAG_OPERATION: u8 = 0x01;
const TAG_END: u8 = 0x03;

// Tag dei valori
const TAG_INTEGER: u8 = 0x21;
const TAG_BOOLEAN: u8 = 0x22;
const TAG_ENUM: u8 = 0x23;
const TAG_OCTET_STRING: u8 = 0x30;
const TAG_BEG_COLLECTION: u8 = 0x34;
const TAG_TEXT_WITH_LANG: u8 = 0x35;
const TAG_NAME_WITH_LANG: u8 = 0x36;
const TAG_END_COLLECTION: u8 = 0x37;
const TAG_TEXT: u8 = 0x41;
const TAG_NAME: u8 = 0x42;
const TAG_KEYWORD: u8 = 0x44;
const TAG_URI: u8 = 0x45;
const TAG_URI_SCHEME: u8 = 0x46;
const TAG_CHARSET: u8 = 0x47;
const TAG_NATURAL_LANGUAGE: u8 = 0x48;
const TAG_MIME_MEDIA_TYPE: u8 = 0x49;
const TAG_MEMBER_ATTR_NAME: u8 = 0x4A;

#[derive(Debug, Error)]
pub(crate) enum IppError {
    #[error("risposta IPP troncata")]
    Truncated,
    #[error("risposta IPP malformata: {0}")]
    Malformed(&'static str),
    #[error("{text} (codice IPP 0x{code:04X})", text = status_text(*.0), code = .0)]
    Status(u16),
}

// Codici di stato che trattiamo a parte (RFC 8011, appendice B)
pub(crate) const STATUS_NOT_POSSIBLE: u16 = 0x0404;
pub(crate) const STATUS_NOT_FOUND: u16 = 0x0406;
pub(crate) const STATUS_GONE: u16 = 0x0407;
pub(crate) const STATUS_FORMAT_NOT_SUPPORTED: u16 = 0x040A;
pub(crate) const STATUS_ATTRIBUTES_NOT_SUPPORTED: u16 = 0x040B;
pub(crate) const STATUS_NOT_ACCEPTING_JOBS: u16 = 0x0506;
pub(crate) const STATUS_BUSY: u16 = 0x0507;

impl IppError {
    /// La stampante ha rifiutato il formato o le opzioni della richiesta.
    pub(crate) fn is_rejection(&self) -> bool {
        matches!(
            self,
            IppError::Status(STATUS_FORMAT_NOT_SUPPORTED | STATUS_ATTRIBUTES_NOT_SUPPORTED)
        )
    }

    /// La stampante sta lavorando un altro lavoro: si può riprovare fra poco.
    pub(crate) fn is_busy(&self) -> bool {
        matches!(self, IppError::Status(STATUS_BUSY))
    }

    /// La stampante non accetta lavori (in pausa, senza carta, ferma): si
    /// riprova quando torna pronta.
    pub(crate) fn is_not_accepting(&self) -> bool {
        matches!(self, IppError::Status(STATUS_NOT_ACCEPTING_JOBS))
    }
}

fn status_text(code: u16) -> &'static str {
    match code {
        STATUS_FORMAT_NOT_SUPPORTED | STATUS_ATTRIBUTES_NOT_SUPPORTED => {
            "la stampante non accetta queste opzioni o questo formato"
        }
        STATUS_NOT_ACCEPTING_JOBS => "la stampante non accetta lavori in questo momento",
        STATUS_BUSY => "la stampante è occupata con un altro lavoro",
        _ => "la stampante ha rifiutato la richiesta",
    }
}

/// Un valore IPP, ridotto ai tipi che usiamo davvero.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Value {
    Integer(i32),
    Enum(i32),
    Boolean(bool),
    /// text, name, keyword, uri, charset, mimeMediaType…
    Text(String),
    OctetString(Vec<u8>),
    Collection(BTreeMap<String, Vec<Value>>),
    /// no-value, unknown, unsupported, o un tipo che non decodifichiamo
    Other,
}

impl Value {
    pub(crate) fn as_int(&self) -> Option<i32> {
        match self {
            Value::Integer(n) | Value::Enum(n) => Some(*n),
            _ => None,
        }
    }

    /// Testo anche da un octetString (alcune stampanti lo usano per testo).
    pub(crate) fn as_lossy_string(&self) -> Option<String> {
        match self {
            Value::Text(s) => Some(s.clone()),
            Value::OctetString(b) => Some(String::from_utf8_lossy(b).into_owned()),
            _ => None,
        }
    }
}

/// Gli attributi della risposta, per nome (tutti i gruppi insieme).
pub(crate) type Attributes = BTreeMap<String, Vec<Value>>;

/// Il primo valore intero (o enum) dell'attributo.
pub(crate) fn first_int(attrs: &Attributes, name: &str) -> Option<i32> {
    attrs.get(name)?.first()?.as_int()
}

/// Tutti i valori di testo dell'attributo.
pub(crate) fn strings(attrs: &Attributes, name: &str) -> Vec<String> {
    attrs
        .get(name)
        .map(|v| v.iter().filter_map(Value::as_lossy_string).collect())
        .unwrap_or_default()
}

/// Il primo valore di testo, senza spazi attorno; niente se è vuoto.
pub(crate) fn first_text(attrs: &Attributes, name: &str) -> Option<String> {
    let text = attrs.get(name)?.first()?.as_lossy_string()?;
    let text = text.trim();
    (!text.is_empty()).then(|| text.to_string())
}

/// Una parola chiave IPP plausibile ("stationery", "com.hp.specialty-glossy"):
/// minuscole, cifre e `-._`, al massimo 255 byte (RFC 8011 §5.1.4).
pub(crate) fn is_keyword(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 255
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"-._".contains(&b))
}

#[derive(Debug)]
pub(crate) struct Response {
    /// Tutti i gruppi fusi: basta per le risposte con un oggetto solo
    pub(crate) attributes: Attributes,
    /// Ogni gruppo lavoro per conto suo: Get-Jobs ne restituisce uno per lavoro
    pub(crate) jobs: Vec<Attributes>,
}

pub(crate) const OP_GET_JOBS: u16 = 0x000A;

pub(crate) const OP_PRINT_JOB: u16 = 0x0002;
pub(crate) const OP_CANCEL_JOB: u16 = 0x0008;
pub(crate) const OP_GET_JOB_ATTRIBUTES: u16 = 0x0009;

const TAG_JOB: u8 = 0x02;

/// Un valore da scrivere in una richiesta.
#[derive(Debug, Clone)]
pub(crate) enum Out<'a> {
    Integer(i32),
    Enum(i32),
    Boolean(bool),
    Keyword(&'a str),
    Name(&'a str),
    MimeType(&'a str),
    /// membri in ordine: (nome, valore)
    Collection(Vec<(&'a str, Out<'a>)>),
}

/// Costruisce una richiesta IPP 2.0: gruppo operazione, poi eventuale gruppo lavoro.
pub(crate) struct RequestBuilder {
    buf: Vec<u8>,
    in_job_group: bool,
}

impl RequestBuilder {
    /// Apre la richiesta con charset, lingua e printer-uri, come vuole la RFC 8011.
    pub(crate) fn new(operation: u16, request_id: u32, printer_uri: &str) -> Self {
        let mut buf = Vec::with_capacity(512);
        buf.extend_from_slice(&[0x02, 0x00]); // IPP 2.0
        buf.extend_from_slice(&operation.to_be_bytes());
        buf.extend_from_slice(&request_id.to_be_bytes());
        buf.push(TAG_OPERATION);
        push_attr(&mut buf, TAG_CHARSET, "attributes-charset", b"utf-8");
        push_attr(
            &mut buf,
            TAG_NATURAL_LANGUAGE,
            "attributes-natural-language",
            b"it",
        );
        push_attr(&mut buf, TAG_URI, "printer-uri", printer_uri.as_bytes());
        RequestBuilder {
            buf,
            in_job_group: false,
        }
    }

    /// Da qui in poi gli attributi vanno nel gruppo del lavoro (copie, carta…).
    pub(crate) fn job_group(mut self) -> Self {
        if !self.in_job_group {
            self.buf.push(TAG_JOB);
            self.in_job_group = true;
        }
        self
    }

    /// Un altro gruppo lavoro, anche se ce n'è già uno: le risposte Get-Jobs
    /// della finta stampante ne hanno uno per lavoro.
    #[cfg(test)]
    pub(crate) fn new_job_group(mut self) -> Self {
        self.buf.push(TAG_JOB);
        self.in_job_group = true;
        self
    }

    pub(crate) fn attr(mut self, name: &str, value: Out<'_>) -> Self {
        write_value(&mut self.buf, name, &value);
        self
    }

    /// Attributo con più valori: i successivi hanno nome vuoto.
    pub(crate) fn attr_set(mut self, name: &str, values: &[Out<'_>]) -> Self {
        for (i, v) in values.iter().enumerate() {
            write_value(&mut self.buf, if i == 0 { name } else { "" }, v);
        }
        self
    }

    /// Attributo con più parole chiave, per esempio requested-attributes.
    pub(crate) fn keywords(self, name: &str, words: &[&str]) -> Self {
        let values: Vec<Out> = words.iter().map(|w| Out::Keyword(w)).collect();
        self.attr_set(name, &values)
    }

    /// Chiude gli attributi e aggiunge il documento (vuoto se non c'è).
    /// Il buffer si allarga una volta sola, della misura esatta: i megabyte
    /// del JPEG si copiano una volta, senza riallocazioni che li ricopiano.
    pub(crate) fn finish(mut self, document: &[u8]) -> Vec<u8> {
        self.buf.reserve_exact(1 + document.len());
        self.buf.push(TAG_END);
        self.buf.extend_from_slice(document);
        self.buf
    }
}

fn write_value(buf: &mut Vec<u8>, name: &str, value: &Out<'_>) {
    match value {
        Out::Integer(n) => push_attr(buf, TAG_INTEGER, name, &n.to_be_bytes()),
        Out::Enum(n) => push_attr(buf, TAG_ENUM, name, &n.to_be_bytes()),
        Out::Boolean(b) => push_attr(buf, TAG_BOOLEAN, name, &[u8::from(*b)]),
        Out::Keyword(s) => push_attr(buf, TAG_KEYWORD, name, s.as_bytes()),
        Out::Name(s) => push_attr(buf, TAG_NAME, name, truncate_utf8(s, 255).as_bytes()),
        Out::MimeType(s) => push_attr(buf, TAG_MIME_MEDIA_TYPE, name, s.as_bytes()),
        Out::Collection(members) => {
            push_attr(buf, TAG_BEG_COLLECTION, name, b"");
            for (member, v) in members {
                push_attr(buf, TAG_MEMBER_ATTR_NAME, "", member.as_bytes());
                write_value(buf, "", v);
            }
            push_attr(buf, TAG_END_COLLECTION, "", b"");
        }
    }
}

/// Il nome come lo riceve la stampante: senza spazi ai lati e al massimo
/// 255 byte. Registrazione e ricerca dei lavori confrontano questo.
pub(crate) fn name_value(s: &str) -> &str {
    truncate_utf8(s.trim(), 255)
}

/// I nomi IPP hanno al massimo 255 byte: taglia senza spezzare una lettera.
fn truncate_utf8(s: &str, max: usize) -> &str {
    if s.len() <= max {
        return s;
    }
    let mut end = max;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    &s[..end]
}

/// Costruisce una richiesta Get-Printer-Attributes.
pub(crate) fn get_printer_attributes_request(
    request_id: u32,
    printer_uri: &str,
    requested: &[&str],
) -> Vec<u8> {
    RequestBuilder::new(OP_GET_PRINTER_ATTRIBUTES, request_id, printer_uri)
        .keywords("requested-attributes", requested)
        .finish(&[])
}

fn push_attr(buf: &mut Vec<u8>, tag: u8, name: &str, value: &[u8]) {
    buf.push(tag);
    buf.extend_from_slice(&(name.len() as u16).to_be_bytes());
    buf.extend_from_slice(name.as_bytes());
    buf.extend_from_slice(&(value.len() as u16).to_be_bytes());
    buf.extend_from_slice(value);
}

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], IppError> {
        let end = self.pos.checked_add(n).ok_or(IppError::Truncated)?;
        let slice = self.data.get(self.pos..end).ok_or(IppError::Truncated)?;
        self.pos = end;
        Ok(slice)
    }

    fn u8(&mut self) -> Result<u8, IppError> {
        Ok(self.take(1)?[0])
    }

    fn u16(&mut self) -> Result<u16, IppError> {
        let b = self.take(2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }

    fn peek(&self) -> Option<u8> {
        self.data.get(self.pos).copied()
    }

    /// Legge nome e valore di un attributo dopo il suo tag.
    fn name_value(&mut self) -> Result<(String, &'a [u8]), IppError> {
        let name_len = self.u16()? as usize;
        if name_len > MAX_NAME_BYTES {
            return Err(IppError::Malformed("nome di attributo troppo lungo"));
        }
        let name = String::from_utf8_lossy(self.take(name_len)?).into_owned();
        let value_len = self.u16()? as usize;
        let value = self.take(value_len)?;
        Ok((name, value))
    }
}

/// I nomi degli attributi sono parole chiave brevi (RFC 8011 §5.1.4 le
/// limita a 255 byte): un nome più lungo vuol dire una risposta costruita ad arte.
const MAX_NAME_BYTES: usize = 255;

/// Aggiunge un valore all'attributo `name`: il nome si copia solo la prima
/// volta, non a ogni valore di un attributo che ne ha molti.
fn push_value(map: &mut BTreeMap<String, Vec<Value>>, name: &str, value: Value) {
    match map.get_mut(name) {
        Some(values) => values.push(value),
        None => {
            map.insert(name.to_owned(), vec![value]);
        }
    }
}

/// Decodifica una risposta IPP. Un codice di stato di errore diventa `Err`.
pub(crate) fn parse_response(data: &[u8]) -> Result<Response, IppError> {
    let message = parse_message(data)?;
    // 0x0000–0x00FF sono esiti positivi (anche con attributi ignorati)
    if message.code > 0x00FF {
        return Err(IppError::Status(message.code));
    }
    Ok(Response {
        attributes: message.attributes,
        jobs: message.jobs,
    })
}

/// Un messaggio IPP qualsiasi, richiesta o risposta.
#[derive(Debug)]
pub(crate) struct Message<'a> {
    /// Operazione in una richiesta, esito in una risposta
    pub(crate) code: u16,
    // Questi due li legge solo la finta stampante dei test
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) request_id: u32,
    pub(crate) attributes: Attributes,
    /// I gruppi lavoro, separati (vedi `Response::jobs`)
    pub(crate) jobs: Vec<Attributes>,
    /// Quello che segue il tag di fine: il documento di un Print-Job
    #[cfg_attr(not(test), allow(dead_code))]
    pub(crate) document: &'a [u8],
}

pub(crate) fn parse_message(data: &[u8]) -> Result<Message<'_>, IppError> {
    let mut r = Reader { data, pos: 0 };
    // Versione 1.x o 2.x: altro vuol dire che non è IPP (una pagina HTML, un errore)
    let version = r.take(2)?;
    if !matches!(version[0], 1 | 2) {
        return Err(IppError::Malformed("non è una risposta IPP"));
    }
    let code = r.u16()?;
    let id = r.take(4)?;
    let request_id = u32::from_be_bytes([id[0], id[1], id[2], id[3]]);

    let mut attributes = Attributes::new();
    let mut jobs: Vec<Attributes> = Vec::new();
    let mut in_job_group = false;
    let mut last_name = String::new();

    loop {
        let tag = r.u8()?;
        if tag == TAG_END {
            break;
        }
        if tag <= 0x0F {
            // inizio di un nuovo gruppo di attributi
            in_job_group = tag == TAG_JOB;
            if in_job_group {
                jobs.push(Attributes::new());
            }
            continue;
        }
        let (name, raw) = r.name_value()?;
        let value = if tag == TAG_BEG_COLLECTION {
            parse_collection(&mut r, 1)?
        } else {
            decode_value(tag, raw)
        };
        if !name.is_empty() {
            last_name = name;
        }
        if let Some(job) = jobs.last_mut().filter(|_| in_job_group) {
            push_value(job, &last_name, value.clone());
        }
        push_value(&mut attributes, &last_name, value);
    }

    Ok(Message {
        code,
        request_id,
        attributes,
        jobs,
        document: &data[r.pos..],
    })
}

/// Collezioni dentro collezioni: media-col ne usa due livelli. Il limite
/// impedisce a una risposta costruita ad arte di esaurire lo stack.
const MAX_COLLECTION_DEPTH: usize = 8;

fn parse_collection(r: &mut Reader<'_>, depth: usize) -> Result<Value, IppError> {
    if depth > MAX_COLLECTION_DEPTH {
        return Err(IppError::Malformed(
            "collezioni annidate troppo in profondità",
        ));
    }
    let mut members: BTreeMap<String, Vec<Value>> = BTreeMap::new();
    let mut member = String::new();
    loop {
        if r.peek().is_none() {
            return Err(IppError::Truncated);
        }
        let tag = r.u8()?;
        let (_, raw) = r.name_value()?;
        match tag {
            TAG_END_COLLECTION => break,
            TAG_MEMBER_ATTR_NAME => {
                // Qui il nome del membro sta nel valore: stesso limite dei nomi
                if raw.len() > MAX_NAME_BYTES {
                    return Err(IppError::Malformed("nome di attributo troppo lungo"));
                }
                member = String::from_utf8_lossy(raw).into_owned();
            }
            TAG_BEG_COLLECTION => {
                let nested = parse_collection(r, depth + 1)?;
                push_value(&mut members, &member, nested);
            }
            _ => push_value(&mut members, &member, decode_value(tag, raw)),
        }
    }
    Ok(Value::Collection(members))
}

fn decode_value(tag: u8, raw: &[u8]) -> Value {
    match tag {
        TAG_INTEGER | TAG_ENUM if raw.len() == 4 => {
            let n = i32::from_be_bytes([raw[0], raw[1], raw[2], raw[3]]);
            if tag == TAG_ENUM {
                Value::Enum(n)
            } else {
                Value::Integer(n)
            }
        }
        TAG_BOOLEAN if raw.len() == 1 => Value::Boolean(raw[0] != 0),
        TAG_OCTET_STRING => Value::OctetString(raw.to_vec()),
        TAG_TEXT | TAG_NAME | TAG_KEYWORD | TAG_URI | TAG_URI_SCHEME | TAG_CHARSET
        | TAG_NATURAL_LANGUAGE | TAG_MIME_MEDIA_TYPE => {
            Value::Text(String::from_utf8_lossy(raw).into_owned())
        }
        TAG_TEXT_WITH_LANG | TAG_NAME_WITH_LANG => {
            // lunghezza lingua (2) + lingua + lunghezza testo (2) + testo
            let text = (|| {
                let lang_len = u16::from_be_bytes([*raw.first()?, *raw.get(1)?]) as usize;
                let rest = raw.get(2 + lang_len..)?;
                let text_len = u16::from_be_bytes([*rest.first()?, *rest.get(1)?]) as usize;
                rest.get(2..2 + text_len)
                    .map(|t| String::from_utf8_lossy(t).into_owned())
            })();
            text.map(Value::Text).unwrap_or(Value::Other)
        }
        _ => Value::Other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response_with(attrs: &[(u8, &str, &[u8])]) -> Vec<u8> {
        let mut buf = vec![0x02, 0x00, 0x00, 0x00, 0, 0, 0, 1, 0x04];
        for (tag, name, value) in attrs {
            push_attr(&mut buf, *tag, name, value);
        }
        buf.push(TAG_END);
        buf
    }

    #[test]
    fn request_has_header_and_end_tag() {
        let req = get_printer_attributes_request(7, "ipp://x/ipp/print", &["a", "b"]);
        assert_eq!(&req[0..4], &[0x02, 0x00, 0x00, 0x0B]);
        assert_eq!(&req[4..8], &7u32.to_be_bytes());
        assert_eq!(*req.last().unwrap(), TAG_END);
    }

    #[test]
    fn parses_multi_valued_attributes() {
        let data = response_with(&[
            (TAG_ENUM, "printer-state", &3i32.to_be_bytes()),
            (TAG_NAME, "marker-names", b"tri-color ink"),
            (TAG_NAME, "", b"black ink"),
            (TAG_INTEGER, "marker-levels", &20i32.to_be_bytes()),
            (TAG_INTEGER, "", &30i32.to_be_bytes()),
        ]);
        let resp = parse_response(&data).unwrap();
        assert_eq!(resp.attributes["printer-state"], vec![Value::Enum(3)]);
        assert_eq!(resp.attributes["marker-names"].len(), 2);
        assert_eq!(resp.attributes["marker-levels"][1], Value::Integer(30));
    }

    #[test]
    fn parses_collections() {
        let data = response_with(&[
            (TAG_BEG_COLLECTION, "media-col-ready", b""),
            (TAG_MEMBER_ATTR_NAME, "", b"media-source"),
            (TAG_KEYWORD, "", b"main"),
            (TAG_END_COLLECTION, "", b""),
            (TAG_KEYWORD, "printer-state-reasons", b"none"),
        ]);
        let resp = parse_response(&data).unwrap();
        let Value::Collection(c) = &resp.attributes["media-col-ready"][0] else {
            panic!("collezione attesa");
        };
        assert_eq!(c["media-source"], vec![Value::Text("main".into())]);
        assert_eq!(
            resp.attributes["printer-state-reasons"][0]
                .as_lossy_string()
                .as_deref(),
            Some("none")
        );
    }

    #[test]
    fn builds_job_group_and_collections() {
        let req = RequestBuilder::new(OP_PRINT_JOB, 1, "ipp://x/ipp/print")
            .attr("document-format", Out::MimeType("image/jpeg"))
            .job_group()
            .attr("copies", Out::Integer(2))
            .attr(
                "media-col",
                Out::Collection(vec![
                    (
                        "media-size",
                        Out::Collection(vec![
                            ("x-dimension", Out::Integer(21000)),
                            ("y-dimension", Out::Integer(29700)),
                        ]),
                    ),
                    ("media-type", Out::Keyword("stationery")),
                ]),
            )
            .finish(b"JPEG");
        assert!(req.ends_with(&[TAG_END, b'J', b'P', b'E', b'G']));
        // Rileggo gli attributi come se fossero una risposta (stessa codifica).
        let mut as_response = req.clone();
        as_response.truncate(req.len() - 4);
        as_response[2..4].copy_from_slice(&[0, 0]);
        let resp = parse_response(&as_response).unwrap();
        assert_eq!(resp.attributes["copies"], vec![Value::Integer(2)]);
        let Value::Collection(col) = &resp.attributes["media-col"][0] else {
            panic!()
        };
        let Value::Collection(size) = &col["media-size"][0] else {
            panic!()
        };
        assert_eq!(size["y-dimension"], vec![Value::Integer(29700)]);
        assert_eq!(col["media-type"], vec![Value::Text("stationery".into())]);
    }

    #[test]
    fn long_names_are_cut_on_char_boundary() {
        let s = "è".repeat(200); // 400 byte
        let cut = truncate_utf8(&s, 255);
        assert_eq!(cut.len(), 254);
    }

    #[test]
    fn error_status_and_truncation() {
        let mut data = response_with(&[]);
        data[2] = 0x04; // client-error-*
        assert!(matches!(
            parse_response(&data),
            Err(IppError::Status(0x0400))
        ));
        assert!(matches!(
            parse_response(&[0x02, 0x00]),
            Err(IppError::Truncated)
        ));
    }

    /// Una risposta tagliata in qualsiasi punto dà un errore, mai un panic.
    #[test]
    fn every_truncation_is_an_error() {
        let full = RequestBuilder::new(0, 1, "ipp://h/ipp/print")
            .attr("job-id", Out::Integer(7))
            .attr(
                "media-col",
                Out::Collection(vec![(
                    "media-size",
                    Out::Collection(vec![("x-dimension", Out::Integer(1))]),
                )]),
            )
            .finish(&[]);
        assert!(parse_response(&full).is_ok());
        for end in 0..full.len() {
            assert!(parse_response(&full[..end]).is_err(), "taglio a {end}");
        }
        // Lunghezze di nome o valore che superano la fine
        let mut liar = response_with(&[(TAG_KEYWORD, "job-state-reasons", b"none")]);
        let len_at = 9 + 1 + 2 + "job-state-reasons".len();
        liar[len_at..len_at + 2].copy_from_slice(&u16::MAX.to_be_bytes());
        assert!(matches!(parse_response(&liar), Err(IppError::Truncated)));
    }

    #[test]
    fn deeply_nested_collections_are_refused() {
        let mut buf = vec![0x02, 0x00, 0x00, 0x00, 0, 0, 0, 1, 0x04];
        push_attr(&mut buf, TAG_BEG_COLLECTION, "x", b"");
        for _ in 0..10_000 {
            push_attr(&mut buf, TAG_MEMBER_ATTR_NAME, "", b"m");
            push_attr(&mut buf, TAG_BEG_COLLECTION, "", b"");
        }
        assert!(matches!(parse_response(&buf), Err(IppError::Malformed(_))));
    }

    /// Una risposta con un po' di tutto: testi, interi, collezioni annidate.
    fn rich_response() -> Vec<u8> {
        let mut buf = RequestBuilder::new(0x0000, 9, "ipp://x/ipp/print")
            .job_group()
            .attr("printer-state", Out::Enum(3))
            .keywords("printer-state-reasons", &["media-low-warning", "none"])
            .attr(
                "media-col-default",
                Out::Collection(vec![
                    (
                        "media-size",
                        Out::Collection(vec![
                            ("x-dimension", Out::Integer(21000)),
                            ("y-dimension", Out::Integer(29700)),
                        ]),
                    ),
                    ("media-type", Out::Keyword("stationery")),
                ]),
            )
            .attr("printer-info", Out::Name("OfficeJet"))
            .finish(&[]);
        push_attr(
            &mut buf,
            TAG_TEXT_WITH_LANG,
            "x",
            &[0, 2, b'i', b't', 0, 1, b'a'],
        );
        buf
    }

    /// Ogni byte cambiato in ogni posizione: errori sì, panic mai.
    #[test]
    fn tampered_bytes_never_panic() {
        let good = rich_response();
        assert!(parse_message(&good).is_ok());
        for at in 0..good.len() {
            for value in [0x00, 0x01, 0x03, 0x0F, 0x10, 0x34, 0x37, 0x4A, 0x7F, 0xFF] {
                let mut bad = good.clone();
                bad[at] = value;
                let _ = parse_message(&bad);
                // Anche tagliata subito dopo il byte cambiato
                let _ = parse_message(&bad[..=at]);
            }
        }
    }

    /// Valori ripetuti all'infinito: il lavoro e la memoria seguono i byte
    /// davvero arrivati, non le lunghezze dichiarate.
    #[test]
    fn many_repeated_values_stay_bounded() {
        let mut buf = vec![0x02, 0x00, 0x00, 0x00, 0, 0, 0, 1, 0x04];
        push_attr(&mut buf, TAG_KEYWORD, "printer-state-reasons", b"none");
        while buf.len() < 1024 * 1024 - 16 {
            push_attr(&mut buf, TAG_KEYWORD, "", b"x");
        }
        buf.push(TAG_END);
        let resp = parse_response(&buf).unwrap();
        let values = resp.attributes["printer-state-reasons"].len();
        assert_eq!(values, (buf.len() - 9 - 1 - (5 + 21 + 4)) / 6 + 1);
    }

    #[test]
    fn unknown_tags_become_other() {
        let data = response_with(&[
            (0x13, "printer-alert", b""), // no-value
            (0x7F, "futuro", b"abc"),     // tag esteso, non lo decodifichiamo
            (0x31, "data", &[0; 11]),     // dateTime
            (TAG_KEYWORD, "ultimo", b"ok"),
        ]);
        let resp = parse_response(&data).unwrap();
        assert_eq!(resp.attributes["printer-alert"], vec![Value::Other]);
        assert_eq!(resp.attributes["futuro"], vec![Value::Other]);
        assert_eq!(resp.attributes["data"], vec![Value::Other]);
        assert_eq!(resp.attributes["ultimo"], vec![Value::Text("ok".into())]);
    }

    #[test]
    fn overlong_names_are_refused() {
        let long = "x".repeat(MAX_NAME_BYTES + 1);
        let data = response_with(&[(TAG_KEYWORD, long.as_str(), b"v")]);
        assert!(matches!(
            parse_response(&data),
            Err(IppError::Malformed("nome di attributo troppo lungo"))
        ));
        let ok = "x".repeat(MAX_NAME_BYTES);
        let data = response_with(&[(TAG_KEYWORD, ok.as_str(), b"v")]);
        assert!(parse_response(&data).is_ok());
        // Anche il nome di un membro di collezione, che sta nel valore
        let mut buf = vec![0x02, 0x00, 0x00, 0x00, 0, 0, 0, 1, 0x04];
        push_attr(&mut buf, TAG_BEG_COLLECTION, "media-col", b"");
        push_attr(&mut buf, TAG_MEMBER_ATTR_NAME, "", long.as_bytes());
        push_attr(&mut buf, TAG_KEYWORD, "", b"v");
        push_attr(&mut buf, TAG_END_COLLECTION, "", b"");
        buf.push(TAG_END);
        assert!(parse_response(&buf).is_err());
    }

    #[test]
    fn finish_appends_the_document_once() {
        let doc = vec![7u8; 100_000];
        let req = RequestBuilder::new(OP_PRINT_JOB, 1, "ipp://h/ipp/print").finish(&doc);
        assert!(req.ends_with(&doc));
        assert_eq!(
            req.capacity(),
            req.len(),
            "nessuno spazio sprecato né riallocazioni doppie"
        );
    }

    /// Valori con la lunghezza sbagliata per il loro tipo diventano Other.
    #[test]
    fn odd_sized_values_are_ignored() {
        let data = response_with(&[(TAG_INTEGER, "job-id", &[0, 1]), (TAG_BOOLEAN, "b", &[])]);
        let resp = parse_response(&data).unwrap();
        assert_eq!(resp.attributes["job-id"], vec![Value::Other]);
        assert_eq!(resp.attributes["b"], vec![Value::Other]);
    }
}
