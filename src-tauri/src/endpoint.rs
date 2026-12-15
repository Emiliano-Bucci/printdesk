//! Dove si trova un servizio della stampante (IPP o eSCL): host, porta e
//! percorso, con le porte e i percorsi predefiniti del protocollo.
//!
//! Qui stanno anche tutte le regole sugli indirizzi, per ogni strada da cui
//! arrivano: l'interfaccia (deserializzazione di [`Endpoint`]), un indirizzo
//! scritto a mano ([`parse_address`]) e gli annunci mDNS (`discovery`). Le
//! richieste vanno solo verso la rete di casa, mai su Internet né verso i
//! servizi di questo Mac.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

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
        if !valid_host(&raw.host) || !is_lan_host(&raw.host) || !path_ok {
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

    /// "host:porta", con le parentesi quadre per gli indirizzi IPv6.
    pub(crate) fn authority(&self, defaults: &Defaults) -> String {
        let port = self.port.unwrap_or(defaults.port);
        if self.host.contains(':') && !self.host.starts_with('[') {
            format!("[{}]:{port}", self.host)
        } else {
            format!("{}:{port}", self.host)
        }
    }

    /// "http://192.168.1.33:8080/eSCL"; senza percorso, "http://host:porta".
    pub(crate) fn base_url(&self, scheme: &str, defaults: &Defaults) -> String {
        let path = self.path.as_deref().unwrap_or(defaults.path).trim_matches('/');
        let authority = self.authority(defaults);
        if path.is_empty() {
            format!("{scheme}://{authority}")
        } else {
            format!("{scheme}://{authority}/{path}")
        }
    }
}

/// Interpreta un indirizzo scritto a mano: "192.168.1.20",
/// "stampante.local", "192.168.1.20:631" oppure "ipp://host/ipp/print".
pub(crate) fn parse_address(input: &str) -> Option<Endpoint> {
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
        let end = stripped.find(']')?;
        let port = stripped[end + 1..].strip_prefix(':').and_then(|p| p.parse().ok());
        (&stripped[..end], port)
    } else if authority.matches(':').count() == 1 {
        let (h, p) = authority.split_once(':')?;
        (h, Some(p.parse().ok()?))
    } else {
        (authority, None)
    };
    Endpoint::try_from(RawEndpoint {
        host: host.trim().to_string(),
        port,
        path: path.filter(|p| !p.is_empty()).map(String::from),
    })
    .ok()
}

/// Nome, IPv4 o IPv6 (anche con la zona, "fe80::1%en0")
fn valid_host(host: &str) -> bool {
    !host.is_empty() && host.len() <= 253 && host.bytes().all(|b| b.is_ascii_alphanumeric() || b".-:%".contains(&b))
}

/// Un indirizzo IP della rete di casa: IPv4 privati (10/8, 172.16/12,
/// 192.168/16) e link-local (169.254/16), IPv6 link-local (fe80::/10) e ULA
/// (fc00::/7). Fuori restano Internet, 127.0.0.1 e ::1 (i servizi di questo
/// Mac), gli indirizzi non specificati e multicast.
pub(crate) fn is_lan_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            let first = v6.segments()[0];
            let link_local = first & 0xffc0 == 0xfe80;
            let unique_local = first & 0xfe00 == 0xfc00;
            link_local || unique_local
        }
    }
}

