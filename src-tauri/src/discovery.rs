//! Ricerca in rete con mDNS (Bonjour): stampanti (`_ipp._tcp`) e scanner
//! eSCL (`_uscan._tcp`).

use std::collections::BTreeMap;
use std::net::IpAddr;
use std::time::{Duration, Instant};

use mdns_sd::{InterfaceId, ResolvedService, ScopedIp, ServiceDaemon, ServiceEvent};
use serde::Serialize;

use crate::endpoint::{Endpoint, InvalidEndpoint, OwnAddr, is_lan_ip, is_own, own_addrs, valid_path};

const IPP_SERVICE: &str = "_ipp._tcp.local.";
const USCAN_SERVICE: &str = "_uscan._tcp.local.";

/// Una stampante trovata in rete, pronta per essere interrogata via IPP.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FoundPrinter {
    /// Nome del servizio, per esempio "HP OfficeJet 3830 series [000001]"
    pub(crate) name: String,
    /// Modello dichiarato nel TXT (`ty`)
    pub(crate) model: Option<String>,
    /// Nome host mDNS, per esempio "HP000000000001.local"
    pub(crate) hostname: String,
    /// Dove connettersi: l'indirizzo preferito, o il nome host se c'è solo
    /// un link-local (vedi [`Announced::host`])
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
    pub(crate) announced: Announced,
    pub(crate) port: u16,
    /// Percorso eSCL (`rs` nel TXT), di solito "eSCL"
    pub(crate) path: String,
}

/// L'interfaccia costruisce la destinazione dal JSON: qui serve solo alla
/// prova con la stampante vera.
#[cfg(test)]
impl FoundPrinter {
    pub(crate) fn endpoint(&self) -> Result<Endpoint, InvalidEndpoint> {
        Endpoint::new(self.address.clone(), Some(self.port), Some(self.path.clone()))
    }
}

/// L'app usa [`scanner_endpoint`], con l'host della stampante: questo serve
/// solo alla prova con la stampante vera, che non ne ha una.
#[cfg(test)]
impl FoundScanner {
    pub(crate) fn endpoint(&self) -> Result<Endpoint, InvalidEndpoint> {
        Endpoint::new(self.announced.host(), Some(self.port), Some(self.path.clone()))
    }
}

/// Gli indirizzi annunciati da un apparecchio, solo della rete di casa e mai
/// di questo Mac, dal preferito (vedi [`announced`]), e il suo nome host.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Announced {
    pub(crate) addresses: Vec<IpAddr>,
    pub(crate) hostname: String,
}

