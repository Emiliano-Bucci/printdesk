# Ritagliare un elemento sul foglio

Sul foglio composto si taglia una foto, una scansione o una pagina di PDF senza passare dall'editor, e il ritaglio si può sempre riaprire.

- **Tavole:** confermate dall'utente il 2026-12-23. `design/proposte-ux/componi/ritaglia.html` e `ritagliata.html`, con le `-scuro`; nel canvas Design, pagina «Componi un foglio», fila «Ritagliare».
- **Piano:** approvato dall'utente il 2026-12-23.
- **Branch:** `claude/ritaglio-sul-foglio`, da `main` @ 49c429d.
- I task continuano la numerazione di `composizione-foglio.md`: il catalogo delle schermate è lo stesso.

## Scelte confermate con le tavole
- Quello che resta non cambia misura né posto sul foglio.
- La parte tagliata non si perde: si riapre, si allarga o si toglie anche dopo aver salvato e riaperto.
- Il raddrizzamento a quattro angoli resta nell'editor.

## Come è fatto
- **Modello** (`composition.ts`): `Placed` ha in più `crop?: Rect`, la parte che si vede in frazioni della pagina (da 0 a 1), prima della rotazione. `width`, `height`, `cx` e `cy` restano quelli della parte visibile: guide, area stampabile, «Centra», «Riempi il foglio» e «Riporta dentro» funzionano senza cambiarli. Senza `crop` la pagina è intera, quindi i fogli già salvati si aprono come prima.
- **Un solo disegno** (`composeSheet.ts`, `useElementImage.ts`): una funzione comune limita il disegno alla parte visibile e ci disegna sotto la pagina intera, alla scala giusta. La usano stampa, anteprima e miniature. Nessuna copia ritagliata: il file resta uno, e la memoria è quella di oggi.
- **Mentre si ritaglia** il lavoro sta in una bozza fuori dalla composizione: «Applica» fa un passo solo di Annulla, «Annulla» ed Esc non lasciano traccia. Una bozza aperta non si perde: con «Chiudi» o passando a un altro foglio si applica.
- **Proporzioni:** si riusa `applyRatio` di `crop.ts`, in millimetri. «Originali» è la proporzione che l'elemento intero ha sul foglio.
- **Nessuna libreria nuova:** eventi puntatore come gli altri gesti, `Popover` e le molle già in uso.

## Task
- [x] T15 — Modello e geometria del ritaglio | file: src/lib/elementCrop.ts, src/lib/elementCrop.test.ts, src/lib/composition.ts, src/lib/crop.ts | dipende da: -
  - AC1: tagliando da un lato o da un angolo, a 0°, 90° e 12°, ogni punto rimasto sta nello stesso posto del foglio entro 0,01 mm → unit `ritaglio: quello che resta non si muove`
  - AC2: togliere il ritaglio riporta misura e posto di prima, anche dopo aver spostato, girato o ridimensionato l'elemento (scalato con lui) → unit `ritaglio: togliere e riprendere`
  - AC3: il ritaglio non esce dalla pagina e non scende sotto 5 mm per lato; un elemento già più piccolo resta com'è → unit `ritaglio: limiti`
  - AC4: con una proporzione scelta, trascinando la si mantiene; duplicando si copia anche il ritaglio → unit `ritaglio: proporzioni e copie`
- [x] T16 — Disegno, uguale a video e in stampa | file: src/lib/composeSheet.ts, src/lib/useElementImage.ts, src/screens/compose/ElementPicture.tsx, e2e/componi-resa.spec.ts | dipende da: T15
  - AC1: nel JPEG mandato a `print_page` una foto e una pagina PDF ritagliate, a 0°, 90° e 12°, hanno bordi e contenuto entro 0,2 mm dal modello, e fuori dal ritaglio non si vede niente → e2e `componi resa: ritaglio in millimetri`
  - AC2: anteprima e stampa coincidono entro un pixel dell'anteprima → e2e `componi resa: ritaglio uguale alla stampa`
  - AC3: con foto da 48 megapixel ritagliate e ingrandite resta aperta al massimo una foto intera per volta, entro `MAX_SHEET_PIXELS` e 12 MB → e2e `componi resa: foto e ritagli grandi`
  - INV1: un foglio senza ritagli dà lo stesso risultato di prima → le altre prove di `componi-resa.spec.ts` non cambiano
