//! XML minimo e prudente per le risposte eSCL: lettura a eventi con
//! quick-xml (nessuna ricorsione), poi un albero piatto in un `Vec`.
//!
//! L'XML arriva dalla rete, quindi: limiti a dimensione, profondità e numero
//! di elementi, controllati mentre si legge; DTD rifiutata; delle entità solo
//! le cinque predefinite e i riferimenti numerici, mai quelle dichiarate dal
//! documento. I nomi si confrontano senza prefisso dello spazio dei nomi
//! (`scan:`, `pwg:`), che cambia da un produttore all'altro.

use quick_xml::Reader;
use quick_xml::escape::resolve_xml_entity;
use quick_xml::events::{BytesRef, Event};

/// Le risposte eSCL (capacità, stato) stanno in pochi KB
pub(crate) const MAX_BYTES: usize = 1 << 20;
/// I documenti eSCL hanno pochi livelli: molti di più sono un errore
const MAX_DEPTH: usize = 64;
/// Le capacità della OfficeJet hanno circa 150 elementi
const MAX_ELEMENTS: usize = 10_000;

#[derive(Debug, thiserror::Error)]
pub(crate) enum XmlError {
    #[error("documento troppo grande")]
    TooLarge,
    #[error("troppi livelli annidati")]
    TooDeep,
    #[error("troppi elementi")]
    TooManyElements,
    #[error("DTD non ammessa")]
    Doctype,
    #[error("entità non ammessa (&{0};)")]
    Entity(String),
    #[error("{0}")]
    Malformed(String),
}

struct Element {
    /// Nome senza prefisso
    name: String,
    /// Testo diretto dell'elemento (anche CDATA), senza quello dei figli
    text: String,
    /// Indice dopo l'ultimo discendente: i discendenti sono `indice+1..end`
    end: usize,
}

/// Un documento letto: gli elementi in ordine di documento, la radice per prima.
pub(crate) struct Document {
    elements: Vec<Element>,
}

impl Document {
    pub(crate) fn root(&self) -> Node<'_> {
        Node { doc: self, index: 0 }
    }
}

#[derive(Clone, Copy)]
pub(crate) struct Node<'a> {
    doc: &'a Document,
    index: usize,
}

impl<'a> Node<'a> {
    fn element(&self) -> &'a Element {
        &self.doc.elements[self.index]
    }

    pub(crate) fn name(&self) -> &'a str {
        &self.element().name
    }

    /// Il testo senza spazi attorno; `None` se vuoto.
    pub(crate) fn text(&self) -> Option<&'a str> {
        Some(self.element().text.trim()).filter(|t| !t.is_empty())
    }

    pub(crate) fn children(self) -> impl Iterator<Item = Node<'a>> {
        let end = self.element().end;
        let doc = self.doc;
        std::iter::successors(Some(self.index + 1), move |i| doc.elements.get(*i).map(|e| e.end))
            .take_while(move |i| *i < end)
            .map(move |index| Node { doc, index })
    }

    pub(crate) fn descendants(self) -> impl Iterator<Item = Node<'a>> {
        let doc = self.doc;
        (self.index + 1..self.element().end).map(move |index| Node { doc, index })
    }

    pub(crate) fn child(self, name: &str) -> Option<Node<'a>> {
        self.children().find(|n| n.name() == name)
    }

    pub(crate) fn child_text(self, name: &str) -> Option<&'a str> {
        self.child(name).and_then(|n| n.text())
    }

    pub(crate) fn child_u32(self, name: &str) -> Option<u32> {
        self.child_text(name).and_then(|t| t.parse().ok())
    }

    /// Testi dei discendenti con uno di quei nomi, senza doppioni, nell'ordine.
    pub(crate) fn texts(self, names: &[&str]) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for text in self
            .descendants()
            .filter(|n| names.contains(&n.name()))
            .filter_map(|n| n.text())
        {
            if !out.iter().any(|o| o == text) {
                out.push(text.to_string());
            }
        }
        out
    }
}

