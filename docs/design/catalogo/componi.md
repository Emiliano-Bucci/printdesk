# componi

Il foglio da comporre: si apre dalla Scrivania, dai Recenti e dall'editor, e si salva da solo in Documenti. Le tavole stanno in `design/proposte-ux/componi/` e `design/proposte-ux/recenti/`. I task sono quelli di `docs/plans/composizione-foglio.md`; la voce scura di tutte è T14. La barra del foglio, i menu a tre puntini ed «Elimina» vengono da `docs/plans/barra-foglio.md` (T28–T31), e la loro voce scura è T31.

La regione è la finestra intera, ma ogni spec confronta solo le parti che nella tavola non sono disegni (`e2e/aiuti/componi-design.ts`): barra, colonna, pannello, finestre. Il contenuto dei fogli resta fuori.

### Foglio vuoto
- Tavola: `componi/vuoto.html`
- Tavola scura: `componi/vuoto-scuro.html`
- Scenario: pronta
- Passi: «Componi un foglio» dalla Scrivania
- Regione: 0,0,1120,720
- Task: T7
- Task scuro: T14
- Dati: nessuno
- Testi: barra «Chiudi», «Foglio senza titolo» e «1 foglio, A4»; colonna «Fogli» con «Foglio»; sul foglio da dove prendere qualcosa; pannello «Foglio e stampa»
- Layout: finestra intera: barra del titolo di 52 px con la pillola e la versione, sotto la barra del foglio (Chiudi, Aggiungi, Annulla e Ripeti a sinistra; nome ed Elimina a destra), colonna dei fogli di 124 px, foglio al centro, pannello di 320 px
- Componenti: miniature dei fogli, menu «Aggiungi», Annulla e Ripeti, righe del pannello, scontrino
- Stati: «Stampa» è spento finché non c'è niente; il bordo che la stampante non raggiunge è velato, con un filo tratteggiato
- Spec: e2e/design/componi-vuoto.spec.ts
- Spec scuro: e2e/design/componi-vuoto-scuro.spec.ts
- Fatto: sì

### Menu Aggiungi
- Tavola: `componi/aggiungi.html`
- Tavola scura: `componi/aggiungi-scuro.html`
- Scenario: pronta
- Passi: premere «Aggiungi»
- Regione: 0,0,1120,720
- Task: T9
- Task scuro: T14
- Dati: nessuno
- Testi: «Un file», «Una scansione», «Un documento», ognuno con una riga sotto
- Layout: riquadro di 306 px sotto il pulsante
- Componenti: voci con icona, titolo e testo
- Stati: la voce sotto il mouse o con il fuoco ha il fondo; ci si muove con le frecce, Tab ed Esc chiudono; entra ed esce con la molla dei riquadri
- Spec: e2e/design/componi-aggiungi.spec.ts
- Spec scuro: e2e/design/componi-aggiungi-scuro.spec.ts
- Fatto: sì

### Quali pagine di un PDF
- Tavola: `componi/aggiungi-pdf.html`
- Tavola scura: `componi/aggiungi-pdf-scuro.html`
- Scenario: pronta
- Passi: aggiungere un PDF di 6 pagine, scegliere la 2 e la 5
- Regione: 0,0,1120,720
- Task: T9
- Task scuro: T14
- Dati: `relazione.pdf` nelle prove è `makePdf`, qui con 6 pagine
- Testi: «Quali pagine?», «2 pagine scelte su 6», «Come metterle: Insieme su questo foglio · Una per foglio», «Metti 2 pagine»
- Layout: finestra di 700 px, sei miniature per riga
- Componenti: miniature con la casella, segmenti, pulsanti della finestra
- Stati: la pagina scelta ha l'anello verde pino di 2 px; senza pagine scelte il pulsante è spento
- Spec: e2e/design/componi-aggiungi-pdf.spec.ts
- Spec scuro: e2e/design/componi-aggiungi-pdf-scuro.spec.ts
- Fatto: sì

