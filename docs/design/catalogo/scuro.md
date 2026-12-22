# scuro

Il modo scuro. Ogni schermata ha la sua tavola scura, nominata nella riga `Tavola scura:` della sua voce chiara (stesso scenario, stessi passi, stessa regione), con il task scuro nella riga `Task scuro:`. Qui stanno gli screenshot di regressione del modo scuro di oggi (`e2e/dark.spec.ts`, da T4 `e2e/scuro/<area>.spec.ts`) e il passaggio da chiaro a scuro. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra il modo scuro di oggi e la tavola scura.

Regole comuni a tutte le tavole scure: tavolo `#161C1A`, pannelli `#1F2725`, barra del titolo `#1A211F`, testo `#E9E8E0`, secondario `#A3AAA2`, linea `#33403C`, selezione `#B3D6C9`, barra laterale `#111615` con la voce scelta `#E3E2DA`; blocco `#F08A5D`, avviso `#E0A84A`, fatto `#5FC08E`; fogli, miniature e foto restano chiari.

Tutti gli stati di `SCENARIOS` si controllano in chiaro e in scuro in `e2e/leggibilita/tutte.spec.ts`, schermata per schermata: l'elenco è `DESTINAZIONI` in `e2e/aiuti/tappe.ts`, e uno scenario nuovo senza le sue schermate non passa `tsc`. Si misurano testi, controlli a riposo, sopra, premuti, a fuoco e spenti.

### Scrivania al buio
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/scrivania-scura.html`, nella voce «Con i recenti» di `scrivania.md`
- Scenario: archivio
- Passi: con lo schema scuro, aprire l'app all'ora fissa, aspettare «Pronta» e le miniature dei recenti, controllare che il body sia scuro
- Task: T26
- Dati: le 3 scansioni di `ARCHIVE`, all'ora `SCAN_NOW`
- Testi: come la Scrivania chiara (voce «Con i recenti»)
- Layout: come la Scrivania chiara
- Componenti: barra laterale `#111615` senza blocco di stato, pillola scura, schede su `#1F2725`
- Stati: la voce scelta della barra laterale `#E3E2DA` con testo `#161C1A`
- Test: regressione al buio: Scrivania
- Screenshot: scrivania-scuro

### Documenti al buio con una scansione scelta
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/documenti-scansione-scuro.html`, nella voce «Una scansione scelta» di `documenti.md`
- Scenario: documenti
- Passi: con lo schema scuro, aprire Documenti all'ora fissa, aspettare le 24 miniature, scegliere `Bolletta luce`
- Task: T33
- Dati: la scansione `Bolletta luce`, le 24 di `ARCHIVE_24`
- Testi: come Documenti chiaro (voce «Una scansione scelta»)
- Layout: come Documenti chiaro
- Componenti: pannello del documento scelto su `#1F2725`, miniature chiare
- Stati: la scheda scelta con l'anello `#B3D6C9`
- Test: regressione al buio: Documenti con una scansione scelta
- Screenshot: documenti-scuro

### Stampante al buio
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/stampante-scuro.html`, nella voce «Pronta» di `stampante.md`
- Scenario: pronta
- Passi: con lo schema scuro, aprire l'app, aspettare «Pronta», andare a Stampante
- Task: T34
- Dati: pagine `value: 1284`
- Testi: come la Stampante chiara (voce «Pronta»)
- Layout: come la Stampante chiara
- Componenti: elenco delle righe su `#1F2725`; le cartucce tengono i loro colori
- Stati: pulsanti secondari con il bordo `#33403C`
- Test: regressione al buio: Stampante
- Screenshot: stampante-scuro

### Editor al buio sulla scheda Salva
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/editor-salva-scuro.html`, nella voce «Pannello Salva» di `salva.md`
- Scenario: pronta
- Passi: con lo schema scuro, aprire `relazione.pdf`, aspettare le pagine disegnate, scegliere la scheda Salva
- Task: T37
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: come il pannello Salva chiaro
- Layout: come il pannello Salva chiaro
- Componenti: pannello su `#1F2725`, foglio dell'anteprima bianco
- Stati: la scheda scelta con lo sfondo del segmento scelto scuro
- Test: regressione al buio: editor sulla scheda Salva
- Screenshot: editor-salva-scuro

### Ritaglio al buio
- Tavola: nessuna
- Perché: è lo screenshot di regressione del modo scuro di oggi; la tavola scura è `cp/ritaglio-scuro.html`, nella voce «Bordi trovati» di `ritaglio.md`
- Scenario: pronta
- Passi: con lo schema scuro, aprire la foto del foglio storto, Ritaglia, aspettare i bordi
- Task: T37
- Testi: come il ritaglio chiaro
- Layout: come il ritaglio chiaro
- Componenti: colonna dei controlli su `#1F2725`, la foto resta com'è
- Stati: Applica primario `#A9D0C1` con testo `#10201A`
- Test: regressione al buio: ritaglio
- Screenshot: ritaglio-scuro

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
- Test: regressione al buio: il Mac passa da chiaro a scuro
- Screenshot: chiaro-scuro
