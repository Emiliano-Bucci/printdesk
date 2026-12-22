# scansione

La scansione nell'editor: pronta, in corso, più pagine, alimentatore, incompleta, scanner non trovato, salvata. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. Prima della prima pagina non ci sono anteprime e la regione è tutta la finestra; con le pagine arrivate è la colonna del pannello.

### Pronta, dal vetro
- Tavola: `cp/scansione.html`
- Tavola scura: `cp/scansione-scuro.html`
- Scenario: pronta
- Passi: dalla Scrivania «Scansiona», aspettare che il pulsante Scansiona si accenda, togliere il mouse
- Regione: 0,0,1120,720
- Task: T17
- Task scuro: T32
- Dati: lo scanner `SCANNER` sulla porta `port: 8080`, all'ora `SCAN_NOW`
- Testi: barra «Nuova scansione · Dal vetro»; al centro «Ogni pagina scansionata arriva qui. Le salvi tutte in un PDF.» e «Metti il foglio sul vetro a faccia in giù, contro l'angolo con la freccia.»; pannello «Da dove: Vetro · Alimentatore», «Colore: A colori · Grigi», «Qualità: 300 dpi · Bozza · Documento · Foto», «Scansiona»; oggi il titolo del pannello «Scansiona più pagine»
- Layout: colonna delle pagine vuota a sinistra, il disegno del vetro (420 × 300) al centro, pannello a destra con le righe e il pulsante in fondo
- Componenti: segmenti, disegno del vetro, pulsante primario grande
- Stati: Scansiona spento finché lo scanner non risponde
- Test: scansione: pronta, in corso e con la prima pagina
- Note: voce scura fatta in T32, confronto `cp/scansione-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scansione.spec.ts
- Spec scuro: e2e/design/cp-scansione-scuro.spec.ts
- Fatto: sì

### Scansione in corso
- Tavola: `cp/scansione-incorso.html`
- Tavola scura: `cp/scansione-incorso-scuro.html`
- Scenario: scansione-pagine-lente
- Passi: scansionare la prima pagina, poi «Un'altra pagina» con i lavori trattenuti
- Regione: 800,0,320,720
- Task: T17
- Task scuro: T32
- Dati: le pagine lente `scanPageMs: 19_000`
- Testi: barra «Dal vetro, 1 pagina pronta, la 2ª in corso»; pillola «In scansione · pagina 2»; «Scansiono la pagina 2 · Circa 8 secondi»; «Ferma la scansione»; oggi «1 · in corso» sotto la miniatura
- Layout: la pagina in corso nella colonna con la barra che cresce; il pannello tiene le righe spente e il pulsante per fermare
- Componenti: barra di avanzamento della pagina, pulsante secondario rosso
- Stati: le righe del pannello spente durante la scansione
- Test: scansione: pronta, in corso e con la prima pagina
- Note: voce scura fatta in T32, confronto `cp/scansione-incorso-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scansione-incorso.spec.ts
- Spec scuro: e2e/design/cp-scansione-incorso-scuro.spec.ts
- Fatto: sì

