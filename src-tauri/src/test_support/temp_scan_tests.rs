//! Scansione temporanea (lotto 4, T1): `start_scan` con `keep: "temp"`.
//!
//! - Con `keep: "temp"` le pagine restano JPEG in `.temp/<id>/` dentro la
//!   cartella dell'archivio, fuori dall'indice, e il risultato ha una voce
//!   con id `temp-<id>`. Senza `keep`, o con `keep: "archive"`, la
//!   scansione va nell'archivio come sempre.
//! - `read_document("temp-<id>")` restituisce la busta di oggi (nome
//!   "Scansione", un JPEG per pagina) e toglie la cartella: una scansione
//!   temporanea si legge una volta sola.
//! - Le cartelle di `.temp/` ferme da più di un'ora si tolgono all'apertura
//!   dell'archivio e a ogni scansione temporanea.
//!
//! Le richieste si costruiscono dal JSON che manda l'interfaccia: così si
//! prova anche il nome del campo e dei suoi valori.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::{Value, json};

use crate::activity::Conflict;
use crate::archive::Archive;
use crate::archive::testing::temp_dir;
use crate::commands::CommandError;
use crate::commands::scan::{ScanRequest, ScanResult};
use crate::endpoint::Endpoint;
use crate::escl::ScanEvent;
use crate::escl::testing::{CAPS, PAGE};
use crate::{AppState, JobError};

use super::fake_http::{FakeServer, Reply, Request};
use super::printer_tests::{jpeg, officejet_with_scanner, options};

const TEMP: &str = ".temp";
const SPOOL: &str = ".spool";
const NOW: u64 = 1_800_000_000_000;
const HOUR: Duration = Duration::from_secs(3600);

// ---------------------------------------------------------------------------
// Aiuti

/// Un JPEG vero a tinta unita: colori diversi, pagine diverse.
fn page(rgb: [u8; 3]) -> Vec<u8> {
    let image = image::RgbImage::from_pixel(64, 48, image::Rgb(rgb));
    let mut out = Vec::new();
    image::DynamicImage::ImageRgb8(image)
        .write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80))
        .unwrap();
    out
}

/// Un finto scanner eSCL: il lavoro n-esimo dà le pagine di `jobs[n]`
/// (oltre la fine vale l'ultimo), poi il 404 che chiude il lavoro.
async fn scanner(jobs: Vec<Vec<Vec<u8>>>) -> (FakeServer, Endpoint) {
    // Lavoro in corso e prossima pagina
    let progress = Mutex::new((None::<usize>, 0usize));
    let handler = move |r: &Request| match r.line().as_str() {
        "GET /eSCL/ScannerCapabilities" => Reply::raw_http("200 OK", "Content-Type: text/xml\r\n", CAPS.as_bytes()),
        "POST /eSCL/ScanJobs" => {
            let mut p = progress.lock().unwrap();
            p.0 = Some(p.0.map_or(0, |job| job + 1));
            p.1 = 0;
            Reply::raw_http("201 Created", "Location: /eSCL/ScanJobs/job\r\n", b"")
        }
        "GET /eSCL/ScanJobs/job/NextDocument" => {
            let mut p = progress.lock().unwrap();
            let job = &jobs[p.0.unwrap_or(0).min(jobs.len() - 1)];
            match job.get(p.1) {
                Some(data) => {
                    p.1 += 1;
                    Reply::raw_http("200 OK", "Content-Type: image/jpeg\r\n", data)
                }
                None => Reply::status(404),
            }
        }
        _ => Reply::status(404),
    };
    let server = FakeServer::start(handler).await;
    let target = server.scanner_target();
    (server, target)
}

fn state() -> AppState {
    AppState::new(crate::http::client().unwrap(), None)
}

/// La richiesta di `start_scan` come la manda l'interfaccia; `keep` solo
/// se c'è.
fn request(source: &str, format: &str, keep: Option<&str>) -> ScanRequest {
    let mut body = json!({
        "settings": { "source": source, "resolution": 75, "color": "color" },
        "format": format,
        "name": "Ricevuta",
    });
    if let Some(keep) = keep {
        body["keep"] = json!(keep);
    }
    serde_json::from_value(body).expect("la richiesta dell'interfaccia")
}

