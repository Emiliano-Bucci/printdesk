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
