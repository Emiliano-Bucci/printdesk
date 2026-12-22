# stampa

La stampa in corso nell'editor: avanzamento, pause, gira i fogli, foglio di prova, fine, annullata, non riuscita. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. La regione è la colonna del pannello: colonna delle pagine e anteprima sono pagine vere nell'app.

### Stampa in corso
- Tavola: `cp/editor-incorso.html`
- Tavola scura: `cp/editor-incorso-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf` di 3 pagine, trattenere i lavori, premere Stampa, aspettare il primo foglio
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: pillola «Stampa relazione.pdf · foglio 2 di 3»; «Sta stampando il foglio 2»; «Stampa in corso · 3 pagine, a colori, A4»; passi «Pagine pronte 3 di 3», «Inviate alla stampante Foglio 2 di 3», «Fogli usciti 1 di 3»; «Puoi chiudere questa finestra: la stampa continua e la segui dalla pillola in alto.» e «Annulla la stampa»; oggi «0 di 3 fogli stampati · pagina 1»
- Layout: il pannello lascia il posto a tre passi con la loro barra, pulsante in fondo
- Componenti: passi con il segno di fatto, la barra e il conteggio; pulsante secondario rosso «Annulla la stampa»
- Stati: il passo in corso è del primario, quelli fatti verdi
- Test: editor: in corso e finita

### In pausa per la carta
- Tavola: `cp/editor-pausa.html`
- Tavola scura: `cp/editor-pausa-scuro.html`
- Scenario: carta-finita-in-stampa
- Passi: come «Stampa in corso», poi passare allo scenario carta-finita-in-stampa con `setScenario`
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: il motivo `media-empty` come `report` durante la stampa
- Testi: pillola «Serve carta · relazione.pdf in pausa»; «In pausa al foglio 2»; «Stampa in pausa»; «Fogli usciti · In pausa: 1 di 3»; fascia «Carta finita» con «Metti fogli A4 nel vassoio. La stampa riparte dal foglio 2.», «Annulla» e «Ho messo la carta»; oggi il titolo «Carica la carta»
- Layout: i passi restano, la fascia rossa sta sopra i pulsanti
- Componenti: fascia rossa nel pannello, pulsante secondario e primario
- Stati: la stampa riparte da sola quando la carta torna
- Test: editor: serve carta durante la stampa

### Gira i fogli
- Tavola: `cp/editor-girafogli.html`
- Tavola scura: `cp/editor-girafogli-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf`, accendere Fronte e retro, Stampa, aspettare «Gira i fogli»
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: pillola «Gira i fogli · aspetto i fogli nel vassoio»; disegno «I fronti sono stampati · lato bianco su»; tre passi «Aspetta che escano tutti e 2 i fogli…», «Togli la carta rimasta nel vassoio.», «Rimetti i fogli con il lato bianco in alto…»; «Fronte e retro · 3 pagine su 2 fogli» con «Fronti stampati 2 fogli», «Gira i fogli · Aspetto te», «Retro 2 fogli»; «Ho rimesso i fogli, stampa i retro» e «Non stampare i retro»
- Layout: il disegno e i passi numerati al centro al posto dell'anteprima, il riepilogo nel pannello
- Componenti: passi numerati, disegno dei fogli, pulsante primario e secondario
- Stati: il passo «Gira i fogli» è quello in corso
- Test: editor: gira i fogli e foglio di prova

### Foglio di prova
- Tavola: `cp/editor-foglioprova.html`
- Tavola scura: `cp/editor-foglioprova-scuro.html`
- Scenario: pronta
- Passi: dalla riga Fronte e retro «Stampa il foglio di prova», «Ho rimesso i fogli, stampa i retro», aspettare «Foglio di prova»
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: pillola «Pronta · A4 nel vassoio»; «Com'è uscito il foglio di prova?» con «Prendi il foglio con l'1 e giralo come la pagina di un libro…»; «Dietro all'1 c'è il numero… 2 · 1 · Nessuno»; «La freccia del 2 punta in alto, come quella dell'1? Sì, è dritta · No, è capovolta»; «Salva», «Ristampa la prova», «Non ora»; nel pannello «Prova stampata 2 fogli», «Le tue risposte 1 su 2»
- Layout: le due domande al centro, il riepilogo nel pannello
- Componenti: domande a segmenti, pulsante primario e due secondari
- Stati: «Salva» si accende con due risposte
- Test: editor: gira i fogli e foglio di prova

### Stampa finita
- Tavola: `cp/editor-finita.html`
- Tavola scura: `cp/editor-finita-scuro.html`
- Scenario: pronta
- Passi: come «Stampa in corso», poi liberare i lavori e aspettare «Stampa finita»
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: pillola «Pronta · A4 nel vassoio»; «3 fogli stampati»; «Stampa finita»; i tre passi a «3 di 3»; «Sono usciti tutti e 3 i fogli», «Salvata in Documenti: la ristampi uguale quando vuoi.»; «Fatto», «Stampa un altro file», «Torna alle opzioni»
- Layout: passi tutti verdi, messaggio sopra i pulsanti
- Componenti: segno di fatto verde, pulsante primario e due secondari
- Stati: «Fatto» chiude l'editor
- Test: editor: in corso e finita

### Stampa non riuscita
- Tavola: `cp/editor-nonriuscita.html`
- Tavola scura: `cp/editor-nonriuscita-scuro.html`
- Scenario: stampa-rifiutata
- Passi: aprire `relazione.pdf` nello scenario e premere Stampa
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: il rifiuto `codice IPP 0x040B`, `relazione.pdf` di `makePdf(3)`
- Testi: «Fermata al foglio 2»; «Stampa non riuscita»; «Inviate alla stampante · Rifiutata al foglio 2»; «La stampante ha rifiutato il foglio 2» con «Succede con pagine molto pesanti. Riprova da lì: il foglio 1 non si ristampa.»; «Riprendi dal foglio 2» e «Torna alle opzioni»
- Layout: passi con quello fallito in rosso, messaggio sopra i pulsanti
- Componenti: passo in errore, pulsante primario e secondario
- Stati: «Riprendi dal foglio 2» riparte senza ristampare i fogli usciti

### Pausa per carta inceppata o sportello
- Tavola: nessuna
- Perché: la tavola disegna la pausa per la carta; inceppata e sportello sono la stessa pausa con il testo della loro fascia
- Scenario: carta-inceppata
- Passi: stampare, poi passare allo scenario carta-inceppata (o coperchio-aperto)
- Task: T16
- Dati: i motivi `media-jam` e `door-open`
- Testi: fascia «Carta inceppata» o «Sportello aperto» con il rimedio
- Layout: come «In pausa per la carta»
- Componenti: fascia rossa nel pannello
- Stati: la stampa riparte quando il motivo se ne va

### Stampa annullata
- Tavola: nessuna
- Perché: nessuna tavola disegna la stampa annullata; è la composizione di «Stampa finita» con il suo testo
- Scenario: pronta
- Passi: dal passo «Gira i fogli» premere «Non stampare i retro», o «Annulla la stampa» durante la stampa
- Task: T16
- Testi: «Stampa annullata» con quanti fogli sono usciti e «Torna alle opzioni»
- Layout: come «Stampa finita»
- Componenti: pulsante «Torna alle opzioni»
- Stati: il documento resta aperto con le sue opzioni