### Quale documento salvato
- Tavola: `componi/aggiungi-documento.html`
- Tavola scura: `componi/aggiungi-documento-scuro.html`
- Scenario: archivio
- Passi: Aggiungi, «Un documento»
- Regione: 0,0,1120,720
- Task: T9
- Task scuro: T14
- Dati: i tre documenti di `archivio`: `Bolletta luce`, `Ricetta nonna`, `Contratto affitto`
- Testi: «Quale documento?», nome e pagine di ognuno, «Annulla»
- Layout: finestra con le schede dei documenti
- Componenti: schede con miniatura e nome
- Stati: la scheda sotto il mouse ha il bordo; un documento con più pagine passa da «Quali pagine?»
- Spec: e2e/design/componi-aggiungi-documento.spec.ts
- Spec scuro: e2e/design/componi-aggiungi-documento-scuro.spec.ts
- Fatto: sì

### Una scansione da aggiungere
- Tavola: `componi/aggiungi-scansione.html`
- Tavola scura: `componi/aggiungi-scansione-scuro.html`
- Scenario: pronta
- Passi: Aggiungi, «Una scansione»
- Regione: 0,0,1120,720
- Task: T10
- Task scuro: T14
- Dati: nessuno
- Testi: «Aggiungi una scansione», «Ritaglia ai bordi», «Tieni in Documenti», «Scansiona»
- Layout: finestra con il disegno del vetro a sinistra e le scelte a destra
- Componenti: segmenti, interruttori, pulsanti della finestra
- Stati: «Scansiona» è spento finché lo scanner non si trova
- Spec: e2e/design/componi-aggiungi-scansione.spec.ts
- Spec scuro: e2e/design/componi-aggiungi-scansione-scuro.spec.ts
- Fatto: sì

### La scansione arrivata
- Tavola: `componi/aggiungi-scansione-fatta.html`
- Tavola scura: `componi/aggiungi-scansione-fatta-scuro.html`
- Scenario: pronta
- Passi: scansionare un foglio sul vetro
- Regione: 0,0,1120,720
- Task: T10
- Task scuro: T14
- Dati: una scansione disegnata dalla prova, 210 × 290 mm a 150 dpi
- Testi: «Bordi trovati» con le misure, «Metti sul foglio»
- Layout: la scansione a sinistra, le scelte a destra
- Componenti: riga di esito, interruttori, pulsanti della finestra
- Stati: sotto «Scansione fatta» c'è l'esito, anche quando i bordi non si trovano; la riga di un avviso si apre con la molla
- Note: la pagina a sinistra è un disegno nella tavola e una scansione nell'app: si confrontano testata, colonna di destra e pulsanti
- Spec: e2e/design/componi-aggiungi-scansione-fatta.spec.ts
- Spec scuro: e2e/design/componi-aggiungi-scansione-fatta-scuro.spec.ts
- Fatto: sì

### Un elemento scelto
- Tavola: `componi/elemento.html`
- Tavola scura: `componi/elemento-scuro.html`
- Scenario: pronta
- Passi: aggiungere una foto di 150 × 100 mm, sceglierla
- Regione: 0,0,1120,720
- Task: T8
- Task scuro: T14
- Dati: nessuno
- Testi: scheda «Elemento» con «Larghezza», «Altezza», «Da sinistra», «Dall'alto», «Rotazione», «Centra», «Riempi il foglio»; sotto il foglio «Frecce per spostare, Canc per eliminare»
- Layout: le maniglie agli angoli e quella per girare sopra l'elemento, la misura sotto
- Componenti: campi con l'unità, lucchetto delle proporzioni, comandi dell'elemento nella barra
- Stati: la selezione sfuma con react-spring, ma il posto no: trascinando l'elemento segue il mouse
- Note: la foto e il suo nome restano fuori dal confronto, e il foglio, che nella tavola ha un altro ingrandimento
- Spec: e2e/design/componi-elemento.spec.ts
- Spec scuro: e2e/design/componi-elemento-scuro.spec.ts
- Fatto: sì

