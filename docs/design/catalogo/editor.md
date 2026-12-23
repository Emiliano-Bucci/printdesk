# editor

L'editor a finestra intera: la cornice (barra con Chiudi e nome, colonna delle pagine, anteprima) e il pannello Stampa. Salva e Condividi stanno in `salva.md`, il ritaglio in `ritaglio.md`, la stampa in corso in `stampa.md`, la scansione in `scansione.md`. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara.

La regione del pannello è la sua colonna (320 px a destra, dalla barra del titolo in giù): la colonna delle pagine e il foglio dell'anteprima sono disegni nella tavola e pagine vere nell'app. La cornice si confronta sulla striscia in alto, sopra le miniature.

Sparisce la riga «Altre opzioni»: Pagine, Margini, Qualità e Fronte e retro diventano righe del pannello, e il foglio di prova del fronte e retro si stampa dalla riga Fronte e retro (fatto da T13). Formato e Tipo stanno nel menu della riga Carta, che li apre sotto la riga; il senza bordi è la scelta «Senza bordi» della riga Margini, che cambia da sola la carta con la prima fotografica che lo permette. Il riepilogo per intero («2 pagine, solo fronte, a colori: 2 fogli A4.») resta per il lettore di schermo nello scontrino; la stima dell'inchiostro (`inkEstimate` in `printOptions.ts`) usa la resa dichiarata delle HP 302 e i livelli letti dalla stampante.

### Cornice: barra, colonna delle pagine e anteprima
- Tavola: `cp/editor.html`
- Tavola scura: `cp/editor-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf` di 3 pagine dalla Scrivania, aspettare le miniature disegnate, escludere la pagina 3 dalla colonna
- Regione: 0,0,1120,96
- Task: T12
- Task scuro: T30
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: barra con «Chiudi», «relazione.pdf» e «3 pagine, A4, dal Mac» (un documento di Documenti: «3 pagine, PDF, da Documenti», `cp/editor-salva.html`); colonna «Pagine» con «3 esclusa» e «Aggiungi»; sopra l'anteprima «Ritaglia», ruota a sinistra e a destra, «Adatta · Reale · Riempi»; sotto «Foglio 1 di 2, la pagina 3 è esclusa» e lo zoom «84%»; oggi l'editor sta dentro la finestra con la barra laterale
- Layout: finestra intera senza barra laterale: barra del titolo alta 52 px con la pillola al centro, colonna delle pagine larga 124 px, anteprima al centro, pannello largo 320 px a destra
- Componenti: miniature con la casella di inclusione, pulsante «Aggiungi», barra degli strumenti dell'anteprima con segmenti, controllo dello zoom; sul foglio i 3 mm che la stampante non raggiunge hanno un velo bianco al 75% e la linea tratteggiata sul limite, con Senza bordi nessuno dei due
- Stati: la pagina scelta ha l'anello verde pino di 2 px; la pagina esclusa ha la miniatura sbiadita con la casella vuota, e il testo «3 esclusa» pieno
- Note: voce scura fatta in T30, confronto `cp/editor-scuro` e leggibilità verdi, tranne gli stati del numero dello zoom sotto l'anteprima, che sopra e premuto cambia solo il testo
- Spec: e2e/design/cp-editor.spec.ts
- Spec scuro: e2e/design/cp-editor-scuro.spec.ts
- Fatto: sì

