# stampante

La pagina Stampante: stato e inchiostro, Stampa con PrintDesk, Manutenzione, Energia, Collegamento, Dettagli tecnici, i problemi e il riposo. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. Non ci sono anteprime di file: la regione è tutta la finestra.

«Cambia stampante», che prima stava anche nel blocco di stato della barra laterale (tolto da T6), è uscita dalla riga Collegamento: ora le stampanti stanno in «Le tue stampanti», in cima alla colonna di sinistra, con «Rinomina» e «Togli» sotto le cartucce (`stampanti.md`, T24). Per fare posto le cartucce sono alte 94 px.

### Pronta
- Tavola: `cp/stampante.html`
- Tavola scura: `cp/stampante-scuro.html`
- Scenario: pronta
- Passi: aprire l'app, aspettare «Pronta», andare a Stampante (dettagli e manutenzione sono quelli di `DETAILS`)
- Regione: 0,0,1120,720
- Task: T20
- Task scuro: T34
- Dati: cartucce `number: "302"`, pagine `value: 1284`, rete `Wi-Fi di casa` a `192.168.1.20`, stand-by `minutes: 15` e spegnimento `minutes: 120`
- Testi: testata «HP OfficeJet 3830 · Pronta · Carta A4 nel vassoio, sportelli chiusi.»; due cartucce «Nero circa 150 pagine 80%» e «Colore»; «La linea tratteggiata è il 20%: lì ti avvisiamo. Le pagine sono una stima sulla resa delle cartucce HP 302.» (senza link per l'acquisto, T39); righe «Stampa con PrintDesk · Dalle altre app · Aggiungi», «Manutenzione: Pulisci le testine, Allinea le cartucce, Stampa una pagina di prova», «Energia · Stand-by e spegnimento · Va a riposo dopo 15 minuti, si spegne dopo 2 ore · Cambia», «Collegamento · Wi-Fi di casa, 192.168.1.20 · Ultimo contatto adesso · Cambia stampante», «Dettagli tecnici · Modello, firmware, pagine stampate»; fatto in T20 (prima «1.284 in tutto», la sezione «La stampante» e gli anelli dell'inchiostro)
- Layout: testata con le cartucce disegnate alte 150 px a sinistra e il testo a destra, poi un elenco di righe alte almeno 58 px in una scheda; fatto in T20 (prima sezioni separate con titoli)
- Componenti: cartucce a soglia tratteggiata, righe con titolo, sottotitolo e pulsante a destra, dettagli tecnici richiudibili
- Stati: i comandi di manutenzione spenti durante una stampa, con il motivo
- Test: stampante
- Note: voce scura fatta in T34, confronto `cp/stampante-scuro` e leggibilità verdi
- Spec: e2e/design/cp-stampante.spec.ts
- Spec scuro: e2e/design/cp-stampante-scuro.spec.ts
- Fatto: sì

### Dettagli tecnici aperti
- Tavola: `cp/stampante-dettagli.html`
- Tavola scura: `cp/stampante-dettagli-scuro.html`
- Scenario: pronta
- Passi: andare a Stampante e aprire «Dettagli tecnici»
- Regione: 0,0,1120,720
- Task: T20
- Task scuro: T34
- Dati: firmware `FIRMWARE0001`, pagine `value: 1284`, modello `HP OfficeJet 3830 series`
- Testi: righe «Modello · OfficeJet 3830, firmware …», «Pagine stampate», «Stato IPP · idle, media-ready», «Pannello web» e «Aggiorna ora»; fatto in T20 (prima «Dettagli» con altre etichette)
- Layout: i dettagli si aprono dentro la riga, spingendo giù quelle sotto
- Componenti: righe chiave–valore, collegamento al pannello web
- Stati: la riga aperta ha la freccia girata
- Note: voce scura fatta in T34, confronto `cp/stampante-dettagli-scuro` e leggibilità verdi
- Spec: e2e/design/cp-stampante-dettagli.spec.ts
- Spec scuro: e2e/design/cp-stampante-dettagli-scuro.spec.ts
- Fatto: sì

