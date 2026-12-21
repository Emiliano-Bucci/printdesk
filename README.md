# PrintDesk

App per la HP OfficeJet 3833 che funziona senza software né cloud HP: stato, inchiostro,
stampa e scansione via IPP, eSCL e mDNS. Tauri 2, React, TypeScript, Panda CSS e Rust.

Il piano a tappe è in [docs/PIANO.md](docs/PIANO.md); i disegni di riferimento in `design/`.

## Avvio

Servono Node 22, pnpm 10, Rust (rustup) e Xcode.

```bash
pnpm install
pnpm tauri dev
```

## Prove

```bash
pnpm test              # logica dell'interfaccia (vitest)
pnpm test:rust         # IPP, lavori, coda, eSCL, PDF, archivio, mDNS, indirizzi e la finta stampante (cargo test)
pnpm test:e2e          # tipi di e2e/, poi interfaccia in WebKit e Chromium con un finto backend (Playwright)
pnpm test:e2e:update   # rigenera gli screenshot di riferimento dopo un cambio voluto
```

**e2e dell'interfaccia** (`e2e/`). Vite parte in modalità `e2e` e al posto di Tauri
risponde `src/e2e/mockBackend.ts` (`mockIPC`), con gli scenari nominati di
`src/e2e/scenarios.ts`: `pronta`, `carta-finita`, `coperchio-aperto`, `carta-inceppata`,
`inchiostro-basso`, `in-stampa`, `carta-finita-in-stampa`, `non-risponde`,
`nuovo-indirizzo`, `nessuna-stampante`, `stampa-rifiutata`, `alimentatore-vuoto`,
`alimentatore-inceppato`, `risparmio-energetico`, `risparmio-da-leggere`, `archivio`.
Il test sceglie lo scenario con `openApp(page, { scenario })` e lo cambia a metà con
`setScenario`. Il finto backend scansiona anche: `start_scan` manda l'avanzamento sul
`Channel`, salva nell'archivio finto e restituisce la scansione, e `holdJobs` la tiene
ferma su una pagina come tiene fermi i lavori di stampa.
Il finto backend serializza le richieste come la coda vera (anche la preparazione della
scansione e l'attesa di ogni pagina, che tengono la coda) e conta le pagine
mandate (misure e peso dei JPEG), gli annullamenti e i comandi sconosciuti: alla fine di
ogni test (fixture automatica in `e2e/fixtures.ts`) non devono esserci comandi sconosciuti
né pagine sovrapposte. I test importano `test` ed `expect` da `./fixtures`, non da
`@playwright/test`. La misura degli spostamenti del layout usa `layout-shift` in Chromium.
In tutti e due i browser segue anche le posizioni, fotogramma per fotogramma, e riconosce
titoli e pulsanti rimontati da React. Ogni test vuole zero spostamenti, e la misura ha le
sue prove in `e2e/screens/misura.spec.ts`. Niente attese fisse: `settle` aspetta la fine delle
animazioni, `waitForCalls` un certo numero di richieste al finto backend.
Gli screenshot di riferimento stanno in `e2e/__screenshots__/<sistema>/<motore>/` e vanno
nel repo. Quelli di oggi sono di macOS (`darwin`): su un altro sistema vanno generati con
`pnpm test:e2e:update`.
Il mock entra solo con il server di sviluppo in modalità `e2e`. `vite build --mode e2e`
si ferma con un errore, e il build di produzione non lo contiene.

Per guardare l'app con il finto backend nel browser:

```bash
pnpm exec vite --mode e2e --port 1430
```

e aprire `http://localhost:1430` (scenario `pronta`; un altro con
`window.__e2e.setScenario("carta-finita")` dalla console).

**Finta stampante in Rust** (`src-tauri/src/test_support/`). `fake_http.rs` è un server HTTP
in-process che non sa niente di IPP: passa ogni richiesta a un handler e conta quante sono
in lavorazione insieme. `fake_printer.rs` è l'handler IPP (Get-Printer-Attributes,
Print-Job, Get-Job-Attributes, Cancel-Job), con guasti programmabili: IPP tagliato, pagina
web al posto dell'IPP, errori HTTP, corpo interrotto, connessione chiusa, silenzio, un corpo
qualsiasi, lavoro accettato e risposta persa. `printer_tests.rs` prova l'app contro di lei
attraverso gli stessi metodi dei comandi Tauri (`AppState`), compresa la coda: mai due
richieste insieme. I finti scanner eSCL delle prove di `escl` sono altri handler: con il
`Router` di `fake_http.rs` stampante e scanner stanno sullo stesso server, scelti dal
percorso, come sulla OfficeJet vera.

