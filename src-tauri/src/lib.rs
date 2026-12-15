mod discovery;
mod ipp;
mod printer;

use std::time::Duration;

use serde::Serialize;
use tauri::State;

use discovery::FoundPrinter;
use printer::{PrinterStatus, PrinterTarget};

struct AppState {
    http: reqwest::Client,
}

/// Errore mandato all'interfaccia: una categoria e un messaggio leggibile.
#[derive(Debug, Serialize)]
struct CommandError {
    kind: &'static str,
    message: String,
}

/// Cerca le stampanti in rete per qualche secondo.
#[tauri::command]
async fn discover_printers(timeout_ms: Option<u64>) -> Result<Vec<FoundPrinter>, CommandError> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(4000).clamp(500, 15000));
    tauri::async_runtime::spawn_blocking(move || discovery::discover(timeout))
        .await
        .map_err(|e| CommandError { kind: "internal", message: e.to_string() })?
        .map_err(|e| CommandError { kind: "discovery", message: e.to_string() })
}

/// Trasforma un indirizzo scritto a mano in una destinazione.
#[tauri::command]
fn parse_printer_address(input: String) -> Result<PrinterTarget, CommandError> {
    printer::parse_address(&input).ok_or_else(|| CommandError {
        kind: "invalid-address",
        message: "Indirizzo non valido. Scrivi per esempio 192.168.1.20".into(),
    })
}

/// Legge stato, avvisi e inchiostro via IPP.
#[tauri::command]
async fn printer_status(
    state: State<'_, AppState>,
    target: PrinterTarget,
) -> Result<PrinterStatus, CommandError> {
    printer::fetch_status(&state.http, &target)
        .await
        .map_err(|e| CommandError { kind: e.kind(), message: e.to_string() })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState { http: printer::http_client() })
        .invoke_handler(tauri::generate_handler![
            discover_printers,
            parse_printer_address,
            printer_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// Prove contro la stampante vera: `cargo test -- --ignored --nocapture`
#[cfg(test)]
mod live_tests {
    use super::*;

    #[tokio::test]
    #[ignore = "serve la stampante in rete"]
    async fn discover_and_read_status() {
        let found = tokio::task::spawn_blocking(|| discovery::discover(Duration::from_secs(4)))
            .await
            .unwrap()
            .unwrap();
        println!("trovate: {found:#?}");
        let first = found.first().expect("nessuna stampante trovata");
        let target = PrinterTarget {
            host: first.address.clone(),
            port: Some(first.port),
            path: Some(first.path.clone()),
        };
        let status = printer::fetch_status(&printer::http_client(), &target).await.unwrap();
        println!("stato: {status:#?}");
        assert!(!status.markers.is_empty());
    }
}