### Pannello Stampa, preset Documento
- Tavola: `cp/editor.html`
- Tavola scura: `cp/editor-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf` di 3 pagine, aspettare le miniature disegnate
- Regione: 800,0,320,720
- Task: T13
- Task scuro: T30
- Dati: `relazione.pdf` di `makePdf(3)`, inchiostro di `INKS_OK` (`level: 80`, `level: 70`)
- Testi: schede «Stampa · Salva · Condividi»; preset «Documento · A4 comune» e «Foto · 10×15 lucida»; righe «Copie», «Pagine: Tutte · Scegli», «Colore: A colori · Bianco e nero», «Carta: A4, carta comune», «Margini: Normali · Senza bordi», «Qualità: Bozza · Normale · Alta», «Fronte e retro · In due giri: ti diciamo quando girare i fogli»; scontrino «2 fogli A4 · a colori, solo fronte» con «Nero 80 → 79%» e «Colore 70 → 67%»; pulsante «Stampa 2 pagine»; prima di T13 «3 pagine, solo fronte, a colori: 3 fogli A4.» e la riga «Altre opzioni»; con le pagine tolte dalla colonna Pagine resta «Tutte», come nella tavola
- Layout: schede in alto, due preset affiancati, righe alte 48 px con l'etichetta a sinistra e il controllo a destra, scontrino in fondo su fondo `#FBF8F3` con il pulsante grande
- Componenti: preset a scheda, contatore, segmenti, menu della carta, interruttore, barre dell'inchiostro con la parte che si consuma tratteggiata
- Stati: il preset scelto ha l'anello verde pino e lo sfondo della selezione; Senza bordi non si mostra dove la carta non lo permette
- Test: editor: pronto e altre opzioni
- Note: voce scura fatta in T30, confronto `cp/editor-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-pannello.spec.ts
- Spec scuro: e2e/design/cp-editor-scuro.spec.ts
- Fatto: sì

### Preset Foto con senza bordi
- Tavola: `cp/editor-foto.html`
- Tavola scura: `cp/editor-foto-scuro.html`
- Scenario: foto-senza-bordi
- Passi: aprire una foto JPEG, scegliere il preset Foto
- Regione: 800,0,320,720
- Task: T13
- Task scuro: T30
- Dati: la carta om_small-photo_100x150mm su photographic-glossy, la foto di `makePng`
- Testi: barra «foto-mare.jpg · 1 foto, 4032 × 3024»; «Carta: 10×15, fotografica lucida»; sotto Margini «La foto riempie il foglio: i bordi si tagliano un poco»; «Una foto sola: niente scelta di pagine né fronte e retro.»; scontrino «1 foglio 10×15 · a colori, alta qualità»; pulsante «Stampa la foto»
- Layout: la colonna delle pagine resta anche con una foto sola, con la sua miniatura e «Aggiungi»; le righe Pagine e Fronte e retro non ci sono
- Componenti: preset Foto scelto, Senza bordi scelto, Qualità Alta scelta
- Stati: le righe che non si possono usare non si mostrano (oggi si mostrano spente)
- Note: voce scura fatta in T30, confronto `cp/editor-foto-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-foto.spec.ts
- Spec scuro: e2e/design/cp-editor-foto-scuro.spec.ts
- Fatto: sì

