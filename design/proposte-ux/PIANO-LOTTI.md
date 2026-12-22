# PrintDesk · piano a lotti del redesign

**Concluso.** I mockup `b1`–`b10` e le schermate di `screenshot/finale/` citati qui sotto sono stati tolti il 2026-12-22: si ritrovano nella storia di git (commit `e16a60e`). Il disegno attuale dell'app sta nelle tavole di `cp/`.

Parte dalla sezione 4 di `PROPOSTE.md` e dalle decisioni del 15 dicembre: direzione B con la barra laterale, stato in fondo alla barra, fotocopia diretta, stampe in Documenti, nomi Scrivania · Documenti · Stampante, ritaglio automatico. Le schermate di riferimento sono quelle della proposta grafica finale, in `screenshot/finale/` (da `01-scrivania` a `10-telefono`); i mockup HTML corrispondenti sono `b1`…`b10`.

Ogni lotto finisce con qualcosa da provare sulla stampante vera, come le tappe di `docs/PIANO.md`.

---

## Prima di cominciare

Tre lavori in corso toccano gli stessi file del lotto 1. Conviene che entrino in `main` **prima** di aprire il lotto 1, altrimenti i conflitti si risolvono a mano su `PrinterZone.tsx`, `api.ts` e `scenarios.ts`.

- **Tappa 3** (`claude/tappa3-stampa-completa-cd832c`).
  - Porta: intervallo di pagine, senza bordi (`Capabilities.borderless`, `canBorderless`, mai buste), fronte e retro guidato (`duplex`, schermata "gira i fogli"), foglio di prova, copie che riscrivono solo l'intestazione del JPEG (`FramedPage`).
  - Tocca `printOptions.ts`, `printRun.ts`, `pages.ts`, `usePrintDraft.ts`, `PrintForm.tsx`, `parts.tsx`, `RunResult.tsx`, `jobs.rs`, `capabilities.rs`.
  - La logica resta tutta; con il lotto 2 cambia solo dove si vede (vedi "La tappa 3 nell'editor").
- **Risparmio energetico** (`claude/ipp-blocco-417d7d`).
  - Porta `ledm.rs` (canale HP LEDM sulla porta 80), il campo `powerSave` nello stato, l'etichetta con la luna in `PrinterZone.tsx` e lo scenario `risparmio-energetico`.
  - Con il lotto 1 l'etichetta passa nel blocco di stato della barra (`08-documenti`), e nella scheda di Stampante diventa «In risparmio energetico» con una riga di spiegazione (`09-stampante`).
- **Ritocchi** (`claude/ritocchi-review-11df54`). Rinomina `scan_slot.rs` in `activity.rs` e tocca `archive.rs`. Qui sotto uso già il nome nuovo.

Regole che valgono per tutti i lotti:

- **Niente IPP a mano sulla porta 631**: si appende. Le prove sulla stampante passano dall'app o da `cargo test -- --ignored` (modulo `live_tests` di `lib.rs`), con la stampante prenotata (`agent-lock.sh claim stampante`).
- **Gli e2e girano sul server Vite in modalità e2e con `mockIPC`** (`src/e2e/mockBackend.ts`). Ogni stato si chiama per nome in `src/e2e/scenarios.ts`. Le porte del server di prova sono fisse: due lotti in parallelo prenotano `e2e-1431` o usano una porta diversa per worktree.
- **I finti server stanno in Rust**, in `src-tauri/src/test_support` (IPP, eSCL, e LEDM dopo la tappa di risparmio energetico), con le risposte vere della 3833 in `officejet/` e `tests/fixtures/`.
- **Gli screenshot di confronto** (`e2e/__screenshots__`) si rifanno in ogni lotto che cambia una schermata, per chromium e webkit.

---

## In breve

