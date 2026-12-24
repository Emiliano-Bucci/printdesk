# La barra del foglio, i menu a tre puntini ed Elimina

Nel foglio da comporre i comandi stanno in una barra bianca sotto quella del titolo, tutti con il testo. Quello che riguarda una cosa sola (una foto, un foglio, un documento) sta nel menu a tre puntini di quella cosa.

- **Tavole:** confermate dall'utente il 2026-12-24: `Foglio-Barra`, `-Menu`, `-Fogli`, `-Elimina`, `Recenti-Menu`, con le `-Scuro`. Entrano in `design/proposte-ux/` con T31.
- **Branch:** `claude/cambio-stampante`. I task continuano la numerazione di `cambio-stampante.md` e si fanno prima di T22: toccano le stesse schermate.

## Scelte confermate con le tavole
- **Barra:** a sinistra Chiudi, Aggiungi, Annulla, Ripeti; a destra il nome con le informazioni, poi Elimina. La barra del titolo tiene la pillola e la versione.
- **Menu di un elemento:** Ritaglia, Gira a sinistra, Gira a destra, Porta avanti, Porta dietro, Duplica, Togli dal foglio. Non sono più nella barra.
- **Menu di un foglio:** Sposta prima, Sposta dopo, Elimina il foglio. Il trascinamento resta.
- **Menu di un recente:** Modifica e stampa (solo le stampe), Mostra nel Finder, Elimina.
- **Elimina** chiede sempre, sposta nel Cestino del Mac e lascia Annulla, come nella pagina Documenti.
- **Versione** in alto a destra in ogni schermata, presa dal file di configurazione dell'app (`src-tauri/tauri.conf.json`).

## Come è fatto
- Un solo componente per i tre menu (`src/components/ActionMenu.tsx`), con la tastiera di quello di Aggiungi: i due condividono lo stesso hook.
- La domanda sul Cestino e l'avviso con Annulla escono da `DocumentsScreen.tsx` e servono anche il foglio e la Scrivania.
- Eliminare un foglio aperto ferma prima il salvataggio automatico: altrimenti il foglio si risalverebbe da solo come nuovo (`useSavedSheets.ts`).
- Durante la stampa la barra tiene Chiudi e il nome; il resto è spento.
- Nessuna libreria nuova.

## Task
- [x] T28 — Barra e versione | file: src/screens/compose/SheetBar.tsx, src/screens/compose/Compose.tsx, src/screens/compose/Stage.tsx, src/screens/Shell.tsx, src/components/Version.tsx, e2e/componi.spec.ts, e2e/componi-menu.spec.ts | dipende da: -
  - AC1: Chiudi, Aggiungi, Annulla e Ripeti hanno il testo e fanno quello di prima, anche da tastiera → e2e `barra del foglio: comandi`
  - AC2: a 960 px e con un nome lungo niente si sovrappone → e2e `barra del foglio: nomi lunghi`
  - AC3: la versione è quella dell'app, in ogni schermata, e non copre la pillola → e2e `versione`
- [x] T29 — Menu a tre puntini | file: src/components/ActionMenu.tsx, src/screens/compose/Stage.tsx, src/screens/compose/SheetStrip.tsx, src/screens/compose/AddMenu.tsx, e2e/componi-menu.spec.ts, e2e/componi-gesti.spec.ts, e2e/componi-ritaglio.spec.ts | dipende da: T28
  - AC1: ogni voce ha icona e testo e fa quello che faceva il pulsante → e2e `menu: elemento`, `menu: foglio`
  - AC2: frecce, Invio, Esc; il fuoco torna ai tre puntini → e2e `menu: da tastiera`
  - AC3: con un elemento sul bordo, o molto grande, i tre puntini e il menu restano nella finestra → e2e `menu: sul bordo`
- [x] T30 — Elimina dal foglio e dai Recenti | file: src/components/TrashQuestion.tsx, src/screens/DocumentsScreen.tsx, src/screens/compose/Compose.tsx, src/screens/DeskScreen.tsx, src/lib/useSavedSheets.ts, e2e/elimina.spec.ts | dipende da: T29
  - AC1: Elimina chiede; con il sì il documento va nel Cestino e si può annullare; con il no non cambia niente → e2e `elimina: dal foglio`, `elimina: dai recenti`
  - AC2: un foglio eliminato non ricompare per il salvataggio automatico → unit `useSavedSheets: eliminato`
  - AC3: un foglio mai salvato e vuoto non ha niente da eliminare: il pulsante è spento → e2e `elimina: foglio nuovo`
  - AC4: il foglio che si sta stampando non si elimina, e lo dice → e2e `elimina: durante la stampa`
- [ ] T31 — Tavole, movimento e leggibilità | file: design/proposte-ux/componi/, design/proposte-ux/recenti/, docs/design/catalogo/, e2e/design/, e2e/leggibilita/ | dipende da: T30, insieme a T27
  - AC1: le tavole del foglio e dei Recenti nel repo seguono il disegno nuovo, in chiaro e in scuro → e2e `e2e/design/componi-*`
  - AC2: menu con le molle in uso, subito con «Riduci movimento»; testo ad almeno 4,5:1 → e2e `animazioni`, `leggibilità`

## Verifiche
Come in `cambio-stampante.md`: prove dell'area durante il lavoro, review severa prima di ogni commit, suite completa una volta alla fine.