Il client HTTP non segue i reindirizzamenti, perché un 3xx è un errore. Le risposte si
leggono con un tetto (`http::read_body`, 1 MiB per le risposte IPP): `Content-Length` si controlla
prima di leggere e i byte durante la lettura. Il parser IPP regge risposte tagliate,
manomesse, con lunghezze false o valori ripetuti, senza panic e senza allocare in base
alle lunghezze dichiarate.

Prove dal vivo con la stampante in rete: cercano con mDNS, leggono lo stato via IPP e fanno
una scansione di prova a 75 dpi in grigi dal vetro (il PDF finisce nella cartella temporanea):

```bash
cd src-tauri && cargo test -- --ignored --nocapture
```

## Release (macOS)

```bash
pnpm build:mac
```

Costruisce il pacchetto `src-tauri/target/release/bundle/macos/PrintDesk.app` e ne controlla la
firma con `scripts/check-macos-bundle.sh` (da solo: `pnpm check:mac-bundle`). Per installarlo,
con PrintDesk chiusa, si sostituisce l'app vecchia (`ditto` sopra un'app esistente unirebbe le
cartelle):

```bash
rm -rf /Applications/PrintDesk.app
```

```bash
ditto src-tauri/target/release/bundle/macos/PrintDesk.app /Applications/PrintDesk.app
```

**Firma.** `tauri.conf.json` chiede la firma ad-hoc dell'intero pacchetto (`signingIdentity: "-"`,
con hardened runtime). Senza, resta solo la firma del linker: l'Info.plist non è legato all'app,
macOS non chiede il permesso Rete locale e PrintDesk non trova la stampante. Il controllo
verifica che l'identità sia `com.printdesk.app`, che l'Info.plist sia legato, che ci sia
l'hardened runtime e che `codesign --verify --strict --deep` passi.

**Permesso Rete locale.** Al primo avvio macOS chiede di trovare dispositivi sulla rete locale:
va consentito. Se non lo chiede, o è stato negato: Impostazioni di Sistema → Privacy e
sicurezza → Rete locale → PrintDesk. Con la firma ad-hoc l'identità dell'app è il suo cdhash:
ogni nuova build è un'app nuova per macOS, che chiede di nuovo il permesso e può lasciare voci
vecchie in quell'elenco.

**Su un altro Mac.** Copiata senza quarantena, l'app parte. Con la quarantena (scaricata,
passata con AirDrop) Gatekeeper la blocca: si apre comunque da Impostazioni di Sistema →
Privacy e sicurezza → "Apri comunque". Per aprirla senza blocchi servono un certificato
Developer ID e la notarizzazione: `APPLE_SIGNING_IDENTITY` (che prevale sulla config) più le
variabili di notarizzazione di Tauri. Un certificato autofirmato dà almeno un'identità stabile
tra una build e l'altra.

## Struttura

- `src-tauri/src/ipp.rs`: codifica e decodifica dei messaggi IPP.
- `src-tauri/src/discovery.rs`: ricerca mDNS dei servizi `_ipp._tcp` e `_uscan._tcp`.
- `src-tauri/src/endpoint.rs`: la destinazione (host, porta e percorso di IPP o eSCL) e
  tutte le regole sugli indirizzi: solo la rete di casa.
- `src-tauri/src/http.rs`: il trasporto HTTP, uguale per IPP e eSCL (client, invio,
  lettura del corpo con un tetto).
