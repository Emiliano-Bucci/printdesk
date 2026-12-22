//! Il senza bordi: per quali carte la stampante lo permette.
//!
//! Le fonti sono due:
//! - i `media-*-margin-supported`, leggeri, arrivano con le capacità e
//!   dicono se la stampante sa togliere i margini;
//! - `media-col-database`, che elenca le carte una per una con i loro margini
//!   e il loro tipo.
//!
//! Il database può essere lungo e lento da preparare per la stampante, quindi
//! si chiede a parte e solo quando la carta scelta lo rende utile (`fetch`,
//! con un tempo suo più corto). Se la richiesta fallisce, resta spento solo il
//! senza bordi.

use std::collections::BTreeMap;
use std::time::Duration;

use serde::Serialize;

use crate::endpoint::Endpoint;
use crate::ipp::{self, Attributes, Value, strings};
use crate::printer::{StatusError, next_request_id, send_ipp};

/// Formati carta accettati, in centesimi di millimetro: da 5 a 60 cm per lato.
/// Fuori da qui un numero arriva da una risposta o da una richiesta strana.
pub const MEDIA_RANGE_HMM: std::ops::RangeInclusive<i32> = 5000..=60000;

/// Misure da un nome PWG: "iso_a4_210x297mm" → (21000, 29700),
/// "na_letter_8.5x11in" → (21590, 27940). Niente per i "custom_min/max".
pub fn media_size_hmm(keyword: &str) -> Option<(i32, i32)> {
    if keyword.starts_with("custom_") {
        return None;
    }
    let dims = keyword.rsplit('_').next()?;
    let (numbers, per_unit) = if let Some(d) = dims.strip_suffix("mm") {
        (d, 100.0)
    } else {
        (dims.strip_suffix("in")?, 2540.0)
    };
    let (w, h) = numbers.split_once('x')?;
    let w: f64 = w.parse().ok()?;
    let h: f64 = h.parse().ok()?;
    if !(w > 0.0 && h > 0.0) {
        return None;
    }
    Some(((w * per_unit).round() as i32, (h * per_unit).round() as i32))
}

/// I quattro margini di media-col: a zero chiedono il senza bordi (PWG 5100.7)
pub const MARGINS: [&str; 4] = [
    "media-top-margin",
    "media-bottom-margin",
    "media-left-margin",
    "media-right-margin",
];

/// I margini possibili: con le capacità, perché costano poco
pub const MARGINS_SUPPORTED: [&str; 4] = [
    "media-top-margin-supported",
    "media-bottom-margin-supported",
    "media-left-margin-supported",
    "media-right-margin-supported",
];

/// Il database da solo non basta: le carte da offrire sono quelle di
/// `media-supported` (come nelle capacità), e senza database decidono i
/// margini possibili. Rileggerli qui tiene la risposta completa in sé, senza
/// dipendere da capacità lette prima, magari a un altro indirizzo.
const REQUESTED: &[&str] = &[
    "media-supported",
    "media-col-database",
    MARGINS_SUPPORTED[0],
    MARGINS_SUPPORTED[1],
    MARGINS_SUPPORTED[2],
    MARGINS_SUPPORTED[3],
];

/// Il tempo per il database, più corto dei 10 s di una richiesta normale
pub const TIMEOUT: Duration = Duration::from_secs(5);

/// Dopo una lettura fallita non si riprova prima di questo tempo: ogni
/// tentativo può tenere ferma la coda fino a `TIMEOUT`
pub const RETRY_AFTER: Duration = Duration::from_secs(300);

/// Le voci del database oltre queste non si leggono: una stampante vera ne ha
/// qualche decina
const MAX_DATABASE_ENTRIES: usize = 2000;