| Lotto | Cosa | Dimensione | Dipende da | Può andare insieme a |
|---|---|---|---|---|
| 1 | Barra laterale, stato, Scrivania, pagina Stampante | M | lavori in corso in `main` | nessuno: è la base |
| 2 | Editor di stampa, con la tappa 3 dentro | M–L | 1 | 5, 7 |
| 3 | Scansioni nell'editor, ritaglio, stampa da Documenti | M | 2 | 6, 7 |
| 4 | Fotocopia e più pagine dal vetro | M | 3 | 6, 7 |
| 5 | Documenti completi, stampe archiviate | M | 1 (2 per l'aggancio finale) | 2, 7 |
| 6 | Salva, Condividi, "Stampa con PrintDesk", modo scuro (tappa 5) | M | 2 | 3, 4, 7 |
| 7 | Manutenzione nella pagina Stampante (tappa 8) | M | 1 e risparmio energetico | tutti dal 2 in poi |

L'ordine consigliato, in tre ondate:

1. **Ondata 1**: lotto 1, da solo.
2. **Ondata 2**: lotti 2, 5 e 7, in tre worktree.
3. **Ondata 3**: lotti 3 e 6 in parallelo, poi il 4.
4. **Passo finale**: confronto 1:1 fra design e app (vedi «Passo finale» in fondo), solo a sviluppo finito.

---

## Lotto 1 · Fondamenta

**Obiettivo.** L'app ha la forma nuova, con le funzioni di oggi.

- **Barra laterale** a 256 px (`01-scrivania`, `08-documenti`, `09-stampante`). Le proposte dicevano 232 px: 256 px li ha chiesti l'utente il 15/12, durante il lotto 1.
  - Tre voci: Scrivania, Documenti con il conteggio, Stampante.
  - Si stringe a 84 px con le icone quando un documento è aperto. Nel lotto 1 l'editor non c'è ancora, ma la variante stretta si costruisce e si prova qui.
- **Blocco di stato** in fondo alla barra, in tre misure:
  - piccolo: nome, parola, eventuale etichetta, due inchiostri;
  - grande sulla Scrivania;
  - ridotto nella barra a icone: punto, parola, due barrette.

  Deve:
  - prendere tutto quello che oggi mostra `PrinterZone.tsx`: parola, dettaglio, inchiostri, "Cambia stampante", avvisi;
  - mostrare l'etichetta **"Risparmio energetico"** con la luna solo quando la stampante è ferma;
  - non dire mai lo stato con il solo colore.
- **Scrivania** (`01-scrivania`).
  - Tre riquadri:
    - "Stampa un file" apre la scelta del file e poi la schermata Stampa di oggi;
    - "Fotocopia" e "Scansiona" portano alla Scansione di oggi, finché i lotti 3 e 4 non le sostituiscono.
  - Recenti: le ultime scansioni dell'archivio, con Apri.
  - ⌘O e il trascinamento di un file funzionano da ogni pagina. Il trascinamento c'è già (`usePrintDraft` con `onDropped`), si sposta solo il punto in cui arriva.
- **Documenti**: l'Archivio di oggi sotto il nome nuovo, senza altre modifiche.
- **Stampante** (`09-stampante`).
  - La schermata Stato di oggi diventa la pagina Stampante: scheda chiara con lo stato completo, inchiostri con il numero di cartuccia, collegamento.
  - I dettagli tecnici sono chiusi di partenza.
  - La manutenzione arriva col lotto 7: per ora non si mostra.
- **Preparare il lavoro in parallelo** (senza cambiare comportamento):
  - `src/api.ts` diviso in `src/api/` (`printer.ts`, `scan.ts`, `archive.ts`, `index.ts` che riesporta);
  - i comandi di `lib.rs` spostati in `src-tauri/src/commands/` (`printer.rs`, `scan.rs`, `archive.rs`), con in `lib.rs` solo la registrazione;
  - `scenarios.ts` diviso per area (`src/e2e/scenarios/`).

  Così i lotti dopo aggiungono file propri e toccano i file comuni solo con una riga.

**File.**
- Interfaccia:
  - `src/App.tsx`;
  - `src/screens/Sections.tsx`, che diventa `Shell.tsx` (barra e pagina attiva);
  - nuovi `src/components/Sidebar.tsx` e `src/components/StatusBlock.tsx`, ricavati da `PrinterZone.tsx`, che sparisce;
  - `SectionZone.tsx`;
  - nuovo `src/screens/DeskScreen.tsx`;
  - `StatusScreen.tsx`, che diventa `PrinterScreen.tsx`;
  - `ArchiveScreen.tsx`, che diventa `DocumentsScreen.tsx`;
  - `src/ui.tsx`, `panda.config.ts` (misure della barra, varianti del blocco di stato), `src/lib/describe.ts` (le parole dello stato, già pronte).
- Rust: nessun comando nuovo. Solo lo spostamento in `commands/`.

**Test.**
- e2e `e2e/shell.spec.ts`:
  - si naviga fra le tre voci, e quella attiva è annunciata (`aria-current`);
  - ⌘O apre la scelta del file;
  - un file trascinato arriva alla stampa;
  - la barra a icone si prova con un percorso di test.
- e2e `e2e/status.spec.ts`, aggiornato: blocco di stato piccolo e grande per gli scenari che esistono già (`pronta`, `carta-finita`, `coperchio-aperto`, `carta-inceppata`, `inchiostro-basso`, `in-stampa`, `non-risponde`, `stampa-bloccata`, `risparmio-energetico`).
- Screenshot nuovi:
  - `scrivania-pronta`;
  - `scrivania-carta-finita`;
  - `documenti`;
  - `stampante`;
  - `barra-risparmio-energetico`;
  - `barra-stretta-serve-carta`.
- Gli spec di oggi (`print`, `scan`, `archive`, `replay`, `csp`) restano verdi: cambia solo come ci si arriva.

**Sulla stampante vera.**
- Il blocco di stato coincide con il pannello web.
- Quando la stampante va in stand-by compare "Risparmio energetico", e sparisce quando parte una stampa.
- Si apre lo sportello: la barra diventa arancio e lo dice a parole su ogni pagina.

**Dipende da.** Tappa 3, risparmio energetico e ritocchi in `main`.

**In parallelo.** Nessun altro lotto: tocca `App.tsx`, `api`, `lib.rs` e gli scenari, cioè i file che tutti gli altri usano.

---

## Lotto 2 · Editor di stampa (chiude la tappa 3)

**Obiettivo.** Ogni file si apre nell'editor (`02-editor-stampa`, `04-stampa-avviso`, `03-altre-opzioni`) e si stampa da lì. La schermata Stampa di oggi sparisce.

- **Struttura.**
  - Barra a icone a sinistra e intestazione chiara con nome, riassunto ("3 pagine · A4 · dal Mac") e Chiudi.
  - Tre colonne: pagine 148 px, anteprima, pannello 340 px.
- **Pagine.**
  - Miniature vere da pdfjs (`openDocument` in `pages.ts`).
  - Casella per escludere una pagina; si riordina trascinando, anche con la tastiera.
  - "Aggiungi file o vetro": nel lotto 2 solo file, il vetro arriva col lotto 4.
- **Anteprima.**
  - La pagina com'è sul foglio scelto, margini compresi.
  - Adatta / Reale / Riempi (oggi `fitRect` fa solo Adatta), rotazione di 90°, zoom.
  - Ritaglia c'è ma è spento fino al lotto 3.
- **Pannello Stampa.**
  - Copie, colore e carta come oggi; sotto, **Altre opzioni** chiuse (vedi più sotto).
  - Un riepilogo che dice quanti fogli escono e un pulsante che dice cosa fa.
  - Le schede Salva e Condividi ci sono già ma restano spente fino al lotto 6.
- **Stampa in corso e avvisi dentro l'editor** (`04-stampa-avviso`).
  - Le pagine stampate sono segnate nella colonna, che resta nell'ordine scelto: premendo Stampa non torna ai numeri, e col fronte e retro non si rimescola per i giri.
  - L'avviso arriva con i passi da fare e Riprendi.
  - Chiudi non ferma la stampa: lo dice, e lo stato resta nella barra.
  - `RunProgress`, `RunPaused` e `RunResult` si riusano così come sono.

### La tappa 3 nell'editor

Le opzioni della tappa 3 vanno sotto **Altre opzioni** nel pannello Stampa (`03-altre-opzioni`), nello stesso ordine:

1. **Pagine.**
   - Tutte oppure Scegli, con il campo "1-3, 5".
   - Il campo e le caselle della colonna sono la stessa cosa: togliere la pagina 3 scrive "1-2", e scrivere "1, 3" toglie la 2.
   - Scritto il campo, l'ordine lo decide lui: le pagine scritte nel loro ordine ("5-3" le stampa al contrario, e l'aiuto sotto il campo lo dice), e ogni pagina tolta subito dopo quella che la precede di numero. Il posto che aveva prima nella colonna non conta: con "1-3, 5" la colonna resta 1, 2, 3, 4, 5, con "3, 1" su 4 pagine diventa 3, 4, 1, 2.
   - L'analisi dell'intervallo della tappa 3 resta in `pages.ts`; si aggiunge solo la sincronia con la colonna.