### Ritagliare un elemento
- Tavola: `componi/ritaglia.html`
- Tavola scura: `componi/ritaglia-scuro.html`
- Scenario: pronta
- Passi: scegliere una foto e premere «Ritaglia», o fare doppio clic; tenere 110 × 80 mm
- Regione: 0,0,1120,720
- Task: T18
- Task scuro: T19
- Dati: nessuno
- Testi: «Ritaglia», «Proporzioni» con «Libere», «Originali», «10×15» e «1:1», «Cosa resta» con «Larghezza» e «Altezza», «Torna alla foto intera» (per un PDF «Torna alla pagina intera»), «Annulla» e «Applica»; sotto il foglio «Trascina i bordi per tagliare, la foto per spostarla. ↩ applica, esc annulla»
- Layout: la cornice con otto maniglie e i terzi, la parte tagliata velata, la misura di quello che resta sotto la foto intera; il pannello prende il posto delle schede
- Componenti: maniglie, scelta a segmenti larga quanto il pannello, campi con l'unità
- Stati: gli altri comandi della barra sono spenti e «Ritaglia» è premuto; senza ritaglio «Torna alla foto intera» è spento; la cornice sfuma con react-spring e segue il mouse senza ritardo
- Note: restano fuori dal confronto la foto e il foglio, che nella tavola ha un altro ingrandimento
- Spec: e2e/design/componi-ritaglia.spec.ts
- Spec scuro: e2e/design/componi-ritaglia-scuro.spec.ts
- Fatto: sì

### Un elemento ritagliato
- Tavola: `componi/ritagliata.html`
- Tavola scura: `componi/ritagliata-scuro.html`
- Scenario: pronta
- Passi: come sopra, poi «Applica»
- Regione: 0,0,1120,720
- Task: T18
- Task scuro: T19
- Dati: nessuno
- Testi: «Foto ritagliata, si stampa nitida», «Modifica il ritaglio», «Togli»; sotto il foglio «Doppio clic per ritagliare, Canc per eliminare»
- Layout: come «Un elemento scelto», con una riga in fondo ai campi per il ritaglio
- Componenti: campi con l'unità, pulsanti di testo
- Stati: la riga c'è solo se l'elemento è ritagliato
- Note: la foto e il suo nome restano fuori dal confronto, e il foglio, che nella tavola ha un altro ingrandimento
- Spec: e2e/design/componi-ritagliata.spec.ts
- Spec scuro: e2e/design/componi-ritagliata-scuro.spec.ts
- Fatto: sì

### Un elemento girato
- Tavola: `componi/ruota.html`
- Tavola scura: `componi/ruota-scuro.html`
- Scenario: pronta
- Passi: girare la foto di 12°
- Regione: 0,0,1120,720
- Task: T8
- Task scuro: T14
- Dati: nessuno
- Testi: «Rotazione 12 gradi» e «Raddrizza»; mentre si gira «Tieni premuto Maiuscole per girare di 15° alla volta»
- Layout: come un elemento scelto
- Componenti: campo della rotazione, «Raddrizza»
- Stati: «Raddrizza» c'è solo se l'elemento non è ad angolo retto
- Note: il suggerimento in fondo c'è solo durante il gesto: lo prova e2e/componi-gesti.spec.ts
- Spec: e2e/design/componi-ruota.spec.ts
- Spec scuro: e2e/design/componi-ruota-scuro.spec.ts
- Fatto: sì

### Più elementi su due fogli
- Tavola: `componi/piu-elementi.html`
- Tavola scura: `componi/piu-elementi-scuro.html`
- Scenario: pronta
- Passi: tre foto sul primo foglio e una sul secondo, sceglierne una
- Regione: 0,0,1120,720
- Task: T8
- Task scuro: T14
- Dati: nessuno
- Testi: «2 fogli, A4», «Stampa 2 fogli»
- Layout: due miniature nella colonna
- Componenti: miniature con Elimina e Sposta
- Stati: trascinando compaiono le guide e la distanza in millimetri
- Note: guide e riga in fondo sono a metà di un trascinamento: le prova e2e/componi-gesti.spec.ts
- Spec: e2e/design/componi-piu-elementi.spec.ts
- Spec scuro: e2e/design/componi-piu-elementi-scuro.spec.ts
- Fatto: sì

