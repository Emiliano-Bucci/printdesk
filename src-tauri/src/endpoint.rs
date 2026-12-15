//! Dove si trova un servizio della stampante (IPP o eSCL): host, porta e
//! percorso, con le porte e i percorsi predefiniti del protocollo.
//!
//! Qui stanno anche tutte le regole sugli indirizzi, per ogni strada da cui
//! arrivano: l'interfaccia (deserializzazione di [`Endpoint`]), un indirizzo
//! scritto a mano ([`parse_address`]) e gli annunci mDNS (`discovery`). Le
//! richieste vanno solo verso la rete di casa, mai su Internet né verso i
//! servizi di questo Mac.

use std::net::{IpAddr, Ipv6Addr};
use std::sync::Once;

use serde::{Deserialize, Serialize};

/// Porta e percorso da usare quando l'indirizzo non li dice.
pub(crate) struct Defaults {
    pub(crate) port: u16,
    pub(crate) path: &'static str,
}

/// Un servizio della stampante. Arriva dall'interfaccia: la
/// deserializzazione passa da `TryFrom<RawEndpoint>`, così un host o un
/// percorso strano non finisce mai in un URL.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", try_from = "RawEndpoint")]
pub(crate) struct Endpoint {
    pub(crate) host: String,
    pub(crate) port: Option<u16>,
    pub(crate) path: Option<String>,
}

#[derive(Deserialize)]
struct RawEndpoint {
    host: String,
    #[serde(default)]
    port: Option<u16>,
    #[serde(default)]
    path: Option<String>,
}

#[derive(Debug, thiserror::Error)]
#[error("indirizzo della stampante non valido")]
pub(crate) struct InvalidEndpoint;

impl TryFrom<RawEndpoint> for Endpoint {
    type Error = InvalidEndpoint;

    fn try_from(raw: RawEndpoint) -> Result<Self, Self::Error> {
        let path_ok = raw.path.as_deref().is_none_or(valid_path);
        if !valid_host(&raw.host) || !is_lan_host(&raw.host) || is_own_host(&raw.host) || !path_ok {
            return Err(InvalidEndpoint);
        }
        Ok(Endpoint {
            host: raw.host,
            port: raw.port,
            path: raw.path,
        })
    }
}

impl Endpoint {
    /// Una destinazione costruita nell'app (mDNS, porta e percorso
    /// predefiniti): passa dagli stessi controlli di quelle dell'interfaccia.
    pub(crate) fn new(host: String, port: Option<u16>, path: Option<String>) -> Result<Self, InvalidEndpoint> {
        Endpoint::try_from(RawEndpoint { host, port, path })
    }

    /// L'apparecchio, comunque sia scritto: "HP.local." e "hp.local" sono
    /// lo stesso, e così "fd00:0:0::20" e "fd00::20". Porta e percorso non
    /// contano.
    pub(crate) fn host_key(&self) -> String {
        match self.ip() {
            Some(ip) => ip.to_string(),
            None => self.host.trim_end_matches('.').to_ascii_lowercase(),
        }
    }

    /// "host:porta" per connettersi, con le parentesi quadre per gli IPv6.
    pub(crate) fn authority(&self, defaults: &Defaults) -> String {
        let port = self.port.unwrap_or(defaults.port);
        if self.host.contains(':') {
            format!("[{}]:{port}", self.host)
        } else {
            format!("{}:{port}", self.host)
        }
    }

    /// Dove connettersi: "http://192.168.1.20:8080/eSCL"; senza percorso,
    /// "http://host:porta".
    pub(crate) fn base_url(&self, scheme: &str, defaults: &Defaults) -> String {
        let authority = self.authority(defaults);
        let path = self.path.as_deref().unwrap_or(defaults.path).trim_matches('/');
        if path.is_empty() {
            format!("{scheme}://{authority}")
        } else {
            format!("{scheme}://{authority}/{path}")
        }
    }

    /// L'indirizzo IP, se l'host è scritto così e non come nome.
    pub(crate) fn ip(&self) -> Option<IpAddr> {
        self.host.parse().ok()
    }
}

/// Perché un indirizzo scritto a mano non va.
#[derive(Debug, PartialEq)]
pub(crate) enum BadAddress {
    /// Non è un indirizzo della rete di casa, o non è scritto bene
    Invalid,
    /// Un IPv6 link-local (fe80::…): senza l'interfaccia non si raggiunge, e
    /// l'interfaccia è un dettaglio di questo Mac. Il nome ".local" della
    /// stampante porta allo stesso indirizzo, con l'interfaccia giusta.
    LinkLocal,
    /// Un indirizzo di questo Mac: la stampante è un altro apparecchio
    ThisMac,
}

