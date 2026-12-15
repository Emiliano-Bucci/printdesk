//! Codifica e decodifica minima del protocollo IPP (RFC 8010 / 8011).
//!
//! Un messaggio IPP è binario: versione, codice operazione, id richiesta,
//! poi gruppi di attributi (tag, nome, valore) e un tag di fine.
//! Qui c'è solo quello che serve per parlare con la stampante.

use std::collections::BTreeMap;

use thiserror::Error;

const OP_GET_PRINTER_ATTRIBUTES: u16 = 0x000B;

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
    #[error("la stampante ha risposto con il codice IPP 0x{0:04X}")]
    Status(u16),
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

#[derive(Debug)]
pub(crate) struct Response {
    pub(crate) attributes: Attributes,
}

/// Costruisce una richiesta Get-Printer-Attributes.
pub(crate) fn get_printer_attributes_request(
    request_id: u32,
    printer_uri: &str,
    requested: &[&str],
) -> Vec<u8> {
    let mut buf = Vec::with_capacity(256);
    buf.extend_from_slice(&[0x02, 0x00]); // IPP 2.0
    buf.extend_from_slice(&OP_GET_PRINTER_ATTRIBUTES.to_be_bytes());
    buf.extend_from_slice(&request_id.to_be_bytes());

    buf.push(TAG_OPERATION);
    push_attr(&mut buf, TAG_CHARSET, "attributes-charset", b"utf-8");
    push_attr(&mut buf, TAG_NATURAL_LANGUAGE, "attributes-natural-language", b"it");
    push_attr(&mut buf, TAG_URI, "printer-uri", printer_uri.as_bytes());
    for (i, name) in requested.iter().enumerate() {
        // I valori successivi dello stesso attributo hanno nome vuoto.
        let attr_name = if i == 0 { "requested-attributes" } else { "" };
        push_attr(&mut buf, TAG_KEYWORD, attr_name, name.as_bytes());
    }
    buf.push(TAG_END);
    buf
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
        let name = String::from_utf8_lossy(self.take(name_len)?).into_owned();
        let value_len = self.u16()? as usize;
        let value = self.take(value_len)?;
        Ok((name, value))
    }
}

/// Decodifica una risposta IPP. Un codice di stato di errore diventa `Err`.
pub(crate) fn parse_response(data: &[u8]) -> Result<Response, IppError> {
    let mut r = Reader { data, pos: 0 };
    r.take(2)?; // versione
    let status = r.u16()?;
    r.take(4)?; // request-id

    let mut attributes = Attributes::new();
    let mut last_name = String::new();

    loop {
        let tag = r.u8()?;
        if tag == TAG_END {
            break;
        }
        if tag <= 0x0F {
            // inizio di un nuovo gruppo di attributi
            continue;
        }
        let (name, raw) = r.name_value()?;
        let value = if tag == TAG_BEG_COLLECTION {
            parse_collection(&mut r)?
        } else {
            decode_value(tag, raw)
        };
        if !name.is_empty() {
            last_name = name;
        }
        attributes.entry(last_name.clone()).or_default().push(value);
    }

    // 0x0000–0x00FF sono esiti positivi (anche con attributi ignorati)
    if status > 0x00FF {
        return Err(IppError::Status(status));
    }
    Ok(Response { attributes })
}

fn parse_collection(r: &mut Reader<'_>) -> Result<Value, IppError> {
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
            TAG_MEMBER_ATTR_NAME => member = String::from_utf8_lossy(raw).into_owned(),
            TAG_BEG_COLLECTION => {
                let nested = parse_collection(r)?;
                members.entry(member.clone()).or_default().push(nested);
            }
            _ => members
                .entry(member.clone())
                .or_default()
                .push(decode_value(tag, raw)),
        }
    }
    Ok(Value::Collection(members))
}

fn decode_value(tag: u8, raw: &[u8]) -> Value {
    match tag {
        TAG_INTEGER | TAG_ENUM if raw.len() == 4 => {
            let n = i32::from_be_bytes([raw[0], raw[1], raw[2], raw[3]]);
            if tag == TAG_ENUM { Value::Enum(n) } else { Value::Integer(n) }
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
                rest.get(2..2 + text_len).map(|t| String::from_utf8_lossy(t).into_owned())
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
            resp.attributes["printer-state-reasons"][0].as_lossy_string().as_deref(),
            Some("none")
        );
    }

    #[test]
    fn error_status_and_truncation() {
        let mut data = response_with(&[]);
        data[2] = 0x04; // client-error-*
        assert!(matches!(parse_response(&data), Err(IppError::Status(0x0400))));
        assert!(matches!(parse_response(&[0x02, 0x00]), Err(IppError::Truncated)));
    }
}