### Un elemento fuori dall'area di stampa
- Tavola: `componi/fuori-area.html`
- Tavola scura: `componi/fuori-area-scuro.html`
- Scenario: pronta
- Passi: spostare la foto a 69 mm da sinistra
- Regione: 0,0,1120,720
- Task: T8
- Task scuro: T14
- Dati: nessuno
- Testi: «Una parte di foto-mare.jpg non si stampa», «Esce di … a destra, dove la stampante non arriva», «Riporta dentro»
- Layout: la fascia sta sopra il foglio e non lo sposta
- Componenti: fascia ambra con il suo pulsante, tratteggio sulla parte che esce
- Stati: durante un gesto la fascia resta com'era, e si aggiorna alla fine
- Spec: e2e/design/componi-fuori-area.spec.ts
- Spec scuro: e2e/design/componi-fuori-area-scuro.spec.ts
- Fatto: sì

### Due fogli da stampare
- Tavola: `componi/stampa.html`
- Tavola scura: `componi/stampa-scuro.html`
- Scenario: pronta
- Passi: due fogli con le foto, niente di scelto
- Regione: 0,0,1120,720
- Task: T11
- Task scuro: T14
- Dati: inchiostro di `INKS_OK` (`level: 80`, `level: 70`)
- Testi: «Carta», «Verso», «Margini», «Colore», «Qualità», «Copie», «Fronte e retro»; «2 fogli A4», «Stampa 2 fogli»
- Layout: il pannello con le righe della stampa e lo scontrino in fondo
- Componenti: le righe del pannello Stampa dell'editor, più «Verso»
- Stati: «Fronte e retro» si apre con la molla da due fogli in su; a stampa finita o annullata il pulsante pieno è «Torna al foglio», che lascia il foglio com'era: si esce solo con «Chiudi»
- Spec: e2e/design/componi-stampa.spec.ts
- Spec scuro: e2e/design/componi-stampa-scuro.spec.ts
- Fatto: sì

### La terza azione sulla Scrivania
- Tavola: `componi/scrivania.html`
- Tavola scura: `componi/scrivania-scuro.html`
- Scenario: documenti-stampe
- Passi: aprire l'app
- Regione: 0,0,1120,374
- Task: T13
- Task scuro: T14
- Dati: nessuno
- Testi: «Componi un foglio», «Foto, PDF e scansioni insieme»
- Layout: tre azioni impilate accanto alla zona di rilascio
- Componenti: la scheda delle azioni
- Stati: come Fotocopia e Scansiona; con la stampa di un foglio in corso o da riprendere porta a quella
- Note: il resto della Scrivania è in `scrivania.md`
- Spec: e2e/design/componi-scrivania.spec.ts
- Spec scuro: e2e/design/componi-scrivania-scuro.spec.ts
- Fatto: sì

### Componi nella barra dell'editor
- Tavola: `componi/editor.html`
- Tavola scura: `componi/editor-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf` di 3 pagine
- Regione: 124,52,676,44
- Task: T13
- Task scuro: T14
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: «Componi» fra «Ritaglia» e le rotazioni
- Layout: la barra sopra l'anteprima
- Componenti: pulsante con icona e testo
- Stati: spento durante una stampa e senza pagine
- Note: il resto dell'editor è in `editor.md`, e lo confronta lo stesso spec
- Spec: e2e/design/cp-editor.spec.ts
- Spec scuro: e2e/design/cp-editor-scuro.spec.ts
- Fatto: sì

### Recenti a schede larghe
- Tavola: `recenti/b.html`
- Tavola scura: `recenti/b-scuro.html`
- Scenario: documenti-stampe
- Passi: aprire l'app
- Regione: 260,376,820,284
- Task: T13
- Task scuro: T14
- Dati: le stampe e le scansioni di `documenti-stampe`
- Testi: nome fino a due righe, «3 pagine, 2 copie · oggi alle 10.40», «Apri», «Ristampa così»
- Layout: quattro schede su due colonne, alte 136 px, con la miniatura a sinistra
- Componenti: schede con miniatura, nome, dettaglio e pulsanti sempre visibili
- Stati: sotto il mouse o col fuoco la scheda ha il bordo verde pino e il pulsante principale si riempie; «Apri» copre tutta la scheda, una stampa no
- Note: si confrontano posto, misure e colori: documenti e miniature della tavola non sono quelli delle prove
- Spec: e2e/design/recenti-b.spec.ts
- Spec scuro: e2e/design/recenti-b.spec.ts
- Fatto: sì

