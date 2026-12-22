# fotocopia

Il foglio Fotocopia sopra la Scrivania: dal vetro, dall'alimentatore, in corso, finita, e i sette stati dell'alimentatore. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. La regione è il foglio (680 × 470 a 330,110): dietro il velo ci sono le miniature dei recenti, che l'app rende dai file.

### Dal vetro
- Tavola: `cp/fotocopia.html`
- Tavola scura: `cp/fotocopia-scuro.html`
- Scenario: pronta
- Passi: aprire l'app, aspettare «Pronta», fare clic su Fotocopia nella Scrivania, togliere il mouse
- Regione: 330,110,680,470
- Task: T11
- Task scuro: T29
- Dati: carta `defaultMedia: "A4"`
- Testi: «Foglio sul vetro a faccia in giù, nell'angolo con la freccia. Più fogli? Usa l'alimentatore.»; «Da dove: Dal vetro · Dall'alimentatore», «Copie», «Colore: A colori · Bianco e nero», «Prima fammela vedere · Si apre nell'editor: ritagli, poi stampi», «Annulla» e «Fai 1 copia»; prima di T11 «Fammela vedere prima» e «Foglio sul vetro»
- Layout: foglio di 680 × 470 con il disegno del vetro a sinistra e le righe delle opzioni a destra, pulsanti in fondo a destra (nell'app a metà della Scrivania, a destra della barra laterale, e a 110 px dall'alto in una finestra alta 720); prima di T11 un foglio a colonna sola
- Componenti: segmenti per Da dove e Colore, contatore delle copie, interruttore, pulsante secondario e primario
- Stati: l'interruttore spento; il pulsante dice il numero di copie
- Test: fotocopia
- Note: voce scura fatta in T29, confronto `cp/fotocopia-scuro` e leggibilità verdi
- Spec: e2e/design/cp-fotocopia.spec.ts
- Spec scuro: e2e/design/cp-fotocopia-scuro.spec.ts
- Fatto: sì

### Dall'alimentatore vuoto
- Tavola: `cp/fotocopia-alimentatore.html`
- Tavola scura: `cp/fotocopia-alimentatore-scuro.html`
- Scenario: alimentatore-vuoto
- Passi: aprire Fotocopia e scegliere «Dall'alimentatore»
- Regione: 330,110,680,470
- Task: T11
- Task scuro: T29
- Dati: l'alimentatore `adf: "empty"`
- Testi: «Fogli a faccia in su nell'alimentatore, fino a 35.» e la riga dello stato dell'alimentatore vuoto sopra i pulsanti, «L'alimentatore è vuoto: metti i fogli a faccia in su.»; prima di T11 quella riga stava sotto il disegno
- Layout: il disegno a sinistra mostra l'alimentatore al posto del vetro
- Componenti: riga d'avviso ambra sopra i pulsanti
- Stati: «Fai 1 copia» spento finché l'alimentatore è vuoto
- Note: voce scura fatta in T29, confronto `cp/fotocopia-alimentatore-scuro` e leggibilità verdi
- Spec: e2e/design/cp-fotocopia-alimentatore.spec.ts
- Spec scuro: e2e/design/cp-fotocopia-alimentatore-scuro.spec.ts
- Fatto: sì

### Copia in corso
- Tavola: `cp/fotocopia-incorso.html`
- Tavola scura: `cp/fotocopia-incorso-scuro.html`
- Scenario: pronta
- Passi: aprire Fotocopia, 2 copie, trattenere i lavori, «Fai 2 copie»
- Regione: 330,110,680,470
- Task: T11
- Task scuro: T29
- Dati: carta `defaultMedia: "A4"`
- Testi: pillola «copia 1 di 2»; passi «Scansione · Pagina 1 di 1» e «Stampa · Copia 1 di 2»; «Puoi chiudere: la copia continua.» e «Annulla la copia»; durante la scansione il passo Scansione dice come va (come la scansione) e Stampa «2 copie, dopo la scansione»; con più pagine Stampa aggiunge «· pagina N di M»; prima di T11 «Preparo la copia…» e «Non durante la copia: fermala con Annulla»
- Layout: le opzioni lasciano il posto ai due passi con l'avanzamento
- Componenti: righe di avanzamento, pulsante «Annulla la copia»
- Stati: il foglio si chiude e la copia continua (la pillola la segue); un secondo lavoro dalla Scrivania resta impedito finché la copia gira
- Note: voce scura fatta in T29, confronto `cp/fotocopia-incorso-scuro` e leggibilità verdi
- Spec: e2e/design/cp-fotocopia-incorso.spec.ts
- Spec scuro: e2e/design/cp-fotocopia-incorso-scuro.spec.ts
- Fatto: sì

### Copia finita
- Tavola: `cp/fotocopia-finita.html`
- Tavola scura: `cp/fotocopia-finita-scuro.html`
- Scenario: pronta
- Passi: come «Copia in corso», poi liberare i lavori e aspettare la fine
- Regione: 330,110,680,470
- Task: T11
- Task scuro: T29
- Dati: carta `defaultMedia: "A4"`
- Testi: «Sono uscite 2 copie», «Il foglio originale è ancora sul vetro.», «Un'altra copia» e «Fatto»; con una copia «È uscita 1 copia», dall'alimentatore «Gli originali sono usciti dall'alimentatore.»
- Layout: messaggio al posto delle opzioni, pulsanti in fondo a destra
- Componenti: segno di fatto verde, pulsante secondario e primario
- Stati: «Un'altra copia» torna alle opzioni con gli stessi valori
- Note: voce scura fatta in T29, confronto `cp/fotocopia-finita-scuro` e leggibilità verdi
- Spec: e2e/design/cp-fotocopia-finita.spec.ts
- Spec scuro: e2e/design/cp-fotocopia-finita-scuro.spec.ts
- Fatto: sì