/// Legge il documento rispettando i limiti.
pub(crate) fn parse(xml: &str) -> Result<Document, XmlError> {
    if xml.len() > MAX_BYTES {
        return Err(XmlError::TooLarge);
    }
    let mut reader = Reader::from_str(xml);
    let mut tree = TreeBuilder::default();
    loop {
        match reader.read_event().map_err(|e| XmlError::Malformed(e.to_string()))? {
            Event::Start(tag) => tree.open(tag.local_name().into_inner())?,
            Event::Empty(tag) => {
                tree.open(tag.local_name().into_inner())?;
                tree.close()?;
            }
            Event::End(_) => tree.close()?,
            Event::Text(text) => tree.text(&text.xml10_content())?,
            Event::CData(data) => tree.text(&data.xml10_content())?,
            Event::GeneralRef(entity) => tree.text(&resolve_entity(&entity)?)?,
            Event::DocType(_) => return Err(XmlError::Doctype),
            Event::Comment(_) | Event::Decl(_) | Event::PI(_) => {}
            Event::Eof => break,
        }
    }
    tree.finish()
}

/// Il nome (senza prefisso) del primo elemento, anche se il documento poi
/// non si chiude o ha una DTD; `None` se un elemento non si trova.
pub(crate) fn root_name(xml: &str) -> Option<String> {
    let mut reader = Reader::from_str(xml);
    loop {
        match reader.read_event().ok()? {
            Event::Start(tag) | Event::Empty(tag) => {
                return Some(tag.local_name().into_inner().to_owned());
            }
            Event::Eof => return None,
            _ => {}
        }
    }
}

/// Solo `&lt;` e simili e i riferimenti numerici (`&#233;`).
fn resolve_entity(entity: &BytesRef) -> Result<String, XmlError> {
    let malformed = |e: quick_xml::Error| XmlError::Malformed(e.to_string());
    if let Some(c) = entity.resolve_char_ref().map_err(malformed)? {
        return Ok(c.to_string());
    }
    resolve_xml_entity(entity)
        .map(String::from)
        .ok_or_else(|| XmlError::Entity(entity.to_string()))
}

#[derive(Default)]
struct TreeBuilder {
    elements: Vec<Element>,
    /// Elementi aperti, dal più esterno
    open: Vec<usize>,
}

impl TreeBuilder {
    fn open(&mut self, name: &str) -> Result<(), XmlError> {
        if self.open.len() >= MAX_DEPTH {
            return Err(XmlError::TooDeep);
        }
        if self.elements.len() >= MAX_ELEMENTS {
            return Err(XmlError::TooManyElements);
        }
        if self.open.is_empty() && !self.elements.is_empty() {
            return Err(XmlError::Malformed("più di un elemento radice".into()));
        }
        self.open.push(self.elements.len());
        self.elements.push(Element {
            name: name.to_string(),
            text: String::new(),
            end: 0,
        });
        Ok(())
    }

    fn close(&mut self) -> Result<(), XmlError> {
        let index = self
            .open
            .pop()
            .ok_or_else(|| XmlError::Malformed("chiusura senza apertura".into()))?;
        self.elements[index].end = self.elements.len();
        Ok(())
    }

    fn text(&mut self, text: &str) -> Result<(), XmlError> {
        match self.open.last() {
            Some(&index) => self.elements[index].text.push_str(text),
            // Fuori dalla radice sono ammessi solo spazi
            None if text.trim().is_empty() => {}
            None => {
                return Err(XmlError::Malformed("testo fuori dall'elemento radice".into()));
            }
        }
        Ok(())
    }

