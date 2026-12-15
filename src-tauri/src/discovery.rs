//! Ricerca delle stampanti in rete con mDNS (Bonjour), servizio `_ipp._tcp`.

use std::collections::BTreeMap;
use std::net::IpAddr;
use std::time::{Duration, Instant};

use mdns_sd::{ServiceDaemon, ServiceEvent};
use serde::Serialize;

const IPP_SERVICE: &str = "_ipp._tcp.local.";

/// Una stampante trovata in rete, pronta per essere interrogata via IPP.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundPrinter {
    /// Nome del servizio, per esempio "HP OfficeJet 3830 series [670E03]"
    pub name: String,
    /// Modello dichiarato nel TXT (`ty`)
    pub model: Option<String>,
    /// Nome host mDNS, per esempio "HPC8D9D2670E03.local"
    pub hostname: String,
    /// Indirizzo da usare per la connessione (IPv4 se c'è)
    pub address: String,
    pub port: u16,
    /// Percorso IPP (`rp` nel TXT), di solito "ipp/print"
    pub path: String,
    pub uuid: Option<String>,
    /// Pannello web della stampante (`adminurl`)
    pub admin_url: Option<String>,
    /// La stampante dichiara anche lo scanner (`Scan=T`)
    pub can_scan: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum DiscoveryError {
    #[error("impossibile avviare la ricerca in rete: {0}")]
    Mdns(#[from] mdns_sd::Error),
}

/// Cerca le stampanti IPP per `timeout` e restituisce quelle trovate.
/// È bloccante: va chiamata fuori dal thread dell'interfaccia.
pub fn discover(timeout: Duration) -> Result<Vec<FoundPrinter>, DiscoveryError> {
    let daemon = ServiceDaemon::new()?;
    let receiver = daemon.browse(IPP_SERVICE)?;
    let deadline = Instant::now() + timeout;
    let mut found: BTreeMap<String, FoundPrinter> = BTreeMap::new();

    while let Some(left) = deadline.checked_duration_since(Instant::now()) {
        let Ok(event) = receiver.recv_timeout(left) else { break };
        if let ServiceEvent::ServiceResolved(info) = event {
            let addresses: Vec<IpAddr> = info.get_addresses().iter().map(|a| a.to_ip_addr()).collect();
            // IPv4 prima: più semplice da mostrare e da usare negli URL
            let Some(ip) = addresses
                .iter()
                .find(|a| a.is_ipv4())
                .or_else(|| addresses.first())
                .copied()
            else {
                continue;
            };
            let txt = |key: &str| {
                info.get_property_val_str(key)
                    .map(str::trim)
                    .filter(|v| !v.is_empty())
                    .map(String::from)
            };
            let printer = FoundPrinter {
                name: instance_name(&info.fullname),
                model: txt("ty"),
                hostname: info.host.trim_end_matches('.').to_string(),
                address: ip.to_string(),
                port: info.port,
                path: txt("rp").unwrap_or_else(|| "ipp/print".into()),
                uuid: txt("UUID"),
                admin_url: txt("adminurl"),
                can_scan: txt("Scan").is_some_and(|v| v.eq_ignore_ascii_case("T")),
            };
            found.insert(info.fullname.clone(), printer);
        }
    }

    let _ = daemon.stop_browse(IPP_SERVICE);
    let _ = daemon.shutdown();
    Ok(found.into_values().collect())
}

/// "HP\ OfficeJet\ 3830._ipp._tcp.local." → "HP OfficeJet 3830"
fn instance_name(fullname: &str) -> String {
    let instance = fullname.strip_suffix(IPP_SERVICE).unwrap_or(fullname);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instance_name_is_unescaped() {
        assert_eq!(
            instance_name("HP OfficeJet 3830 series [670E03]._ipp._tcp.local."),
            "HP OfficeJet 3830 series [670E03]"
        );
        assert_eq!(instance_name(r"Casa\.Ufficio._ipp._tcp.local."), "Casa.Ufficio");
    }
}
