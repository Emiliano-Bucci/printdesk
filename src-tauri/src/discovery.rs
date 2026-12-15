//! Ricerca in rete con mDNS (Bonjour): stampanti (`_ipp._tcp`) e scanner
//! eSCL (`_uscan._tcp`).

use std::collections::BTreeMap;
use std::net::IpAddr;
use std::time::{Duration, Instant};

use mdns_sd::{ResolvedService, ServiceDaemon, ServiceEvent};
use serde::Serialize;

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
            path: txt("rp").unwrap_or_else(|| crate::printer::IPP.path.into()),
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
        path: escl_path(txt_value(info, "rs").as_deref()),
        uuid: txt_value(info, "UUID"),
    })
}

/// Il percorso eSCL annunciato (`rs`), se è un percorso semplice; altrimenti
/// quello standard. Il TXT lo scrive chiunque sia in rete: niente `..`,
/// niente caratteri da URL (`?`, `#`, `%`, `@`…), al massimo 64 caratteri.
fn escl_path(rs: Option<&str>) -> String {
    let plain = |p: &str| {
        p.len() <= 64
            && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"._~/-".contains(&b))
            && !p.split('/').any(|segment| segment == "..")
    };
    match rs.filter(|p| plain(p)) {
        Some(p) => p.trim_matches('/').to_string(),
        None => crate::escl::ESCL.path.to_string(),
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
/// indirizzi di un altro apparecchio in rete.
fn preferred_address(info: &ResolvedService) -> Option<IpAddr> {
    let addresses: Vec<IpAddr> = info
        .get_addresses()
        .iter()
        .map(|a| a.to_ip_addr())
        .filter(|a| is_device_address(*a))
        .collect();
    addresses
        .iter()
        .find(|a| a.is_ipv4())
        .or_else(|| addresses.first())
        .copied()
}

/// Un annuncio mDNS può indicare qualsiasi indirizzo: niente loopback (i
/// servizi di questo Mac), né indirizzi non specificati o multicast.
fn is_device_address(ip: IpAddr) -> bool {
    !(ip.is_loopback() || ip.is_unspecified() || ip.is_multicast())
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
    fn printer_without_ip_has_no_match() {
        let list = vec![scanner("192.168.1.33", Some(UUID))];
        assert!(match_scanner(&list, "HPC8D9D2670E03.local", Some(IPP_UUID)).is_none());
    }

    #[test]
    fn device_addresses_only() {
        for bad in ["127.0.0.1", "::1", "0.0.0.0", "::", "224.0.0.251", "ff02::fb"] {
            assert!(!is_device_address(bad.parse().unwrap()), "{bad}");
        }
        for good in ["192.168.1.33", "10.0.0.2", "fe80::1", "2001:db8::1"] {
            assert!(is_device_address(good.parse().unwrap()), "{good}");
        }
    }

    #[test]
    fn escl_path_from_txt() {
        assert_eq!(escl_path(Some("eSCL")), "eSCL");
        assert_eq!(escl_path(Some("/eSCL/")), "eSCL");
        assert_eq!(escl_path(Some("scan/v1.0_x~y-z")), "scan/v1.0_x~y-z");
        assert_eq!(escl_path(None), "eSCL");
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
            &"a".repeat(65),
        ] {
            assert_eq!(escl_path(Some(bad)), "eSCL", "{bad}");
        }
        assert_eq!(escl_path(Some(&"a".repeat(64))), "a".repeat(64));
    }
}