### Più pagine dal vetro
- Tavola: `cp/scansione-piupagine.html`
- Tavola scura: `cp/scansione-piupagine-scuro.html`
- Scenario: pronta
- Passi: scansionare, poi due volte «Un'altra pagina», togliere il mouse
- Regione: 800,0,320,720
- Task: T17
- Task scuro: T32
- Dati: lo scanner `SCANNER`, all'ora `SCAN_NOW`
- Testi: barra «Dal vetro, 3 pagine»; sopra l'anteprima «Elimina pagina» e «Pagina 3 di 3»; «Metti il foglio successivo sul vetro e premi Un'altra pagina.»; «Un'altra pagina» e «Fatto: 3 pagine in un PDF»
- Layout: tre miniature nella colonna, la terza scelta; due pulsanti in fondo al pannello
- Componenti: pulsante secondario «Un'altra pagina», primario «Fatto»
- Stati: «Elimina pagina» toglie la pagina scelta, con l'avviso di Documenti e Annulla per 6 secondi; i numeri della colonna sono i posti nel PDF
- Test: scansione: più pagine dal vetro
- Note: voce scura fatta in T32, confronto `cp/scansione-piupagine-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scansione-piupagine.spec.ts
- Spec scuro: e2e/design/cp-scansione-piupagine-scuro.spec.ts
- Fatto: sì

### Chiudere senza salvare
- Tavola: `cp/scansione-chiudi.html`
- Tavola scura: `cp/scansione-chiudi-scuro.html`
- Scenario: pronta
- Passi: scansionare tre pagine dal vetro, poi «Chiudi»
- Regione: 82,60,290,152
- Task: T17
- Task scuro: T32
- Dati: lo scanner `SCANNER`, all'ora `SCAN_NOW`
- Testi: «Chiudere senza salvare?» con «Le 3 pagine scansionate non sono in Documenti: chiudendo si perdono.» (una sola: «La pagina scansionata non è in Documenti: chiudendo si perde.»), «Annulla» e «Chiudi senza salvare»; con un ritaglio «Il ritaglio non è salvato: chiudendo si perde. Il documento di partenza resta com'è.»; con il ritaglio di una fotocopia «Il foglio scansionato e il suo ritaglio non sono in Documenti: chiudendo si perdono.» («… aprendo l'altro documento si perdono.» dall'avviso); dall'avviso del documento arrivato «Aprire il documento arrivato?», «Il ritaglio non è salvato: aprendo l'altro documento si perde.» e «Apri senza salvare»
- Layout: riquadro largo 290 px sotto «Chiudi»; per il documento arrivato, in alto sopra il pannello
- Componenti: riquadro di conferma (come «Spostare nel Cestino») con pulsante senza fondo e pulsante rosso
- Stati: Esc o «Annulla» chiudono la domanda e tengono tutto; senza pagine, con il ritaglio salvato o uscito con una stampa finita non si chiede niente; anche «Apri in Documenti» della fascia verde e «Fatto» dopo una stampa annullata chiedono, con un ritaglio non salvato
- Note: aggiunta il 2026-12-22, dopo la contro-proposta
- Spec: e2e/design/cp-scansione-chiudi.spec.ts
- Spec scuro: e2e/design/cp-scansione-chiudi-scuro.spec.ts
- Fatto: sì

### Dall'alimentatore, incompleta
- Tavola: `cp/scansione-alimentatore.html`
- Tavola scura: `cp/scansione-alimentatore-scuro.html`
- Scenario: alimentatore-inceppato
- Passi: scegliere «Alimentatore», premere Scansiona, aspettare le 2 pagine e l'avviso
- Regione: 800,0,320,720
- Task: T17
- Task scuro: T32
- Dati: l'inceppamento dopo `pages: 2` con «un foglio si è inceppato nell'alimentatore»
- Testi: barra «Dall'alimentatore, 2 pagine»; pillola «alimentatore inceppato»; fascia «Sono arrivate 2 pagine su 5» con «Il foglio 3 si è inceppato. Toglilo, rimetti i fogli che mancano e continua: le pagine si aggiungono in fondo.»; «Continua dall'alimentatore» e «Fatto: 2 pagine in un PDF»; oggi «Scansione incompleta: un foglio si è inceppato nell'alimentatore…»
- Layout: la fascia ambra sta nel pannello sopra i pulsanti
- Componenti: fascia ambra, pulsante secondario e primario
- Stati: le pagine arrivate restano nella colonna
- Test: scansione: incompleta
- Note: voce scura fatta in T32, confronto `cp/scansione-alimentatore-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scansione-alimentatore.spec.ts
- Spec scuro: e2e/design/cp-scansione-alimentatore-scuro.spec.ts
- Fatto: sì

### Una pagina arrivata
- Tavola: nessuna
- Perché: la tavola delle più pagine (`cp/scansione-piupagine.html`) disegna lo stesso stato con tre pagine; con una pagina cambia solo il conteggio
- Scenario: pronta
- Passi: scansionare una pagina e aspettare che arrivi; il ritaglio non si apre da solo
- Task: T17
- Testi: barra «Dal vetro, 1 pagina»; «Fatto: 1 pagina in un PDF»
- Layout: come «Più pagine dal vetro» con una miniatura
- Componenti: come «Più pagine dal vetro»
- Stati: «Elimina pagina» e «Un'altra pagina» usabili
- Test: scansione: pronta, in corso e con la prima pagina
- Screenshot: scansione-salvata

### Alimentatore vuoto
- Tavola: nessuna
- Perché: nessuna tavola disegna la scansione dall'alimentatore vuoto; è la fascia ambra di «Dall'alimentatore, incompleta» con il suo testo
- Scenario: alimentatore-vuoto
- Passi: scegliere «Alimentatore» e premere Scansiona
- Task: T17
- Dati: l'alimentatore `adf: "empty"`
- Testi: «Non ci sono fogli nell'alimentatore» con il rimedio, nella fascia al posto della riga di stato di oggi
- Layout: fascia nel pannello sopra il pulsante
- Componenti: fascia ambra
- Stati: Scansiona resta usabile per riprovare
- Test: scansione: alimentatore vuoto
- Screenshot: alimentatore-vuoto

### Scanner non trovato
- Tavola: nessuna
- Perché: nessuna tavola disegna lo scanner che non risponde; è la fascia rossa della tavola Sistema nel pannello
- Scenario: scanner-assente
- Passi: aprire Scansiona con lo scanner eSCL che non risponde
- Task: T17
- Testi: «Non trovo lo scanner» con il motivo e «Cerca di nuovo lo scanner»
- Layout: fascia nel pannello, righe spente
- Componenti: fascia rossa con un pulsante
- Stati: Scansiona spento finché lo scanner non torna
- Test: scansione: alimentatore vuoto
- Screenshot: scanner-non-trovato

### Scansione salvata
- Tavola: nessuna
- Perché: le tavole finiscono sul pulsante «Fatto»; dopo il salvataggio l'editor dice dove è andata, con la fascia verde
- Scenario: pronta
- Passi: scansionare una pagina e premere «Fatto»
- Task: T17
- Testi: «Salvata in Documenti» con il nome e «Apri in Documenti»
- Layout: fascia in cima all'anteprima
- Componenti: fascia di fatto con un pulsante
- Stati: la scansione nuova compare in cima a Documenti
- Test: scansione: pronta, in corso e con la prima pagina
- Screenshot: scansione-fatta