    fn finish(self) -> Result<Document, XmlError> {
        if !self.open.is_empty() {
            return Err(XmlError::Malformed("documento troncato".into()));
        }
        if self.elements.is_empty() {
            return Err(XmlError::Malformed("nessun elemento".into()));
        }
        Ok(Document {
            elements: self.elements,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn tree_and_queries() {
        let doc = parse(
            r#"<?xml version="1.0"?><!-- c --><s:A xmlns:s="x"><s:B>uno</s:B><C/><B>due</B>
               <D><B>tre</B><![CDATA[<dato>]]></D><E>a &amp; b &#233;</E></s:A>"#,
        )
        .unwrap();
        let root = doc.root();
        assert_eq!(root.name(), "A");
        assert_eq!(
            root.children().map(|n| n.name()).collect::<Vec<_>>(),
            vec!["B", "C", "B", "D", "E"]
        );
        assert_eq!(root.child_text("B"), Some("uno"));
        assert_eq!(root.child("C").and_then(|n| n.text()), None);
        assert_eq!(root.texts(&["B"]), vec!["uno", "due", "tre"]);
        assert_eq!(root.child_text("D"), Some("<dato>"));
        assert_eq!(root.child_text("E"), Some("a & b é"));
        assert_eq!(root.descendants().count(), 6);
    }

    #[test]
    fn malformed_input_is_an_error() {
        for bad in [
            "",
            "   ",
            "<",
            "<a",
            "<a><b></a>",
            "</a>",
            "<a/><b/>",
            "testo",
            "<a>&</a>",
            "\u{0}\u{1}",
        ] {
            assert!(matches!(parse(bad), Err(XmlError::Malformed(_))), "{bad:?}");
        }
    }

    #[test]
    fn depth_is_limited_while_reading() {
        assert!(matches!(parse(&"<a>".repeat(10_000)), Err(XmlError::TooDeep)));
        let ok = format!("{}{}", "<a>".repeat(MAX_DEPTH), "</a>".repeat(MAX_DEPTH));
        assert!(parse(&ok).is_ok());
    }

    /// I commenti non ingannano il conteggio dei livelli (con roxmltree,
    /// ricorsivo, questo documento esauriva lo stack).
    #[test]
    fn closing_tags_inside_comments_do_not_count() {
        let mut xml = "<a><!--</a>-->".repeat(MAX_BYTES / 14);
        xml.truncate(MAX_BYTES);
        assert!(matches!(parse(&xml), Err(XmlError::TooDeep)));
        let cdata = "<a><![CDATA[</a>]]>".repeat(100);
        assert!(matches!(parse(&cdata), Err(XmlError::TooDeep)));
    }

    #[test]
    fn unterminated_tags_are_fast() {
        let xml = "<a".repeat(200_000);
        let started = Instant::now();
        assert!(matches!(parse(&xml), Err(XmlError::Malformed(_))));
        assert!(started.elapsed() < Duration::from_secs(1), "{:?}", started.elapsed());
    }

    #[test]
    fn size_and_element_count_are_limited() {
        assert!(matches!(parse(&" ".repeat(MAX_BYTES + 1)), Err(XmlError::TooLarge)));
        let many = format!("<a>{}</a>", "<b/>".repeat(MAX_ELEMENTS));
        assert!(matches!(parse(&many), Err(XmlError::TooManyElements)));
    }

    #[test]
    fn dtd_and_custom_entities_are_refused() {
        let xxe = r#"<?xml version="1.0"?><!DOCTYPE s [<!ENTITY x SYSTEM "file:///etc/passwd">]><s>&x;</s>"#;
        assert!(matches!(parse(xxe), Err(XmlError::Doctype)));
        let laughs = r#"<!DOCTYPE l [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><l>&b;</l>"#;
        assert!(matches!(parse(laughs), Err(XmlError::Doctype)));
        // Senza DTD un'entità sconosciuta resta un errore, mai espansa
        assert!(matches!(parse("<s>&x;</s>"), Err(XmlError::Entity(e)) if e == "x"));
    }

    #[test]
    fn the_root_name_is_found_even_in_a_broken_document() {
        let name = |xml: &str| root_name(xml);
        assert_eq!(
            name(r#"<?xml version="1.0"?><psdyn:ProductStatusDyn xmlns:psdyn="u"/>"#).as_deref(),
            Some("ProductStatusDyn")
        );
        assert_eq!(
            name("<!DOCTYPE html><html><body><br>EWS</body></html>").as_deref(),
            Some("html")
        );
        assert_eq!(
            name("<ProductStatusDyn><Status>").as_deref(),
            Some("ProductStatusDyn"),
            "troncato"
        );
        assert_eq!(name("testo senza elementi"), None);
        assert_eq!(name(""), None);
        assert_eq!(name("<?xml vers"), None, "troncato prima della radice");
    }
}