### A riposo
- Tavola: `cp/stampante-riposo.html`
- Tavola scura: `cp/stampante-riposo-scuro.html`
- Scenario: risparmio-energetico
- Passi: aprire l'app nello scenario, andare a Stampante
- Regione: 0,0,1120,720
- Task: T20
- Task scuro: T34
- Dati: `powerSave: true`
- Testi: pillola «A riposo · si sveglia da sola»; testata «A riposo» con «Si sveglia da sola alla prossima stampa: ci mette qualche secondo in più.»; fatto in T20 (prima «Risparmio energetico» nel blocco di stato)
- Layout: come «Pronta», con il punto grigio
- Componenti: come «Pronta»
- Stati: i comandi restano usabili: la stampante si sveglia
- Note: voce scura fatta in T34, confronto `cp/stampante-riposo-scuro` e leggibilità verdi
- Spec: e2e/design/cp-stampante-riposo.spec.ts
- Spec scuro: e2e/design/cp-stampante-riposo-scuro.spec.ts
- Fatto: sì

### Non risponde: cosa controllare
- Tavola: `cp/stampante-nonrisponde.html`
- Tavola scura: `cp/stampante-nonrisponde-scuro.html`
- Scenario: non-risponde
- Passi: aprire l'app nello scenario con l'ultimo stato «pronta», andare a Stampante (o «Cosa controllare» dalla Scrivania)
- Regione: 0,0,1120,720
- Task: T20
- Task scuro: T34
- Dati: nessuna stampante trovata (`found: []`), l'indirizzo salvato `192.168.1.20`
- Testi: testata «Non risponde · ultimo contatto alle 10.32»; «Riprovo da solo ogni 30 secondi. Intanto controlla:» con «È accesa? Il tasto di accensione deve essere illuminato.», «È sul Wi-Fi? La spia Wi-Fi deve essere fissa, non lampeggiante.», «È sulla stessa rete del Mac? Il Mac ora è su …», «Ha cambiato indirizzo? Cerca di nuovo in rete»; «Riprova ora»; «Dettaglio tecnico: connessione rifiutata …»; «Ultimo contatto oggi alle 10.32. I livelli sono di quel momento.»; fatto in T20 (prima «È accesa?», «È sul Wi‑Fi?», «Stessa rete?» con altri testi)
- Layout: le quattro domande in una scheda al posto delle righe, le cartucce sbiadite
- Componenti: elenco di controlli con icona, pulsanti «Riprova ora» e «Cerca di nuovo in rete», campo dell'indirizzo
- Stati: le cartucce mostrano gli ultimi livelli letti, sbiadite
- Note: voce scura fatta in T34, confronto `cp/stampante-nonrisponde-scuro` e leggibilità verdi
- Spec: e2e/design/cp-stampante-nonrisponde.spec.ts
- Spec scuro: e2e/design/cp-stampante-nonrisponde-scuro.spec.ts
- Fatto: sì

### Conferma della pulizia
- Tavola: `cp/stampante-pulizia.html`
- Tavola scura: `cp/stampante-pulizia-scuro.html`
- Scenario: pulizia-in-corso
- Passi: andare a Stampante, nella riga Manutenzione premere «Pulisci le testine»
- Regione: 0,0,1120,720
- Task: T21
- Task scuro: T34
- Dati: i comandi `"clean", "align", "test-page"`
- Testi: «Pulisci le testine · Usa un po' d'inchiostro di tutte e due le cartucce. Dura qualche minuto e alla fine stampa un foglio di controllo: lascia carta nel vassoio.», «Annulla» e «Pulisci le testine» (la tavola disegna «Pulisci le testine» sul pulsante primario); fatto in T21 (prima il gruppo «Conferma» sotto la riga, con un altro testo)
- Layout: la conferma si apre dentro la riga Manutenzione, con il fondo della riga sotto il puntatore: icona del primario, titolo, la spiegazione al posto dell'aiuto e i pulsanti in basso a destra; fatto in T21
- Componenti: riquadro di conferma con pulsante di testo («Annulla») e primario
- Stati: Esc annulla, e il focus torna sulla riga
- Test: stampante: pulizia in corso
- Note: voce scura fatta in T34, confronto `cp/stampante-pulizia-scuro` e leggibilità verdi
- Spec: e2e/design/cp-stampante-pulizia.spec.ts
- Spec scuro: e2e/design/cp-stampante-pulizia-scuro.spec.ts
- Fatto: sì