### Il menu di un elemento
- Tavola: `componi/elemento-menu.html`
- Tavola scura: `componi/elemento-menu-scuro.html`
- Scenario: pronta
- Passi: aggiungere una foto e premere i tre puntini accanto al suo angolo
- Regione: 0,0,1120,720
- Task: T29
- Task scuro: T31
- Dati: nessuno
- Testi: «Ritaglia», «Gira a sinistra», «Gira a destra», «Porta avanti», «Porta dietro», «Duplica», «Togli dal foglio» con Canc
- Layout: riquadro di 236 px sotto i tre puntini, sopra dove non ci sta
- Componenti: voci con icona e testo, fili fra i gruppi
- Stati: «Porta avanti» e «Porta dietro» sono spente quando non c'è niente da scavalcare; «Togli» è in rosso; entra ed esce con la molla dei riquadri
- Spec: e2e/design/componi-elemento-menu.spec.ts
- Spec scuro: e2e/design/componi-elemento-menu-scuro.spec.ts
- Fatto: sì

### Il menu di un foglio
- Tavola: `componi/fogli-menu.html`
- Tavola scura: `componi/fogli-menu-scuro.html`
- Scenario: pronta
- Passi: aggiungere un secondo foglio e premere i tre puntini sulla miniatura del primo
- Regione: 0,0,1120,720
- Task: T29
- Task scuro: T31
- Dati: nessuno
- Testi: «Sposta prima», «Sposta dopo», «Elimina il foglio»
- Layout: riquadro di 236 px sotto i tre puntini della miniatura
- Componenti: le stesse voci degli altri menu
- Stati: sul primo foglio «Sposta prima» è spenta, sull'ultimo «Sposta dopo»; con un foglio solo i tre puntini non ci sono
- Spec: e2e/design/componi-fogli-menu.spec.ts
- Spec scuro: e2e/design/componi-fogli-menu-scuro.spec.ts
- Fatto: sì

### Eliminare il foglio aperto
- Tavola: `componi/elimina.html`
- Tavola scura: `componi/elimina-scuro.html`
- Scenario: pronta
- Passi: aggiungere una foto e premere «Elimina» a destra nella barra del foglio
- Regione: 0,0,1120,720
- Task: T30
- Task scuro: T31
- Dati: nessuno
- Testi: «Spostare nel Cestino?», «Foglio senza titolo va nel Cestino del Mac: lo recuperi da lì finché non lo svuoti.», «Annulla», «Sposta nel Cestino»
- Layout: riquadro di 290 px sotto il pulsante, allineato a destra
- Componenti: la stessa domanda di Documenti
- Stati: Esc e «Annulla» chiudono senza cambiare niente; dopo il sì l'avviso ha «Annulla»; un foglio mai salvato e vuoto non si elimina
- Spec: e2e/design/componi-elimina.spec.ts
- Spec scuro: e2e/design/componi-elimina-scuro.spec.ts
- Fatto: sì

### Il menu di un recente
- Tavola: `recenti/menu.html`
- Tavola scura: `recenti/menu-scuro.html`
- Scenario: documenti-stampe
- Passi: premere i tre puntini della prima scheda dei Recenti
- Regione: 0,0,1120,720
- Task: T30
- Task scuro: T31
- Dati: le stampe di `documenti-stampe`
- Testi: «Modifica e stampa», «Mostra nel Finder», «Elimina»
- Layout: riquadro di 236 px sotto i tre puntini, sopra dove non ci sta
- Componenti: le stesse voci degli altri menu
- Stati: una scansione non ha «Modifica e stampa»
- Spec: e2e/design/recenti-menu.spec.ts
- Spec scuro: e2e/design/recenti-menu-scuro.spec.ts
- Fatto: sì
