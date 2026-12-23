# Componi un foglio

Si sceglie un formato, si mettono sul foglio foto, pagine di PDF e scansioni, si sistemano con il mouse e si stampa quello che si vede.

- **Tavole:** confermate dall'utente il 2026-12-22. Stanno in `design/proposte-ux/componi/` (13 schermate, chiare e `-scuro`) e nel canvas Design, pagina «Componi un foglio».
- **Piano:** approvato dall'utente il 2026-12-22.
- **Base:** il redesign completo, `claude/contro-proposta` @ 8ffaa54, portato qui con un merge locale il 2026-12-22. L'utente ha detto di partire senza aspettare l'unione in `main`; se il redesign cambia ancora prima di allora, il branch si riallinea.
- **Palette:** le tavole sono in Argilla e pino, come l'app. Disposizione e funzioni sono quelle confermate.

## Scelte dell'utente (2026-12-22)
- Si apre dalla Scrivania («Componi un foglio») e dall'editor («Componi», con le pagine già aperte).
- Si salva da sola in Documenti e si riapre modificabile.
- Più fogli per composizione, tutti dello stesso formato.
- Niente testo libero per ora.
- Recenti della Scrivania: proposta B, «schede larghe» (`design/proposte-ux/recenti/b.html` e `b-scuro.html`). Due per riga, quattro in tutto, ognuna con sfondo, bordo e i suoi pulsanti; il nome va su due righe.

## Come è fatta
- **Modello in millimetri** (`src/lib/composition.ts`): formato, verso, fogli. Ogni elemento ha sorgente, pagina, centro, larghezza, altezza e angolo; l'ordine nell'elenco è l'ordine di sovrapposizione. Ogni elemento ha un `kind`, così il testo si potrà aggiungere senza cambiare i salvataggi.
- **Un solo disegno per anteprima e stampa** (`src/lib/composeSheet.ts`): lo stesso codice disegna il foglio a video (pochi dpi) e per la stampa (300 dpi, entro `MAX_SHEET_PIXELS`). Maniglie e guide sono uno strato sopra, mai nel disegno.
- **Millimetri veri sulla carta:** oggi `jobs.rs` manda il foglio intero con `print-scaling: fit`, e la stampante lo rimpicciolisce per farlo stare nei margini. La composizione manda solo l'area stampabile, che la stampante non deve più ridurre. Per questo servono i margini dichiarati, che oggi le capacità non espongono.
- **Memoria:** una sorgente alla volta, ridotta alla misura che occupa sul foglio e chiusa appena disegnata. Restano i limiti di `pages.ts` (200 MB, 100 megapixel); i file sono fino a 100.
- **Archivio a file, senza database:** `composizioni/<id>/` con `composizione.json`, le copie delle sorgenti e la miniatura, più una voce in `index.json`.
- **Si riusa:** `openDocument`, `measure` e i limiti (`pages.ts`), la ricerca dei bordi (`edges.ts`), `scanTemp` (`useScanner.ts`), `planSheets` e `runPrint` (`printRun.ts`), le righe del pannello Stampa (`PrintPanel.tsx`, da estrarre in un file comune senza cambiarle), gli avanzamenti di stampa (`parts.tsx`), la fascia `Band`.
- **Nessuna libreria nuova.** I gesti usano gli eventi puntatore, come `CropStage`. Konva e react-moveable sono stati scartati: il primo porta un secondo motore di disegno, che può divergere dalla stampa; il secondo copre solo le maniglie, che qui sono poche. Le animazioni sono quelle del redesign: `Popover`, `Unfold` e `Dialog` di `src/components/Reveal.tsx`, con le molle di `src/lib/motion.ts`.