/// Interpreta un indirizzo scritto a mano: "192.168.1.20",
/// "stampante.local", "192.168.1.20:631" oppure "ipp://host/ipp/print".
pub(crate) fn parse_address(input: &str) -> Result<Endpoint, BadAddress> {
    let mut rest = input.trim();
    for scheme in ["ipp://", "ipps://", "http://", "https://"] {
        // get(): con lettere non ASCII il taglio a metà carattere non esiste
        if rest.get(..scheme.len()).is_some_and(|p| p.eq_ignore_ascii_case(scheme)) {
            rest = &rest[scheme.len()..];
            break;
        }
    }
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], Some(rest[i + 1..].trim_end_matches('/'))),
        None => (rest, None),
    };
    let (host, port) = if let Some(stripped) = authority.strip_prefix('[') {
        // [IPv6]:porta
        let end = stripped.find(']').ok_or(BadAddress::Invalid)?;
        let port = stripped[end + 1..].strip_prefix(':').and_then(|p| p.parse().ok());
        (&stripped[..end], port)
    } else if authority.matches(':').count() == 1 {
        let (h, p) = authority.split_once(':').ok_or(BadAddress::Invalid)?;
        (h, Some(p.parse().map_err(|_| BadAddress::Invalid)?))
    } else {
        (authority, None)
    };
    let host = host.trim();
    if is_link_local_literal(host) {
        return Err(BadAddress::LinkLocal);
    }
    if is_own_host(host) {
        return Err(BadAddress::ThisMac);
    }
    Endpoint::try_from(RawEndpoint {
        host: host.to_string(),
        port,
        path: path.filter(|p| !p.is_empty()).map(String::from),
    })
    .map_err(|_| BadAddress::Invalid)
}

/// "fe80::1" o "fe80::1%en0".
fn is_link_local_literal(host: &str) -> bool {
    let addr = host.split_once('%').map_or(host, |(addr, _)| addr);
    addr.parse::<Ipv6Addr>().is_ok_and(|v6| v6.is_unicast_link_local())
}

/// Nome, IPv4 o IPv6. Niente zona ("fe80::1%en0"): vedi [`BadAddress::LinkLocal`].
fn valid_host(host: &str) -> bool {
    !host.is_empty() && host.len() <= 253 && host.bytes().all(|b| b.is_ascii_alphanumeric() || b".-:".contains(&b))
}

/// Un indirizzo IP della rete di casa: IPv4 privati (10/8, 172.16/12,
/// 192.168/16) e link-local (169.254/16), IPv6 link-local (fe80::/10) e ULA
/// (fc00::/7). Fuori restano Internet, 127.0.0.1 e ::1 (i servizi di questo
/// Mac), gli indirizzi non specificati e multicast. L'indirizzo di rete di
/// questo Mac invece passa: non si distingue da quello di una stampante.
pub(crate) fn is_lan_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => v6.is_unicast_link_local() || v6.is_unique_local(),
    }
}

/// Un host della rete di casa: un indirizzo per [`is_lan_ip`] oppure un nome
/// mDNS che finisce in ".local". Un IPv6 link-local scritto come indirizzo
/// no: senza la zona non si raggiunge (vedi [`BadAddress::LinkLocal`]); ci
/// si arriva con il nome ".local", che si risolve con la zona giusta.
fn is_lan_host(host: &str) -> bool {
    if let Ok(ip) = host.parse::<IpAddr>() {
        return is_lan_ip(ip) && !matches!(ip, IpAddr::V6(v6) if v6.is_unicast_link_local());
    }
    let name = host.strip_suffix('.').unwrap_or(host);
    let suffix = ".local";
    name.len() > suffix.len()
        && name[name.len() - suffix.len()..].eq_ignore_ascii_case(suffix)
        && !name.contains(':')
        && !name.starts_with('.')
        && !name.contains("..")
}

/// Un indirizzo di questo Mac, con il numero della sua interfaccia: per un
/// IPv6 link-local conta anche quella (fe80::1 su lo0 è il Mac, su en0 può
/// essere un altro apparecchio).
#[derive(Debug, Clone)]
pub(crate) struct OwnAddr {
    pub(crate) ip: IpAddr,
    pub(crate) index: Option<u32>,
}

