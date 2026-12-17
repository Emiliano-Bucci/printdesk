# Lotto 3 · Le scansioni entrano nell'editor

Questo piano copre il lotto 3 di `design/proposte-ux/PIANO-LOTTI.md` (righe 230-288). Una scansione finita, o un documento di Documenti, si apre nell'editor, si ritaglia (`05-ritaglio`) e si stampa. È il primo collaudo di flow 0.4: il test-author scrive anche i test dei task `ui`, un revisore li controlla e i criteri girano a script.

**Cosa c'è già in `main` (8b4f131):**
- l'editor del lotto 2, che si apre da uno o più `File` (`usePrintDraft`: `choose`, `reopen`);
- l'archivio del lotto 5 con scansioni e stampe, `document_file` per le sole stampe, `scan_preview`, `merge_documents`;
- `pdf.rs` (`write_pdf`), che fa un PDF da pagine JPEG;
- la ricostruzione dell'archivio (`archive/recover.rs`), che riconosce i PDF di PrintDesk.

**Com'è oggi:**
- Ritaglia in `Preview.tsx` c'è ma è spento;
- a fine scansione Scansione mostra la scheda "Ultima scansione";
- Apri in Documenti e nei recenti della Scrivania apre i file con l'app predefinita (`open_scan`).

**Decisioni di questo piano:**
- **Apri porta nell'editor.** In Documenti "Apri" e sulla Scrivania "Modifica" aprono l'editor. "Mostra nel Finder" resta. `open_scan` resta nel backend ma l'interfaccia non lo usa più.
- **Ritaglio su ogni pagina.** Per una pagina PDF il ritaglio lavora sull'immagine della pagina resa a 300 dpi. La pagina ritagliata diventa un JPEG.
- **Bordi.** La ricerca lavora su un'immagine ridotta (lato lungo 800 px) in un worker, senza librerie. Se i bordi non sono affidabili propone la pagina intera e lo dice.
- **Salva in Documenti** crea un documento nuovo (PDF) "<nome> ritagliato" con `save_pages`, da un pulsante nell'intestazione dell'editor che compare dopo un ritaglio. L'originale non cambia. La scheda Salva vera è del lotto 6.

**Restano fuori:**
- le prove con lo scanner e la stampante veri, che sono un passo manuale dopo la run:
  - una foto 10×15 storta sul vetro;
  - un A4 bianco;
  - una scansione di ieri, da Documenti, stampata;
- la scheda Salva e Condividi (lotto 6), la fotocopia e le più pagine dal vetro (lotto 4).