fn wire<T: Serialize>(value: &T) -> Value {
    serde_json::to_value(value).unwrap()
}

/// L'id della voce restituita da una scansione temporanea, che deve
/// cominciare con `temp-`, e la sua parte dopo `temp-`.
fn temp_id(result: &ScanResult) -> (String, String) {
    let entry = wire(&result.entry);
    let id = entry["id"].as_str().expect("id è un testo").to_owned();
    let Some(rest) = id.strip_prefix("temp-") else {
        panic!("una scansione temporanea ha un id che comincia con temp-: {entry}");
    };
    let rest = rest.to_owned();
    (id, rest)
}

/// I nomi dentro la cartella, in ordine; nessuno se la cartella non c'è.
fn names_in(dir: &Path) -> Vec<String> {
    let Ok(list) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = list
        .flatten()
        .map(|i| i.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// Il contenuto di ogni file della cartella, in ordine di contenuto.
fn contents_in(dir: &Path) -> Vec<Vec<u8>> {
    let mut all: Vec<Vec<u8>> = fs::read_dir(dir)
        .unwrap()
        .flatten()
        .map(|i| fs::read(i.path()).unwrap())
        .collect();
    all.sort();
    all
}

/// Una cartella vera, non un collegamento.
fn is_real_dir(path: &Path) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_dir())
}

/// Apre la busta di `read_document`: intestazione e, per ogni file
/// dell'intestazione, i suoi byte. La busta finisce con l'ultimo file.
fn unframe(body: &[u8]) -> (Value, Vec<Vec<u8>>) {
    let (len, rest) = body.split_first_chunk::<4>().expect("busta troppo corta");
    let len = u32::from_le_bytes(*len) as usize;
    assert!(len <= rest.len(), "intestazione più lunga della busta");
    let (header, mut data) = rest.split_at(len);
    let header: Value = serde_json::from_slice(header).expect("intestazione JSON");
    let files = header["files"].as_array().expect("files è un elenco").clone();
    let mut out = Vec::new();
    for file in &files {
        let bytes = file["bytes"].as_u64().expect("bytes è un numero") as usize;
        assert!(bytes <= data.len(), "{file}: oltre la fine della busta");
        let (part, rest) = data.split_at(bytes);
        out.push(part.to_vec());
        data = rest;
    }
    assert!(data.is_empty(), "{} byte in più in coda alla busta", data.len());
    (header, out)
}

/// Il corpo di `save_pages`: lunghezza dell'intestazione, intestazione
/// `{ name, dpi, pages }`, poi le pagine.
fn pages_body(name: &str, dpi: u32, pages: &[&[u8]]) -> Vec<u8> {
    let lengths: Vec<usize> = pages.iter().map(|p| p.len()).collect();
    let header = json!({ "name": name, "dpi": dpi, "pages": lengths }).to_string();
    let mut body = u32::try_from(header.len()).unwrap().to_le_bytes().to_vec();
    body.extend_from_slice(header.as_bytes());
    for page in pages {
        body.extend_from_slice(page);
    }
    body
}

