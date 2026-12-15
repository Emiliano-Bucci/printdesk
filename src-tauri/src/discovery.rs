//! Ricerca in rete con mDNS (Bonjour): stampanti (`_ipp._tcp`) e scanner
//! eSCL (`_uscan._tcp`).

use std::collections::BTreeMap;
use std::net::IpAddr;
use std::time::{Duration, Instant};

use mdns_sd::{ResolvedService, ServiceDaemon, ServiceEvent};
use serde::Serialize;

use crate::endpoint::{Endpoint, InvalidEndpoint, is_lan_ip, valid_path};

const IPP_SERVICE: &str = "_ipp._tcp.local.";
const USCAN_SERVICE: &str = "_uscan._tcp.local.";

/// Una stampante trovata in rete, pronta per essere interrogata via IPP.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FoundPrinter {
    /// Nome del servizio, per esempio "HP OfficeJet 3830 series [670E03]"
    pub(crate) name: String,
    /// Modello dichiarato nel TXT (`ty`)
    pub(crate) model: Option<String>,
    /// Nome host mDNS, per esempio "HPC8D9D2670E03.local"
    pub(crate) hostname: String,
    /// Indirizzo da usare per la connessione (IPv4 se c'è)
    pub(crate) address: String,
    pub(crate) port: u16,
    /// Percorso IPP (`rp` nel TXT), di solito "ipp/print"
    pub(crate) path: String,
    pub(crate) uuid: Option<String>,
    /// Pannello web della stampante (`adminurl`)
    pub(crate) admin_url: Option<String>,
    /// La stampante dichiara anche lo scanner (`Scan=T`)
    pub(crate) can_scan: bool,
}

/// Uno scanner eSCL trovato in rete. Sulla OfficeJet 3833 il TXT è:
/// `rs=eSCL cs=binary,color,grayscale is=platen,adf duplex=F` sulla porta 8080.
#[derive(Debug, Clone)]
pub(crate) struct FoundScanner {
    pub(crate) address: IpAddr,
    pub(crate) port: u16,
    /// Percorso eSCL (`rs` nel TXT), di solito "eSCL"
    pub(crate) path: String,
    /// Lo stesso UUID della stampante: aiuta ad abbinarli
    pub(crate) uuid: Option<String>,
}

/// L'interfaccia costruisce la destinazione dal JSON: qui serve solo alla
/// prova con la stampante vera.
#[cfg(test)]
impl FoundPrinter {
    pub(crate) fn endpoint(&self) -> Result<Endpoint, InvalidEndpoint> {
        Endpoint::new(self.address.clone(), Some(self.port), Some(self.path.clone()))
    }
}

impl FoundScanner {
    /// Dove mandare le richieste eSCL.
    pub(crate) fn endpoint(&self) -> Result<Endpoint, InvalidEndpoint> {
        Endpoint::new(self.address.to_string(), Some(self.port), Some(self.path.clone()))
    }
}

#[derive(Debug, thiserror::Error)]
pub(crate) enum DiscoveryError {
    #[error("impossibile avviare la ricerca in rete: {0}")]
    Mdns(#[from] mdns_sd::Error),
}

/// Cerca le stampanti IPP per `timeout` e restituisce quelle trovate.
/// È bloccante: va chiamata fuori dal thread dell'interfaccia.
pub(crate) fn discover(timeout: Duration) -> Result<Vec<FoundPrinter>, DiscoveryError> {
    browse(IPP_SERVICE, timeout, |info, ip| {
        let txt = |key: &str| txt_value(info, key);
        FoundPrinter {
            name: instance_name(&info.fullname, IPP_SERVICE),
            model: txt("ty"),
            hostname: host_name(info),
            address: ip.to_string(),
            port: info.port,
            path: announced_path(txt("rp").as_deref(), crate::printer::IPP.path),
            uuid: txt("UUID"),
            admin_url: txt("adminurl"),
            can_scan: txt("Scan").is_some_and(|v| v.eq_ignore_ascii_case("T")),
        }
    })
}

/// Cerca gli scanner eSCL per `timeout`. Bloccante, come [`discover`].
pub(crate) fn discover_scanners(timeout: Duration) -> Result<Vec<FoundScanner>, DiscoveryError> {
    browse(USCAN_SERVICE, timeout, |info, address| FoundScanner {
        address,
        port: info.port,
        path: announced_path(txt_value(info, "rs").as_deref(), crate::escl::ESCL.path),
        uuid: txt_value(info, "UUID"),
    })
}

/// Il percorso annunciato nel TXT (`rp` per IPP, `rs` per eSCL), se è un
/// percorso semplice (vedi [`valid_path`]); altrimenti quello standard. Il
/// TXT lo scrive chiunque sia in rete.
fn announced_path(value: Option<&str>, default: &str) -> String {
    match value.filter(|p| valid_path(p)) {
        Some(p) => p.trim_matches('/').to_string(),
        None => default.to_string(),
    }
}

/// Ciclo comune: ascolta il servizio per `timeout` e trasforma ogni risposta
/// risolta con `make`. Una voce per nome completo del servizio.
fn browse<T>(
    service: &str,
    timeout: Duration,
    make: impl Fn(&ResolvedService, IpAddr) -> T,
) -> Result<Vec<T>, DiscoveryError> {
    let daemon = ServiceDaemon::new()?;
    let receiver = daemon.browse(service)?;
    let deadline = Instant::now() + timeout;
    let mut found: BTreeMap<String, T> = BTreeMap::new();

    while let Some(left) = deadline.checked_duration_since(Instant::now()) {
        let Ok(event) = receiver.recv_timeout(left) else {
            break;
        };
        if let ServiceEvent::ServiceResolved(info) = event {
            if info.port == 0 {
                continue;
            }
            let Some(ip) = preferred_address(&info) else {
                continue;
            };
            found.insert(info.fullname.clone(), make(&info, ip));
        }
    }

    let _ = daemon.stop_browse(service);
    let _ = daemon.shutdown();
    Ok(found.into_values().collect())
}

/// IPv4 prima: più semplice da mostrare e da usare negli URL. Solo
/// indirizzi della rete di casa (vedi [`is_lan_ip`]): un annuncio mDNS può
/// indicare qualsiasi indirizzo, e l'interfaccia non potrebbe comunque
/// usarne uno diverso.
fn preferred_address(info: &ResolvedService) -> Option<IpAddr> {
    let addresses: Vec<IpAddr> = info
        .get_addresses()
        .iter()
        .map(|a| a.to_ip_addr())
        .filter(|a| is_lan_ip(*a))
        .collect();
    addresses
        .iter()
        .find(|a| a.is_ipv4())
        .or_else(|| addresses.first())
        .copied()
}

fn txt_value(info: &ResolvedService, key: &str) -> Option<String> {
    info.get_property_val_str(key)
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from)
}