2. **Qualità.** Bozza / Normale / Alta, da `Capabilities.qualities`.
3. **Fronte e retro** guidato (`duplex`).
   - Il pulsante cambia in "Stampa i fronti (1° giro)".
   - Alla fine del primo giro la schermata "gira i fogli" della tappa 3 si apre **dentro l'editor**, al posto dell'anteprima.
   - Con le copie, l'ordine dei fogli è quello già calcolato in `printRun.ts`.
4. **Senza bordi** (`borderless`, `canBorderless`).
   - Spento e spiegato quando il formato non lo permette: "Solo su carta fotografica. Con buste e Legal non si può."
   - La scelta resta salvata, come fa già `borderlessFor`.
5. **Copie in JPEG.**
   - Le copie restano giri ripetuti della stessa pagina, con `FramedPage` che riscrive solo l'intestazione.
   - Nel riepilogo si legge "Le copie escono già in ordine (1-2, 1-2)".
   - Nessuna opzione nuova da mostrare.

Il foglio di prova della tappa 3 resta dov'è adesso finché la manutenzione non arriva nella pagina Stampante (lotto 7).

### Scelte fatte durante il lotto

- **«Fatto, controlla».** Nell'avviso dentro l'editor il pulsante resta «Fatto, controlla», come nella pagina Stampa di prima: rilegge la stampante e, se l'avviso è sparito, la stampa riprende da sola. È una scelta voluta, già decisa con l'utente.
- **Chiudi e la ripresa.** Chiudi non butta via una stampa fallita che si può riprendere: la Scrivania mostra «La stampa di … non è finita» con «Torna alla stampa». Scegliere un file nuovo invece la lascia andare. Dopo una stampa finita, o fallita senza ripresa, Chiudi chiude il documento.
- **Il margine dell'anteprima.** Senza il senza bordi l'anteprima lascia un margine fisso di 3 mm, quello comune. Andrà preso dai margini che la stampante dichiara (`media-*-margin-supported`), quando li leggeremo.
- **Reale.** Una foto alla misura vera usa i dpi scritti nel file (EXIF, JFIF, pHYs del PNG); senza, 300 dpi. Se esce dal foglio l'anteprima lo dice: se ne stampa il centro.
- **Più file insieme.** Al massimo 20 file e 200 MB in tutto, oltre al limite di pagine di sempre.

**File.**
- Interfaccia:
  - nuova cartella `src/screens/editor/`:
    - `Editor.tsx`;
    - `DocHead.tsx`;
    - `PageStrip.tsx`;
    - `Preview.tsx`;
    - `panels/PrintPanel.tsx`;
    - `panels/MoreOptions.tsx`;
    - `TurnSheets.tsx`, ricavato dalla schermata "gira i fogli";
  - spostati da `src/screens/print/`: `PrintForm.tsx`, che si divide fra `PrintPanel` e `MoreOptions`, `parts.tsx`, `RunProgress.tsx`, `RunPaused.tsx`, `RunResult.tsx`;
  - `PrintScreen.tsx` sparisce;
  - `src/lib/pages.ts`: modi di adattamento, ordine e pagine escluse;
  - `printOptions.ts` e `printRun.ts`: le pagine scelte e riordinate entrano nel piano di stampa;
  - `usePrintDraft.ts`, che diventa il documento aperto;
  - `Shell.tsx`, per aprire e chiudere l'editor.
- Rust: **nessun comando nuovo**. `print_page`, `find_print_job`, `print_job_status` e `cancel_print_job` bastano.