- [x] T17 — Salvataggio | file: src-tauri/src/archive/compositions.rs, e2e/componi-salva.spec.ts | dipende da: T15
  - AC1: salvato e riaperto, il ritaglio è lo stesso e si può ancora allargare; il file originale è intero, byte per byte → Rust `composition_keeps_crop`, e2e `componi: ritaglio salvato`
  - AC2: un ritaglio malformato, vuoto o fuori dalla pagina è rifiutato; un foglio senza ritaglio si salva e si apre come prima → Rust `composition_rejects_bad_crop`
- [x] T18 — Ritagliare sul foglio | file: src/screens/compose/, e2e/componi-ritaglio.spec.ts, e2e/design/componi-ritaglia*.spec.ts, docs/design/catalogo/componi.md, src/lib/catalogo.test.ts | tavole: ritaglia, ritagliata | dipende da: T16, T17
  - AC1: si apre dal pulsante «Ritaglia» o con doppio clic; si trascinano angoli e lati, o la foto dietro la cornice; Maiuscole tiene le proporzioni; Applica o Invio confermano, Annulla o Esc lasciano tutto com'era → e2e `ritaglio: con il mouse`
  - AC2: si fa tutto da tastiera: le maniglie si raggiungono con Tab e si muovono con le frecce, di 1 mm o 10 con Maiuscole; chiudendo, il fuoco torna sull'elemento → e2e `ritaglio: da tastiera`
  - AC3: proporzioni e millimetri scritti nel pannello cambiano la cornice entro i limiti → e2e `ritaglio: pannello`
  - AC4: applicare è un passo solo di Annulla; «Modifica il ritaglio» lo riapre com'era e «Togli» riporta la pagina intera → e2e `ritaglio: riaprire, togliere, annullare`
  - AC5: con «Chiudi» o cambiando foglio il ritaglio aperto si applica e si salva → e2e `ritaglio: non si perde`
  - AC6: «si stampa nitida» conta i pixel della sola parte visibile → e2e `ritaglio: nitidezza`
- [x] T19 — Animazioni, leggibilità e chiusura | file: src/screens/compose/, e2e/componi-animazioni.spec.ts, e2e/leggibilita/componi.spec.ts, e2e/aiuti/tappe.ts | dipende da: T18
  - AC1: cornice, velo e pannello compaiono con le molle in uso; con «Riduci movimento» subito; trascinando, la cornice segue il mouse senza ritardo → e2e `componi: animazioni`
  - AC2: in chiaro e in scuro il testo ha almeno 4,5:1 e il fuoco si vede → e2e `leggibilità componi`

## Verifiche
- Tavole confrontate in chiaro e in scuro con gli spec di `e2e/design/`, alla tolleranza dello 0,5%, lasciando fuori il contenuto del foglio.
- Durante il lavoro solo i test dell'area, con Node 22 e il lock e2e; la suite completa una volta alla fine.
- Prima di ogni commit una review severa del diff. Niente computer-use, niente IPP a mano, nessuna stampa vera senza un sì.
- Le quattro tavole entrano nel repo con T18, insieme alle loro voci di catalogo e agli spec che `catalogo.test.ts` richiede.

## Stato (2026-12-23)
- T15, T16 e T17: review fatta. Trovato e corretto un arrotondamento (`y` a -1e-16) che l'archivio avrebbe rifiutato, bloccando il salvataggio.
- Limite accettato: a video una foto si disegna dalla copia da 2400 pixel (`PREVIEW_LONG_SIDE`), quindi un ritaglio molto stretto e ingrandito può vedersi meno nitido di come si stampa. Dirlo è compito della riga «si stampa nitida», che conta i pixel veri.
- T18 e T19: review fatta. Corretto un passo di «Annulla» vuoto quando si tagliava e si tornava alla foto intera.
- Limite accettato: con tre o più foto molto ritagliate sul primo foglio, la miniatura salvata in Documenti può decodificarle di nuovo intere (due copie in cache, `pages.ts`). È lenta, non sbagliata.
- `elementCrop.ts` tiene `width` e `height` della parte visibile: chi sposta, gira o allinea un elemento non sa del ritaglio.

## Fuori dal piano
- Raddrizzare o correggere la prospettiva sul foglio.
- Ritagli non rettangolari.

## Autorizzazioni
- Commit e push di `claude/ritaglio-sul-foglio` in autonomia, a controlli verdi. `main` e l'installazione dell'app solo con un sì esplicito.
