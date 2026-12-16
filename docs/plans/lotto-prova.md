# Lotto di prova · Documenti (prima parte del lotto 5)

Run pilota del plugin `flow` (`/flow:run`) su due task del lotto 5 di `design/proposte-ux/PIANO-LOTTI.md`. Il resto del lotto 5 (stampe archiviate, Ristampa, selezione multipla, Unisci, spazio occupato) resta fuori: dipende dall'aggancio a fine stampa del lotto 2, ancora in corso.

Riferimento grafico: `design/proposte-ux/b6-documenti.html`, finestra `.win` a 1120×720 (`screenshot/finale/08-documenti.png`), esportato con `design.export` di `.claude/flow.json`.

## Task
- [x] T1 — Pagina Documenti: miniature, ricerca, filtri e gruppi per giorno | tipo: ui | file: src/screens/DocumentsScreen.tsx, src/lib/documents.ts, src/lib/documents.test.ts, src/lib/useArchive.ts, src/ui.tsx, src/e2e/scenarios/archive.ts, src/e2e/mockBackend.ts, e2e/documents.spec.ts, e2e/design/T1.spec.ts, e2e/archive.spec.ts, e2e/screens.spec.ts, e2e/scan.spec.ts | design: design/proposte-ux/b6-documenti.html / 08-documenti / .win 1120×720 | dipende da: -
  - AC1: QUANDO l'archivio è vuoto IL SISTEMA DEVE mostrare lo stato vuoto nello stile del design, con Vai a Scansione che porta alla scansione → verifica: e2e `documenti-vuoti`
  - AC2: QUANDO l'archivio ha 24 scansioni in giorni diversi IL SISTEMA DEVE mostrarle con la miniatura di `scan_preview`, nei gruppi Oggi, Ieri, Questa settimana (da 2 a 6 giorni prima di oggi) e Prima (7 giorni o più), dalla più recente, e chiedere a `scan_preview` l'id di ogni scheda → verifica: e2e `documenti-molti`
  - AC3: QUANDO l'utente scrive nel campo Cerca per nome IL SISTEMA DEVE mostrare solo i documenti il cui nome contiene il testo, senza distinguere maiuscole e minuscole → verifica: e2e `documenti-ricerca`
  - AC4: QUANDO l'utente sceglie il filtro Tutti, Scansioni, Stampe o Questa settimana IL SISTEMA DEVE mostrare solo i documenti di quel filtro, con il conteggio di ogni filtro nel suo chip; il chip Questa settimana comprende gli ultimi 7 giorni, oggi e ieri inclusi → verifica: e2e `documenti-filtri`
  - AC5: QUANDO l'utente sceglie il filtro Stampe IL SISTEMA DEVE mostrare il conteggio 0 e uno stato vuoto che dice che le stampe arrivano qui da quando si archiviano → verifica: e2e `documenti-stampe-vuote`
  - AC6: QUANDO l'utente sceglie una scansione IL SISTEMA DEVE mostrare nel pannello a destra miniatura, nome, dettagli e i comandi Apri, Mostra nel Finder ed Elimina (con la conferma del secondo clic di oggi), senza Ristampa e senza Cambia e stampa → verifica: e2e `documenti-selezione`
  - AC7: QUANDO la pagina Documenti è aperta con l'archivio di prova e una scansione scelta IL SISTEMA DEVE corrispondere all'artboard 08-documenti nella barra della lista (titolo e campo di ricerca) → verifica: design `08-documenti` tolleranza 0,5%
  - Dati: le scansioni di `list_scans`, con le miniature di `scan_preview` (in errore: il segnaposto `PageGlyph`). Niente comandi Rust nuovi.
  - Gruppi, filtri e ricerca in funzioni pure di `src/lib/documents.ts`, con test unit in `src/lib/documents.test.ts`; orologio fisso `SCAN_NOW` (martedì 15 dic 2026, 10.12) e lo scenario da 24 scansioni con date esplicite in `src/e2e/scenarios/archive.ts`.
  - Senza una scansione scelta il pannello a destra mostra un invito a sceglierne una, alla stessa larghezza: la lista non cambia larghezza.
  - Confronto di design ritagliato: lo spec `e2e/design/T1.spec.ts` confronta la stessa area nei due PNG, cioè la barra della lista (titolo e campo di ricerca) dal bordo sinistro al bordo destro della lista. Barra laterale e semafori `.lights` restano fuori dal ritaglio: nel browser e2e i semafori non ci sono e il conteggio della barra laterale comprende le stampe. Il resto dell'artboard (stampe, Ristampa, spazio occupato) appartiene alla parte del lotto 5 che resta fuori.
  - Screenshot e2e `documenti`, `documenti-selezione` e `documenti-vuoti` in `e2e/screens.spec.ts`, aggiornati alla pagina nuova.
  - test modificabili: e2e/archive.spec.ts, e2e/screens.spec.ts, e2e/scan.spec.ts, e2e/printer.spec.ts, e2e/status.spec.ts, e2e/fixtures.ts, e2e/__screenshots__/*/screens.spec.ts/documenti*, src/e2e/*
- [!] T2 — Rinomina di un documento | tipo: form | file: src-tauri/src/commands/archive.rs, src-tauri/src/archive.rs, src-tauri/src/archive/names.rs, src-tauri/src/archive/index.rs, src-tauri/src/archive/rename_tests.rs, src-tauri/src/lib.rs, src/api/archive.ts, src/lib/useArchive.ts, src/lib/documents.ts, src/lib/documents.test.ts, src/screens/DocumentsScreen.tsx, src/e2e/mockBackend.ts, e2e/documents-rename.spec.ts | dipende da: T1
  - fallito: test non congelati: il contabile ha rifiutato il commit dei test citando la regola globale sul sì dell'utente; poi metti-da-parte bloccato dall'hook perché il motivo citava l'opzione vietata (branch flow/20261216-1447/T2-failed)
  - AC1: QUANDO `Archive::rename(&self, id, name) -> Result<ArchiveEntry, ArchiveError>` (comando `rename_document(id, name)`) riceve un nome valido IL SISTEMA DEVE rinominare tutti i file del documento (anche i JPEG multipagina `Nome – 1.jpg`, `Nome – 2.jpg`) e la voce dell'indice, e restituire la `ArchiveEntry` aggiornata → verifica: test `rename_document_ok`
  - AC2: SE il nome è già usato da un altro documento o da un file della cartella non in indice, anche solo con maiuscole diverse, IL SISTEMA DEVE restituire un errore con il messaggio "Esiste già un documento con questo nome" e lasciare file e indice come prima → verifica: test `rename_document_nome_usato`
  - AC3: SE il nome non passa `is_plain_name` di `archive/names.rs` (vuoto dopo il trim, separatori, caratteri di controllo, inizio con `.`, fine con `.` o spazio, nomi riservati), contiene `:` o supera `MAX_NAME_BYTES` (150 byte) IL SISTEMA DEVE rifiutarlo con un errore → verifica: test `rename_document_nome_non_valido`
  - AC4: SE l'id è sconosciuto o il nome porta fuori dalla cartella dell'archivio IL SISTEMA DEVE restituire un errore e lasciare file e indice come prima → verifica: test `rename_document_fuori_archivio`
  - AC5: SE la rinomina del secondo file di un documento multipagina fallisce IL SISTEMA DEVE restituire un errore e rimettere il nome originale ai file già rinominati, con l'indice invariato → verifica: test `rename_document_ripristino_file`
  - AC6: SE la scrittura dell'indice fallisce dopo la rinomina dei file IL SISTEMA DEVE restituire un errore e rimettere il nome originale a tutti i file → verifica: test `rename_document_ripristino_indice`
  - AC7: QUANDO l'utente sceglie Rinomina, scrive un nome valido e preme Salva o Invio IL SISTEMA DEVE aggiornare la lista e lasciare scelta la scansione con il nome nuovo → verifica: e2e `documenti-rinomina`
  - AC8: SE il salvataggio fallisce perché il nome è già usato IL SISTEMA DEVE lasciare il campo aperto con il messaggio dell'errore sotto il campo → verifica: e2e `documenti-rinomina-errore`
  - AC9: QUANDO l'utente scrive un nome vuoto, con `/` o `:`, o più lungo di 150 byte IL SISTEMA DEVE mostrare sotto il campo il messaggio "Nome non valido" (ruolo `alert`) e non chiamare `rename_document` → verifica: e2e `documenti-rinomina-validazione`
  - AC10: QUANDO l'utente preme Esc o Annulla nel campo IL SISTEMA DEVE chiuderlo senza chiamare `rename_document` → verifica: e2e `documenti-rinomina-annulla`
  - Campo: il nome senza estensione, nel pannello a destra. Nomi accessibili fissi per i test: bottone "Rinomina", campo con etichetta "Nome", bottoni "Salva" e "Annulla", errori con ruolo `alert`.
  - Il finto `rename_document` di `src/e2e/mockBackend.ts` segue le stesse regole di Rust: stesso messaggio per il nome già usato, nome e `files` aggiornati.
  - Punto di iniezione per AC5 e AC6: `Archive::rename` delega a `rename_with(dir, entry, name, ops)`, dove `ops` implementa il trait `RenameOps { fn rename(&mut self, from: &Path, to: &Path) -> io::Result<()>; fn write_index(&mut self, dir: &Path, entries: &[ArchiveEntry]) -> io::Result<()>; }`. In produzione usa `fs::rename` e `index::write`; i test passano un `ops` che fallisce alla chiamata scelta.
  - Nessuna sovrascrittura: prima di ogni `fs::rename` si controlla che la destinazione non esista (`symlink_metadata`, confronto senza maiuscole).
  - Un nome già usato è un errore, non un suffisso automatico.
  - Test Rust in `src-tauri/src/archive/rename_tests.rs`, con un archivio in una cartella temporanea; e2e in `e2e/documents-rename.spec.ts`, con il comando `rename_document` nel finto backend.
  - L'implementer aggiorna il test `documenti-selezione` di T1 (`e2e/documents.spec.ts`, autorizzato qui sotto), che conta i bottoni del pannello "Documento scelto": con Rinomina diventano quattro, `["Apri", "", "", ""]`. Nessun'altra modifica a quel file.
  - test modificabili: e2e/fixtures.ts, src/e2e/*, e2e/documents.spec.ts

## Autorizzazioni (valgono fino al completamento del piano)
- commit su branch: sì
- push branch claude/lotto-prova: sì
- PR / merge / release: chiedi a fine piano

## Domande aperte (il worker sceglie un default e prosegue)
- T1, filtro Questa settimana: l'artboard ha solo i chip Tutti, Scansioni e Stampe. Default: il quarto chip resta, nello stesso stile, perché il piano approvato lo prevede; il confronto di design non comprende la riga dei chip.
- T1, dimensione (revisione, MAJOR): 12 file e quattro aree (logica, pagina, pannello, design). Default: un solo task, con la logica in funzioni pure testate a parte; se la run lo mette in `[!]`, il task si divide in logica e interfaccia.
- T1 (MAJOR): confine della settimana ambiguo tra gruppi e chip. Default: giorni di calendario locali da `SCAN_NOW`; Oggi = 0, Ieri = 1, Questa settimana = 2..6, Prima = 7 o più; il chip Questa settimana = 0..6; un test unit per il confine dei 7 giorni.
- T1 (MAJOR): il confronto di design copre solo la barra della lista. Default: accettato per il pilota; miniature, gruppi e chip restano coperti dagli e2e e dai loro screenshot.
- T1 (MAJOR): precondizioni del design (`e2e/design/` da creare, `scripts/design-snap.mjs` e `.claude/flow.json` non tracciati, `e2e/fixtures.ts` fuori dai file). Default: il commit di preparazione prima della run traccia script e config; T1 crea `e2e/design/`; `e2e/fixtures.ts` resta modificabile come da nota; il design si confronta solo su chromium.
- T1 (MINOR): AC6 cita la conferma del secondo clic senza nominarla; AC5 conta 0 stampe in modo provvisorio; miniature in errore senza AC. Default: si riusa la conferma di Elimina già presente; lo 0 delle stampe è provvisorio fino al lotto 2; in errore il segnaposto `PageGlyph`.
- T2, dimensione (revisione, MAJOR): 11 file su Rust e interfaccia. Default: un solo task; se la run lo mette in `[!]`, si divide in T2a Rust e T2b interfaccia.
- T2 (MAJOR): cambio di sole maiuscole sullo stesso documento. Default: lo stesso documento è escluso dal confronto, quindi `foto` → `Foto` è valido; un nome identico al proprio non fa nulla e restituisce la voce invariata.
- T2 (MAJOR): `is_plain_name` accetta 255 byte senza trim e `MAX_NAME_BYTES` è privato. Default: una nuova `pub(super) fn rename_name_ok` in `names.rs` (trim, `is_plain_name`, niente `:`, nome più il suffisso ` – N` ed estensione entro 150 byte).
- T2 (MAJOR): l'id coincide con il nome, quindi la rinomina cambia l'id (selezione, cache delle miniature, spool, recover). Default: la rinomina restituisce la voce con l'id nuovo, la UI sposta la selezione su quello, la cache delle miniature si rinomina insieme ai file; la rinomina tiene lo stesso lock dell'archivio di scansione e ripristino.
- T2 (MAJOR): gli e2e provano un finto `rename_document` che può divergere da Rust; la validazione lato UI duplica quella di Rust. Default: la validazione UI è una funzione pura in `src/lib/documents.ts` con test unit; i casi di nome valido e non valido sono gli stessi nei test Rust e nel mock.
- T2 (MINOR): mappatura dell'errore Rust verso la UI. Default: `ArchiveError` arriva a `invoke` come stringa con il messaggio, come per gli altri comandi dell'archivio.
- Piano (MINOR): le voci Stampe non esistono ancora in `list_scans`; nessun gate sulla forma di `ArchiveEntry` tra T1 e T2. Default: T1 non cambia `ArchiveEntry`; il conteggio Stampe resta 0 fino al lotto 2.