**Test.**
- Unità:
  - `printRun.test.ts`: pagine escluse e riordinate, fronte e retro con un numero dispari di pagine, copie in ordine;
  - `pages.test.ts`: Adatta / Reale / Riempi su A4, 10×15 e Legal; intervallo ↔ caselle.
- e2e `e2e/editor-print.spec.ts`, con scenari nuovi e vecchi:
  - `pronta`: PDF di 3 pagine, esclusa la 3, ordine 2-1 → `print_page` chiamato due volte nell'ordine giusto;
  - `pronta` con "1-3, 5" su 5 pagine;
  - `fronte-retro`: primo giro, schermata "gira i fogli" nell'editor, secondo giro;
  - `senza-bordi-busta`: interruttore spento e spiegazione visibile;
  - `carta-finita-in-stampa`: avviso dentro l'editor, Riprendi, pagine segnate (`04-stampa-avviso`);
  - `stampa-bloccata` e `stampa-rifiutata`: gli errori di oggi dentro l'editor;
  - Chiudi durante la stampa: la barra resta su "In stampa", la Scrivania lo mostra.
- `e2e/print.spec.ts` e `e2e/print-pages.spec.ts` della tappa 3 si portano sull'editor invece di riscriverli.
- Screenshot: `editor-pronto`, `editor-altre-opzioni`, `editor-gira-fogli`, `editor-serve-carta`.

**Sulla stampante vera.**
- PDF di 3 pagine con una esclusa e due scambiate.
- Fronte e retro su 2 fogli, controllando il verso al secondo giro.
- Senza bordi su carta fotografica 10×15.
- Carta tolta a metà stampa: avviso, ricarica, Riprendi.

**Dipende da.** Lotto 1.

**In parallelo.**
- Con il lotto 5: lui sta in `DocumentsScreen` e `archive`, mentre questo lotto non tocca l'archivio.
- Con il lotto 7: lui sta in `PrinterScreen`, `ledm` e `maintenance`.
- File comuni: la registrazione delle viste in `Shell.tsx`, e una riga ciascuno negli scenari.

---

## Lotto 3 · Le scansioni entrano nell'editor

**Obiettivo.** Una scansione finita, o un documento di Documenti, si apre nell'editor, si ritaglia (`05-ritaglio`) e si stampa.

- **Il risultato di una scansione** si apre nell'editor invece che nella scheda "Ultima scansione".
- **Ritaglio** (`05-ritaglio`), una modalità dell'editor su sfondo scuro:
  - all'apertura di una scansione dal vetro i bordi del foglio **sono già cercati** e il foglio è già raddrizzato. Una riga lo dice ("Bordi del foglio trovati e raddrizzati di 2,2°: controlla e applica"). Si conferma con **Applica**, si annulla con Esc;
  - proporzioni Libero, A4, 10×15, 1:1; rotazione di 90°; raddrizza di ±10°; misure in mm;
  - "Rileva bordi" rifà la ricerca.
