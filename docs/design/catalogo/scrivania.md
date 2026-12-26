# scrivania

La Scrivania: le tre azioni, i recenti e le fasce in alto quando qualcosa blocca, avvisa o chiede. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. La regione lascia fuori le miniature dei recenti, che l'app rende dai file: con una fascia in alto i recenti scendono, e la regione si allunga.

Spariscono il titolo «Cosa facciamo oggi?» e il blocco di stato della barra laterale (lo stato va nella pillola, voci in `sistema.md`; il blocco l'ha tolto T6). Il `main` della Scrivania ha l'etichetta accessibile `Scrivania`: gli spec la riconoscono da lì, non dal titolo. Le funzioni restano tutte: Stampa un file (anche con ⌘O e trascinando), Fotocopia, Scansiona, Ristampa così e Modifica sui recenti, «Tutti i documenti» per Documenti.

Dopo queste tavole la Scrivania ha preso una terza azione, «Componi un foglio» (`componi/scrivania.html`), e i Recenti sono diventati quattro schede larghe (`recenti/b.html`), con «Apri» al posto del clic sulla miniatura: per quei due riquadri valgono quelle tavole, e gli spec di `cp/` li lasciano fuori.

Sopra le azioni c'è la fascia della stampante in uso, con «Cambia» (`stampanti.md`, T23): le azioni scendono di 68 px e i Recenti di 38, perché la zona di rilascio è alta 212 px e non più 236. In alto a destra c'è la versione dell'app (T28).

### Con i recenti
- Tavola: `cp/scrivania.html`
- Tavola scura: `cp/scrivania-scura.html`
- Scenario: documenti-stampe
- Passi: aprire l'app all'ora dello scenario sulla Scrivania, aspettare «Pronta» e le miniature dei recenti disegnate; lo screenshot di regressione di oggi usa invece lo scenario archivio, con le sue 3 scansioni
- Regione: 0,0,1120,410
- Task: T7
- Task scuro: T26
- Dati: le stampe `relazione` (`2026-12-15T10:40`, `copies: 2`), `foto-mare` (`2026-12-12T16:30`), `biglietti-treno` (`2026-12-11T08:50`) e la scansione `Contratto affitto` (`2026-11-12T09:12`, `pages: 6`), all'ora `PRINTS_NOW`; nella barra laterale il conteggio di Documenti
- Testi: via il titolo «Cosa facciamo oggi?»; «Stampa un file» con «Trascina qui un PDF o una foto. Si apre l'anteprima, pronta da stampare.» e «Scegli un file ⌘O» al posto di «PDF o foto, anche trascinati qui»; «Fotocopia · Dal vetro o dall'alimentatore» al posto di «Copie dal vetro o dall'alimentatore»; «Scansiona · In PDF o JPG, anche più pagine» al posto di «In PDF, anche più pagine»; sotto ogni recente nome, «3 pagine, 2 copie» e «oggi alle 10.40»
- Layout: in alto una griglia 1,45 : 1 con la zona di rilascio alta 212 px a sinistra (bordo tratteggiato, due fogli disegnati) e le due schede Fotocopia e Scansiona impilate a destra; sotto, «Recenti» con «Tutti i documenti» a destra e cinque recenti in fila, miniatura alta 130 px; oggi tre riquadri uguali in fila e i recenti in un'altra griglia
- Componenti: zona di rilascio con pulsante primario e scorciatoia, schede azione con icona in quadrato argilla, recenti con «Ristampa così» e il pulsante con l'icona dei cursori «Modifica e stampa»
- Stati: «Ristampa così» visibile sul primo recente e sopra il mouse; la voce Scrivania scelta nella barra laterale
- Test: scrivania: pronta, con i recenti
- Note: voce scura fatta in T26, confronto `cp/scrivania-scura` e leggibilità verdi
- Spec: e2e/design/cp-scrivania.spec.ts
- Spec scuro: e2e/design/cp-scrivania-scura.spec.ts
- Fatto: sì

### Al primo uso, senza recenti
- Tavola: `cp/scrivania-primouso.html`
- Tavola scura: `cp/scrivania-primouso-scuro.html`
- Scenario: pronta
- Passi: aprire l'app con l'archivio vuoto, aspettare «Pronta»
- Regione: 0,0,1120,410
- Task: T7
- Task scuro: T26
- Dati: nessun documento: lo scenario pronta non ha archive
- Testi: al posto dei recenti «Qui ritrovi quello che stampi e scansioni» e «Le stampe si ristampano con un clic, uguali, anche se sposti il file originale.»; oggi la sezione Recenti non c'è
- Layout: la sezione Recenti resta al suo posto con il messaggio e i recenti d'esempio sbiaditi
- Componenti: messaggio vuoto della sezione Recenti
- Stati: niente «Tutti i documenti» finché l'archivio è vuoto
- Note: voce scura fatta in T26, confronto `cp/scrivania-primouso-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scrivania-primouso.spec.ts
- Spec scuro: e2e/design/cp-scrivania-primouso-scuro.spec.ts
- Fatto: sì

### Trascinamento di un file
- Tavola: `cp/scrivania-trascina.html`
- Tavola scura: `cp/scrivania-trascina-scuro.html`
- Scenario: documenti-stampe
- Passi: sulla Scrivania, trascinare `relazione.pdf` sopra la finestra senza lasciarlo (evento dragenter con il file)
- Regione: 0,0,1120,376
- Task: T7
- Task scuro: T26
- Dati: il file `relazione.pdf`
- Testi: «Lascia qui relazione.pdf» e «Si apre con l'anteprima, pronta da stampare.»; oggi «Lascia qui il file: si apre pronto da stampare»
- Layout: un velo copre la pagina con al centro il titolo e la frase, sopra la Scrivania, senza spostarla
- Componenti: velo di rilascio a pagina intera
- Stati: lo stato di trascinamento finisce lasciando il file (si apre l'editor) o uscendo dalla finestra
- Note: voce scura fatta in T26, confronto `cp/scrivania-trascina-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scrivania-trascina.spec.ts
- Spec scuro: e2e/design/cp-scrivania-trascina-scuro.spec.ts
- Fatto: sì

### Carta finita
- Tavola: `cp/scrivania-cartafinita.html`
- Tavola scura: `cp/scrivania-cartafinita-scuro.html`
- Scenario: carta-finita
- Passi: aprire l'app nello scenario, aspettare «Serve carta» nella pillola
- Regione: 0,0,1120,498
- Task: T8
- Task scuro: T27
- Dati: il motivo `media-empty`; la stampa in pausa `relazione.pdf`
- Testi: pillola «Serve carta · relazione.pdf in pausa al foglio 2»; fascia rossa «Carta finita» con «Metti fogli A4 nel vassoio: la stampa di relazione.pdf riparte da sola dal foglio 2.» e «Ho messo la carta»; oggi «Serve carta.» nel blocco di stato e l'avviso nella Scrivania con un altro testo
- Layout: fascia a tutta larghezza in cima al contenuto, sopra le azioni, che spinge giù azioni e recenti
- Componenti: fascia rossa (blocco) con icona, titolo, testo e pulsante a destra
- Stati: le azioni che stampano restano usabili e mettono in coda; la fascia sparisce quando la carta torna
- Test: scrivania: carta finita
- Note: voce scura fatta in T27, confronto `cp/scrivania-cartafinita-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scrivania-cartafinita.spec.ts
- Spec scuro: e2e/design/cp-scrivania-cartafinita-scuro.spec.ts
- Fatto: sì

### Non risponde
- Tavola: `cp/scrivania-nonrisponde.html`
- Tavola scura: `cp/scrivania-nonrisponde-scuro.html`
- Scenario: non-risponde
- Passi: aprire l'app nello scenario con l'ultimo stato salvato «pronta», aspettare «Non risponde»
- Regione: 0,0,1120,446
- Task: T8
- Task scuro: T27
- Dati: nessuna stampante trovata in rete (`found: []`), lo stato salvato `pronta`
- Testi: pillola «Non risponde · ultimo contatto alle 10.32»; fascia «La stampante non risponde» con «È spenta, o non è sulla stessa rete Wi-Fi del Mac. Riprovo da solo ogni 30 secondi.», «Cosa controllare» e «Riprova ora»; oggi «Controlla che sia accesa e sul Wi‑Fi. Continuo a riprovare da solo.»
- Layout: fascia in cima al contenuto; azioni e recenti sotto
- Componenti: fascia rossa con due pulsanti; «Cosa controllare» porta alla pagina Stampante (tavola `cp/stampante-nonrisponde.html`)
- Stati: Stampa un file, Fotocopia e Scansiona restano visibili; l'ora dell'ultimo contatto si copre nello screenshot
- Test: scrivania: non risponde
- Note: voce scura fatta in T27, confronto `cp/scrivania-nonrisponde-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scrivania-nonrisponde.spec.ts
- Spec scuro: e2e/design/cp-scrivania-nonrisponde-scuro.spec.ts
- Fatto: sì

### Inchiostro in esaurimento
- Tavola: `cp/scrivania-inchiostro.html`
- Tavola scura: `cp/scrivania-inchiostro-scuro.html`
- Scenario: inchiostro-basso
- Passi: aprire l'app nello scenario, aspettare «Pronta»
- Regione: 0,0,1120,498
- Task: T9
- Task scuro: T27
- Dati: `INKS_LOW` (`level: 12` colore, `level: 30` nero), motivo `marker-supply-low`
- Testi: pillola «Pronta · colore al 12%»; fascia ambra «Colore quasi finito» con «Restano circa 20 pagine a colori. Stampa pure: ti avvisiamo di nuovo quando serve cambiarla.»
- Layout: fascia ambra in cima al contenuto, sopra le tre azioni, i recenti sotto (e2e: lo scenario `inchiostro-basso-documenti`, con i 24 documenti delle tavole)
- Componenti: fascia ambra (avviso) senza pulsanti (T39), `LowInkBand` con `desk` (Band `roomy`)
- Stati: la fascia si chiude e torna solo alla soglia successiva
- Note: voce scura fatta in T27, confronto `cp/scrivania-inchiostro-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scrivania-inchiostro.spec.ts
- Spec scuro: e2e/design/cp-scrivania-inchiostro-scuro.spec.ts
- Fatto: sì

### Stampa da riprendere
- Tavola: `cp/scrivania-ripresa.html`
- Tavola scura: `cp/scrivania-ripresa-scuro.html`
- Scenario: documenti-stampe-24
- Passi: aprire `relazione.pdf` di 3 pagine, stampare, lasciare che il secondo foglio venga rifiutato, chiudere l'editor e tornare alla Scrivania
- Regione: 0,0,1120,498
- Task: T9
- Task scuro: T27
- Dati: `relazione.pdf` di `makePdf(3)`, il rifiuto `codice IPP 0x040B`
- Testi: fascia di domanda «relazione.pdf non è finita» con «È uscito 1 foglio su 3, poi la stampante ha rifiutato il documento.», «Lascia stare» e «Riprendi dal foglio 2» (`deskResume` in `RunResult.tsx`: la causa in breve solo per rifiuto, interruzione e stampante che non risponde; fermata su un retro «Riprendi da questo retro», che apre l'editor senza ripartire; se il foglio forse è partito «Il foglio 2 forse è partito: guarda nel vassoio prima di riprendere.» e «Controlla e riprendi», che apre l'editor senza ripartire; dal primo foglio «Riprova»)
- Layout: fascia in cima al contenuto, sotto quella della stampante se c'è, pillola «Pronta · A4 nel vassoio» (e2e: lo scenario `documenti-stampe-24`)
- Componenti: fascia di domanda con pulsante secondario e primario, Band `roomy` composta in `DeskScreen.tsx`; «Lascia stare» è di solo testo (`plain`)
- Stati: «Lascia stare» chiude la fascia; «Riprendi dal foglio 2» apre l'editor e riparte da lì
- Note: voce scura fatta in T27, confronto `cp/scrivania-ripresa-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scrivania-ripresa.spec.ts
- Spec scuro: e2e/design/cp-scrivania-ripresa-scuro.spec.ts
- Fatto: sì

### Nuovo indirizzo
- Tavola: `cp/scrivania-nuovoindirizzo.html`
- Tavola scura: `cp/scrivania-nuovoindirizzo-scuro.html`
- Scenario: nuovo-indirizzo
- Passi: aprire l'app nello scenario, aspettare che la ricerca ritrovi la stampante
- Regione: 0,0,1120,446
- Task: T9
- Task scuro: T27
- Dati: il vecchio indirizzo `192.168.1.20`, il nuovo `192.168.1.40`
- Testi: pillola «Non risponde · all'indirizzo vecchio»; fascia di domanda «La stampante ha un indirizzo nuovo» con «L'ho ritrovata in rete a 192.168.1.40: succede quando il router le assegna un indirizzo diverso.», «No, lascia stare» e «Usa il nuovo indirizzo» (la tavola scrive 192.168.1.57: lo scenario e2e `nuovo-indirizzo-documenti`)
- Layout: fascia in cima al contenuto, sopra le tre azioni, i recenti sotto
- Componenti: fascia di domanda con due pulsanti, `MovedCard` con `desk` (Band `roomy`); sulla Scrivania «No, lascia stare» è di solo testo (`plain`)
- Stati: «Usa il nuovo indirizzo» salva l'indirizzo e la pillola torna «Pronta»
- Note: voce scura fatta in T27, confronto `cp/scrivania-nuovoindirizzo-scuro` e leggibilità verdi
- Spec: e2e/design/cp-scrivania-nuovoindirizzo.spec.ts
- Spec scuro: e2e/design/cp-scrivania-nuovoindirizzo-scuro.spec.ts
- Fatto: sì

### Non stampa
- Tavola: nessuna
- Perché: nessuna tavola disegna la stampa ferma con lo scanner che risponde; usa la fascia rossa di `cp/scrivania-nonrisponde.html` con il suo testo
- Scenario: stampa-bloccata
- Passi: aprire l'app nello scenario con l'ultimo stato salvato «pronta», aspettare «Non stampa»
- Task: T8
- Dati: l'errore `stalled` con `retryInMs: 1_500`
- Testi: pillola «Non stampa»; fascia rossa «La stampante non stampa» con «È accesa e lo scanner risponde, ma la stampa non parte.»
- Layout: come «Non risponde»: fascia in cima, azioni e recenti sotto
- Componenti: fascia rossa con «Cosa controllare» e «Riprova ora»
- Stati: Scansiona resta usabile, Stampa un file mette in coda
- Test: scrivania: stampa bloccata
- Screenshot: scrivania-stampa-bloccata

### Carta inceppata
- Tavola: nessuna
- Perché: le tavole disegnano solo la carta finita; l'inceppata usa la stessa fascia rossa con il suo testo
- Scenario: carta-inceppata
- Passi: aprire l'app nello scenario, aspettare la pillola «Carta inceppata»
- Task: T8
- Dati: il motivo `media-jam`
- Testi: pillola «Carta inceppata»; fascia «Carta inceppata» con «Apri lo sportello, togli il foglio con delicatezza e richiudi.» e «Fatto, controlla»
- Layout: come «Carta finita»
- Componenti: fascia rossa
- Stati: la fascia sparisce quando il motivo se ne va
- Test: scrivania: carta inceppata
- Screenshot: scrivania-carta-inceppata

### Sportello aperto
- Tavola: nessuna
- Perché: le tavole disegnano solo la carta finita; lo sportello usa la stessa fascia rossa con il suo testo
- Scenario: coperchio-aperto
- Passi: aprire l'app nello scenario, aspettare la pillola «Sportello aperto»
- Task: T8
- Dati: il motivo `door-open`
- Testi: pillola «Sportello aperto»; fascia «Sportello aperto» con «Chiudi lo sportello delle cartucce: la stampa riparte da sola.»
- Layout: come «Carta finita»
- Componenti: fascia rossa senza pulsante
- Stati: la fascia sparisce quando lo sportello si chiude
- Test: scrivania: sportello aperto
- Screenshot: scrivania-sportello-aperto

### Cartuccia mancante
- Tavola: nessuna
- Perché: nessuna tavola disegna la cartuccia mancante; usa la fascia rossa di `cp/scrivania-cartafinita.html`
- Scenario: cartuccia-mancante
- Passi: aprire l'app nello scenario (motivo `marker-supply-missing`, errore)
- Task: T8
- Testi: pillola «Manca una cartuccia»; fascia «Manca la cartuccia a colori» con «Mettila al suo posto: senza non stampa.» e «Fatto, controlla» (T39)
- Layout: come «Carta finita»
- Componenti: fascia rossa con un pulsante
- Stati: la fascia sparisce quando la cartuccia torna
- Test: scrivania: cartuccia mancante
- Screenshot: scrivania-cartuccia-mancante

### Cartuccia vuota
- Tavola: nessuna
- Perché: nessuna tavola disegna la cartuccia vuota; è il passo dopo `cp/scrivania-inchiostro.html`, con la fascia rossa al posto dell'ambra
- Scenario: cartuccia-vuota
- Passi: aprire l'app nello scenario (motivo `marker-supply-empty`, errore, livello 0)
- Task: T8
- Testi: pillola «Colore finito»; fascia «La cartuccia a colori è vuota» con «Cambiala per stampare a colori.» e «Fatto, controlla» (T39); con la sola nera vuota «Nero finito»; con tutte e due vuote pillola «Cartucce finite» e fascia «Le cartucce sono vuote» con «Cambiale per continuare a stampare.»
- Layout: come «Carta finita»
- Componenti: fascia rossa con un pulsante
- Stati: la fascia sparisce con la cartuccia nuova
- Test: scrivania: cartuccia vuota
- Screenshot: scrivania-cartuccia-vuota