/// Buste e Legal: si stampano solo con i bordi. Ogni voce è un nome PWG
/// completo, da cui vengono sia il nome (tutto prima dell'ultimo "_") sia la
/// misura. Il nome serve per i formati dichiarati dalla stampante; la misura
/// per le pagine, che arrivano solo con le misure.
const BORDERED_ONLY: &[&str] = &[
    "na_legal_8.5x14in",
    "na_legal-extra_9.5x15in",
    "iso_dl_110x220mm",
    "iso_c3_324x458mm",
    "iso_c4_229x324mm",
    "iso_c5_162x229mm",
    "iso_c6_114x162mm",
    "iso_c6c5_114x229mm",
    "iso_c7_81x114mm",
    "iso_c7c6_81x162mm",
    "na_number-9_3.875x8.875in",
    "na_number-10_4.125x9.5in",
    "na_number-11_4.5x10.375in",
    "na_number-12_4.75x11in",
    "na_number-14_5x11.5in",
    "na_monarch_3.875x7.5in",
    "na_personal_3.625x6.5in",
    "na_a2_4.375x5.75in",
    "om_invite_220x220mm",
    "jpn_chou2_111.1x146mm",
    "jpn_chou3_120x235mm",
    "jpn_chou4_90x205mm",
    "jpn_chou40_90x225mm",
    "jpn_kaku1_270x382mm",
    "jpn_kaku2_240x332mm",
    "jpn_kaku3_216x277mm",
    "jpn_kaku4_197x267mm",
    "jpn_kaku5_190x240mm",
    "jpn_kaku7_142x205mm",
    "jpn_kaku8_119x197mm",
    "jpn_you4_105x235mm",
];

/// Due misure, in centesimi di millimetro, dello stesso formato: pollici e
/// millimetri arrotondati non tornano mai esatti. Il limite è stretto
/// apposta: 10 × 15 cm e 4 × 6 pollici differiscono di circa 1,6 mm e
/// restano due formati distinti.
pub fn near_hmm(a: i32, b: i32) -> bool {
    a.abs_diff(b) <= 50
}

/// Le stesse misure, in qualunque verso
fn same_size((w, h): (i32, i32), (bw, bh): (i32, i32)) -> bool {
    (near_hmm(w, bw) && near_hmm(h, bh)) || (near_hmm(w, bh) && near_hmm(h, bw))
}

/// Il nome di un formato senza le misure: "na_legal" da "na_legal_8.5x14in"
fn media_name(keyword: &str) -> &str {
    keyword.rsplit_once('_').map_or(keyword, |(name, _)| name)
}

/// Una busta o una Legal, dal nome (se c'è), dalla misura o dal tipo di carta
pub fn bordered_only(keyword: Option<&str>, width_hmm: i32, height_hmm: i32, media_type: &str) -> bool {
    media_type.contains("envelope")
        || keyword.is_some_and(|k| {
            let name = media_name(k);
            name.contains("env") || BORDERED_ONLY.iter().any(|b| media_name(b) == name)
        })
        || BORDERED_ONLY
            .iter()
            .filter_map(|b| media_size_hmm(b))
            .any(|size| same_size((width_hmm, height_hmm), size))
}

/// Ogni margine possibile comprende lo zero: la stampante sa togliere i bordi
pub fn zero_margins_supported(attrs: &Attributes) -> bool {
    MARGINS_SUPPORTED
        .iter()
        .all(|m| attrs.get(*m).is_some_and(|v| v.iter().any(|x| x.as_int() == Some(0))))
}

/// I margini con cui la stampante stampa di solito, in centesimi di millimetro
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Margins {
    pub top_hmm: i32,
    pub bottom_hmm: i32,
    pub left_hmm: i32,
    pub right_hmm: i32,
}

/// Quando la stampante non dichiara un margine: quello solito delle HP a getto
const FALLBACK_MARGIN_HMM: i32 = 300;

/// Un margine vero: non lo zero del senza bordi, e al massimo 2 cm. Di più è una
/// risposta strana; così resta un'area anche sulla carta più piccola (5 cm)
const MARGIN_RANGE_HMM: std::ops::RangeInclusive<i32> = 1..=2000;