### Alimentatore con i fogli
- Tavola: nessuna
- Perché: la tavola disegna l'alimentatore vuoto; con i fogli è la stessa riga con il testo neutro
- Scenario: pronta
- Passi: aprire Fotocopia e scegliere «Dall'alimentatore»
- Task: T11
- Testi: «Fogli pronti nell'alimentatore.»
- Layout: come «Dall'alimentatore vuoto»
- Componenti: riga neutra sopra i pulsanti
- Stati: «Fai 1 copia» usabile
- Test: fotocopia: alimentatore con i fogli
- Screenshot: fotocopia-alimentatore-fogli

### Alimentatore al lavoro
- Tavola: nessuna
- Perché: la tavola disegna solo l'alimentatore vuoto; gli altri stati cambiano solo la riga sopra i pulsanti
- Scenario: alimentatore-al-lavoro
- Passi: aprire Fotocopia dall'alimentatore con lo stato `processing`
- Task: T11
- Testi: «L'alimentatore sta già lavorando: aspetta che finisca.»
- Layout: come «Dall'alimentatore vuoto»
- Componenti: riga ambra sopra i pulsanti
- Stati: «Fai 1 copia» spento
- Test: fotocopia: alimentatore al lavoro
- Screenshot: fotocopia-alimentatore-al-lavoro

### Foglio inceppato nell'alimentatore
- Tavola: nessuna
- Perché: la tavola disegna solo l'alimentatore vuoto; gli altri stati cambiano solo la riga sopra i pulsanti
- Scenario: alimentatore-foglio-inceppato
- Passi: aprire Fotocopia dall'alimentatore con lo stato `jam`
- Task: T11
- Testi: «Foglio inceppato nell'alimentatore: toglilo e riprova.»
- Layout: come «Dall'alimentatore vuoto»
- Componenti: riga rossa sopra i pulsanti
- Stati: «Fai 1 copia» spento
- Test: fotocopia: foglio inceppato
- Screenshot: fotocopia-foglio-inceppato

### Foglio non preso
- Tavola: nessuna
- Perché: la tavola disegna solo l'alimentatore vuoto; gli altri stati cambiano solo la riga sopra i pulsanti
- Scenario: alimentatore-foglio-non-preso
- Passi: aprire Fotocopia dall'alimentatore con lo stato `mispick`
- Task: T11
- Testi: «Il foglio non è stato preso: rimettilo e riprova.»
- Layout: come «Dall'alimentatore vuoto»
- Componenti: riga ambra sopra i pulsanti
- Stati: «Fai 1 copia» spento
- Test: fotocopia: foglio non preso
- Screenshot: fotocopia-foglio-non-preso

### Più fogli presi insieme
- Tavola: nessuna
- Perché: la tavola disegna solo l'alimentatore vuoto; gli altri stati cambiano solo la riga sopra i pulsanti
- Scenario: alimentatore-piu-fogli
- Passi: aprire Fotocopia dall'alimentatore con lo stato `multipick`
- Task: T11
- Testi: «Ha preso più fogli insieme: sistemali e riprova.»
- Layout: come «Dall'alimentatore vuoto»
- Componenti: riga ambra sopra i pulsanti
- Stati: «Fai 1 copia» spento
- Test: fotocopia: più fogli presi insieme
- Screenshot: fotocopia-piu-fogli

### Sportello dell'alimentatore aperto
- Tavola: nessuna
- Perché: la tavola disegna solo l'alimentatore vuoto; gli altri stati cambiano solo la riga sopra i pulsanti
- Scenario: alimentatore-sportello-aperto
- Passi: aprire Fotocopia dall'alimentatore con lo stato `hatch-open`
- Task: T11
- Testi: «Lo sportello dell'alimentatore è aperto: chiudilo.»
- Layout: come «Dall'alimentatore vuoto»
- Componenti: riga rossa sopra i pulsanti
- Stati: «Fai 1 copia» spento
- Test: fotocopia: sportello aperto
- Screenshot: fotocopia-sportello-aperto

### Stampante senza alimentatore
- Tavola: nessuna
- Perché: la HP delle tavole ha l'alimentatore; senza, il segmento «Dall'alimentatore» non si mostra (le opzioni che non si possono usare non si mostrano)
- Scenario: senza-alimentatore
- Passi: aprire Fotocopia con le capacità dello scanner senza `adf`
- Task: T11
- Testi: via «Questa stampante non ha l'alimentatore» (T11: la riga Da dove non si mostra quando le capacità dello scanner dicono che non c'è l'alimentatore); sotto il vetro «Foglio sul vetro a faccia in giù, nell'angolo con la freccia.», senza «Più fogli? Usa l'alimentatore.»
- Layout: la riga Da dove sparisce, il resto sale
- Componenti: niente segmento Da dove
- Stati: si copia solo dal vetro
- Test: fotocopia: senza alimentatore
- Screenshot: fotocopia-senza-alimentatore
