# Cambiare stampante

PrintDesk ricorda più stampanti e si passa dall'una all'altra dalla pillola, dalla Scrivania o dalla pagina Stampanti, senza chiudere quello che si sta facendo.

- **Tavole:** confermate dall'utente il 2026-12-24. Canvas Design, pagina «Cambiare stampante»: `Stampanti-Insieme`, `-Insieme-Cambia`, `-Insieme-Fuori`, `-Insieme-Intero`, `Stampanti-A` (il riquadro della pillola), `-Aggiungi`, `-Altra`, `-Pagina`, con le `-Scuro`. `Stampanti-B` e `-Vicina` sono superate da `-Insieme*`.
- **Piano:** approvato dall'utente il 2026-12-24, comprese le due differenze dalle tavole.
- **Branch:** `claude/cambio-stampante`, da `main` @ a26992b.
- I task continuano la numerazione di `ritaglio-foglio.md`.

## Scelte confermate con le tavole
- La pillola dice lo stato ed è uguale ovunque; la fascia sta solo sulla Scrivania e dice quale stampante e quanto inchiostro. L'elenco è lo stesso.
- Durante una stampa o una scansione non si cambia.
- «HP 302» e la stima delle pagine solo con quelle cartucce.
- A schermo intero lo spazio dei pulsanti della finestra si chiude.

## Differenze dalle tavole, approvate con il piano
- **Parole.** Le tavole dicono «non è su questa rete». L'app non può saperlo: una stampante spenta e una lontana si comportano allo stesso modo. Si scrive «Casa non risponde. Qui c'è HP Envy 6000» e, nell'elenco, «non trovata».
- **Senza un nome scelto** la stampante si chiama con il suo modello, e la seconda riga della fascia è l'indirizzo. Quella di oggi parte così: «Casa» si scrive con «Rinomina».

## Come è fatto
- **Elenco** (`storage.ts`): `printdesk.printers` tiene le stampanti e quale è in uso. Quella salvata oggi in `printdesk.printer` ci entra al primo avvio, senza cercarla di nuovo. Ultimo stato, capacità e scanner si ricordano per stampante; il fronte/retro lo è già.
- **Il lavoro aperto resta.** Oggi `App.tsx` rimonta tutta la `Shell` con un'altra stampante: un documento o un foglio aperto si chiuderebbe. La `Shell` resta montata e ripartono da capo solo gli hook della stampante (stato, capacità, senza bordi, scanner, dettagli, fronte/retro). Le scelte di stampa che la nuova non ha tornano a quelle che ha.
- **Una stampa da riprendere resta della sua stampante.** Oggi `usePrintRun` riprende su quella in uso: dopo un cambio finirebbe metà su una e metà sull'altra. Il lavoro tiene la sua, e «Riprendi» aspetta che si torni a lei, dicendolo.
- **Lo stato delle altre** si cerca solo aprendo un elenco: prima mDNS, poi una lettura sola di stato per quelle trovate, con il comando e il backoff che ci sono già, al massimo una volta al minuto. Con l'elenco o la pagina Stampanti aperti la ricerca in rete si ripete ogni minuto, così una stampante accesa dopo compare; lo stato no, si chiede una volta sola: la porta 631 della HP si blocca. Se la lettura non riesce si scrive «in rete», non «pronta».
- **Un indirizzo non è una stampante.** Da un'altra persona lo stesso 192.168.1.20 può essere di un'altra stampante. Se l'uuid letto non è quello ricordato, l'app la tratta come non trovata e non ci stampa.
- **Cartucce.** Il numero si legge dal canale HP (`maintenance.rs`, porta 80, facoltativo), una volta per stampante, e si ricorda. Finché non c'è, vale 302 solo per le OfficeJet 3830. Con un altro numero, o nessuno, niente stima né nome.
- **Schermo intero.** `isFullscreen` e il ridimensionamento della finestra, dalle API di Tauri già in uso; nessun codice Rust.
- **Nessuna libreria nuova:** `Popover`, `Dialog`, `Unfold` e le molle già in uso. Un solo componente per l'elenco, usato da pillola, fascia e pagina.

