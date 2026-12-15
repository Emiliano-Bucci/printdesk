//! Dove si trova un servizio della stampante (IPP o eSCL): host, porta e
//! percorso, con le porte e i percorsi predefiniti del protocollo.

use serde::{Deserialize, Serialize};

/// Porta e percorso da usare quando l'indirizzo non li dice.
pub(crate) struct Defaults {
    pub(crate) port: u16,
    pub(crate) path: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Endpoint {
    pub(crate) host: String,
    #[serde(default)]
    pub(crate) port: Option<u16>,
    #[serde(default)]
    pub(crate) path: Option<String>,
}

impl Endpoint {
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

#[cfg(test)]
mod tests {
    use super::*;

    const D: Defaults = Defaults {
        port: 8080,
        path: "eSCL",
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
        let e: Endpoint = serde_json::from_str(r#"{"host":"h"}"#).unwrap();
        assert_eq!(e, endpoint("h", None, None));
        let json = serde_json::to_string(&endpoint("h", Some(1), Some("p"))).unwrap();
        assert_eq!(json, r#"{"host":"h","port":1,"path":"p"}"#);
    }
}
