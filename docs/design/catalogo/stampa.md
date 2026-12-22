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
- Testi: pillola «Stampa relazione.pdf · foglio 2 di 3»; «Sta stampando il foglio 2»; «Stampa in corso · 3 pagine, a colori, A4»; passi «Pagine pronte 3 di 3», «Inviate alla stampante Foglio 2 di 3», «Fogli usciti 1 di 3»; «Puoi tornare alla Scrivania: la stampa continua e la segui dalla pillola in alto. Tieni PrintDesk aperto finché tutte le pagine sono state inviate.» e «Annulla la stampa»; prima di T16 «0 di 3 fogli stampati · pagina 1»
- Layout: il pannello lascia il posto a tre passi con il loro segno, la nota e il pulsante in fondo; la barra sopra l'anteprima è sbiadita
- Componenti: passi con il segno (fatto, in corso, fermo, da fare) e il conteggio; pulsante secondario rosso «Annulla la stampa»
- Stati: il passo in corso è del primario, quelli fatti verdi
- Test: editor: in corso e finita
- Note: voce scura fatta in T31, confronto `cp/editor-incorso-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-incorso.spec.ts
- Spec scuro: e2e/design/cp-editor-incorso-scuro.spec.ts
- Fatto: sì

### In pausa per la carta
- Tavola: `cp/editor-pausa.html`
- Tavola scura: `cp/editor-pausa-scuro.html`
- Scenario: carta-finita-in-stampa
- Passi: come «Stampa in corso», poi passare allo scenario carta-finita-in-stampa con `setScenario`
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: il motivo `media-empty` come `report` durante la stampa
- Testi: pillola «Serve carta · relazione.pdf in pausa»; «In pausa al foglio 2»; «Stampa in pausa»; «Fogli usciti · In pausa: 1 di 3»; fascia «Carta finita» con «Metti fogli A4 nel vassoio. La stampa riparte dal foglio 2.», in fondo «Tieni PrintDesk aperto finché tutte le pagine sono state inviate.», «Annulla» e «Ho messo la carta»; prima di T16 il titolo «Carica la carta»
- Layout: i passi restano, la fascia rossa sta sotto i passi, i pulsanti in fondo
- Componenti: fascia rossa nel pannello, pulsante secondario e primario
- Stati: la stampa riparte da sola quando la carta torna
- Test: editor: serve carta durante la stampa
- Note: voce scura fatta in T31, confronto `cp/editor-pausa-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-pausa.spec.ts
- Spec scuro: e2e/design/cp-editor-pausa-scuro.spec.ts
- Fatto: sì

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
- Note: col fronte e retro i fronti si contano in fogli, i retro in facciate; voce scura fatta in T31, confronto `cp/editor-girafogli-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-girafogli.spec.ts
- Spec scuro: e2e/design/cp-editor-girafogli-scuro.spec.ts
- Fatto: sì

### Foglio di prova
- Tavola: `cp/editor-foglioprova.html`
- Tavola scura: `cp/editor-foglioprova-scuro.html`
- Scenario: pronta
- Passi: dalla riga Fronte e retro «Stampa il foglio di prova», «Ho rimesso i fogli, stampa i retro», aspettare «Foglio di prova»
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: pillola «Pronta · A4 nel vassoio»; «Com'è uscito il foglio di prova?» con «Prendi il foglio con l'1 e giralo come la pagina di un libro…»; «Dietro all'1 c'è il numero… 2 · 4 · Nessuno»; «La freccia del 2 punta in alto, come quella dell'1? Sì, è dritta · No, è capovolta»; «Salva», «Ristampa la prova», «Non ora»; nel pannello «Prova stampata 2 fogli», «Le tue risposte 1 su 2»
- Layout: le due domande al centro, senza la colonna delle pagine, il riepilogo nel pannello
- Componenti: domande a segmenti, pulsante primario e due secondari
- Stati: «Salva» si accende con due risposte; «Ristampa la prova» usa le risposte senza salvarle; con «Nessuno» la domanda sulla freccia si spegne
- Test: editor: gira i fogli e foglio di prova
- Note: la tavola disegna «2 · 3 · Nessuno», ma sul foglio di prova dietro all'1 ci può essere solo il 2 o il 4; voce scura fatta in T31, confronto `cp/editor-foglioprova-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-foglioprova.spec.ts
- Spec scuro: e2e/design/cp-editor-foglioprova-scuro.spec.ts
- Fatto: sì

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
- Stati: «Fatto» chiude l'editor, «Stampa un altro file» apre la scelta del file
- Test: editor: in corso e finita
- Note: voce scura fatta in T31, confronto `cp/editor-finita-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-finita.spec.ts
- Spec scuro: e2e/design/cp-editor-finita-scuro.spec.ts
- Fatto: sì

### Stampa non riuscita
- Tavola: `cp/editor-nonriuscita.html`
- Tavola scura: `cp/editor-nonriuscita-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf`, far rifiutare il secondo invio e premere Stampa
- Regione: 800,0,320,720
- Task: T16
- Task scuro: T31
- Dati: il rifiuto `codice IPP 0x040B`, `relazione.pdf` di `makePdf(3)`
- Testi: «Fermata al foglio 2»; «Stampa non riuscita»; «Inviate alla stampante · Rifiutata al foglio 2»; «La stampante ha rifiutato il foglio 2» con «Riprendi da lì: il foglio 1 non si ristampa.» e sotto il motivo della stampante; «Riprendi dal foglio 2», «Stampa un altro file» e «Torna alle opzioni»
- Layout: passi con quello fallito in rosso, messaggio sopra i pulsanti
- Componenti: passo in errore, pulsante primario e secondario
- Stati: «Riprendi dal foglio 2» riparte senza ristampare i fogli usciti
- Note: se è rifiutato il primo foglio la fascia dice il motivo della stampante e il pulsante è «Riprova»; con più copie «Riprendi da pagina N, copia M», fermata su un retro «Riprendi da questo retro» e «Riprendi dal retro successivo»; «Succede con pagine molto pesanti» si dice solo col codice IPP 0x0408; voce scura fatta in T31, confronto `cp/editor-nonriuscita-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-nonriuscita.spec.ts
- Spec scuro: e2e/design/cp-editor-nonriuscita-scuro.spec.ts
- Fatto: sì