### Pulizia in corso
- Tavola: `cp/stampante-puliziaincorso.html`
- Tavola scura: `cp/stampante-puliziaincorso-scuro.html`
- Scenario: pulizia-in-corso
- Passi: confermare la pulizia e guardare la riga
- Regione: 0,0,1120,720
- Task: T21
- Task scuro: T34
- Dati: i comandi `"clean", "align", "test-page"`
- Testi: pillola «Pulisce le testine · al massimo 3 minuti»; riga «In corso: al massimo 3 minuti, poi esce un foglio di controllo»; «Ci mette al massimo 3 minuti. Le stampe aspettano che finisca.»; gli altri comandi «Dopo la pulizia in corso»; fatto in T21 (prima «Sta pulendo le testine» sotto l'elenco e la pillola «dura qualche minuto»). «Sta pulendo le testine: ci vuole al massimo …» resta nella regione di stato, solo per gli screen reader
- Layout: la riga Manutenzione ha la barra di avanzamento al posto del pulsante (110 × 6 px, a scatti del 5%: appena partita è vuota, la tavola la disegna al 40%); il titolo a sinistra dice il comando in corso con il pallino del primario; fatto in T21
- Componenti: barra di avanzamento nella riga (guida `ctl.rowTrack`), barra della pillola
- Stati: gli altri comandi spenti con il motivo, il pulsante sbiadito (opacità .45)
- Test: stampante: pulizia in corso
- Note: voce scura fatta in T34, confronto `cp/stampante-puliziaincorso-scuro` e leggibilità verdi
- Spec: e2e/design/cp-stampante-puliziaincorso.spec.ts
- Spec scuro: e2e/design/cp-stampante-puliziaincorso-scuro.spec.ts
- Fatto: sì

### Con un problema
- Tavola: nessuna
- Perché: nessuna tavola disegna la pagina Stampante con un blocco; usa la fascia rossa della Scrivania (`cp/scrivania-cartafinita.html`) in cima alla pagina
- Scenario: carta-finita
- Passi: aprire l'app nello scenario, andare a Stampante
- Task: T20
- Dati: il motivo `media-empty`
- Testi: testata «Serve carta»; fascia «Carta finita» con il rimedio; oggi «Carica la carta» e la scheda di `Trouble`
- Layout: fascia in cima, poi le righe come in «Pronta»
- Componenti: fascia rossa
- Stati: la fascia sparisce quando il problema se ne va
- Test: stampante: con un problema
- Screenshot: stampante-problema

### Stampa bloccata
- Tavola: nessuna
- Perché: nessuna tavola disegna la stampa ferma con lo scanner che risponde; è la pagina di «Non risponde» con il suo testo
- Scenario: stampa-bloccata
- Passi: aprire l'app nello scenario, andare a Stampante
- Task: T20
- Dati: il messaggio `la stampante è accesa ma la stampa non risponde`
- Testi: «La stampante non stampa» con «Lo scanner funziona.» e «Aspetta qualche minuto.»
- Layout: come «Non risponde: cosa controllare»
- Componenti: elenco di controlli
- Stati: Scansiona resta usabile
- Test: stampante: stampa bloccata
- Screenshot: stampante-stampa-bloccata

### Manutenzione rifiutata
- Tavola: nessuna
- Perché: le tavole disegnano la conferma e la pulizia in corso; gli esiti diversi cambiano solo il testo della riga
- Scenario: pulizia-rifiutata
- Passi: confermare la pulizia nello scenario
- Task: T21
- Dati: il messaggio `la stampante ha rifiutato il comando (400)`
- Testi: riga «La stampante ha rifiutato il comando» con «Riprova»; fatto in T21 con «Chiudi» al posto di «Riprova» (chiusa, il comando si richiede dal suo pulsante), sotto la riga del comando
- Layout: come «Pulizia in corso»
- Componenti: riga d'errore nella riga Manutenzione
- Stati: i comandi tornano usabili
- Test: stampante: manutenzione rifiutata
- Screenshot: stampante-manutenzione-rifiutata

### Stampante occupata
- Tavola: nessuna
- Perché: le tavole disegnano la conferma e la pulizia in corso; gli esiti diversi cambiano solo il testo della riga
- Scenario: stampante-occupata
- Passi: confermare la pulizia nello scenario
- Task: T21
- Dati: il messaggio `la stampante è occupata: riprova tra poco`
- Testi: «La stampante è occupata: riprova tra poco»
- Layout: come «Pulizia in corso»
- Componenti: riga ambra nella riga Manutenzione
- Stati: i comandi tornano usabili
- Test: stampante: occupata
- Screenshot: stampante-occupata

### Pulizia senza risposta
- Tavola: nessuna
- Perché: le tavole disegnano la conferma e la pulizia in corso; gli esiti diversi cambiano solo il testo della riga
- Scenario: pulizia-senza-risposta
- Passi: confermare la pulizia nello scenario
- Task: T21
- Dati: `retryInMs: 150_000`
- Testi: subito «La stampante non ha risposto: la pulizia delle testine potrebbe essere partita lo stesso. Aspetta qualche minuto prima di riprovare.»; passato il tempo «Se è partita, dovrebbe aver finito: guarda se è uscito un foglio dalla stampante.» con «Chiudi»
- Layout: come «Pulizia in corso»
- Componenti: riga ambra nella riga Manutenzione
- Stati: i comandi tornano usabili dopo l'attesa
- Test: stampante: pulizia senza risposta
- Screenshot: stampante-pulizia-senza-risposta
- Screenshot dopo l'attesa: stampante-pulizia-senza-risposta-dopo

### Dettagli in parte o non disponibili
- Tavola: nessuna
- Perché: le tavole disegnano i dettagli completi; quelli che la stampante non dice non si mostrano
- Scenario: dettagli-in-parte
- Passi: andare a Stampante nello scenario, poi in dettagli-non-disponibili
- Task: T20
- Dati: `NO_DETAILS`
- Testi: via «Non disponibile da qui» e «Non letto: riprova più tardi» sulle righe che mancano: le righe non si mostrano
- Layout: l'elenco si accorcia
- Componenti: nessuna differenza
- Stati: con il solo comando `test-page` la Manutenzione ha tre righe, due spente con «Non disponibile: c'è nel pannello web»
- Test: stampante: dettagli in parte
- Screenshot: stampante-dettagli-in-parte

### Stand-by e spegnimento
- Tavola: nessuna
- Perché: la riga Energia c'è in `cp/stampante.html`; questa voce copre il cambio, che si fa nel pannello web della stampante
- Scenario: pronta
- Passi: andare a Stampante, premere «Cambia» nella riga Energia
- Task: T20
- Dati: stand-by `minutes: 15`, spegnimento `minutes: 120`
- Testi: «Va a riposo dopo 15 minuti, si spegne dopo 2 ore»; fatto in T20 (prima «Cambia stand-by e spegnimento nel pannello web»)
- Layout: una riga dell'elenco
- Componenti: pulsante secondario «Cambia» che apre il pannello web
- Stati: senza le impostazioni la riga non si mostra
- Test: stampante: stand-by e spegnimento
- Screenshot: stampante-standby

### Collegamento e cambio stampante
- Tavola: nessuna
- Perché: la riga Collegamento c'è in `cp/stampante.html`; questa voce copre «Cambia stampante», che porta alla ricerca
- Scenario: pronta
- Passi: andare a Stampante, premere «Cambia stampante»
- Task: T20
- Dati: l'indirizzo `192.168.1.20`
- Testi: «Wi-Fi di casa, 192.168.1.20 · Ultimo contatto adesso»; fatto in T20 (prima le righe «Rete», «Indirizzo», «Ultimo contatto»)
- Layout: una riga sola
- Componenti: pulsante secondario «Cambia stampante»
- Stati: spento durante una stampa, con «Non durante una stampa»
- Test: stampante: collegamento e cambio stampante
- Screenshot: stampante-collegamento

### Menu PDF del Mac
- Tavola: nessuna
- Perché: la riga «Stampa con PrintDesk» c'è in `cp/stampante.html`; questa voce copre l'aggiunta e il già aggiunto
- Scenario: pronta
- Passi: andare a Stampante, premere «Aggiungi» nella riga Stampa con PrintDesk
- Task: T20
- Testi: «Aggiunge PrintDesk al menu PDF della finestra di stampa del Mac»; dopo «Nel menu PDF della finestra di stampa c'è «Stampa con PrintDesk».»
- Layout: una riga dell'elenco
- Componenti: pulsante secondario che diventa un segno di fatto
- Stati: «Non l'ho aggiunto» quando l'aggiunta non riesce
- Test: stampante: menu PDF del Mac
- Screenshot: stampante-menu-pdf