## Task
- [x] T20 — Più stampanti ricordate | file: src/lib/storage.ts, src/lib/storage.test.ts, src/lib/usePrinters.ts, src/lib/usePrinters.test.ts | dipende da: -
  - AC1: la stampante salvata da una versione precedente è la prima dell'elenco ed è in uso → unit `stampanti: da una a più`
  - AC2: aggiungere, rinominare, togliere e scegliere restano dopo il riavvio; la stessa stampante (uuid) non entra due volte e aggiorna l'indirizzo → unit `stampanti: elenco`
  - AC3: stato, capacità e scanner di una non si vedono con un'altra; togliendola si cancellano → unit `stampanti: ricordi separati`
  - AC4: dati salvati rovinati non bloccano l'avvio → unit `stampanti: dati rovinati`
- [x] T21 — Cambiare senza chiudere il lavoro | file: src/App.tsx, src/screens/Shell.tsx, src/lib/usePrinterStatus.ts, src/lib/useCapabilities.ts, src/lib/useBorderless.ts, src/lib/useScanner.ts, src/lib/usePrinterDetails.ts, src/lib/useDuplexSetup.ts, src/lib/usePrintRun.ts, i loro test, e2e/stampanti.spec.ts | dipende da: T20
  - AC1: con un documento ritagliato nell'editor, o un foglio in composizione, cambiando stampante tutto resta com'era e la stampa va alla nuova → e2e `stampanti: il lavoro resta`
  - AC2: una risposta della vecchia arrivata dopo il cambio non tocca la nuova → unit in ogni hook, `cambio stampante`
  - AC3: carta o qualità che la nuova non ha tornano a una scelta valida, prima di poter stampare → e2e `stampanti: scelte valide`
  - AC4: una stampa da riprendere non parte su un'altra stampante; tornando alla sua, riprende dal foglio giusto → unit `usePrintRun: riprende sulla sua stampante`, e2e `stampanti: riprendere`
  - AC5: durante stampa e scansione il cambio è bloccato e dice perché → e2e `stampanti: bloccato`
  - AC6: se all'indirizzo risponde un'altra stampante (uuid diverso) non si stampa → unit `usePrinterStatus: un'altra allo stesso indirizzo`
- [x] T22 — Le altre stampanti in rete | file: src/lib/useNearby.ts, src/lib/useNearby.test.ts, src/lib/usePrinterStatus.ts | dipende da: T20
  - AC1: niente richieste a elenco chiuso; aprendolo, una ricerca e al massimo una lettura di stato per stampante al minuto → unit `vicine: poche richieste`
  - AC2: pronta, in rete, con un problema e non trovata si distinguono → unit `vicine: stati`
  - AC3: se quella in uso non risponde e ce n'è un'altra, si propone prima una già conosciuta → unit `vicine: proposta`
- [x] T23 — Pillola e fascia | file: src/components/StatusPill.tsx, src/components/PrinterSwitcher.tsx, src/components/PrinterStrip.tsx, src/screens/DeskScreen.tsx, src/lib/statusView.ts, e2e/stampanti.spec.ts, e2e/pillola.spec.ts, e2e/scrivania.spec.ts | tavole: insieme, insieme-cambia, insieme-fuori, pillola, altra | dipende da: T21, T22
  - AC1: si cambia dalla pillola in ogni schermata e dalla fascia sulla Scrivania; le due dicono sempre la stessa stampante → e2e `stampanti: dalla pillola`, `stampanti: dalla fascia`
  - AC2: tutto da tastiera; Esc chiude e il fuoco torna al pulsante → e2e `stampanti: da tastiera`
  - AC3: quando quella in uso non risponde e ce n'è un'altra, la fascia diventa l'avviso con «Usa questa»; se non ce n'è, resta la fascia di oggi con «Riprova ora» → e2e `stampanti: su un'altra rete`
  - AC4: nomi lunghi non rompono pillola, fascia ed elenco, a 960 e a 1120 px → e2e `stampanti: nomi lunghi`