### Scegliere le pagine e fronte e retro
- Tavola: `cp/editor-pagine.html`
- Tavola scura: `cp/editor-pagine-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf`, Pagine «Scegli» con `1-2`, accendere Fronte e retro
- Regione: 800,0,320,720
- Task: T13
- Task scuro: T30
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: campo «1-2» con «Per esempio 1-3, 5. Oppure togli le pagine dalla colonna a sinistra.»; riga riassunta «Colore, carta, margini · A colori, A4 comune, normali»; «Fronte e retro · In due giri. Prima volta? Stampa il foglio di prova»; scontrino «1 foglio A4 · pagine 1-2, fronte e retro»; pulsante «Stampa i fronti (1° giro)»; oggi «3 pagine, fronte e retro, a colori: 2 fogli A4.» dentro «Altre opzioni»
- Layout: con Pagine aperto i preset e le righe di colore, carta, margini e qualità si riassumono in una per far posto al campo; la riga riassunta è un pulsante che le riapre
- Componenti: campo delle pagine con l'aiuto sotto, collegamento «Stampa il foglio di prova» nella riga
- Stati: il campo in errore ha il bordo rosso; il pulsante dice il giro
- Test: editor: pronto e altre opzioni
- Note: voce scura fatta in T30, confronto `cp/editor-pagine-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-pagine.spec.ts
- Spec scuro: e2e/design/cp-editor-pagine-scuro.spec.ts
- Fatto: sì

### Senza bordi spento sulla busta
- Tavola: nessuna
- Perché: le tavole disegnano solo il senza bordi scelto; sulla busta la riga Margini non lo offre
- Scenario: senza-bordi-busta
- Passi: aprire una foto, scegliere 10×15 con Senza bordi, poi la busta
- Task: T13
- Dati: la carta om_small-photo_100x150mm
- Testi: la spiegazione sotto Margini, al posto del testo di oggi in «Altre opzioni»
- Layout: Margini resta una riga con il solo «Normali»
- Componenti: nota sotto la riga
- Stati: Senza bordi non si mostra; torna scegliendo di nuovo la 10×15
- Test: editor: pronto e altre opzioni
- Screenshot: editor-senza-bordi-busta

### Editor in apertura
- Tavola: nessuna
- Perché: le tavole disegnano l'editor con il documento già pronto; in apertura la cornice è la stessa, con la colonna e il foglio vuoti
- Scenario: pronta
- Passi: aprire un PDF lento da leggere e guardare prima delle miniature
- Task: T12
- Testi: «Apro il file…» sotto il nome e «Conto le pagine…» sopra il pulsante
- Layout: barra, colonna e pannello già al loro posto: niente salti quando arriva il documento
- Componenti: il foglio bianco con i margini, la colonna vuota
- Stati: il pulsante Stampa spento finché il documento non è pronto
- Test: editor: pronto e altre opzioni
- Screenshot: editor-apertura

### File non stampabile
- Tavola: nessuna
- Perché: nessuna tavola disegna un file che non si apre; usa la fascia rossa della tavola Sistema dentro la cornice
- Scenario: pronta
- Passi: aprire un file che non è né PDF né immagine
- Task: T12
- Testi: «Questo file non si può stampare» con il motivo e «Scegli un altro file»
- Layout: fascia in cima all'anteprima, pannello con il pulsante spento
- Componenti: fascia rossa con un pulsante
- Stati: Stampa, Salva e Condividi spenti
- Test: editor: pronto e altre opzioni
- Screenshot: editor-file-non-stampabile

### Avvisi sopra il pulsante
- Tavola: nessuna
- Perché: le tavole disegnano lo scontrino senza avvisi; un avviso (carta finita, inchiostro basso, stampante che non risponde) è una riga ambra o rossa sopra il pulsante
- Scenario: inchiostro-basso
- Passi: aprire `relazione.pdf` nello scenario
- Task: T13
- Dati: `INKS_LOW`
- Testi: una riga sola, la più importante, sopra «Stampa 2 pagine»: «Colore quasi finito: circa 20 pagine», «Carta finita: metti fogli A4 nel vassoio»
- Layout: la riga sta nello scontrino, sopra il pulsante, senza spostare le righe del pannello
- Componenti: riga d'avviso con icona
- Stati: con un blocco il pulsante resta usabile e mette in coda; se la stampante non risponde resta spento, con il motivo al posto dell'avviso
- Test: editor: pronto e altre opzioni
- Screenshot: editor-avviso-inchiostro

### Documento arrivato
- Tavola: nessuna
- Perché: nessuna tavola disegna il documento che arriva dal menu PDF del Mac mentre l'editor è aperto; è un riquadro nel pannello, così l'anteprima non si ridisegna
- Scenario: pronta
- Passi: con l'editor aperto, far arrivare un documento da «Stampa con PrintDesk»
- Task: T12
- Testi: «È arrivato un documento dal Mac» con cosa fare e «Apri il documento arrivato»
- Layout: riquadro in cima al pannello, sopra le schede
- Componenti: riquadro `zone` con un pulsante di solo testo
- Stati: «Apri il documento arrivato» chiede conferma («Aprire il documento arrivato?», vedi «Chiudere senza salvare» in `scansione.md`) e, dato il sì, lo apre lasciando il ritaglio non salvato
- Test: editor: pronto e altre opzioni
- Screenshot: editor-documento-arrivato

### Impostazioni non più disponibili
- Tavola: nessuna
- Perché: nessuna tavola disegna la ristampa con impostazioni che la stampante non ha più; è una riga ambra nel pannello
- Scenario: documenti-stampe
- Passi: riaprire `foto-mare` da Documenti con «Cambia e stampa» su una stampante senza la 10×15 (scenario del finto backend `senza-10x15`)
- Task: T13
- Dati: la stampa `foto-mare`
- Testi: «Alcune impostazioni non ci sono più: le ho cambiate» sopra le righe; se non è cambiata nessuna riga (le pagine non tornano, o non si sa se c'è il senza bordi) «Alcune impostazioni non sono più disponibili: controlla prima di stampare»
- Layout: riga in cima al pannello
- Componenti: riga d'avviso ambra
- Stati: le righe cambiate restano evidenziate finché non si toccano
- Test: editor: pronto e altre opzioni
- Screenshot: editor-impostazioni-cambiate