/// Fin dove la stampante arriva con i bordi: lato per lato, il margine della
/// carta predefinita (`media-col-default`), altrimenti il più piccolo fra
/// quelli possibili, altrimenti 3 mm.
pub fn printing_margins(attrs: &Attributes) -> Margins {
    let default_col = attrs
        .get("media-col-default")
        .and_then(|v| v.first())
        .and_then(|v| match v {
            Value::Collection(c) => Some(c),
            _ => None,
        });
    let smallest = |values: Option<&Vec<Value>>| {
        values?
            .iter()
            .filter_map(Value::as_int)
            .filter(|m| MARGIN_RANGE_HMM.contains(m))
            .min()
    };
    let [top_hmm, bottom_hmm, left_hmm, right_hmm] = std::array::from_fn(|i| {
        smallest(default_col.and_then(|c| c.get(MARGINS[i])))
            .or_else(|| smallest(attrs.get(MARGINS_SUPPORTED[i])))
            .unwrap_or(FALLBACK_MARGIN_HMM)
    });
    Margins {
        top_hmm,
        bottom_hmm,
        left_hmm,
        right_hmm,
    }
}

/// Una carta che si stampa senza bordi
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BorderlessMedia {
    /// La parola chiave di media-supported, come in `Capabilities::media`
    pub keyword: String,
    pub width_hmm: i32,
    pub height_hmm: i32,
    /// I tipi di carta con cui si può; `None` vuol dire con tutti (la
    /// stampante non li distingue)
    pub media_types: Option<Vec<String>>,
}

impl BorderlessMedia {
    /// Una pagina di queste misure e di questo tipo si può stampare così
    pub fn allows(&self, width_hmm: i32, height_hmm: i32, media_type: &str) -> bool {
        same_size((width_hmm, height_hmm), (self.width_hmm, self.height_hmm))
            && self
                .media_types
                .as_ref()
                .is_none_or(|types| types.iter().any(|t| t == media_type))
    }
}

/// Legge il database delle carte (richiesta a parte, vedi il modulo)
pub async fn fetch(
    client: &reqwest::Client,
    target: &Endpoint,
    timeout: Duration,
) -> Result<Vec<BorderlessMedia>, StatusError> {
    let body = ipp::get_printer_attributes_request(next_request_id(), &target.ipp_uri(), REQUESTED);
    let attrs = send_ipp(client, target, body, Some(timeout)).await?;
    Ok(borderless_from(&attrs))
}

/// Una voce del database con i quattro margini a zero
struct ZeroMargins {
    size: (i32, i32),
    media_type: Option<String>,
}

fn member_int(col: &BTreeMap<String, Vec<Value>>, name: &str) -> Option<i32> {
    col.get(name)?.first()?.as_int()
}

fn zero_margin_entries(db: &[Value]) -> Vec<ZeroMargins> {
    db.iter()
        .take(MAX_DATABASE_ENTRIES)
        .filter_map(|entry| match entry {
            Value::Collection(col) => Some(col),
            _ => None,
        })
        .filter(|col| MARGINS.iter().all(|m| member_int(col, m) == Some(0)))
        .filter_map(|col| {
            let Some(Value::Collection(size)) = col.get("media-size")?.first() else {
                return None;
            };
            let size = (member_int(size, "x-dimension")?, member_int(size, "y-dimension")?);
            // Numeri dalla rete: una misura che non si potrebbe stampare si scarta
            if !MEDIA_RANGE_HMM.contains(&size.0) || !MEDIA_RANGE_HMM.contains(&size.1) {
                return None;
            }
            let media_type = col
                .get("media-type")
                .and_then(|v| v.first())
                .and_then(Value::as_lossy_string);
            Some(ZeroMargins { size, media_type })
        })
        .collect()
}

