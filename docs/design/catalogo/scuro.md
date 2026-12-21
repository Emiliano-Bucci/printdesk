# scuro

Il modo scuro. Ogni schermata ha la sua tavola scura, nominata nella riga `Tavola scura:` della sua voce chiara (stesso scenario, stessi passi, stessa regione), con il task scuro nella riga `Task scuro:`. Qui stanno gli screenshot di regressione del modo scuro di oggi (`e2e/dark.spec.ts`, da T4 `e2e/scuro/<area>.spec.ts`) e il passaggio da chiaro a scuro. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra il modo scuro di oggi e la tavola scura.

Regole comuni a tutte le tavole scure: tavolo `#0F1629`, pannelli `#171E32`, barra del titolo `#141B2F`, testo `#E8ECF7`, secondario `#AAAEB8`, linea `#293147`, selezione `#80A1FE`, barra laterale `#080E21` con la voce scelta `#263873`; blocco `#F08A5D`, avviso `#E0A84A`, fatto `#5FC08E`; fogli, miniature e foto restano chiari. Oggi il modo scuro usa la tinta prussia (barra laterale e card) al posto della tinta del mirtillo.

### Scrivania al buio
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/scrivania-scura.html`, nella voce «Con i recenti» di `scrivania.md`
- Scenario: archivio
- Passi: con lo schema scuro, aprire l'app all'ora fissa, aspettare «Pronta» e le miniature dei recenti, controllare che il body sia scuro
- Task: T26
- Dati: le 3 scansioni di `ARCHIVE`, all'ora `SCAN_NOW`
- Testi: come la Scrivania chiara (voce «Con i recenti»)
- Layout: come la Scrivania chiara
- Componenti: barra laterale `#080E21` senza blocco di stato, pillola scura, schede su `#171E32`
- Stati: la voce scelta della barra laterale `#263873` con testo bianco
- Test: regressione al buio: Scrivania

### Documenti al buio con una scansione scelta
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/documenti-scansione-scuro.html`, nella voce «Una scansione scelta» di `documenti.md`
- Scenario: documenti
- Passi: con lo schema scuro, aprire Documenti all'ora fissa, aspettare le 24 miniature, scegliere `Bolletta luce`
- Task: T33
- Dati: la scansione `Bolletta luce`, le 24 di `ARCHIVE_24`
- Testi: come Documenti chiaro (voce «Una scansione scelta»)
- Layout: come Documenti chiaro
- Componenti: pannello del documento scelto su `#171E32`, miniature chiare
- Stati: la scheda scelta con l'anello `#80A1FE`
- Test: regressione al buio: Documenti con una scansione scelta

### Stampante al buio
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/stampante-scuro.html`, nella voce «Pronta» di `stampante.md`
- Scenario: pronta
- Passi: con lo schema scuro, aprire l'app, aspettare «Pronta», andare a Stampante
- Task: T34
- Dati: pagine `value: 1284`
- Testi: come la Stampante chiara (voce «Pronta»)
- Layout: come la Stampante chiara
- Componenti: elenco delle righe su `#171E32`; le cartucce tengono i loro colori
- Stati: pulsanti secondari con il bordo `#293147`
- Test: regressione al buio: Stampante

### Editor al buio sulla scheda Salva
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/editor-salva-scuro.html`, nella voce «Pannello Salva» di `salva.md`
- Scenario: pronta
- Passi: con lo schema scuro, aprire `relazione.pdf`, aspettare le pagine disegnate, scegliere la scheda Salva
- Task: T37
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: come il pannello Salva chiaro
- Layout: come il pannello Salva chiaro
- Componenti: pannello su `#171E32`, foglio dell'anteprima bianco
- Stati: la scheda scelta con lo sfondo del segmento scelto scuro
- Test: regressione al buio: editor sulla scheda Salva

### Ritaglio al buio
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/ritaglio-scuro.html`, nella voce «Bordi trovati» di `ritaglio.md`
- Scenario: pronta
- Passi: con lo schema scuro, aprire la foto del foglio storto, Ritaglia, aspettare i bordi
- Task: T37
- Testi: come il ritaglio chiaro
- Layout: come il ritaglio chiaro
- Componenti: colonna dei controlli su `#171E32`, la foto resta com'è
- Stati: Applica primario `#3C5DDE` con testo bianco
- Test: regressione al buio: ritaglio

### Il Mac passa da chiaro a scuro
- Tavola: nessuna
- Perché: è un comportamento, non una schermata: i colori seguono il sistema senza ricaricare
- Scenario: pronta
- Passi: con un documento aperto in chiaro, cambiare lo schema in scuro
- Task: T36
- Testi: nessuna differenza
- Layout: nessuna differenza
- Componenti: nessuna differenza
- Stati: i colori cambiano subito, il documento resta aperto