- **Rischio da dire subito.** Sul vetro della 3833 il coperchio è bianco, e un foglio bianco ha poco contrasto con lo sfondo: la ricerca funziona bene con foto e fogli colorati, meno con un A4 bianco. Se non trova bordi affidabili propone il foglio intero e lo dice ("Bordi non trovati: sistema gli angoli a mano"), invece di sbagliare in silenzio.
- **Stampa da Documenti**: "Apri" porta il documento nell'editor.
- **Salvare il ritaglio.** Applica cambia il documento aperto; l'originale in Documenti resta com'era finché non si salva. Il salvataggio vero arriva con la scheda Salva del lotto 6. Qui basta "Salva in Documenti", che crea un documento nuovo.
- **Recenti sulla Scrivania** con Modifica (apre l'editor). Ristampa per le stampe arriva col lotto 5.

**File.**
- Interfaccia:
  - nuovi:
    - `src/screens/editor/CropStage.tsx`;
    - `src/lib/crop.ts` (geometria: rettangolo, rotazione, proporzioni);
    - `src/lib/edges.ts`, con un worker `edges.worker.ts` (ricerca dei bordi su un'immagine ridotta, senza librerie pesanti);
  - `Preview.tsx` accende Ritaglia;
  - `src/lib/useArchive.ts`;
  - `src/lib/useScanner.ts`: alla fine della scansione apre l'editor;
  - `ScanScreen.tsx`: la scheda del risultato sparisce;
  - `DocumentsScreen.tsx`: Apri;
  - `DeskScreen.tsx`: Modifica nei recenti.
- **Rust, comandi nuovi:**
  - `read_document(id) -> Response`: i byte del PDF o dei JPEG di un documento, perché l'interfaccia li apra con pdfjs. È il comando che manca oggi per stampare una scansione. Usa `Archive::paths`.
  - `save_pages(name, pages: JPEG[]) -> ArchiveEntry`: scrive in Documenti un PDF nuovo dalle pagine ritagliate, con `pdf.rs`, che sa già fare un PDF da JPEG.
  - Tutti e due in `src-tauri/src/commands/archive.rs` e `src-tauri/src/archive.rs` (con `archive/index.rs` e `archive/spool.rs`).

**Test.**
- Rust:
  - `read_document` su un archivio in una cartella temporanea: PDF, JPEG, id che non esiste;
  - `save_pages` scrive un PDF che `recover.rs` sa ricostruire dopo un indice perso.
- Unità:
  - `crop.test.ts`: rotazione e proporzioni;
  - `edges.test.ts` su immagini di prova (`src/e2e/` ha già `scan-preview.jpg`; se ne aggiungono una storta, una bianca su bianco e una foto 10×15), con gli angoli attesi e una tolleranza di qualche pixel. Il caso bianco su bianco deve dire "non trovati", non inventare.
- e2e `e2e/editor-scan.spec.ts`:
  - scenario `pronta`: Scansiona, poi l'editor con il ritaglio pronto, poi Applica, poi Stampa. Si controlla che `print_page` riceva la pagina ritagliata (misure del JPEG);
  - scenario `bordi-non-trovati`: messaggio e foglio intero;
  - scenario `documenti-con-scansioni`: da Documenti, Apri, Stampa;
  - Esc annulla il ritaglio, Invio applica.
- `e2e/scan.spec.ts` e `e2e/archive.spec.ts` aggiornati: il risultato non è più una scheda.
- Screenshot: `editor-ritaglio`, `editor-ritaglio-non-trovati`.

**Sulla stampante vera.**
- Una foto 10×15 messa storta sul vetro: bordi e raddrizzatura giusti, stampa su 10×15.
- Un A4 bianco: si vede cosa succede con poco contrasto.
- Una scansione di ieri, da Documenti, stampata.

**Dipende da.** Lotto 2.

**In parallelo.**
- Con il lotto 6: lui lavora sulle schede Salva e Condividi, `tauri.conf.json` e `panda.config.ts`. Questo lotto lavora su `CropStage`, `Preview` e l'archivio. Si incontrano solo in `Editor.tsx`, una riga ciascuno.
- Con il lotto 7.
- Non con il 5: tutti e due toccano `archive.rs`. Se il 5 è già entrato, nessun problema.

---

## Lotto 4 · Fotocopia e più pagine dal vetro

**Obiettivo.** Fotocopia in due passaggi (`06-fotocopia`) e una scansione di più pagine dal vetro che diventa un solo PDF (`07-scansione-piu-pagine`).

- **Fotocopia** (`06-fotocopia`).
  - Un foglio sopra la Scrivania con:
    - Vetro o Alimentatore;
    - Copie;
    - Colore o Bianco e nero;
    - "Fammela vedere prima", spento di partenza e ricordato.
  - "Fai 2 copie" scansiona e stampa subito.
  - Con "Fammela vedere prima" la copia si apre nell'editor con il ritaglio pronto, e si stampa da lì.
  - Dall'alimentatore ogni foglio diventa una pagina stampata.
  - Gli avvisi della scansione (alimentatore vuoto, inceppato) e della stampa (carta finita) restano quelli di oggi.
  - **La copia non finisce in Documenti**: è una copia, non un documento.
- **Più pagine dal vetro** (`07-scansione-piu-pagine`). La scansione si fa dentro l'editor:
  - ogni pagina si aggiunge alla colonna;
  - "Un'altra pagina" scansiona la successiva;
  - "Fatto" salva un solo PDF in Documenti con `save_pages` (lotto 3).
  - Lo stato nella barra dice "Scansione in corso".
- La schermata Scansione di oggi sparisce: il riquadro "Scansiona" della Scrivania apre l'editor in modalità scansione.

**File.**
- Interfaccia:
  - nuovi:
    - `src/screens/CopySheet.tsx`;
    - `src/lib/useCopy.ts`: scansione, poi stampa delle pagine con lo stesso `printRun`, una cosa alla volta;
    - `src/screens/editor/panels/ScanPanel.tsx`;
  - `src/lib/useScanner.ts`: pagine accumulate;
  - `PageStrip.tsx`: pagina "in corso";
  - `ScanScreen.tsx` sparisce, e i suoi pezzi (sorgente, colore, qualità, avvisi dell'alimentatore) passano a `ScanPanel`;
  - `DeskScreen.tsx`.
- **Rust:** un parametro nuovo, nessun comando nuovo.
  - `start_scan` riceve `keep: "archive" | "temp"`. Con `temp` le pagine vanno in una cartella temporanea dell'app, pulita alla chiusura, e il risultato porta un id che `read_document` sa leggere. Serve alla fotocopia e alle pagine non ancora confermate con "Fatto".
  - File: `src-tauri/src/commands/scan.rs`, `archive/spool.rs`, `escl/job.rs`.
  - La coda (`queue.rs`, `activity.rs`) tiene già separate scansione e stampa. La fotocopia le fa una dopo l'altra, quindi non serve altro. Va però provato che la stampa parta solo quando la scansione ha liberato la stampante.

**Test.**
- Rust, con il finto eSCL di `test_support`:
  - una scansione `temp` non compare in `list_scans` e sparisce alla pulizia;
  - due pagine `temp` più `save_pages` danno un PDF di 2 pagine.
- Unità: `useCopy.test.ts` con dipendenze finte, come `printRun.test.ts`:
  - copie e colore passati alla stampa;
  - alimentatore con 3 fogli;
  - errore di scansione: non si stampa niente.
- e2e `e2e/copy.spec.ts`, scenari nuovi:
  - `fotocopia-vetro`: 2 copie in bianco e nero, `start_scan` poi `print_page` per due volte, niente in Documenti;
  - `fotocopia-alimentatore`: 3 pagine;
  - `fotocopia-vedere-prima`: si apre l'editor;
  - `alimentatore-vuoto`, `alimentatore-inceppato`: gli avvisi di oggi nel foglio della fotocopia;
  - `carta-finita-in-stampa` durante una copia: avviso e Riprendi.
- e2e `e2e/scan-multi.spec.ts`:
  - 3 pagine dal vetro, riordino, Fatto, un PDF in Documenti;
  - Ferma la scansione a metà: le pagine già fatte restano.
- Screenshot: `fotocopia`, `scansione-piu-pagine`.

**Sulla stampante vera.**
- 2 copie in bianco e nero di un foglio dal vetro.
- 3 fogli dall'alimentatore copiati.
- 3 pagine dal vetro in un PDF, poi aperto in Anteprima.
- Fotocopia con "Fammela vedere prima" e ritaglio.

**Dipende da.** Lotto 3 (`read_document`, `save_pages`, ritaglio).

**In parallelo.** Con i lotti 6 e 7.

---

## Lotto 5 · Documenti completi e stampe archiviate

**Obiettivo.** Documenti diventa la pagina di `08-documenti`, e ogni stampa ci finisce con una copia del file e le impostazioni usate, così Ristampa funziona sempre.

- **Pagina.**
  - Miniature, ricerca per nome, filtri (Tutti, Scansioni, Stampe, Questa settimana), gruppi per giorno.
  - Rinomina.
  - Selezione multipla: Unisci in un PDF, Stampa, Condividi (dal lotto 6), Elimina.
  - Scelta una stampa, un pannello a destra mostra la miniatura, «Copia del file salvata», le impostazioni usate e i comandi Ristampa così, Cambia e stampa, Condividi, Mostra nel Finder, Elimina. Una stampa in più copie lo segna sulla miniatura.
- **Stampe archiviate** (decisione 4).
  - A stampa finita si salvano:
    - il file originale, copiato;
    - un `impostazioni.json` con copie, colore, carta, qualità, pagine scelte e ordine, fronte e retro, senza bordi;
    - la miniatura della prima pagina, già pronta nell'interfaccia.
  - **Ristampa così** rimanda subito lo stesso lavoro; **Cambia e stampa** (e Modifica sulla Scrivania) apre l'editor con quelle impostazioni.
  - Sulla Scrivania i recenti mostrano anche le stampe, con **Ristampa così** e **Modifica**.
- **Spazio occupato.** Le copie dei file occupano spazio.
  - In fondo alla pagina si dice quanto ("Le copie delle stampe occupano 180 MB").
  - Una scelta "Tieni le stampe per…" (30 giorni, 90 giorni, sempre) le pulisce da sola.
  - Le scansioni non si toccano mai.

**File.**
- Interfaccia:
  - `src/screens/DocumentsScreen.tsx`;
  - `src/lib/useArchive.ts`;
  - nuovo `src/lib/printRecord.ts` (impostazioni ↔ JSON, con versione);
  - `DeskScreen.tsx`: Ristampa;
  - l'aggancio a fine stampa in `usePrintRun.ts`, che si fa **dopo** l'ingresso del lotto 2 in `main`, perché è l'unico punto in comune.
- **Rust, comandi nuovi** (in `src-tauri/src/commands/archive.rs`, `archive.rs` e `archive/`):
  - `list_documents()`, che sostituisce `list_scans` con il tipo (scansione o stampa), la data, le pagine e la dimensione;
  - `document_preview(id)`, che generalizza `scan_preview`. Il nome vecchio resta finché l'interfaccia non è passata;
  - `archive_print(name, file bytes, settings json, thumbnail jpeg) -> ArchiveEntry`;
  - `print_settings(id) -> json`;
  - `rename_document(id, name)`, che usa `archive/names.rs` per i nomi validi e unici;
  - `merge_documents(ids) -> ArchiveEntry`. Per scansioni fatte dall'app `pdf.rs` basta: sono JPEG impaginati. Per i PDF di altri serve una libreria di PDF in Rust (per esempio `lopdf`); in alternativa l'interfaccia passa le pagine come JPEG, ma il testo non resta selezionabile. **Da decidere in questo lotto**;
  - `archive_usage()` e `prune_prints(older_than_days)`;
  - `recover.rs` deve ricostruire anche le stampe da un indice perso.

**Test.**
- Rust, con un archivio in una cartella temporanea:
  - una stampa archiviata con le sue impostazioni;
  - rinomina con nome già usato;
  - unione di 2 scansioni;
  - pulizia che tocca solo le stampe vecchie;
  - ricostruzione dell'indice con scansioni e stampe.
- Unità: `printRecord.test.ts` (versione vecchia e campi mancanti, come fa già `printOptions` con le capacità salvate).
- e2e `e2e/documents.spec.ts`, scenari nuovi:
  - `documenti-vuoti`;
  - `documenti-molti`, con 24 documenti misti: ricerca, filtri, gruppi;
  - `documenti-unisci`: seleziona 2, Unisci, nuovo PDF in cima;
  - `ristampa`: Ristampa di una stampa, editor con le stesse impostazioni, `print_page` con le stesse opzioni;
  - `documenti-spazio`: la riga dello spazio e la scelta di pulizia.
- Screenshot: `documenti`, `documenti-selezione`, `documenti-vuoti`.

**Sulla stampante vera.**
- Stampa un PDF a colori con 2 copie e fronte e retro.
- Sposta il file originale nel Cestino, chiudi l'app, riaprila: Ristampa dalla Scrivania stampa lo stesso, con le stesse impostazioni.

**Dipende da.** Lotto 1. Dal lotto 2 dipende solo l'aggancio a fine stampa.

**In parallelo.** Con i lotti 2 e 7. Non con il 3, perché tutti e due cambiano `archive.rs`: meglio che il 5 entri prima.

---

## Lotto 6 · Uscite e tappa 5

**Obiettivo.** Le schede **Salva** e **Condividi** dell'editor, "Stampa con PrintDesk" dal Mac e il modo scuro.

- **Salva.**
  - PDF o JPEG.
  - In Documenti oppure in una cartella scelta, con la finestra di sistema.
  - Per una scansione ritagliata: "Sostituisci l'originale" oppure "Salva come nuovo".
- **Condividi.**
  - Il pannello di condivisione del Mac (AirDrop, Mail, Messaggi).
  - Trascinare il documento fuori dalla finestra, per esempio nel Finder o in una mail.
- **"Stampa con PrintDesk"** nel menu PDF della finestra di stampa di macOS (tappa 5): il PDF arriva all'app e si apre nell'editor, pronto da stampare.
- **Modo scuro** per tutte le schermate. La barra laterale resta blu. Il ritaglio ha già lo sfondo scuro.

**File.**
- Interfaccia:
  - nuovi `src/screens/editor/panels/SavePanel.tsx` e `SharePanel.tsx`;
  - `panda.config.ts`: colori semantici con la variante scura;
  - `src/index.css`;
  - `Shell.tsx`, che apre un file arrivato da fuori.
- Rust e configurazione:
  - `src-tauri/tauri.conf.json`: associazione ai PDF, perché il Mac sappia aprirli con PrintDesk;
  - `lib.rs`: `RunEvent::Opened`, che consegna il file all'interfaccia;
  - nuovo `src-tauri/src/share.rs`, solo macOS, con il pannello di condivisione di sistema via `objc2`, perché Tauri non lo offre su desktop;
  - il servizio PDF in `~/Library/PDF Services`, installato dall'app con il permesso dell'utente;
  - plugin `dialog` e `fs` di Tauri per Salva;
  - il trascinamento fuori con un plugin apposito (per esempio `tauri-plugin-drag`), da valutare.
- Comandi nuovi:
  - `export_document(id or bytes, path, format)`;
  - `share_document(id or bytes)`;
  - `install_pdf_service()` e `pdf_service_installed()`;
  - l'evento `document-opened` verso l'interfaccia.

**Test.**
- e2e `e2e/editor-out.spec.ts`:
  - Salva in Documenti e Salva come, con la finestra di sistema finta in `mockBackend`;
  - Condividi chiama `share_document` con il documento giusto;
  - un evento `document-opened` apre l'editor sul PDF.
- e2e in modo scuro: `colorScheme: "dark"` su Scrivania, Documenti, Stampante, editor e ritaglio, con screenshot `*-scuro`.
- e2e `e2e/csp.spec.ts`: i plugin nuovi non allargano la CSP più del necessario.
- Rust: il percorso di un file aperto dal sistema, con spazi e accenti, arriva intatto.

**Sulla stampante vera.**
- Da Anteprima, File → Stampa → PDF → "Stampa con PrintDesk": l'editor si apre e la stampa esce.
- Salva un ritaglio sulla Scrivania del Mac.
- Condividi via AirDrop al telefono.

**Dipende da.** Lotto 2.

**In parallelo.** Con i lotti 3, 4 e 7.

---

## Lotto 7 · Manutenzione nella pagina Stampante (tappa 8)

**Obiettivo.** La pagina Stampante (`09-stampante`) fa quello che serve del pannello web della stampante.

- **Leggere** (facile e sicuro):
  - dettagli delle cartucce;
  - pagine stampate in tutto;
  - rete e indirizzo;
  - versione del software della stampante;
  - impostazioni di risparmio energetico e spegnimento.
- **Comandare** (pulsanti che avviano un'operazione), con una conferma che dice quanto inchiostro usano:
  - pulisci le testine;
  - allinea le cartucce;
  - pagina di prova (il foglio di prova della tappa 3 si sposta qui);
  - report di qualità.
- **Cambiare impostazioni** (delicato): stand-by e spegnimento automatico. Si fa solo dopo aver catturato le richieste che fa il pannello web della stampante, e con la stampante prenotata.
- **"Apri pannello web"** per Wi-Fi e aggiornamento del software, che restano lì.

> **Cambiato durante il lotto (2026-12-15).** La pagina di prova è quella interna della stampante (LEDM, `InternalPrintDyn`), offerta solo se `InternalPrintCap` la dichiara; altrimenti «non disponibile». Ha la stessa conferma e passa da `Activity` come gli altri comandi. Il foglio di prova del fronte e retro della tappa 3 resta nell'editor (lotto 2): serve a capire come girare i fogli di *quel* documento, mentre la pagina interna controlla ugelli e colori. Il report di qualità coincide con la pagina di prova.
>
> Altro cambiato rispetto a questo piano:
> - `power_settings`, `set_power_settings` e `open_web_panel` non ci sono. Stand-by e spegnimento si leggono dentro `printer_details`; si cambiano dal pannello web, con il link «Cambia» (plugin-opener dal frontend), finché non si conoscono le richieste che fa lui.
> - Le fixture LEDM (`src-tauri/tests/fixtures/ledm/handmade-*.xml`) sono fatte a mano. I nomi delle risorse e degli elementi (`ConsumableConfigDyn`, `ProductUsageDyn`, `ProductConfigDyn`, `Adapters`, `InternalPrintCap`) sono da verificare sulla OfficeJet vera, e le fixture da rifare con le risposte vere.
> - Il POST su `InternalPrintDyn` (forma del corpo, risposte) è da verificare dal vivo, con la stampante accesa e qualcuno davanti. Finché non lo si è fatto, il comando vale solo se `InternalPrintCap` lo dichiara.
> - Lo scenario `stampante-occupata` vuol dire che la stampante risponde 409 o 503 al comando, non una stampa in corso.
> - File toccati oltre a quelli qui sotto: `activity.rs` (il turno di manutenzione, con il numero di turno, e `printing()`), `ledm.rs` (`get` e `document` in comune), `Shell.tsx` (`usePrinterDetails` vive lì), `StatusBlock.tsx` (il pulsante «Dettagli e manutenzione») e `scan.ts` (il testo per la scansione rifiutata durante la manutenzione). In `printRun.ts` del lotto 2 una sola riga: il rifiuto «manutenzione» si aspetta come «occupata».
> - Da fare dopo: `maintenance::Known` (dettagli, freschezza, pausa dopo un intoppo) ripete in piccolo `ledm::Readings`. Uno `Schedule` comune ai due toglierebbe la copia.

**File.**
- Interfaccia:
  - `src/screens/PrinterScreen.tsx`;
  - nuovi `src/screens/printer/Maintenance.tsx` e `PowerSettings.tsx`;
  - `src/lib/usePrinterDetails.ts`.
- **Rust:** nuovo `src-tauri/src/maintenance.rs`, sopra `ledm.rs` della tappa di risparmio energetico (stessa porta 80, stesso client). Comandi nuovi in `commands/printer.rs`:
  - `printer_details()`;
  - `run_maintenance(kind)`;
  - `power_settings()` e `set_power_settings(...)`;
  - `open_web_panel()`, con `tauri-plugin-opener`, che c'è già.

  Quali percorsi LEDM usa la 3833 per pulizia, allineamento e impostazioni **va verificato** sul pannello web prima di scrivere il codice, e mai provando richieste a mano sulla porta 631.

**Test.**
- Rust: il finto server LEDM di `test_support`, con le risposte vere catturate in `tests/fixtures/ledm/`, per lettura, comando accettato, comando rifiutato e stampante occupata.
- e2e `e2e/printer.spec.ts`, scenari nuovi:
  - `stampante-dettagli`;
  - `pulizia-in-corso`;
  - `pulizia-rifiutata`;
  - `stampante-occupata`: i pulsanti sono spenti mentre stampa o scansiona, e lo dicono;
  - `risparmio-energetico`.
- Screenshot: `stampante`, `stampante-pulizia`.

**Sulla stampante vera.**
- I valori letti coincidono con il pannello web.
- Pagina di prova.
- Una pulizia delle testine: usa inchiostro, quindi si chiede prima all'utente.
- Il cambio dello stand-by si prova solo dopo un sì esplicito, e si rimette com'era.

**Dipende da.** Lotto 1, e la tappa di risparmio energetico in `main` (`ledm.rs`).

**In parallelo.** Con tutti i lotti dal 2 in poi. Tocca solo `PrinterScreen`, `printer/`, `maintenance.rs` e una riga nei file comuni.

---

## File comuni e come non pestarsi i piedi

Dopo il lotto 1 i file che più lotti toccano sono pochi, e ognuno ci aggiunge righe sue:

| File | Chi lo tocca | Cosa ci aggiunge |
|---|---|---|
| `src-tauri/src/lib.rs` | 3, 4, 5, 6, 7 | una riga in `generate_handler!` per comando (6 anche `RunEvent::Opened`) |
| `src/api/index.ts` | 3, 5, 6, 7 | una riga di riesportazione |
| `src/e2e/mockBackend.ts` | tutti | il comando finto, nel blocco della sua area |
| `src/e2e/scenarios/index.ts` | tutti | una riga per il file di scenari del lotto |
| `src/screens/Shell.tsx` | 2, 4, 6 | l'apertura dell'editor, della fotocopia, del file arrivato da fuori |
| `src/screens/editor/Editor.tsx` | 3, 4, 6 | una scheda o una modalità ciascuno |
| `src-tauri/src/archive.rs` | 3, 4, 5 | da non fare in parallelo: 5 prima, poi 3, poi 4 |

Chi entra in `main` per secondo ribasa e tiene le righe di tutti e due. Gli screenshot di confronto si rifanno dopo ogni ingresso, perché la barra laterale compare in ognuno.

---

## Passo finale · Confronto 1:1 fra design e app

Va fatto **una volta finito tutto lo sviluppo**, cioè con tutti i lotti in `main`. Chiesto dall'utente il 15/12.

**Obiettivo.** Trovare ogni differenza fra il design approvato e l'interfaccia che l'app mostra davvero.

- **Riferimento.** Le tavole di `design/proposte-ux/cp/`, che hanno preso il posto dei mockup `b1`–`b10` (tolti il 2026-12-22, nella storia di git).
- **Cosa si confronta.** Per ogni schermata e ogni stato disegnato (pronta, problemi, stampa in corso, barra stretta, telefono):
  - struttura e ordine degli elementi;
  - misure: barra, colonne, spaziature;
  - colori e token;
  - tipografia;
  - icone;
  - testi, parola per parola;
  - stati e avvisi;
  - comportamento da tastiera.
- **Come.** Si affiancano gli screenshot e2e (chromium e webkit, dati finti) e i mockup resi alla stessa misura. Ogni scarto va in un elenco con:
  - schermata;
  - elemento;
  - cosa dice il design;
  - cosa fa l'app;
  - gravità.
- **Scelte già prese che non contano come scarti.** Sono quelle annotate nel piano: per esempio la barra a 256 px e la pagina di prova interna del lotto 7. Vanno elencate a parte, perché si veda che sono volute.
- **Esito.**
  - Un rapporto all'utente.
  - Le correzioni in un lotto di rifinitura, con le solite review prima del commit.
  - Uno scarto che si vuole tenere diventa una nota nel piano.