/// Gli indirizzi di questo Mac, letti ogni volta: cambiano con la rete. Se
/// il sistema non li dà, nessuno (127.0.0.1 e ::1 restano fuori comunque).
#[cfg(not(test))]
pub(crate) fn own_addrs() -> Vec<OwnAddr> {
    system_addrs()
}

/// Nei test nessuno, salvo quelli che il test mette in [`testing::with_own`]:
/// i risultati non devono dipendere dall'indirizzo che il DHCP dà al Mac.
#[cfg(test)]
pub(crate) fn own_addrs() -> Vec<OwnAddr> {
    testing::OWN.with(|own| own.borrow().clone())
}

fn system_addrs() -> Vec<OwnAddr> {
    let interfaces = if_addrs::get_if_addrs().unwrap_or_else(|e| {
        static WARNED: Once = Once::new();
        WARNED.call_once(|| eprintln!("PrintDesk: non leggo gli indirizzi di questo Mac ({e})"));
        Vec::new()
    });
    interfaces
        .into_iter()
        .map(|i| OwnAddr {
            ip: i.ip(),
            index: i.index,
        })
        .collect()
}

/// L'indirizzo è di questo Mac: le richieste arriverebbero ai suoi servizi
/// (la condivisione stampanti, un server di sviluppo), non a una stampante.
/// `scope` è l'interfaccia di un IPv6 link-local, per numero (lo `scope_id`
/// del sistema); senza, basta lo stesso indirizzo su un'interfaccia qualsiasi.
pub(crate) fn is_own(ip: IpAddr, scope: Option<u32>, own: &[OwnAddr]) -> bool {
    let link_local = matches!(ip, IpAddr::V6(v6) if v6.is_unicast_link_local());
    own.iter().filter(|o| o.ip == ip).any(|o| match scope {
        Some(n) if link_local => o.index == Some(n),
        _ => true,
    })
}

/// Un host scritto come indirizzo IP che è di questo Mac. I nomi si
/// controllano quando si risolvono (`http::LanResolver`), e per loro gli
/// indirizzi del Mac non si leggono nemmeno.
fn is_own_host(host: &str) -> bool {
    host.parse().is_ok_and(|ip| is_own(ip, None, &own_addrs()))
}

#[cfg(test)]
pub(crate) mod testing {
    use std::cell::RefCell;

    use super::OwnAddr;

    thread_local! {
        pub(super) static OWN: RefCell<Vec<OwnAddr>> = const { RefCell::new(Vec::new()) };
    }

    /// `work` con questi indirizzi come se fossero del Mac (su questo thread).
    pub(crate) fn with_own<T>(own: Vec<OwnAddr>, work: impl FnOnce() -> T) -> T {
        let before = OWN.replace(own);
        let result = work();
        OWN.set(before);
        result
    }

    /// Gli indirizzi veri di questo computer.
    pub(crate) fn system() -> Vec<OwnAddr> {
        super::system_addrs()
    }
}

/// Il percorso più lungo accettato.
pub(crate) const MAX_PATH_BYTES: usize = 128;

/// "ipp/print", "eSCL" e simili: niente spazi, query, frammenti, caratteri
/// da URL (`%`, `@`…) né segmenti `..`.
pub(crate) fn valid_path(path: &str) -> bool {
    path.len() <= MAX_PATH_BYTES
        && path.bytes().all(|b| b.is_ascii_alphanumeric() || b"/-_.~".contains(&b))
        && !path.split('/').any(|segment| segment == "..")
}

#[cfg(test)]
mod tests {
    use super::*;

    const D: Defaults = Defaults {
        port: 8080,
        path: "eSCL",
    };

    const IPP: Defaults = Defaults {
        port: 631,
        path: "ipp/print",
    };

    fn endpoint(host: &str, port: Option<u16>, path: Option<&str>) -> Endpoint {
        Endpoint {
            host: host.into(),
            port,
            path: path.map(String::from),
        }
    }