impl Announced {
    /// Dove connettersi: il primo indirizzo, ma non un IPv6 link-local, che
    /// senza l'interfaccia non si raggiunge (e l'interfaccia, scritta nell'URL,
    /// arriverebbe alla stampante). Al suo posto il nome ".local": il
    /// resolver del sistema lo porta allo stesso indirizzo, con l'interfaccia.
    pub(crate) fn host(&self) -> String {
        match self.addresses.first() {
            Some(IpAddr::V6(v6)) if v6.is_unicast_link_local() => self.hostname.clone(),
            Some(ip) => ip.to_string(),
            None => self.hostname.clone(),
        }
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
    browse(IPP_SERVICE, timeout, |info, announced| {
        let txt = |key: &str| txt_value(info, key);
        FoundPrinter {
            name: instance_name(&info.fullname, IPP_SERVICE),
            model: txt("ty"),
            address: announced.host(),
            hostname: announced.hostname,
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
    browse(USCAN_SERVICE, timeout, |info, announced| FoundScanner {
        announced,
        port: info.port,
        path: announced_path(txt_value(info, "rs").as_deref(), crate::escl::ESCL.path),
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
    make: impl Fn(&ResolvedService, Announced) -> T,
) -> Result<Vec<T>, DiscoveryError> {
    // Una volta per ricerca: la condivisione stampanti di questo Mac si
    // annuncia anche lei, e non va in elenco
    let own = own_addrs();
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
            let Some(announced) = announced(info.get_addresses().iter(), host_name(&info), &own) else {
                continue;
            };
            found.insert(info.fullname.clone(), make(&info, announced));
        }
    }

    let _ = daemon.stop_browse(service);
    let _ = daemon.shutdown();
    Ok(found.into_values().collect())
}

/// Gli indirizzi utili di un annuncio, in un ordine che non dipende da come
/// arrivano (mdns-sd li tiene in un insieme senza ordine): IPv4, più
/// semplice da mostrare e da usare negli URL, poi IPv6 ULA, poi link-local, e
/// a pari tipo in ordine numerico. Solo indirizzi della rete di casa (vedi
/// [`is_lan_ip`]) e mai di questo Mac: un annuncio mDNS può indicare
/// qualsiasi indirizzo. `None` se non ne resta nessuno.
fn announced<'a>(
    addresses: impl Iterator<Item = &'a ScopedIp>,
    hostname: String,
    own: &[OwnAddr],
) -> Option<Announced> {
    let mut addresses: Vec<IpAddr> = addresses
        .filter_map(|a| {
            let ip = a.to_ip_addr();
            let scope = match a {
                ScopedIp::V6(v6) => scope_of_interface(v6.scope_id()),
                _ => None,
            };
            (is_lan_ip(ip) && !is_own(ip, scope, own)).then_some(ip)
        })
        .collect();
    addresses.sort_by_key(|ip| (kind_order(*ip), *ip));
    addresses.dedup();
    (!addresses.is_empty()).then_some(Announced { addresses, hostname })
}

/// 0 per IPv4, 1 per IPv6 ULA, 2 per IPv6 link-local.
fn kind_order(ip: IpAddr) -> u8 {
    match ip {
        IpAddr::V4(_) => 0,
        IpAddr::V6(v6) if v6.is_unicast_link_local() => 2,
        IpAddr::V6(_) => 1,
    }
}

/// L'interfaccia da cui è arrivato un indirizzo, per numero; `None` se non si sa.
fn scope_of_interface(id: &InterfaceId) -> Option<u32> {
    (id.index != 0).then_some(id.index)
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

/// Dove mandare le richieste eSCL della stampante: porta e percorso dallo
/// scanner che le appartiene ([`match_scanner`]), l'host sempre quello della
/// stampante. Lo scanner può annunciare anche altri indirizzi, e il primo
/// non è per forza della stampante: connettersi lì porterebbe le scansioni a
/// un altro apparecchio. `None` se nessuno scanner è della stampante (e si
/// prova la porta standard).
pub(crate) fn scanner_endpoint(
    scanners: &[FoundScanner],
    printer: &Endpoint,
) -> Option<Result<Endpoint, InvalidEndpoint>> {
    match_scanner(scanners, printer).map(|s| Endpoint::new(printer.host.clone(), Some(s.port), Some(s.path.clone())))
}

/// Sceglie lo scanner che appartiene alla stampante: quello che annuncia
/// l'indirizzo IP della stampante, fra tutti i suoi. Non l'UUID: lo può
/// annunciare chiunque in rete, e uno scanner finto riceverebbe le
/// scansioni al posto di quello vero. Se la stampante è indicata con il nome
/// (".local", per esempio quando ha solo un link-local), lo scanner con lo
/// stesso nome host. In tutti e due i casi dello scanner si prendono solo
/// porta e percorso ([`scanner_endpoint`]): le richieste vanno dove va già
/// la stampa, quindi non si dà fiducia a nessuno in più.
fn match_scanner<'a>(scanners: &'a [FoundScanner], printer: &Endpoint) -> Option<&'a FoundScanner> {
    match printer.ip() {
        Some(ip) => scanners.iter().find(|s| s.announced.addresses.contains(&ip)),
        None => {
            let name = printer.host.trim_end_matches('.');
            scanners
                .iter()
                .find(|s| s.announced.hostname.eq_ignore_ascii_case(name))
        }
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
            instance_name("HP OfficeJet 3830 series [000001]._ipp._tcp.local.", IPP_SERVICE),
            "HP OfficeJet 3830 series [000001]"
        );
        assert_eq!(
            instance_name(r"Casa\.Ufficio._ipp._tcp.local.", IPP_SERVICE),
            "Casa.Ufficio"
        );
        assert_eq!(
            instance_name("HP OfficeJet 3830 series [000001]._uscan._tcp.local.", USCAN_SERVICE),
            "HP OfficeJet 3830 series [000001]"
        );
    }

    fn scanner(hostname: &str, addresses: &[&str]) -> FoundScanner {
        FoundScanner {
            announced: Announced {
                addresses: addresses.iter().map(|a| a.parse().unwrap()).collect(),
                hostname: hostname.into(),
            },
            port: 8080,
            path: "eSCL".into(),
        }
    }

    fn printer(host: &str) -> Endpoint {
        Endpoint::new(host.into(), None, None).unwrap()
    }

    #[test]
    fn the_printers_scanner_has_its_ip() {
        let list = vec![
            scanner("altro.local", &["192.168.1.40"]),
            scanner("hp.local", &["192.168.1.20", "fd00::20"]),
        ];
        let found = |host: &str| match_scanner(&list, &printer(host)).map(|s| s.announced.hostname.as_str());
        assert_eq!(found("192.168.1.20"), Some("hp.local"));
        assert_eq!(found("fd00::20"), Some("hp.local"), "uno qualsiasi dei suoi indirizzi");
        assert_eq!(found("192.168.1.40"), Some("altro.local"));
        // Un altro apparecchio della stessa sottorete non basta, qualunque
        // UUID annunci: si prova la porta standard della stampante
        assert_eq!(found("192.168.1.34"), None);
        // Con il nome: lo stesso nome host, maiuscole o no
        assert_eq!(found("HP.local"), Some("hp.local"));
        assert_eq!(found("hp.local."), Some("hp.local"));
        assert_eq!(found("nessuno.local"), None);
    }

    /// Lo scanner dà porta e percorso, l'host resta quello della stampante:
    /// anche quando annuncia prima un altro indirizzo, o lo stesso nome con un
    /// IPv4 diverso.
    #[test]
    fn the_scanner_is_reached_where_the_printer_is() {
        let at = |list: &[FoundScanner], host: &str| {
            scanner_endpoint(list, &printer(host)).map(|t| t.unwrap().base_url("http", &crate::escl::ESCL))
        };
        let mut other = scanner("hp.local", &["192.168.1.5", "192.168.1.20"]);
        other.port = 9090;
        other.path = "scan".into();
        let list = [other];
        assert_eq!(
            at(&list, "192.168.1.20").as_deref(),
            Some("http://192.168.1.20:9090/scan")
        );
        let list = [scanner("hp.local", &["192.168.1.30"])];
        assert_eq!(at(&list, "hp.local").as_deref(), Some("http://hp.local:8080/eSCL"));
        assert_eq!(at(&list, "192.168.1.20"), None);
    }

    #[test]
    fn scanner_endpoints() {
        let t = scanner("hp.local", &["192.168.1.20"]).endpoint().unwrap();
        assert_eq!(t.base_url("http", &crate::escl::ESCL), "http://192.168.1.20:8080/eSCL");
        let t = scanner("hp.local", &["fd00::10"]).endpoint().unwrap();
        assert_eq!(t.base_url("http", &crate::escl::ESCL), "http://[fd00::10]:8080/eSCL");
        // Solo un link-local: il nome, che si risolve con l'interfaccia giusta
        let t = scanner("hp.local", &["fe80::10"]).endpoint().unwrap();
        assert_eq!(t.base_url("http", &crate::escl::ESCL), "http://hp.local:8080/eSCL");
        // Le stesse regole delle destinazioni che arrivano dall'interfaccia
        assert!(scanner("hp.local", &["8.8.8.8"]).endpoint().is_err());
    }

    /// Dall'annuncio: IPv4, poi ULA, poi link-local, in ordine numerico, mai
    /// Internet né questo Mac; con solo un link-local, il nome.
    #[test]
    fn announced_addresses() {
        let ip = |s: &str| ScopedIp::from(s.parse::<IpAddr>().unwrap());
        let own = [OwnAddr {
            ip: "192.168.1.5".parse().unwrap(),
            index: Some(4),
        }];
        let pick = |list: &[ScopedIp]| announced(list.iter(), "hp.local".into(), &own);
        let order =
            |list: &[ScopedIp]| pick(list).map(|a| a.addresses.iter().map(IpAddr::to_string).collect::<Vec<_>>());
        let host = |list: &[ScopedIp]| pick(list).map(|a| a.host());

        let mixed = [
            ip("fe80::10"),
            ip("8.8.8.8"),
            ip("fd00::3"),
            ip("192.168.1.34"),
            ip("fd00::2"),
            ip("192.168.1.20"),
        ];
        let expected = ["192.168.1.20", "192.168.1.34", "fd00::2", "fd00::3", "fe80::10"];
        assert_eq!(order(&mixed).unwrap(), expected);
        let mut reversed = mixed.clone();
        reversed.reverse();
        assert_eq!(order(&reversed).unwrap(), expected, "l'ordine d'arrivo non conta");
        assert_eq!(host(&mixed).as_deref(), Some("192.168.1.20"));

        assert_eq!(host(&[ip("fe80::10"), ip("fd00::2")]).as_deref(), Some("fd00::2"));
        assert_eq!(host(&[ip("fe80::10")]).as_deref(), Some("hp.local"));
        assert_eq!(
            pick(&[ip("192.168.1.5")]),
            None,
            "la condivisione stampanti di questo Mac"
        );
        assert_eq!(pick(&[ip("8.8.8.8"), ip("127.0.0.1")]), None);

        let id = |name: &str, index| InterfaceId {
            name: name.into(),
            index,
        };
        assert_eq!(scope_of_interface(&id("en0", 4)), Some(4));
        assert_eq!(scope_of_interface(&id("", 0)), None);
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