- [x] T24 — Aggiungere, e la pagina Stampanti | file: src/screens/AddPrinter.tsx, src/screens/SearchScreen.tsx, src/screens/PrinterScreen.tsx, src/screens/Trouble.tsx, src/components/Sidebar.tsx, e2e/stampanti.spec.ts, e2e/printer.spec.ts, e2e/ricerca.spec.ts | tavole: aggiungi, pagina | dipende da: T23
  - AC1: «Aggiungi» cerca in un riquadro sopra la finestra, accetta anche un indirizzo, dà un nome e poi «Solo aggiungi» o «Aggiungi e usa» → e2e `stampanti: aggiungere`
  - AC2: la ricerca a tutto schermo resta solo al primo avvio, senza stampanti → e2e `ricerca`
  - AC3: si rinomina e si toglie dalla pagina; togliere chiede conferma, e tolta quella in uso si passa a un'altra, o alla ricerca se non ce ne sono → e2e `stampanti: rinominare e togliere`
- [x] T25 — Cartucce giuste | file: src/lib/describe.ts, src/lib/printOptions.ts, src/screens/PrinterScreen.tsx, src/components/StatusPill.tsx, src/screens/editor/panels/PrintRows.tsx, i loro test, e2e/cartucce.spec.ts | dipende da: T23, T24
  - AC1: con le 302 tutto resta come oggi → le prove attuali di `cartucce.spec.ts` e `describe.test.ts`
  - AC2: con altre cartucce, o sconosciute, restano le percentuali e l'avviso del 20%, senza «HP 302» né pagine, anche nello scontrino dell'editor → unit `cartucce: altre`, e2e `cartucce: un'altra stampante`
- [x] T26 — Schermo intero | file: src/lib/fullscreen.ts, src/components/Sidebar.tsx, src/screens/editor/DocHead.tsx, src/screens/compose/, e2e/barra.spec.ts | tavola: insieme-intero | dipende da: T24
  - AC1: a schermo intero le voci partono a 12 px dall'alto e nell'editor «Chiudi» va a sinistra (nel foglio sta già nella sua barra, docs/plans/barra-foglio.md); uscendo torna lo spazio → e2e `barra: schermo intero`
- [x] T27 — Tavole, movimento e chiusura | file: design/proposte-ux/stampanti/, design/proposte-ux/cp/scrivania*.html, design/proposte-ux/cp/stampante*.html, docs/design/catalogo/, src/lib/catalogo.test.ts, e2e/design/, e2e/leggibilita/, e2e/animazioni.spec.ts | dipende da: T25, T26
  - AC1: le tavole nuove sono nel repo con voce di catalogo e spec, in chiaro e in scuro, entro lo 0,5% → e2e `e2e/design/stampanti-*`
  - AC2: le tavole di Scrivania e Stampante già nel repo seguono il disegno nuovo; il canvas non si tocca → e2e `e2e/design/cp-scrivania*`, `cp-stampante*`
  - AC3: elenco, fascia e avviso si aprono con le molle in uso, e subito con «Riduci movimento» → e2e `animazioni`
  - AC4: testo ad almeno 4,5:1 e fuoco visibile, in chiaro e in scuro → e2e `leggibilità stampanti`

## Verifiche
- Durante il lavoro solo i test dell'area, con Node 22 e il lock e2e; la suite completa una volta alla fine.
- Prima di ogni commit una review severa del diff.
- Niente computer-use, niente IPP a mano, nessuna stampa vera senza un sì. Le altre stampanti si provano con `mockIPC` e finti server.
- Una stampante di un'altra marca non si può provare dal vero qui: resta da provare la prima volta che ne capita una.

## Fuori dal piano
- Scegliere la stampante da sola in base alla rete Wi-Fi.
- Stampanti che accettano solo IPPS, o senza JPEG.
- Fronte/retro automatico per chi ce l'ha: resta quello manuale di oggi.

## Autorizzazioni
- Commit e push di `claude/cambio-stampante` in autonomia, a controlli verdi. `main` e l'installazione dell'app solo con un sì esplicito.
- push branch claude/cambio-stampante: sì