/// Una cartella di `.temp/` lasciata da una scansione mai letta, ferma da
/// `age`: il nome come quello dei depositi (`<pid>-<ns>-<n>`), del momento
/// in cui è nata, e la data di modifica di allora, sulla cartella e sulla
/// sua pagina.
fn leftover(temp: &Path, age: Duration, n: u32) -> PathBuf {
    let born = SystemTime::now() - age;
    let nanos = born.duration_since(UNIX_EPOCH).unwrap().as_nanos();
    let dir = temp.join(format!("{}-{nanos}-{n}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join("1.jpg");
    fs::write(&file, PAGE).unwrap();
    fs::File::open(&file).unwrap().set_modified(born).unwrap();
    fs::File::open(&dir).unwrap().set_modified(born).unwrap();
    dir
}

// ---------------------------------------------------------------------------
// AC1

/// Con `keep: "temp"` le pagine vanno come JPEG in `.temp/<id>/`, anche se
/// la richiesta chiede un PDF; la voce ha id `temp-<id>`, formato `jpeg` e
/// le pagine arrivate, e gli elenchi restano com'erano.
#[tokio::test]
async fn scansione_temp_fuori_dall_elenco() {
    let (first, second) = (page([200, 30, 30]), page([30, 200, 30]));
    let (_server, scanner) = scanner(vec![vec![PAGE.to_vec()], vec![first.clone(), second.clone()]]).await;
    let state = state();
    let dir = temp_dir("temp-fuori-elenco");
    let archive = Arc::new(Archive::open(dir.clone()));
    // Una scansione nell'archivio, perché gli elenchi non siano vuoti
    state
        .scan(&archive, &scanner, request("platen", "jpeg", None), |_| {})
        .await
        .unwrap();
    let scans = wire(&archive.list().unwrap());
    let documents = wire(&archive.list_documents().unwrap());
    assert_eq!(scans.as_array().unwrap().len(), 1);

    let result = state
        .scan(&archive, &scanner, request("feeder", "pdf", Some("temp")), |_| {})
        .await
        .unwrap();
    let (_, folder) = temp_id(&result);
    let entry = wire(&result.entry);
    assert_eq!(entry["format"], "jpeg", "{entry}");
    assert_eq!(entry["pages"], 2, "{entry}");
    assert!(result.incomplete.is_none());

    let folder = dir.join(TEMP).join(&folder);
    assert!(is_real_dir(&folder), "le pagine stanno in {}", folder.display());
    let mut expected = vec![first, second];
    expected.sort();
    assert_eq!(contents_in(&folder), expected, "le due pagine arrivate, in JPEG");
    assert!(names_in(&dir.join(SPOOL)).is_empty(), "il deposito è passato a .temp");

    assert_eq!(wire(&archive.list().unwrap()), scans, "list_scans come prima");
    assert_eq!(
        wire(&archive.list_documents().unwrap()),
        documents,
        "list_documents come prima"
    );
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// AC2

/// `read_document` sull'id di una scansione temporanea di 3 pagine: la
/// busta di oggi con nome "Scansione" e i 3 JPEG nell'ordine di arrivo,
/// poi la cartella sparisce e una seconda lettura dà `not-found`.
#[tokio::test]
async fn read_document_scansione_temp() {
    let pages = vec![page([200, 30, 30]), page([30, 200, 30]), page([30, 30, 200])];
    let (_server, scanner) = scanner(vec![pages.clone()]).await;
    let state = state();
    let dir = temp_dir("temp-read");
    let archive = Arc::new(Archive::open(dir.clone()));
    let result = state
        .scan(&archive, &scanner, request("feeder", "jpeg", Some("temp")), |_| {})
        .await
        .unwrap();
    let (id, folder) = temp_id(&result);
    let folder = dir.join(TEMP).join(folder);
    assert!(is_real_dir(&folder));

    let (header, files) = unframe(&archive.read_document(&id).unwrap());
    assert_eq!(header["name"], "Scansione", "{header}");
    let listed = header["files"].as_array().unwrap();
    assert_eq!(listed.len(), 3, "{header}");
    for file in listed {
        assert_eq!(file["mime"], "image/jpeg", "{file}");
        assert!(file["fileName"].as_str().is_some_and(|n| !n.is_empty()), "{file}");
    }
    assert_eq!(files, pages, "le pagine nell'ordine di arrivo");

    assert!(folder.symlink_metadata().is_err(), "letta, la cartella sparisce");
    let err = archive.read_document(&id).unwrap_err();
    assert_eq!(err.kind(), "not-found", "{err:?}");
    assert!(archive.list_documents().unwrap().is_empty());
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// AC3

/// Due scansioni temporanee di una pagina, lette e mandate a `save_pages`:
/// in archivio un PDF di 2 pagine, l'unico documento, elencato come
/// scansione.
#[tokio::test]
async fn due_pagine_temp_e_save_pages_danno_un_pdf() {
    let (first, second) = (page([200, 30, 30]), page([30, 30, 200]));
    let (_server, scanner) = scanner(vec![vec![first.clone()], vec![second.clone()]]).await;
    let state = state();
    let dir = temp_dir("temp-save-pages");
    let archive = Arc::new(Archive::open(dir.clone()));

    let mut read = Vec::new();
    for _ in 0..2 {
        let result = state
            .scan(&archive, &scanner, request("platen", "jpeg", Some("temp")), |_| {})
            .await
            .unwrap();
        let (id, _) = temp_id(&result);
        let (_, files) = unframe(&archive.read_document(&id).unwrap());
        assert_eq!(files.len(), 1);
        read.extend(files);
    }
    assert_eq!(read, vec![first, second]);
    assert!(
        archive.list_documents().unwrap().is_empty(),
        "le temporanee non sono documenti"
    );

    let body = pages_body("Due pagine", 75, &[&read[0], &read[1]]);
    let saved = archive.save_pages(&body, NOW).unwrap();
    let listed = archive.list().unwrap();
    assert_eq!(listed.len(), 1, "solo il PDF");
    assert_eq!(wire(&listed[0]), wire(&saved));
    let entry = wire(&saved);
    assert_eq!(entry["format"], "pdf", "{entry}");
    assert_eq!(entry["pages"], 2, "{entry}");
    assert_eq!(entry["kind"], "scan", "{entry}");
    let id = entry["id"].as_str().unwrap();
    let paths = archive.paths(id).unwrap();
    assert_eq!(paths.len(), 1);
    let pdf = lopdf::Document::load(&paths[0]).expect("un PDF leggibile");
    assert_eq!(pdf.get_pages().len(), 2);
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// AC4

/// All'apertura dell'archivio e a ogni scansione temporanea si tolgono le
/// cartelle di `.temp/` ferme da più di un'ora; quelle più recenti restano.
#[tokio::test]
async fn scansione_temp_sparisce_alla_pulizia() {
    let dir = temp_dir("temp-pulizia");
    let temp = dir.join(TEMP);
    let old = leftover(&temp, 2 * HOUR, 1);
    let recent = leftover(&temp, HOUR / 2, 2);

    let archive = Arc::new(Archive::open(dir.clone()));
    assert!(!old.exists(), "ferma da due ore: tolta all'apertura");
    assert!(is_real_dir(&recent), "ferma da mezz'ora: resta");

    let old = leftover(&temp, 2 * HOUR, 3);
    let (_server, scanner) = scanner(vec![vec![PAGE.to_vec()]]).await;
    let result = state()
        .scan(&archive, &scanner, request("platen", "jpeg", Some("temp")), |_| {})
        .await
        .unwrap();
    let (_, folder) = temp_id(&result);
    assert!(!old.exists(), "ferma da due ore: tolta dalla scansione temporanea");
    assert!(is_real_dir(&recent), "ferma da mezz'ora: resta");
    assert!(is_real_dir(&temp.join(folder)), "la scansione appena fatta resta");
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// AC5

/// Id non validi, cartelle che non ci sono, `.temp` o la cartella che sono
/// collegamenti: `not-found`, e niente di toccato fuori da `.temp/`.
#[cfg(unix)]
#[tokio::test]
async fn read_document_temp_id_non_valido() {
    use std::os::unix::fs::symlink;

    let (_server, scanner) = scanner(vec![vec![PAGE.to_vec()]]).await;
    let dir = temp_dir("temp-id-non-valido");
    let archive = Arc::new(Archive::open(dir.clone()));
    let result = state()
        .scan(&archive, &scanner, request("platen", "jpeg", Some("temp")), |_| {})
        .await
        .unwrap();
    let (id, x) = temp_id(&result);
    let temp = dir.join(TEMP);
    let valid = temp.join(&x);
    assert!(is_real_dir(&valid));
    let not_found = |archive: &Archive, id: &str| {
        let err = archive.read_document(id).unwrap_err();
        assert_eq!(err.kind(), "not-found", "{id}: {err:?}");
        assert!(is_real_dir(&valid), "{id}: la scansione valida resta");
    };

    // Caratteri diversi da cifre e `-`, anche con una cartella che c'è
    let letters = temp.join("abc");
    fs::create_dir_all(&letters).unwrap();
    fs::write(letters.join("1.jpg"), PAGE).unwrap();
    for bad in [
        "temp-".to_owned(),
        "temp-abc".to_owned(),
        "temp-..".to_owned(),
        format!("temp-{x}/"),
        format!("temp-{x} "),
        format!("temp-{x}x"),
        format!("temp-{x}/../{x}"),
        format!("temp-../{TEMP}/{x}"),
        format!("temp-./{x}"),
        format!("temp-{}", valid.display()),
    ] {
        not_found(&archive, &bad);
    }
    assert_eq!(
        names_in(&letters),
        ["1.jpg"],
        "una cartella con un nome non valido non si tocca"
    );

    // Solo cifre e `-`, ma la cartella non c'è
    not_found(&archive, "temp-1-2-3");

    // La cartella è un collegamento che porta fuori da `.temp/`
    let outside = temp_dir("temp-id-fuori");
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("1.jpg"), PAGE).unwrap();
    symlink(&outside, temp.join("7-7-7")).unwrap();
    not_found(&archive, "temp-7-7-7");
    assert_eq!(names_in(&outside), ["1.jpg"], "fuori da .temp non si tocca niente");

    // `.temp` è un collegamento: porta alla scansione valida di un altro archivio
    let other_dir = temp_dir("temp-id-link");
    fs::create_dir_all(&other_dir).unwrap();
    symlink(&temp, other_dir.join(TEMP)).unwrap();
    let other = Archive::open(other_dir.clone());
    not_found(&other, &id);
    assert_eq!(
        contents_in(&valid),
        [PAGE.to_vec()],
        "le pagine della scansione valida restano"
    );

    // E la scansione valida si legge
    let (header, files) = unframe(&archive.read_document(&id).unwrap());
    assert_eq!(header["name"], "Scansione");
    assert_eq!(files, vec![PAGE.to_vec()]);
    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&outside);
    let _ = fs::remove_dir_all(&other_dir);
}

// ---------------------------------------------------------------------------
// AC6

/// Durante la scansione temporanea la stampa è rifiutata con `scanning`,
/// senza chiedere niente alla stampante; appena `start_scan` ha restituito
/// la stampa parte.
#[tokio::test]
async fn scansione_temp_poi_stampa() {
    let (printer, server) = officejet_with_scanner(Duration::from_millis(300)).await;
    let (target, scanner) = (server.target(), server.scanner_target());
    let state = state();
    let dir = temp_dir("temp-poi-stampa");
    let archive = Arc::new(Archive::open(dir.clone()));

    let scanning = state.scan(&archive, &scanner, request("platen", "jpeg", Some("temp")), |_| {});
    let during = async {
        while !server.stats.log().iter().any(|l| l == "POST /eSCL/ScanJobs") {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        let before = printer.operations().len();
        let err = state
            .print(&target, &options("durante la copia"), &jpeg(1))
            .await
            .unwrap_err();
        assert!(matches!(err, JobError::Conflict(Conflict::Scanning)), "{err:?}");
        assert_eq!(CommandError::from(err).kind, "scanning");
        assert_eq!(
            printer.operations().len(),
            before,
            "rifiutata senza chiedere alla stampante"
        );
    };
    let (scanned, ()) = tokio::join!(scanning, during);
    let result = scanned.unwrap();
    temp_id(&result);
    assert!(archive.list_documents().unwrap().is_empty());

    state
        .print(&target, &options("la copia"), &jpeg(2))
        .await
        .expect("finita la scansione temporanea, la stampa parte subito");
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// AC7

/// Una scansione temporanea annullata dopo la prima pagina, o fallita alla
/// seconda, non lascia niente né in `.spool/` né in `.temp/`. Una riuscita,
/// dopo, lascia in `.temp/` solo la sua cartella.
#[tokio::test]
async fn scansione_temp_annullata_non_lascia_niente() {
    let (first, second) = (page([200, 30, 30]), page([30, 200, 30]));
    let (_server, scanner) = scanner(vec![
        vec![first.clone(), second],
        vec![first.clone(), b"<html>errore</html>".to_vec()],
        vec![first],
    ])
    .await;
    let state = state();
    let dir = temp_dir("temp-annullata");
    let archive = Arc::new(Archive::open(dir.clone()));
    let empty = |when: &str| {
        assert!(names_in(&dir.join(SPOOL)).is_empty(), "{when}: niente in .spool");
        assert!(names_in(&dir.join(TEMP)).is_empty(), "{when}: niente in .temp");
        assert!(
            archive.list_documents().unwrap().is_empty(),
            "{when}: niente in archivio"
        );
    };

    let err = state
        .scan(&archive, &scanner, request("feeder", "jpeg", Some("temp")), |e| {
            if matches!(e, ScanEvent::PageReceived { page: 1, .. }) {
                state.activity.cancel_scan();
            }
        })
        .await
        .expect_err("annullata");
    assert_eq!(err.kind, "cancelled", "{err:?}");
    empty("annullata");

    let err = state
        .scan(&archive, &scanner, request("feeder", "jpeg", Some("temp")), |_| {})
        .await
        .expect_err("una pagina rotta la fa fallire");
    assert_ne!(err.kind, "cancelled", "{err:?}");
    empty("fallita");

    // È proprio `.temp` il posto dove resterebbero le pagine
    let result = state
        .scan(&archive, &scanner, request("platen", "jpeg", Some("temp")), |_| {})
        .await
        .unwrap();
    let (_, folder) = temp_id(&result);
    assert_eq!(names_in(&dir.join(TEMP)), [folder]);
    assert!(names_in(&dir.join(SPOOL)).is_empty());
    let _ = fs::remove_dir_all(&dir);
}

// ---------------------------------------------------------------------------
// INV1

/// Senza `keep`, o con `keep: "archive"`, la scansione va nell'archivio e
/// la voce è quella di oggi.
#[tokio::test]
async fn scansione_senza_keep_va_in_archivio() {
    let (_server, scanner) = scanner(vec![vec![PAGE.to_vec()]]).await;
    let state = state();
    let dir = temp_dir("temp-senza-keep");
    let archive = Arc::new(Archive::open(dir.clone()));

    for keep in [None, Some("archive")] {
        let result = state
            .scan(&archive, &scanner, request("platen", "jpeg", keep), |_| {})
            .await
            .unwrap();
        assert!(result.incomplete.is_none());
        let entry = wire(&result.entry);
        let id = entry["id"].as_str().unwrap().to_owned();
        assert!(!id.starts_with("temp-"), "{keep:?}: {entry}");
        assert_eq!(entry["name"], "Ricevuta", "{keep:?}: {entry}");
        assert_eq!(entry["format"], "jpeg", "{keep:?}: {entry}");
        assert_eq!(entry["pages"], 1, "{keep:?}: {entry}");
        assert_eq!(entry["kind"], "scan", "{keep:?}: {entry}");
        let listed = archive.list().unwrap();
        assert!(listed.iter().any(|e| wire(e) == entry), "{keep:?}: elencata");
        let (header, files) = unframe(&archive.read_document(&id).unwrap());
        assert_eq!(header["name"], "Ricevuta");
        assert_eq!(files, vec![PAGE.to_vec()]);
        // Letta, resta in archivio
        assert!(archive.list().unwrap().iter().any(|e| wire(e) == entry));
    }
    assert_eq!(archive.list().unwrap().len(), 2);
    assert!(names_in(&dir.join(TEMP)).is_empty(), "niente in .temp");
    assert!(names_in(&dir.join(SPOOL)).is_empty(), "niente in .spool");
    let _ = fs::remove_dir_all(&dir);
}