fn host_name(info: &ResolvedService) -> String {
    info.host.trim_end_matches('.').to_string()
}

/// "HP\ OfficeJet\ 3830._ipp._tcp.local." → "HP OfficeJet 3830"
fn instance_name(fullname: &str, service: &str) -> String {
    let instance = fullname.strip_suffix(service).unwrap_or(fullname);
    let instance = instance.strip_suffix('.').unwrap_or(instance);
    let mut out = String::with_capacity(instance.len());
    let mut chars = instance.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(next) = chars.next() {
                out.push(next);
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Sceglie lo scanner che appartiene alla stampante: quello con lo stesso
/// indirizzo IP; altrimenti quello con lo stesso UUID, ma solo nella stessa
/// sottorete (IPv4 /24, IPv6 /64), perché l'UUID lo può annunciare chiunque.
/// Se la stampante non ha un indirizzo IP (nome host) o non c'è un
/// abbinamento, non ne sceglie nessuno.
pub(crate) fn match_scanner<'a>(
    scanners: &'a [FoundScanner],
    printer_host: &str,
    printer_uuid: Option<&str>,
) -> Option<&'a FoundScanner> {
    let printer_ip: IpAddr = printer_host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .parse()
        .ok()?;
    if let Some(same_ip) = scanners.iter().find(|s| s.address == printer_ip) {
        return Some(same_ip);
    }
    let norm = |u: &str| {
        u.trim()
            .to_ascii_lowercase()
            .trim_start_matches("urn:uuid:")
            .to_string()
    };
    let wanted = norm(printer_uuid?);
    scanners
        .iter()
        .find(|s| s.uuid.as_deref().is_some_and(|u| norm(u) == wanted) && same_subnet(s.address, printer_ip))
}

