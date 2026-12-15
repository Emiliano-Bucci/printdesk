//! La configurazione del pacchetto macOS.

/// La release va firmata ad-hoc come pacchetto intero, non solo dal linker.
/// Con la sola firma del linker (il default senza `signingIdentity`) la firma
/// non lega l'Info.plist: macOS vede un'app "printdesk" senza identità, non
/// chiede il permesso Rete locale e la ricerca delle stampanti non trova
/// niente. Il controllo sul pacchetto costruito è `scripts/check-macos-bundle.sh`.
#[test]
fn the_config_asks_for_an_ad_hoc_signature_of_the_whole_bundle() {
    let conf: tauri::Config = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let macos = &conf.bundle.macos;
    assert_eq!(macos.signing_identity.as_deref(), Some("-"));
    // Vale già true di default: l'assert blocca solo un `false` esplicito
    assert!(macos.hardened_runtime);
}

/// La CSP di sviluppo è quella vera più il solo websocket del ricaricamento
/// di Vite, sulla porta di `devUrl`: nessuna eccezione in più passa
/// inosservata solo perché in sviluppo non si nota.
#[test]
fn the_dev_csp_only_adds_the_vite_websocket() {
    use std::collections::HashMap;
    use tauri::utils::config::{Csp, CspDirectiveSources};

    let conf: tauri::Config = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let security = &conf.app.security;
    let directives = |csp: &Option<Csp>| -> HashMap<String, CspDirectiveSources> { csp.clone().unwrap().into() };
    let csp = directives(&security.csp);
    let mut dev = directives(&security.dev_csp);

    let port = conf.build.dev_url.as_ref().and_then(|u| u.port()).unwrap();
    let websocket = format!("ws://localhost:{port}");
    let Some(CspDirectiveSources::List(connect)) = dev.get_mut("connect-src") else {
        panic!("devCsp senza connect-src")
    };
    assert!(connect.contains(&websocket), "devCsp: manca {websocket} in connect-src");
    connect.retain(|source| *source != websocket);
    assert_eq!(dev, csp);
}