/// Un host della rete di casa: un indirizzo per [`is_lan_ip`] (IPv6 anche
/// con la zona) oppure un nome mDNS che finisce in ".local".
fn is_lan_host(host: &str) -> bool {
    if let Ok(v4) = host.parse::<Ipv4Addr>() {
        return is_lan_ip(IpAddr::V4(v4));
    }
    let (addr, zone) = match host.split_once('%') {
        Some((a, z)) => (a, Some(z)),
        None => (host, None),
    };
    if let Ok(v6) = addr.parse::<Ipv6Addr>() {
        let zone_ok = zone.is_none_or(|z| !z.is_empty() && z.bytes().all(|b| b.is_ascii_alphanumeric()));
        return is_lan_ip(IpAddr::V6(v6)) && zone_ok;
    }
    let name = host.strip_suffix('.').unwrap_or(host);
    let suffix = ".local";
    name.len() > suffix.len()
        && name[name.len() - suffix.len()..].eq_ignore_ascii_case(suffix)
        && !name.contains([':', '%'])
        && !name.starts_with('.')
        && !name.contains("..")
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
            endpoint("192.168.1.33", None, None).base_url("http", &D),
            "http://192.168.1.33:8080/eSCL"
        );
        assert_eq!(
            endpoint("h.local", Some(80), Some("/x/y/")).base_url("ipp", &D),
            "ipp://h.local:80/x/y"
        );
        assert_eq!(
            endpoint("fe80::1", Some(80), Some("/")).base_url("http", &D),
            "http://[fe80::1]:80"
        );
        assert_eq!(endpoint("[fe80::1]", None, None).authority(&D), "[fe80::1]:8080");
    }

    #[test]
    fn serde_shape() {
        let e: Endpoint = serde_json::from_str(r#"{"host":"192.168.1.33"}"#).unwrap();
        assert_eq!(e, endpoint("192.168.1.33", None, None));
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

        let t = parse_address("ipp://HPC8D9D2670E03.local:631/ipp/print").unwrap();
        assert_eq!(t.host, "HPC8D9D2670E03.local");
        assert_eq!(t.port, Some(631));
        assert_eq!(t.path.as_deref(), Some("ipp/print"));

        let t = parse_address("[fe80::1]:631").unwrap();
        assert_eq!(t.base_url("ipp", &IPP), "ipp://[fe80::1]:631/ipp/print");

        assert!(parse_address("").is_none());
        assert!(parse_address("192.168.1.20:abc").is_none());
        assert!(parse_address("evil.host/ipp/print?x=1").is_none());
        assert!(parse_address("a b").is_none());
        // Lettere non ASCII al posto dello schema: niente panic (in release
        // l'app si chiuderebbe), solo un indirizzo non valido
        for weird in ["abcdeè", "ippè//x", "èèèèèèèè", "ipps:/è", "httpsè://x"] {
            assert!(parse_address(weird).is_none(), "{weird}");
        }
    }

    #[test]
    fn only_home_network_addresses() {
        for ok in [
            "10.0.0.5",
            "172.16.0.1",
            "172.31.255.254",
            "192.168.1.33",
            "169.254.10.20",
            "fe80::1",
            "fe80::1%en0",
            "fd12:3456::1",
            "fc00::1",
            "HPC8D9D2670E03.local",
            "stampante.LOCAL",
            "stampante.local.",
        ] {
            assert!(is_lan_host(ok), "{ok}");
            assert!(parse_address(ok).is_some(), "{ok}");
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
            "fe80::1%",
            "example.com",
            "localhost",
            "local",
            ".local",
            "a..local",
            "printer.local.evil.com",
        ] {
            assert!(!is_lan_host(bad), "{bad}");
            assert!(parse_address(bad).is_none(), "{bad}");
        }
        let public: Result<Endpoint, _> = serde_json::from_str(r#"{"host":"1.1.1.1"}"#);
        assert!(public.is_err(), "anche dall'interfaccia, non solo a mano");
    }

    /// Gli indirizzi degli annunci mDNS: solo apparecchi della rete di casa.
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
        for good in ["192.168.1.33", "10.0.0.2", "169.254.1.1", "fe80::1", "fd00::2"] {
            assert!(is_lan_ip(good.parse().unwrap()), "{good}");
        }
    }

    #[test]
    fn targets_from_the_interface_are_checked() {
        let ok: Endpoint = serde_json::from_str(r#"{"host":"fe80::1%en0","port":631,"path":"ipp/print"}"#).unwrap();
        assert_eq!(ok.base_url("ipp", &IPP), "ipp://[fe80::1%en0]:631/ipp/print");
        let scanner: Endpoint = serde_json::from_str(r#"{"host":"192.168.1.33","port":8080,"path":"eSCL"}"#).unwrap();
        assert_eq!(scanner.base_url("http", &D), "http://192.168.1.33:8080/eSCL");
        for bad in [
            r#"{"host":""}"#,
            r#"{"host":"printer@evil.com"}"#,
            r#"{"host":"192.168.1.33/../x"}"#,
            r#"{"host":"192.168.1.33","path":"ipp/print#x"}"#,
            r#"{"host":"192.168.1.33","path":"ipp print"}"#,
            r#"{"host":"192.168.1.33","path":"eSCL/../admin"}"#,
        ] {
            assert!(serde_json::from_str::<Endpoint>(bad).is_err(), "{bad}");
        }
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