### Pausa per carta inceppata o sportello
- Tavola: nessuna
- Perché: la tavola disegna la pausa per la carta; inceppata e sportello sono la stessa pausa con il testo della loro fascia
- Scenario: carta-inceppata
- Passi: stampare, poi passare allo scenario carta-inceppata (o coperchio-aperto)
- Task: T16
- Dati: i motivi `media-jam` e `door-open`
- Testi: «Stampa in pausa», fascia «Carta inceppata» o «Sportello aperto» con il rimedio; il pulsante è «Fatto, controlla», con lo sportello solo «Annulla»
- Layout: come «In pausa per la carta»
- Componenti: fascia rossa nel pannello
- Stati: la stampa riparte quando il motivo se ne va
- Test: editor: serve carta durante la stampa
- Screenshot: editor-carta-inceppata
- Screenshot dello sportello: editor-sportello-aperto

### Stampa annullata
- Tavola: nessuna
- Perché: nessuna tavola disegna la stampa annullata; è la composizione di «Stampa finita» con il suo testo
- Scenario: pronta
- Passi: dal passo «Gira i fogli» premere «Non stampare i retro», o «Annulla la stampa» durante la stampa
- Task: T16
- Testi: «Stampa annullata» con quanti fogli sono usciti, «Fatto», «Stampa un altro file» e «Torna alle opzioni»
- Layout: come «Stampa finita»
- Componenti: pulsante primario e due secondari
- Stati: il documento resta aperto con le sue opzioni
- Test: editor: gira i fogli e foglio di prova
- Screenshot: editor-annullata