## Task
- [x] T1 — Modello e geometria in millimetri | file: src/lib/composition.ts, src/lib/composition.test.ts | dipende da: -
  - AC1: spostare, ridimensionare da un angolo (anche con l'elemento ruotato) e ruotare danno le misure attese; l'angolo opposto resta fermo e le proporzioni restano, se bloccate → unit `composizione: spostare, ridimensionare, ruotare`
  - AC2: duplicare, eliminare, avanti e dietro cambiano solo l'elemento scelto e il suo posto → unit `composizione: ordine e copie`
  - AC3: per un elemento ruotato si sa di quanti millimetri esce dall'area stampabile, lato per lato; «Riporta dentro» lo fa rientrare, rimpicciolendolo solo se è troppo grande → unit `composizione: fuori area`
- [x] T2 — Annulla e ripeti | file: src/lib/history.ts, src/lib/history.test.ts | dipende da: T1
  - AC1: un gesto intero è un passo solo; dopo un cambio nuovo «Ripeti» si svuota; si tengono al massimo 100 passi → unit `storia: un gesto, un passo`
- [x] T3 — Guide di allineamento | file: src/lib/guides.ts, src/lib/guides.test.ts | dipende da: T1
  - AC1: entro 6 pixel a video l'elemento si aggancia a bordi, area stampabile e centro del foglio, e a bordi e centri degli altri elementi; vince la guida più vicina → unit `guide: aggancio`
  - AC2: con Cmd premuto non si aggancia; la rotazione scatta a 0, 90, 180 e 270 entro 2°, e di 15° in 15° con Maiuscole → unit `guide: scatti`
- [x] T4 — Margini della stampante e pagina 1:1 | file: src-tauri/src/capabilities.rs, src-tauri/src/borderless.rs, src/api/printer.ts, src/lib/printOptions.ts e i loro test | dipende da: -
  - AC1: le capacità danno i quattro margini non nulli dichiarati, anche diversi fra loro; se mancano valgono 3 mm → Rust `margins_from_capabilities`
  - AC2: l'area stampabile segue formato, verso e senza bordi → unit `area stampabile`
  - INV1: la richiesta di stampa dell'editor e della fotocopia resta identica → Rust, i test di `jobs.rs` non cambiano
- [x] T5 — Disegno del foglio | file: src/lib/composeSheet.ts, src/lib/pages.ts, e2e/componi-resa.spec.ts, e2e/fixtures.ts | dipende da: T1, T4
  - AC1: nel JPEG mandato a `print_page`, riportato in millimetri, gli angoli di una foto e di una pagina PDF a 0°, 90° e 12° distano al massimo 0,2 mm dal modello → e2e `componi resa: millimetri`
  - AC2: anteprima e stampa dello stesso foglio danno gli stessi angoli entro un pixel dell'anteprima → e2e `componi resa: anteprima uguale alla stampa`
  - AC3: un foglio orizzontale e uno con margini diversi rispettano la stessa tolleranza → e2e `componi resa: verso e margini`
  - AC4: con quattro foto da 48 megapixel è aperta al massimo una foto intera per volta, il foglio resta entro `MAX_SHEET_PIXELS` e il JPEG entro 12 MB → e2e `componi resa: foto grandi`
- [x] T6 — Archivio delle composizioni | file: src-tauri/src/archive/compositions.rs, src-tauri/src/archive.rs, src-tauri/src/commands/archive.rs, src-tauri/src/lib.rs, src/api/archive.ts, src/e2e/mockBackend.ts | dipende da: T1
  - AC1: salvata e riletta, la composizione ha gli stessi dati e le sorgenti byte per byte → Rust `composition_round_trip`
  - AC2: un salvataggio interrotto lascia intera la versione di prima → Rust `composition_save_is_atomic`
  - AC3: percorsi, collegamenti simbolici e dati troppo grandi o malformati sono rifiutati → Rust `composition_rejects_bad_input`
  - INV1: rinomina, Cestino e spazio occupato valgono anche per le composizioni; la pulizia delle stampe vecchie non le tocca → Rust `composition_in_index`
- [x] T7 — Schermata, foglio vuoto e colonna dei fogli | file: src/screens/compose/, src/App.tsx, e2e/componi.spec.ts, e2e/design/componi-*.spec.ts | tavole: vuoto, stampa | dipende da: T2, T5
  - AC1: dal foglio vuoto si aggiunge un file, trascinandolo o scegliendolo, e compare sul foglio → e2e `componi: primo elemento`
  - AC2: si aggiungono, scelgono, spostano ed eliminano fogli; cambiare formato o verso tiene gli elementi e avvisa se escono → e2e `componi: fogli e formato`
- [x] T8 — Gesti, tastiera e pannello Elemento | file: src/screens/compose/, e2e/componi-gesti.spec.ts | tavole: elemento, ruota, piu-elementi, fuori-area | dipende da: T3, T7
  - AC1: trascinare, ridimensionare e ruotare con il mouse cambia le misure del pannello, e «Annulla» le riporta com'erano → e2e `componi: gesti`
  - AC2: da tastiera: Tab sceglie, frecce spostano di 1 mm (10 con Maiuscole), Canc elimina, Cmd+D duplica, Esc deseleziona, Cmd+Z e Maiusc+Cmd+Z; dentro un campo i tasti restano del campo → e2e `componi: tastiera`
  - AC3: un elemento fuori area mostra la fascia con i millimetri e «Riporta dentro»; la stampa resta possibile → e2e `componi: fuori area`
- [x] T9 — Aggiungere pagine di PDF e documenti salvati | file: src/screens/compose/, e2e/componi-aggiungi.spec.ts | tavole: aggiungi, aggiungi-pdf, aggiungi-documento | dipende da: T7
  - AC1: le pagine scelte vanno insieme sul foglio senza sovrapporsi, o una per foglio; un file di una pagina entra senza domande → e2e `componi: pagine di un PDF`
  - AC2: un documento dell'archivio entra sul foglio; un file illeggibile, protetto o troppo grande dice perché e il foglio resta com'era → e2e `componi: documenti ed errori`
- [x] T10 — Aggiungere una scansione | file: src/screens/compose/, e2e/componi-scansione.spec.ts | tavole: aggiungi-scansione, aggiungi-scansione-fatta | dipende da: T7
  - AC1: la scansione dal vetro arriva ritagliata ai bordi e alla sua misura vera; senza bordi trovati arriva intera, e lo dice → e2e `componi: scansione`
  - AC2: dall'alimentatore ogni pagina diventa un elemento; annullare o un errore non cambiano il foglio → e2e `componi: alimentatore e annulla`
- [x] T11 — Stampa | file: src/lib/usePrintRun.ts, src/screens/compose/, e2e/componi-stampa.spec.ts | tavola: stampa | dipende da: T5, T7
  - AC1: due fogli in due copie, con fronte e retro, mandano a `print_page` le pagine nell'ordine di `planSheets`; pausa, ripresa e annulla funzionano come nell'editor → e2e `componi: stampa`
  - INV1: le stampe dell'editor e della fotocopia non cambiano → e2e, `print.spec.ts` e `copy-run.spec.ts` restano verdi
- [x] T12 — Salvataggio automatico e ripresa | file: src/lib/useComposition.ts, src/screens/DocumentsScreen.tsx, src/screens/compose/, e2e/componi-salva.spec.ts | dipende da: T6, T8
  - AC1: dopo una modifica si salva entro un secondo e prima di chiudere; riaperta da Documenti ha gli stessi elementi, ancora spostabili → e2e `componi: salva e riapri`
  - AC2: se il salvataggio fallisce lo dice, non perde il lavoro aperto e riprova alla modifica dopo; un foglio mai riempito non si salva → e2e `componi: salvataggio non riuscito`
- [x] T13 — Ingressi dalla Scrivania e dall'editor | file: src/screens/DeskScreen.tsx, src/screens/editor/Preview.tsx, e2e/componi-ingressi.spec.ts | tavole: scrivania, editor, recenti/b | dipende da: T9, T12
  - AC1: la scheda della Scrivania apre un foglio vuoto; una composizione fra i Recenti si riapre → e2e `componi: dalla Scrivania`
  - AC2: «Componi» nell'editor porta le pagine non escluse, con ritagli e rotazioni (`withCrops`, `shownTurns` e `pageImage` di `pages.ts`) → e2e `componi: dall'editor`
  - AC3: i Recenti sono schede larghe come la tavola B: quattro, due per riga, con i pulsanti su ogni scheda dentro il bordo e il nome intero fino a due righe; Ristampa così, Modifica e stampa e l'apertura di una scansione funzionano come prima → e2e `componi: recenti a schede larghe`
  - I Recenti nelle tavole `cp/scrivania*` e `componi/scrivania*` sono ancora quelli vecchi: per quel riquadro vale `recenti/b`, e gli spec di design della Scrivania si aggiornano con lui
- [x] T14 — Animazioni, transizioni e leggibilità | file: src/screens/compose/, e2e/leggibilita/componi.spec.ts, docs/design/catalogo/componi.md, src/lib/catalogo.test.ts | dipende da: T8, T9, T10, T11, T12, T13
  - AC1: finestre, menu e selezione si animano con react-spring, e ogni controllo ha la sua transizione; con «Riduci movimento» cambiano subito, e durante un gesto l'elemento segue il mouse senza ritardo → e2e `componi: animazioni`
  - AC2: in chiaro e in scuro il testo ha almeno 4,5:1 e il fuoco si vede → e2e `leggibilità componi`
  - `catalogo.test.ts` oggi conosce solo le tavole di `cp/` e i task del redesign: si allarga a `componi/`, senza allentare i controlli che ci sono

## Verifiche
- **Tavole:** ogni task con `tavole:` confronta le sue schermate, chiare e scure, con uno spec in `e2e/design/` alla tolleranza dello 0,5%, lasciando fuori il contenuto dei fogli.
- **Durante il lavoro:** solo i test dell'area, con Node 22 e il lock e2e prenotato (`FLOW_LANE=composizione`). La suite completa (typecheck, unit, Rust, e2e) solo alla fine.
- **Prima di ogni commit:** review del diff su qualità, riuso, prestazioni e sicurezza.
- **Mai:** computer-use o richieste IPP a mano. Tutto passa da Playwright e `mockIPC`.
- **Sulla carta:** i test provano il file mandato alla stampante, non cosa ne fa la HP. Dopo T11 serve un foglio di prova con misure note da controllare con il righello, con margini normali e poi senza bordi, perché la stampante potrebbe ingrandire un po' l'immagine. I margini dichiarati sono quelli della carta predefinita: se sulla HP è una busta o una carta insolita, controllare anche quel caso. Si stampa solo dopo un sì dell'utente.

## Stato (2026-12-22)
- T1, T2 e T3 committati in locale (`811801d`), tavole e piano in `a5eebfe`; niente push.
- T4 committato (`341f7b9`), T5 (`fd4f35d`): prove in millimetri e regressione di stampa e ritaglio verdi, review fatta.
- Un foglio in orizzontale si manda girato di 90° in senso orario (`printableArea` in `printOptions.ts` lo dà per scontato); il JPEG è la sola area stampabile. Aggiungere elementi e fogli al modello tocca a T7, in `composition.ts`.
- Per T7 e T8: `composeSheet` decodifica le foto a ogni chiamata (in memoria restano due copie d'anteprima, `PREVIEW_COPIES`), quindi non si chiama durante un gesto; un elemento che si muove si mostra con la sua immagine già pronta.
- T6 finito. Lo «spazio occupato» di una composizione è quello di tutta la sua cartella, in `bytes` della voce; `archive_usage` resta solo delle stampe, perché in Documenti sta accanto a «Copie delle stampe» e a «Tienile per».
- T7 finito: schermata, foglio vuoto, colonna dei fogli, carta e verso, primo elemento da file. Si apre solo nelle prove, con `/?componi` (`FIRST_PAGE` in `Shell.tsx`): lo toglie T13. I pezzi comuni con l'editor stanno in `PrintRows.tsx`, `Zoom.tsx`, `useReorder.ts`, `useVisible.ts`, `useFileDrop.ts` e `DropCover.tsx`.
- T8 finito: i gesti stanno in `useSheetGestures.ts`, la tastiera in `useSheetKeys.ts`, maniglie, guide e tratteggio in `Selection.tsx`, la scheda Elemento in `ElementPanel.tsx`. Durante un gesto (`work.busy`) miniature, immagini e fascia restano com'erano (`useSettled`). Tavole `elemento` e `fuori-area` confrontate a pixel; `ruota` e `piu-elementi` solo nel comportamento. La fascia sta sopra il foglio e non lo sposta, a differenza della tavola: comparendo a metà di un gesto lo farebbe saltare.
- Un gesto tocca solo il suo elemento (`gestureStep`): quello che arriva a metà, un file o la carta, resta. Caso limite lasciato così: se un file arriva mentre si trascina e poi si preme Esc, un Annulla può mostrare l'elemento a metà strada.
- Review di T7, T8 e T9 approvate. T8 committato (`897c7a9`), T9 (`e716fef`). Prima di una run e2e non toccare `src/`, e aspettare l'avvio dell'app (`pillWord` «Pronta») prima di chiamare il finto backend.
- Un file appena aggiunto non diventa quello scelto: si sceglie con un clic o con Tab.
- T9 finito: il menu è `AddMenu.tsx`, le finestre `PickPages.tsx` e `PickDocument.tsx` (stili comuni in `dialog.ts`, tasti e fuoco in `useDialogKeys.ts`, usato anche dalla Fotocopia). Più elementi insieme li dispone `arrangeNew`: accanto a quelli che ci sono, o sopra se accanto verrebbero grandi meno di un quarto. Di un PDF con più pagine nessuna è già scelta; Maiuscole+clic sceglie un intervallo, Cmd+A tutte.
- Il limite di 100 pagine resta per ogni apertura, come nell'editor. I file invece qui sono fino a 100, non 20 (`MAX_SOURCES` in `useComposition.ts`): una scansione dall'alimentatore ne porta uno per foglio. I file dei fogli eliminati restano aperti finché Annulla può riportarli, e il limite di 200 MB non li conta.
- T10 finito: la finestra è `AddScan.tsx`, con `scanTemp`, la ricerca dei bordi dell'editor (`useCrop`) e i 300 dpi della Fotocopia (`copyScanSettings`). Una pagina sola resta alla sua misura vera: accanto a quello che c'è solo se ci sta intera, se no sopra (`trueSize` di `arrangeNew`). I fogli dell'alimentatore non si ritagliano. Durante la scansione Esc ferma lei; annullare o un errore non buttano quella arrivata prima. Se «Tieni in Documenti» non riesce, non si mette niente sul foglio e si può riprovare.
- Per T13: un file arrivato con «Apri con» mentre si compone aspetta senza dirlo fino a Chiudi, e la pillola di una stampa (`onOpenJob`) chiuderebbe il foglio: vanno decisi insieme agli ingressi.
- T10 committato (`6dd329a`).
- T11 committato (`23c7dcb`, primo push del branch). T11 finito: `startSheets` in `usePrintRun.ts` stampa il documento che apre `openSheets` (`composeSheet.ts`), una pagina per foglio. Un retro capovolto gira di altri due quarti e ha i margini opposti scambiati (`printableArea(..., upsideDown)`): la stessa area si vede sul foglio (`AreaOf`). Le viste della stampa sono di editor e fogli insieme (`RunView.tsx`). Durante e dopo la stampa il foglio si guarda e basta, finché non si torna al foglio.
- La composizione aperta sta in `Shell.tsx`: uscendo durante la stampa, o con una stampa da riprendere, resta; altrimenti si svuota (`clear`). `info.composed` dice che la stampa parte da lì, e la pillola e «Riprendi» riportano ai fogli.
- Dopo l'uso vero (2026-12-23): «Fatto» a stampa finita chiudeva il foglio, e chi voleva ristamparlo doveva rifarlo o cercarlo in Documenti. Ora sul foglio c'è «Torna al foglio», e si esce solo con «Chiudi». Nell'editor «Fatto» resta.
- Una stampa di fogli composti non va in Documenti come stampa: ci va la composizione, con T12. Durante la stampa un foglio composto si chiama «pagina», come nell'editor: con il fronte e retro due pagine sono un foglio di carta. Il nome del lavoro è «Foglio senza titolo» finché T12 non dà un nome.
- Per T13: aprendo un foglio nuovo si toglie il risultato di una stampa composta finita mentre si era fuori (resta in `run` con i suoi fogli); e una stampa dell'editor da riprendere non va sostituita senza dirlo.
- T12 committato (`c19163f`): `useSavedSheets.ts` tiene il documento del foglio (id, nome, file già salvati). Salva mezzo secondo dopo la prima modifica non salvata, mai a metà di un gesto, uno alla volta; `Shell.tsx` salva prima di lasciare la schermata (`saveAndLeave`), e se non riesce chiede (`UnsavedQuestion.tsx`). Un foglio eliminato da Documenti mentre è aperto si salva come nuovo. La miniatura si ridisegna solo se cambia il primo foglio.
- Un foglio riaperto porta la sua carta senza cambiare quella delle impostazioni (`initial` di `usePrintSettings`), finché l'utente non le tocca. Il nome si cambia con Rinomina in Documenti.
- In Documenti il filtro «Fogli composti» c'è solo se ce n'è almeno uno: nelle tavole di `cp/` non c'è. Un foglio composto non si condivide.
- Limite noto: chiudendo l'app (Cmd+Q) entro mezzo secondo da una modifica, quella modifica si perde.
- Per T14: la composizione sta in `Shell`, che si ridisegna a ogni passo di un trascinamento: misurarlo con la prova dei gesti.
- T13 committato (`98eb3f9`): la scheda «Componi un foglio» apre sempre un foglio nuovo (con la stampa di un foglio in corso o da riprendere porta a quella), e `/?componi` non c'è più. «Componi» nell'editor passa per `pagesOf` (`usePrintDraft.ts`) e `addPages` (`useComposition.ts`): le pagine non si ridisegnano, vanno sul foglio dal file originale con l'angolo dell'anteprima (`shownTurns`), e una ritagliata con il suo JPEG. Per questo `pageImage`, previsto nel piano, non serve. Più pagine passano da «Quali pagine?», già scelte: resta da dire se insieme o una per foglio.
- Chiudendo un foglio aperto dall'editor si torna al documento, com'era; se la sua stampa è in corso o da riprendere si va alla Scrivania, e il documento si chiude.
- Un documento arrivato dal Mac mentre si compone ha il suo avviso nel pannello: si mette sul foglio, o si apre alla chiusura; se non si apre o si annulla la scelta delle pagine, resta lì. Una stampa dell'editor da riprendere resta finché non si stampa il foglio, e il pannello lo dice sopra il pulsante.
- Recenti a schede larghe: «Apri» copre tutta la scheda, una stampa invece ha solo i suoi due pulsanti. Le tavole `cp/scrivania*` non hanno la terza azione: i loro spec lasciano fuori quella colonna (`expectAroundActions`), che si confronta con `componi/scrivania`; le schede con `recenti/b` (posto, misure, colori).
- T14 scritto: menu, finestre, avvisi e righe del pannello usavano già le molle di `components/Reveal.tsx`; ora anche la selezione, che sfuma soltanto. Ogni passo di un gesto si disegna subito (`flushSync`), se no l'elemento restava indietro di un fotogramma.
- Il foglio è fra le schermate di `transizioni` e di `leggibilità: ogni scenario` (`e2e/aiuti/tappe.ts`), ha le sue voci in `docs/design/catalogo/componi.md` e i controlli del catalogo valgono anche per lui. `ruota` e `piu-elementi` ora si confrontano con le tavole (barra, colonna e pannello).
- T14, review: 2 rilievi importanti e 4 suggerimenti, corretti e ricontrollati. Suite completa in un'unica run: 1149 prove e2e, 661 unitarie e quelle Rust, tutte verdi.
- Foglio di prova sulla HP OfficeJet 3830 (2026-12-23), A4 comune, qualità alta, con margini normali (2,96 mm dichiarati per lato) e senza bordi: le misure prese dall'utente col righello sono tutte giuste, quindi non serve compensare un ingrandimento. Buste e carte insolite non provate.
- Trascinamento misurato con 12 foto da 6 megapixel: circa 7 ms di script a passo in modalità sviluppo, un fotogramma. Non serve altro.
- Un foglio lasciato vuoto fra gli altri si stampa bianco, ed è contato nel riepilogo.
- Limite noto, come per le stampe: una composizione che `index.json` non nomina più (elenco rovinato, app chiusa a metà del primo salvataggio) resta sul disco ma non torna in elenco.
- `cargo` sta in rustup, non nel PATH: vedi `tests.suite` di `.claude/flow.json`.

## Fuori dal piano
- Testo libero.
- Correggere la stessa riduzione nelle stampe normali dell'editor: cambierebbe il risultato di «Adatta» e «Reale», quindi è una decisione a parte.

## Autorizzazioni
- Commit su `claude/composizione-foglio`: solo dopo un sì esplicito.
- Push: solo dopo un sì esplicito, mai su `main`.
- Stampe vere: solo dopo un sì esplicito.