## Task
- [x] T1 — Archivio: leggere i file di un documento e salvare pagine nuove (Rust) | tipo: form | file: src-tauri/src/archive.rs, src-tauri/src/archive/pages.rs, src-tauri/src/archive/pages_tests.rs, src-tauri/src/commands/archive.rs, src-tauri/src/lib.rs | dipende da: -
  - AC1: QUANDO `read_document(id)` riceve l'id di una scansione in JPEG di più pagine IL SISTEMA DEVE restituire una busta con l'intestazione JSON `{ name, files: [{ fileName, mime, bytes }] }` e poi i byte di ogni pagina nell'ordine dell'indice, con `mime` `image/jpeg` → verifica: test `read_document_scansione_jpeg`
  - AC2: QUANDO `read_document(id)` riceve l'id di una scansione in PDF IL SISTEMA DEVE restituire un solo file con `mime` `application/pdf` e i byte del PDF → verifica: test `read_document_scansione_pdf`
  - AC3: QUANDO `read_document(id)` riceve l'id di una stampa IL SISTEMA DEVE restituire la copia salvata in `stampe/<id>/` con il suo nome e il suo `mime` → verifica: test `read_document_di_una_stampa`
  - AC4: SE l'id non esiste o i file del documento non ci sono più IL SISTEMA DEVE restituire l'errore `not-found` → verifica: test `read_document_errori`
  - AC5: QUANDO `save_pages` riceve un nome, una risoluzione e da 1 a 40 pagine JPEG IL SISTEMA DEVE scrivere nella cartella dell'archivio `<nome>.pdf` con quelle pagine nell'ordine dato e le dimensioni di pagina calcolate dalla risoluzione, aggiungere all'indice una voce `kind: "scan"` con `format` `pdf`, `pages` uguale al numero di pagine e `resolution` uguale alla risoluzione data, e restituire la `ArchiveEntry`; con un nome già usato IL SISTEMA DEVE usare il primo nome libero come per le scansioni → verifica: test `save_pages_scrive_un_pdf`
  - AC6: SE l'intestazione non è JSON valido, una pagina non è un JPEG, le pagine sono 0 o più di 40, una pagina supera 30 MB, il totale supera 200 MB o la risoluzione non è tra 72 e 1200 IL SISTEMA DEVE restituire l'errore `invalid-pages` e lasciare l'archivio com'era, senza file nuovi → verifica: test `save_pages_rifiuta_e_non_lascia_avanzi`
  - AC7: SE il nome è vuoto, contiene `/`, una barra rovesciata o `..`, o non passa `is_document_name` dopo `safe_name` IL SISTEMA DEVE restituire l'errore `invalid-name` come la rinomina, senza scrivere nulla fuori o dentro l'archivio → verifica: test `save_pages_nome_non_valido`
  - AC8: QUANDO l'indice si perde dopo un `save_pages` IL SISTEMA DEVE ritrovare il PDF salvato alla riapertura dell'archivio, con il numero di pagine giusto → verifica: test `save_pages_ritrovato_dopo_indice_perso`
  - La busta di `read_document` è la stessa forma di `document_file` (lunghezza dell'intestazione, intestazione JSON, byte). Usa `Archive::paths`, che scarta già i collegamenti simbolici.
  - Il corpo di `save_pages` segue `archive_print` (`InvokeBody::Raw`): lunghezza dell'intestazione, intestazione JSON `{ name, dpi, pages: [lunghezza di ogni pagina] }`, poi i byte delle pagine. Il PDF si scrive con `pdf::write_pdf`, che mette già il marcatore di PrintDesk che `recover.rs` riconosce, in un file temporaneo fuori dal lock; poi si rinomina e si aggiorna l'indice sotto il lock.
  - `invalid-pages` è un nuovo `ArchiveError::InvalidPages`, con `kind()` = "invalid-pages". Limiti come costanti in `pages.rs`.
  - Test in `src-tauri/src/archive/pages_tests.rs` con `archive::testing::temp_dir`; l'aggancio `#[cfg(test)] mod pages_tests;` va in `archive.rs` come file di aggancio.
  - screenshot toccati: nessuno
- [x] T2 — Geometria del ritaglio e ricerca dei bordi | tipo: form | file: src/lib/crop.ts, src/lib/crop.test.ts, src/lib/edges.ts, src/lib/edges.test.ts, src/lib/edges.worker.ts | dipende da: -
  - AC1: QUANDO si ruota di 90° a destra o a sinistra un ritaglio IL SISTEMA DEVE scambiare larghezza e altezza della pagina e riportare il rettangolo nella stessa zona del foglio → verifica: unit `crop rotazione di 90 gradi`
  - AC2: QUANDO si sceglie la proporzione A4 IL SISTEMA DEVE adattare il rettangolo a 210:297 (in verticale o in orizzontale come il rettangolo di partenza), centrato sul rettangolo di prima e dentro la pagina → verifica: unit `crop proporzione A4`
  - AC3: QUANDO si sceglie 10×15 o 1:1 IL SISTEMA DEVE adattare il rettangolo a quella proporzione allo stesso modo, e con Libero lasciarlo com'è → verifica: unit `crop proporzioni 10x15 1:1 e libero`
  - AC4: QUANDO si raddrizza oltre ±10° IL SISTEMA DEVE fermarsi a ±10°, e se il rettangolo ruotato esce dalla pagina IL SISTEMA DEVE rimpicciolirlo attorno al suo centro, mantenendo le proporzioni, finché i quattro angoli stanno dentro → verifica: unit `crop raddrizza entro 10 gradi`
  - AC5: QUANDO si chiedono le misure di un rettangolo di una pagina a una risoluzione data IL SISTEMA DEVE restituire larghezza e altezza in millimetri arrotondate al millimetro, e dire "quasi A4" se sono entro 5 mm da 210 × 297 → verifica: unit `crop misure in mm`
  - AC6: QUANDO `findEdges` riceve l'immagine di un foglio chiaro su sfondo scuro ruotato di 2,2° IL SISTEMA DEVE restituire `found: true`, i quattro angoli entro 6 px da quelli veri, misurati nell'immagine ricevuta, e l'angolo entro 0,3° → verifica: unit `bordi foglio storto`
  - AC7: QUANDO `findEdges` riceve l'immagine di una foto 10×15 su sfondo chiaro IL SISTEMA DEVE restituire `found: true` e gli angoli entro 6 px nell'immagine ricevuta → verifica: unit `bordi foto 10x15`
  - AC8: SE `findEdges` riceve un foglio bianco su sfondo bianco IL SISTEMA DEVE restituire `found: false` senza angoli → verifica: unit `bordi bianco su bianco non trovati`
  - `findEdges(img: { width, height, data: Uint8ClampedArray })` lavora su RGBA, senza DOM: i test costruiscono le immagini come array di pixel, di lato lungo 800 px. `edges.worker.ts` riduce l'immagine a quella misura, chiama `findEdges` e riporta gli angoli alla misura vera; non ha test suoi.
  - screenshot toccati: nessuno
- [x] T3 — Il ritaglio nell'editor | tipo: ui | file: src/screens/editor/CropStage.tsx, src/screens/editor/Preview.tsx, src/screens/editor/Editor.tsx, src/lib/usePrintDraft.ts, src/lib/useCrop.ts, src/lib/usePageImage.ts, src/lib/pages.ts, e2e/editor-crop.spec.ts, e2e/design/T3.spec.ts | design: design/proposte-ux/b3-editor-ritaglio.html / 05-ritaglio / .win 1120×720 | dipende da: T2
  - AC1: QUANDO l'utente preme Ritaglia su una pagina in cui la ricerca trova i bordi IL SISTEMA DEVE aprire il ritaglio su sfondo scuro con il rettangolo sugli angoli trovati, il raddrizzamento già applicato e la riga "Bordi del foglio trovati e raddrizzati di N°: controlla e applica" (N con una cifra decimale e la virgola) → verifica: e2e `ritaglio-bordi-trovati`
  - AC2: SE la ricerca non trova bordi affidabili IL SISTEMA DEVE mettere il rettangolo sulla pagina intera e mostrare "Bordi non trovati: sistema gli angoli a mano" → verifica: e2e `ritaglio-bordi-non-trovati`
  - AC3: QUANDO l'utente preme Applica o Invio IL SISTEMA DEVE sostituire la pagina con quella ritagliata e, alla stampa, `print_page` deve ricevere un JPEG con larghezza e altezza del rettangolo applicato → verifica: e2e `ritaglio-applica-e-stampa`
  - AC4: QUANDO l'utente preme Esc nel ritaglio IL SISTEMA DEVE chiuderlo e lasciare la pagina com'era → verifica: e2e `ritaglio-esc-annulla`
  - AC5: QUANDO l'utente sceglie A4, ruota di 90° a destra e preme il pulsante + di Raddrizza IL SISTEMA DEVE mostrare il rettangolo in proporzione A4, le misure in mm aggiornate nei campi larghezza e altezza e il valore di Raddrizza cresciuto di 0,1° → verifica: e2e `ritaglio-proporzioni-rotazione-raddrizza`
  - AC6: QUANDO l'utente sposta gli angoli e preme "Rileva bordi del foglio" IL SISTEMA DEVE rifare la ricerca e rimettere il rettangolo sugli angoli trovati → verifica: e2e `ritaglio-rileva-bordi-di-nuovo`
  - AC7: QUANDO il ritaglio è aperto su una pagina con i bordi trovati IL SISTEMA DEVE corrispondere all'artboard 05-ritaglio nel pannello a destra "Ritaglia e raddrizza", dal titolo alla riga di Ripristina e Applica → verifica: design `05-ritaglio` tolleranza 0,5%
  - L'artboard è l'unica `.win` di `b3-editor-ritaglio.html`, chiamata 05-ritaglio in `design/proposte-ux/index.html`. Il riferimento si esporta con `design.export` (board `b3-editor-ritaglio`) e si salva come `e2e/design/05-ritaglio.png`.
  - Il pannello a destra è largo 340 px come nell'artboard; con il documento aperto la barra laterale è quella stretta da 84 px. Il confronto riguarda solo il pannello.
  - Le immagini di prova degli e2e le prepara il test-author: un foglio chiaro di 208 × 295 mm ruotato di 2,2° su sfondo scuro, e un foglio bianco su bianco. Stanno sotto `e2e/` o `src/e2e/` e vanno dichiarate tra i file di test.
  - Gli screenshot dell'editor di `e2e/screens.spec.ts` cambiano perché Ritaglia si accende: si rigenerano con lo stesso spec.
  - test modificabili: e2e/editor-print.spec.ts, e2e/__screenshots__/**/editor-*.png
- [x] T4 — Salva in Documenti dopo un ritaglio | tipo: form | file: src/screens/editor/DocHead.tsx, src/screens/editor/Editor.tsx, src/lib/usePrintDraft.ts, src/lib/useArchive.ts, src/api/archive.ts, src/screens/Shell.tsx, e2e/editor-save.spec.ts | dipende da: T1, T3
  - AC1: QUANDO il documento aperto ha almeno una pagina ritagliata IL SISTEMA DEVE mostrare nell'intestazione dell'editor il pulsante "Salva in Documenti", che non c'è senza ritagli → verifica: e2e `salva-in-documenti-solo-dopo-un-ritaglio`
  - AC2: QUANDO l'utente preme "Salva in Documenti" IL SISTEMA DEVE chiamare `save_pages` con il nome "<nome del documento> ritagliato", la risoluzione delle pagine e tutte le pagine del documento in ordine come JPEG (quelle ritagliate già ritagliate), con la busta `{ name, dpi, pages }` di T1 → verifica: e2e `salva-in-documenti-manda-le-pagine`
  - AC3: QUANDO `save_pages` riesce IL SISTEMA DEVE mostrare "Salvato in Documenti: <nome>" e il documento nuovo deve comparire in cima a Documenti, mentre l'originale resta com'era → verifica: e2e `salva-in-documenti-nuovo-in-cima`
  - AC4: SE `save_pages` fallisce IL SISTEMA DEVE mostrare il motivo nell'editor e lasciare il documento aperto com'è → verifica: e2e `salva-in-documenti-errore`
  - `src/api/archive.ts` riceve `savePages(name, dpi, pages)`, che compone la busta di T1. Il comando finto nel backend di prova lo aggiunge il test-author, e legge la stessa busta.
  - screenshot toccati: nessuno
- [x] T5 — Documenti e Scrivania aprono l'editor | tipo: form | file: src/screens/DocumentsScreen.tsx, src/screens/DeskScreen.tsx, src/screens/Shell.tsx, src/lib/useArchive.ts, src/api/archive.ts, e2e/documents-open.spec.ts | dipende da: T1, T4
  - AC1: QUANDO l'utente sceglie una scansione in Documenti e preme Apri IL SISTEMA DEVE chiamare `read_document` con il suo id e aprire l'editor con le sue pagine e il suo nome → verifica: e2e `documenti-apri-nell-editor`
  - AC2: QUANDO l'utente preme Stampa nell'editor aperto da Documenti IL SISTEMA DEVE mandare a `print_page` le pagine del documento → verifica: e2e `documenti-apri-e-stampa`
  - AC3: QUANDO l'utente preme "Modifica <nome>" su una scansione recente della Scrivania IL SISTEMA DEVE chiamare `read_document` con il suo id e aprire l'editor con quel documento → verifica: e2e `scrivania-modifica-nell-editor`
  - AC4: SE `read_document` fallisce con `not-found` IL SISTEMA DEVE lasciare la pagina com'è e scrivere nella riga dei messaggi di Documenti che il file non c'è più → verifica: e2e `documenti-apri-file-sparito`
  - AC5: QUANDO l'utente preme Mostra nel Finder IL SISTEMA DEVE chiamare `reveal_scan` come oggi → verifica: e2e `documenti-finder-invariato`
  - `src/api/archive.ts` riceve `readDocument(id)`, che restituisce i `File` della busta. Il comando finto nel backend di prova lo aggiunge il test-author.
  - Apri c'è solo per le scansioni: le stampe tengono il loro pannello (Ristampa così, Cambia e stampa). Sulla Scrivania il pulsante dei recenti ha il nome accessibile "Modifica <nome>" al posto di "Apri <nome>".
  - test modificabili: e2e/archive.spec.ts, e2e/documents.spec.ts, e2e/documents-prints.spec.ts, e2e/__screenshots__/**/scrivania-*.png, e2e/__screenshots__/**/documenti*.png
- [env] T6 — La scansione finita si apre nell'editor, con il ritaglio pronto | tipo: form | file: src/lib/useScanner.ts, src/screens/ScanScreen.tsx, src/screens/Shell.tsx, src/screens/editor/Editor.tsx, e2e/editor-scan.spec.ts | dipende da: T3, T5
  - guasto d'ambiente: trascrizione alterata dei controlli: l'impronta (digest) dell'esito trascritto dal contabile non coincide con quella dello script (branch flow/20261217-1032/T6-failed)
  - AC1: QUANDO una scansione dal vetro finisce e viene salvata IL SISTEMA DEVE chiamare `read_document` con l'id della voce nuova, aprire l'editor con quel documento e il ritaglio già aperto sulla prima pagina, con la riga dei bordi, che comincia con "Bordi del foglio trovati" o con "Bordi non trovati" → verifica: e2e `scansione-apre-il-ritaglio`
  - AC2: QUANDO l'utente applica il ritaglio e preme Stampa IL SISTEMA DEVE mandare a `print_page` la pagina ritagliata → verifica: e2e `scansione-ritaglia-e-stampa`
  - AC3: QUANDO una scansione dall'alimentatore di più pagine finisce IL SISTEMA DEVE aprire l'editor con tutte le pagine, senza aprire il ritaglio → verifica: e2e `scansione-alimentatore-apre-l-editor`
  - AC4: QUANDO una scansione finisce IL SISTEMA DEVE non mostrare più la scheda "Ultima scansione" in Scansione → verifica: e2e `scansione-senza-scheda-del-risultato`
  - AC5: SE la scansione finisce ma il salvataggio nell'archivio fallisce IL SISTEMA DEVE restare in Scansione con l'errore di oggi, senza aprire l'editor → verifica: e2e `scansione-salvataggio-fallito-resta`
  - Lo stato "salvata" di `e2e/screens.spec.ts` ora mostra l'editor: lo spec e lo screenshot `scansione-salvata` si aggiornano.
  - Su una pagina già dritta la riga dei bordi è "Bordi del foglio trovati, già dritti: controlla e applica" (CropStage di T3), ed è il caso della scansione A4 del backend di prova. Il test di AC1 controlla solo l'inizio della riga, come dice il criterio, con lo stesso prefisso che usa `e2e/editor-save.spec.ts`.
  - `e2e/print.spec.ts` (verso la riga 325, "dopo una pagina senza risposta la scansione aspetta la stampante") si aspetta "Salvata nell'archivio" in Scansione a fine scansione: con T6 si apre l'editor, e l'attesa va aggiornata.
  - Anche gli stati di Scansione senza risultato di `e2e/screens.spec.ts` (per esempio `alimentatore-vuoto`) mostrano oggi la scheda "Ultima scansione": i loro screenshot cambiano.
  - test modificabili: e2e/scan.spec.ts, e2e/archive.spec.ts, e2e/documents.spec.ts, e2e/screens.spec.ts, src/lib/useScanner.test.ts, e2e/print.spec.ts, e2e/__screenshots__/**/scansione-*.png, e2e/__screenshots__/**/alimentatore-*.png

## Autorizzazioni
- commit su branch: sì
- push branch claude/lotto3-scansioni-editor: sì
- PR / merge / release: chiedi a fine piano

## Domande aperte
- T3 (MINOR, revisore): AC3 controlla larghezza e altezza del JPEG ritagliato, non i suoi pixel. Che il contenuto sia la zona giusta lo copre la geometria di T2 e lo dice la prova manuale.
- T3 (MINOR, revisore): la scala di stampa di un ritaglio su carta 10×15 non ha un AC; la verifica è nella prova manuale con la foto 10×15.
- Piano (MINOR, revisore): il branch di lavoro `claude/lotto3-scansioni-editor` si crea da `main` al momento della run.