/// Le carte di media-supported che si stampano senza bordi. Con il database,
/// quelle che vi compaiono con i margini a zero, insieme ai loro tipi; senza,
/// tutte, se ogni margine possibile comprende lo zero. Mai buste e Legal.
pub fn borderless_from(attrs: &Attributes) -> Vec<BorderlessMedia> {
    let database = attrs.get("media-col-database").map(|db| zero_margin_entries(db));
    if database.is_none() && !zero_margins_supported(attrs) {
        return Vec::new();
    }
    strings(attrs, "media-supported")
        .into_iter()
        .filter_map(|keyword| {
            let (width_hmm, height_hmm) = media_size_hmm(&keyword)?;
            if !MEDIA_RANGE_HMM.contains(&width_hmm)
                || !MEDIA_RANGE_HMM.contains(&height_hmm)
                || bordered_only(Some(&keyword), width_hmm, height_hmm, "")
            {
                return None;
            }
            let media_types = match &database {
                None => None,
                Some(entries) => {
                    let found: Vec<&ZeroMargins> = entries
                        .iter()
                        .filter(|e| same_size(e.size, (width_hmm, height_hmm)))
                        .collect();
                    if found.is_empty() {
                        return None;
                    }
                    if found.iter().any(|e| e.media_type.is_none()) {
                        None
                    } else {
                        // Solo parole chiave valide: sono le sole che jobs.rs rimanda
                        let mut types: Vec<String> = found
                            .iter()
                            .filter_map(|e| e.media_type.clone())
                            .filter(|t| ipp::is_keyword(t) && !t.contains("envelope"))
                            .collect();
                        types.sort();
                        types.dedup();
                        if types.is_empty() {
                            return None;
                        }
                        Some(types)
                    }
                }
            };
            Some(BorderlessMedia {
                keyword,
                width_hmm,
                height_hmm,
                media_types,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(s: &str) -> Value {
        Value::Text(s.into())
    }

    #[test]
    fn media_sizes_from_names() {
        assert_eq!(media_size_hmm("iso_a4_210x297mm"), Some((21000, 29700)));
        assert_eq!(media_size_hmm("na_letter_8.5x11in"), Some((21590, 27940)));
        assert_eq!(media_size_hmm("na_index-4x6_4x6in"), Some((10160, 15240)));
        assert_eq!(media_size_hmm("na_number-10_4.125x9.5in"), Some((10478, 24130)));
        assert_eq!(media_size_hmm("om_small-photo_100x150mm"), Some((10000, 15000)));
        assert_eq!(media_size_hmm("custom_max_8.5x14in"), None);
        assert_eq!(media_size_hmm("a4"), None);
    }

    fn entry(w: i32, h: i32, margin: i32, media_type: Option<&str>) -> Value {
        let mut size = BTreeMap::new();
        size.insert("x-dimension".to_string(), vec![Value::Integer(w)]);
        size.insert("y-dimension".to_string(), vec![Value::Integer(h)]);
        let mut e = BTreeMap::new();
        e.insert("media-size".to_string(), vec![Value::Collection(size)]);
        for m in MARGINS {
            e.insert(m.to_string(), vec![Value::Integer(margin)]);
        }
        if let Some(t) = media_type {
            e.insert("media-type".to_string(), vec![text(t)]);
        }
        Value::Collection(e)
    }

    fn with_media(names: &[&str]) -> Attributes {
        let mut a: Attributes = BTreeMap::new();
        a.insert("media-supported".into(), names.iter().map(|n| text(n)).collect());
        a
    }

    fn keywords(list: &[BorderlessMedia]) -> Vec<&str> {
        list.iter().map(|m| m.keyword.as_str()).collect()
    }

    #[test]
    fn the_bordered_only_table_agrees_by_name_and_by_size() {
        for k in BORDERED_ONLY {
            let (w, h) = media_size_hmm(k).unwrap_or_else(|| panic!("misura illeggibile: {k}"));
            assert!(MEDIA_RANGE_HMM.contains(&w) && MEDIA_RANGE_HMM.contains(&h), "{k}");
            assert!(bordered_only(Some(k), 1, 1, ""), "per nome: {k}");
            assert!(bordered_only(None, w, h, ""), "per misura: {k}");
            assert!(bordered_only(None, h, w, ""), "per misura, in orizzontale: {k}");
        }
        for k in [
            "iso_a4_210x297mm",
            "iso_a3_297x420mm",
            "iso_a2_420x594mm",
            "iso_a5_148x210mm",
            "iso_a6_105x148mm",
            "na_letter_8.5x11in",
            "na_index-4x6_4x6in",
            "om_small-photo_100x150mm",
            "na_5x7_5x7in",
            "om_photo-130x180_130x180mm",
            "na_govt-letter_8x10in",
            "jpn_hagaki_100x148mm",
            "oe_photo-l_3.5x5in",
        ] {
            let (w, h) = media_size_hmm(k).unwrap();
            assert!(!bordered_only(Some(k), w, h, "stationery"), "{k}");
        }
        // Una busta dal nome o dal tipo, anche se la misura non è in tabella
        assert!(bordered_only(Some("na_10x13-envelope_10x13in"), 25400, 33020, ""));
        assert!(bordered_only(None, 21000, 29700, "envelope-plain"));
    }

    #[test]
    fn near_sizes_do_not_overflow() {
        assert!(!near_hmm(i32::MIN, i32::MAX));
        assert!(near_hmm(10000, 10050) && !near_hmm(10000, 10051));
        // 10 × 15 cm e 4 × 6 pollici: due formati diversi
        assert!(!same_size((10000, 15000), (10160, 15240)));
    }

    #[test]
    fn borderless_media_and_types_from_the_database() {
        let mut a = with_media(&[
            "iso_a4_210x297mm",
            "na_index-4x6_4x6in",
            "na_5x7_5x7in",
            "na_legal_8.5x14in",
        ]);
        a.insert(
            "media-col-database".into(),
            vec![
                entry(21000, 29700, 296, Some("stationery")),
                entry(10160, 15240, 296, Some("stationery")),
                entry(10160, 15240, 0, Some("photographic-glossy")),
                entry(10160, 15240, 0, Some("com.hp.advanced-photo")),
                entry(10160, 15240, 0, Some("photographic-glossy")),
                // Senza tipo: con tutti i tipi
                entry(12700, 17780, 0, None),
                // Legal senza margini: dichiarato, ma non si offre
                entry(21590, 35560, 0, None),
                // Misure impossibili dalla rete: si scartano senza problemi
                entry(i32::MAX, i32::MIN, 0, None),
                // Non è una collezione, o senza misura: si salta
                text("rotto"),
                {
                    let mut e = BTreeMap::new();
                    e.insert("media-top-margin".to_string(), vec![Value::Integer(0)]);
                    Value::Collection(e)
                },
            ],
        );
        let list = borderless_from(&a);
        assert_eq!(keywords(&list), ["na_index-4x6_4x6in", "na_5x7_5x7in"]);
        assert_eq!(
            list[0].media_types.as_deref(),
            Some(&["com.hp.advanced-photo".to_string(), "photographic-glossy".to_string()][..])
        );
        assert_eq!(list[1].media_types, None);
        assert!(list[0].allows(10160, 15240, "photographic-glossy"));
        assert!(list[0].allows(15240, 10160, "photographic-glossy"));
        assert!(!list[0].allows(10160, 15240, "stationery"));
        assert!(!list[0].allows(10000, 15000, "photographic-glossy"));
        assert!(list[1].allows(12700, 17780, "stationery"));
    }

    #[test]
    fn without_database_the_supported_margins_decide() {
        let mut a = with_media(&["iso_a4_210x297mm", "iso_dl_110x220mm", "om_small-photo_100x150mm"]);
        for m in MARGINS_SUPPORTED {
            a.insert(m.into(), vec![Value::Integer(0), Value::Integer(296)]);
        }
        assert!(zero_margins_supported(&a));
        let list = borderless_from(&a);
        assert_eq!(keywords(&list), ["iso_a4_210x297mm", "om_small-photo_100x150mm"]);
        assert!(list.iter().all(|m| m.media_types.is_none()));
        // Un margine senza lo zero: niente senza bordi
        a.insert("media-left-margin-supported".into(), vec![Value::Integer(296)]);
        assert!(!zero_margins_supported(&a));
        assert!(borderless_from(&a).is_empty());
    }

    /// Legge dalla stampante vera il database delle carte e dice quanto ci
    /// mette e quali formati si stampano senza bordi. È solo lettura e non
    /// stampa niente, ma scavalca la coda e l'attesa di PrintDesk: chiudi
    /// PrintDesk prima di lanciarla, e lanciala una volta sola.
    /// `cargo test --lib real_printer_borderless -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "serve la stampante in rete"]
    async fn real_printer_borderless() {
        let found = tokio::task::spawn_blocking(|| crate::discovery::discover(Duration::from_secs(4)))
            .await
            .unwrap()
            .unwrap();
        let target = found.first().expect("nessuna stampante trovata").endpoint().unwrap();
        let started = std::time::Instant::now();
        let result = fetch(&crate::http::client().unwrap(), &target, Duration::from_secs(10)).await;
        println!("risposta in {:?}", started.elapsed());
        println!("senza bordi: {:#?}", result);
    }
}