fn same_subnet(a: IpAddr, b: IpAddr) -> bool {
    match (a, b) {
        (IpAddr::V4(a), IpAddr::V4(b)) => a.octets()[..3] == b.octets()[..3],
        (IpAddr::V6(a), IpAddr::V6(b)) => a.segments()[..4] == b.segments()[..4],
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::endpoint::MAX_PATH_BYTES;

    /// La ricerca usa mdns-sd, con socket UDP suoi: il permesso Rete locale
    /// lo fanno chiedere il primo traffico verso la rete di casa e
    /// `NSLocalNetworkUsageDescription` (senza, macOS blocca e basta).
    /// `NSBonjourServices` serve alle API Bonjour di sistema: ogni servizio
    /// che l'app cerca ci deve essere (quelli in più, come `_ipps`, vanno bene).
    #[test]
    fn every_searched_service_is_declared_in_the_info_plist() {
        let info = plist::Value::from_reader_xml(include_str!("../Info.plist").as_bytes()).unwrap();
        let info = info.as_dictionary().expect("un dizionario");
        let why = info
            .get("NSLocalNetworkUsageDescription")
            .and_then(plist::Value::as_string)
            .expect("NSLocalNetworkUsageDescription");
        assert!(!why.trim().is_empty());
        let declared: Vec<&str> = info
            .get("NSBonjourServices")
            .and_then(plist::Value::as_array)
            .expect("NSBonjourServices è un elenco")
            .iter()
            .map(|s| s.as_string().expect("ogni servizio è un testo"))
            .collect();
        for service in [IPP_SERVICE, USCAN_SERVICE] {
            let service = service.strip_suffix(".local.").unwrap();
            assert!(declared.contains(&service), "{service} manca in {declared:?}");
        }
    }

    #[test]
    fn instance_name_is_unescaped() {
        assert_eq!(
            instance_name("HP OfficeJet 3830 series [670E03]._ipp._tcp.local.", IPP_SERVICE),
            "HP OfficeJet 3830 series [670E03]"
        );
        assert_eq!(
            instance_name(r"Casa\.Ufficio._ipp._tcp.local.", IPP_SERVICE),
            "Casa.Ufficio"
        );
        assert_eq!(
            instance_name("HP OfficeJet 3830 series [670E03]._uscan._tcp.local.", USCAN_SERVICE),
            "HP OfficeJet 3830 series [670E03]"
        );
    }

    fn scanner(address: &str, uuid: Option<&str>) -> FoundScanner {
        FoundScanner {
            address: address.parse().unwrap(),
            port: 8080,
            path: "eSCL".into(),
            uuid: uuid.map(String::from),
        }
    }

    const UUID: &str = "1c852a4d-b800-1f08-abcd-c8d9d2670e03";
    const IPP_UUID: &str = "urn:uuid:1C852A4D-B800-1F08-ABCD-C8D9D2670E03";

    #[test]
    fn same_ip_wins() {
        let list = vec![
            scanner("192.168.1.40", Some(UUID)),
            scanner("192.168.1.33", Some("altro")),
        ];
        // Lo stesso indirizzo vale più dell'UUID
        assert_eq!(
            match_scanner(&list, "192.168.1.33", Some(IPP_UUID))
                .unwrap()
                .address
                .to_string(),
            "192.168.1.33"
        );
        assert_eq!(
            match_scanner(&list, "192.168.1.40", None).unwrap().address.to_string(),
            "192.168.1.40"
        );
        let v6 = vec![scanner("fe80::1", None)];
        assert!(match_scanner(&v6, "[fe80::1]", None).is_some());
    }

    #[test]
    fn uuid_counts_only_in_the_same_subnet() {
        // L'UUID IPP ha il prefisso urn:uuid: e può essere in maiuscolo
        let list = vec![scanner("192.168.1.34", Some(UUID))];
        assert_eq!(
            match_scanner(&list, "192.168.1.33", Some(IPP_UUID))
                .unwrap()
                .address
                .to_string(),
            "192.168.1.34"
        );
        assert!(match_scanner(&list, "192.168.2.33", Some(IPP_UUID)).is_none());
        assert!(match_scanner(&list, "192.168.1.33", Some("zzzz")).is_none());
        assert!(match_scanner(&list, "192.168.1.33", None).is_none());

        let v6 = vec![scanner("2001:db8:1:2::50", Some(UUID))];
        assert!(match_scanner(&v6, "2001:db8:1:2::33", Some(IPP_UUID)).is_some());
        assert!(match_scanner(&v6, "2001:db8:1:3::33", Some(IPP_UUID)).is_none());
        assert!(match_scanner(&v6, "192.168.1.33", Some(IPP_UUID)).is_none());
    }

    #[test]
    fn scanner_endpoints() {
        let t = scanner("192.168.1.33", None).endpoint().unwrap();
        assert_eq!(t.base_url("http", &crate::escl::ESCL), "http://192.168.1.33:8080/eSCL");
        let t = scanner("fe80::1", None).endpoint().unwrap();
        assert_eq!(t.base_url("http", &crate::escl::ESCL), "http://[fe80::1]:8080/eSCL");
        // Le stesse regole delle destinazioni che arrivano dall'interfaccia
        assert!(scanner("8.8.8.8", None).endpoint().is_err());
    }

    #[test]
    fn printer_without_ip_has_no_match() {
        let list = vec![scanner("192.168.1.33", Some(UUID))];
        assert!(match_scanner(&list, "HPC8D9D2670E03.local", Some(IPP_UUID)).is_none());
    }

    #[test]
    fn paths_from_txt() {
        let escl = |rs| announced_path(rs, "eSCL");
        assert_eq!(escl(Some("eSCL")), "eSCL");
        assert_eq!(escl(Some("/eSCL/")), "eSCL");
        assert_eq!(escl(Some("scan/v1.0_x~y-z")), "scan/v1.0_x~y-z");
        assert_eq!(escl(None), "eSCL");
        assert_eq!(announced_path(Some("ipp/print"), "ipp/print"), "ipp/print");
        assert_eq!(announced_path(Some("ipp/x?y"), "ipp/print"), "ipp/print");
        let too_long = "a".repeat(MAX_PATH_BYTES + 1);
        for bad in [
            "../admin",
            "eSCL/../x",
            "..",
            "a?b",
            "a#b",
            "%2e%2e",
            "user@host",
            "a b",
            "è",
            &too_long,
        ] {
            assert_eq!(escl(Some(bad)), "eSCL", "{bad}");
        }
        let longest = "a".repeat(MAX_PATH_BYTES);
        assert_eq!(escl(Some(&longest)), longest);
    }
}