    #[test]
    fn urls_with_defaults() {
        assert_eq!(
            endpoint("192.168.1.20", None, None).base_url("http", &D),
            "http://192.168.1.20:8080/eSCL"
        );
        assert_eq!(
            endpoint("h.local", Some(80), Some("/x/y/")).base_url("ipp", &D),
            "ipp://h.local:80/x/y"
        );
        assert_eq!(
            endpoint("fd00::1", Some(80), Some("/")).base_url("http", &D),
            "http://[fd00::1]:80"
        );
        assert_eq!(endpoint("fd00::1", None, None).authority(&D), "[fd00::1]:8080");
        assert_eq!(endpoint("fd00::1", None, None).ip(), Some("fd00::1".parse().unwrap()));
        assert_eq!(endpoint("h.local", None, None).ip(), None);
    }

    #[test]
    fn serde_shape() {
        let e: Endpoint = serde_json::from_str(r#"{"host":"192.168.1.20"}"#).unwrap();
        assert_eq!(e, endpoint("192.168.1.20", None, None));
        let json = serde_json::to_string(&endpoint("h.local", Some(1), Some("p"))).unwrap();
        assert_eq!(json, r#"{"host":"h.local","port":1,"path":"p"}"#);
        let json = serde_json::to_string(&endpoint("h.local", None, None)).unwrap();
        assert_eq!(json, r#"{"host":"h.local","port":null,"path":null}"#);
    }

    #[test]
    fn manual_addresses() {
        let t = parse_address(" 192.168.1.20 ").unwrap();
        assert_eq!(
            (t.host.as_str(), t.port, t.path.as_deref()),
            ("192.168.1.20", None, None)
        );
        assert_eq!(t.base_url("http", &IPP), "http://192.168.1.20:631/ipp/print");

        let t = parse_address("ipp://HP000000000001.local:631/ipp/print").unwrap();
        assert_eq!(t.host, "HP000000000001.local");
        assert_eq!(t.port, Some(631));
        assert_eq!(t.path.as_deref(), Some("ipp/print"));

        let t = parse_address("[fd00::10]:631").unwrap();
        assert_eq!(t.base_url("ipp", &IPP), "ipp://[fd00::10]:631/ipp/print");

        // Un link-local si raggiunge solo con l'interfaccia: lo dice il messaggio
        for link_local in [
            "fe80::10",
            "fe80::10%en0",
            "[fe80::10%25en0]:631",
            "ipp://[FE80::10]/ipp/print",
        ] {
            assert_eq!(
                parse_address(link_local).err(),
                Some(BadAddress::LinkLocal),
                "{link_local}"
            );
        }

        for bad in ["", "192.168.1.20:abc", "evil.host/ipp/print?x=1", "a b", "[fd00::1"] {
            assert_eq!(parse_address(bad).err(), Some(BadAddress::Invalid), "{bad}");
        }
        // Lettere non ASCII al posto dello schema: niente panic (in release
        // l'app si chiuderebbe), solo un indirizzo non valido
        for weird in ["abcdeè", "ippè//x", "èèèèèèèè", "ipps:/è", "httpsè://x"] {
            assert!(parse_address(weird).is_err(), "{weird}");
        }
    }

    #[test]
    fn only_home_network_addresses() {
        for ok in [
            "10.0.0.5",
            "172.16.0.1",
            "172.31.255.254",
            "192.168.1.20",
            "169.254.10.20",
            "fd12:3456::1",
            "fc00::1",
            "HP000000000001.local",
            "stampante.LOCAL",
            "stampante.local.",
        ] {
            assert!(is_lan_host(ok), "{ok}");
            assert!(parse_address(ok).is_ok(), "{ok}");
        }
        for bad in [
            "8.8.8.8",
            "172.32.0.1",
            "127.0.0.1",
            "0.0.0.0",
            "255.255.255.255",
            "::1",
            "::",
            "2001:db8::1",
            "::ffff:192.168.1.1",
            "fe80::10",
            "fe80::10%en0",
            "fe80::1%",
            "example.com",
            "localhost",
            "local",
            ".local",
            "a..local",
            "printer.local.evil.com",
        ] {
            assert!(!is_lan_host(bad) || !valid_host(bad), "{bad}");
            assert!(parse_address(bad).is_err(), "{bad}");
        }
        let public: Result<Endpoint, _> = serde_json::from_str(r#"{"host":"1.1.1.1"}"#);
        assert!(public.is_err(), "anche dall'interfaccia, non solo a mano");
    }

    /// Gli indirizzi degli annunci mDNS e del resolver: solo apparecchi della
    /// rete di casa. Qui il link-local va bene: arriva con la sua interfaccia.
    #[test]
    fn lan_ips_only() {
        for bad in [
            "127.0.0.1",
            "::1",
            "0.0.0.0",
            "::",
            "224.0.0.251",
            "ff02::fb",
            "8.8.8.8",
            "2001:db8::1",
        ] {
            assert!(!is_lan_ip(bad.parse().unwrap()), "{bad}");
        }
        for good in ["192.168.1.20", "10.0.0.2", "169.254.1.1", "fe80::1", "fd00::2"] {
            assert!(is_lan_ip(good.parse().unwrap()), "{good}");
        }
    }

    #[test]
    fn targets_from_the_interface_are_checked() {
        let ok: Endpoint = serde_json::from_str(r#"{"host":"fd00::10","port":631,"path":"ipp/print"}"#).unwrap();
        assert_eq!(ok.base_url("ipp", &IPP), "ipp://[fd00::10]:631/ipp/print");
        let scanner: Endpoint = serde_json::from_str(r#"{"host":"192.168.1.20","port":8080,"path":"eSCL"}"#).unwrap();
        assert_eq!(scanner.base_url("http", &D), "http://192.168.1.20:8080/eSCL");
        for bad in [
            r#"{"host":""}"#,
            r#"{"host":"printer@evil.com"}"#,
            r#"{"host":"192.168.1.20/../x"}"#,
            r#"{"host":"fe80::10"}"#,
            r#"{"host":"fe80::10%en0"}"#,
            r#"{"host":"192.168.1.20","path":"ipp/print#x"}"#,
            r#"{"host":"192.168.1.20","path":"ipp print"}"#,
            r#"{"host":"192.168.1.20","path":"eSCL/../admin"}"#,
        ] {
            assert!(serde_json::from_str::<Endpoint>(bad).is_err(), "{bad}");
        }
    }

    /// I servizi di questo Mac restano fuori anche con un indirizzo della
    /// rete di casa: il suo IP sul Wi‑Fi, il suo fe80:: su lo0.
    #[test]
    fn this_mac_is_never_a_target() {
        let own = vec![
            OwnAddr {
                ip: "192.168.1.5".parse().unwrap(),
                index: Some(4),
            },
            OwnAddr {
                ip: "fe80::1".parse().unwrap(),
                index: Some(1),
            },
        ];
        let ip = |s: &str| s.parse::<IpAddr>().unwrap();
        assert!(is_own(ip("192.168.1.5"), None, &own));
        assert!(is_own(ip("fe80::1"), None, &own), "senza interfaccia: qualsiasi");
        assert!(is_own(ip("fe80::1"), Some(1), &own));
        assert!(
            !is_own(ip("fe80::1"), Some(4), &own),
            "lo stesso fe80:: su un'altra interfaccia"
        );
        assert!(!is_own(ip("192.168.1.6"), None, &own));
        assert!(!is_own(ip("fe80::2"), Some(1), &own));
        testing::with_own(own.clone(), || {
            assert!(Endpoint::new("192.168.1.5".into(), None, None).is_err());
            assert_eq!(parse_address("192.168.1.5").err(), Some(BadAddress::ThisMac));
            assert_eq!(
                parse_address("ipp://192.168.1.5:631/ipp/print").err(),
                Some(BadAddress::ThisMac)
            );
            assert!(parse_address("192.168.1.6").is_ok());
        });

        // Gli indirizzi veri di questo computer, da ogni strada
        testing::with_own(testing::system(), || {
            for mine in own_addrs().into_iter().filter(|o| is_lan_ip(o.ip)) {
                let host = mine.ip.to_string();
                assert!(Endpoint::new(host.clone(), None, None).is_err(), "{host}");
                // Un fe80:: del Mac è rifiutato prima, come ogni link-local
                let link_local = matches!(mine.ip, IpAddr::V6(v6) if v6.is_unicast_link_local());
                let why = if link_local {
                    BadAddress::LinkLocal
                } else {
                    BadAddress::ThisMac
                };
                assert_eq!(parse_address(&host).err(), Some(why), "{host}");
            }
        });
    }

    #[test]
    fn paths() {
        for ok in [
            "eSCL",
            "/eSCL/",
            "ipp/print",
            "scan/v1.0_x~y-z",
            &"a".repeat(MAX_PATH_BYTES),
        ] {
            assert!(valid_path(ok), "{ok}");
        }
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
            &"a".repeat(MAX_PATH_BYTES + 1),
        ] {
            assert!(!valid_path(bad), "{bad}");
        }
    }
}