- `src-tauri/src/printer.rs`: invio IPP, `Get-Printer-Attributes` e traduzione dello stato.
- `src-tauri/src/capabilities.rs`: formati, tipi di carta, qualità e colore dichiarati.
- `src-tauri/src/jobs.rs`: `Print-Job` con una pagina JPEG, `Get-Job-Attributes`, `Cancel-Job`.
- `src-tauri/src/queue.rs`: la coda del dispositivo, una richiesta per volta, condivisa da
  IPP ed eSCL.
- `src-tauri/src/escl.rs`: scanner eSCL (capacità, stato, lavori di scansione).
- `src-tauri/src/activity.rs`: stampa e scansione si escludono; la scansione in corso, una alla volta,
  con il suo annullamento.
- `src-tauri/src/ledm.rs`: il canale di gestione HP (porta 80), per il risparmio energetico
  che IPP ed eSCL non dicono.
- `src-tauri/src/xml.rs`: lettura prudente dell'XML delle risposte eSCL.
- `src-tauri/src/pdf.rs`: PDF con le pagine JPEG dello scanner.
- `src-tauri/src/archive.rs`: archivio delle scansioni nella cartella dati dell'app (`scans/`).
- `src/lib/describe.ts`: dallo stato IPP alle parole dell'interfaccia (Pronta., Serve carta., …).
- `src/lib/pages.ts`: PDF (pdf.js) e foto trasformati in JPEG della misura del foglio.
- `src/lib/printOptions.ts`: opzioni di stampa validate su quello che la stampante dichiara.
- `src/lib/printRun.ts`: il giro di stampa, una pagina alla volta (vedi sotto).
- `src/lib/scan.ts`, `src/lib/useScanner.ts`: impostazioni e avanzamento della scansione.
- `src/lib/useArchive.ts`: l'archivio delle scansioni (elenco, apri, Finder, elimina).
- `src/lib/useFeederStatus.ts`: fogli nell'alimentatore, riletti mentre Scansione è aperta.
- `src-tauri/src/test_support/`: finto server HTTP e finta stampante IPP per i test.
- `src/screens/`: schermate Ricerca, Stato, Stampa, Scansione e Archivio. `Sections.tsx` le
  tiene insieme: durante una stampa o una scansione la stampante non si cambia (né a mano
  né con il nuovo indirizzo ritrovato in rete, che aspetta la fine del lavoro), e stampa e
  scansione non partono insieme.
- `src/e2e/` ed `e2e/`: finto backend e test Playwright (vedi Prove).

## Note sulla stampante

- Il server IPP della OfficeJet non risponde se le intestazioni HTTP sono in minuscolo
  (`content-type`): il client usa `Content-Type`. Ha anche pochi posti per le connessioni,
  per questo l'app fa una richiesta alla volta e non tiene connessioni aperte.
- `media-ready` non è supportato: la carta si deduce da `printer-state-reasons`
  (`media-empty`) e da `media-default`.
- Lo scanner eSCL risponde sulla porta 8080, percorso `eSCL`, e accetta le stesse regole:
  una richiesta alla volta, condivisa con IPP. Non ha 150 dpi (75, 100, 200, 300, 600 e,
  dal vetro, 1200). I dettagli del protocollo osservati sono in testa a `escl.rs`.

## Come stampa

- La OfficeJet non legge i PDF e accetta un solo documento per lavoro. Ogni pagina diventa
  un JPEG a 300 dpi già della misura del foglio (ruotato se l'orientamento non coincide) e
  parte come lavoro a sé, solo quando il precedente è finito. Le copie ripetono il giro:
  1-2-3, 1-2-3.
- Tutte le pagine si preparano prima di usare la carta, così un PDF rotto si scopre subito.
- Limiti: JPEG fino a 12 MB per pagina (`jpeg-k-octets-supported`, la qualità scende finché
  ci sta), file fino a 200 MB, al massimo 100 pagine, immagini fino a 100 megapixel.
- La pagina arriva al comando `print_page` come corpo binario (4 byte di lunghezza,
  intestazione JSON, JPEG), senza passare per JSON.
