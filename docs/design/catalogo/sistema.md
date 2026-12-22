# sistema

Le tavole di riferimento (Sistema, Stati, Palette), la pillola di stato con il suo riquadro e quello che sparisce dalla barra laterale. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. Formato e regole: `docs/plans/contro-proposta.md`, task T1.

## Cosa sparisce e dove resta raggiungibile

- Il blocco di stato in fondo alla barra laterale (parola di stato, inchiostro, risparmio energetico, «Cambia stampante»): lo stato passa alla pillola al centro della barra del titolo; inchiostro e stampa in corso nel riquadro che la pillola apre; «Cambia stampante» nella pagina Stampante, riga Collegamento (tavola `cp/stampante.html`).
- La barra stretta a icone (`/?barra-stretta`): sparisce; la finestra stretta tiene la barra laterale intera e la pillola.
- Nell'editor la barra laterale non c'è (finestra intera, T6): a sinistra della barra del titolo ci sono `Chiudi`, il nome del file e il dettaglio, che l'intestazione dell'editor non ripete; la pillola resta al centro della finestra.
- Il titolo «Cosa facciamo oggi?» della Scrivania: sparisce; la Scrivania parte da «Stampa un file» (voci in `scrivania.md`).
- Il filtro «Questa settimana» di Documenti: sparisce; restano Tutti, Scansioni e Stampe, e i gruppi Oggi e Ieri (voci in `documenti.md`).
- Il doppio clic sul cestino in Documenti: sostituito da «Sposta nel Cestino» con conferma e Annulla (voci in `documenti.md`).
- La riga «Altre opzioni» del pannello Stampa: sparisce; Pagine, Margini, Qualità e Fronte e retro stanno in righe del pannello (voci in `editor.md`).

## Voci

### Sistema
- Tavola: `cp/sistema.html`
- Tavola scura: `cp/sistema-scuro.html`
- Scenario: pronta
- Passi: nessuno: è un foglio di token e componenti, si confronta con i token di `panda.config.ts` e non a pixel
- Regione: nessuna
- Task: T3
- Task scuro: T36
- Dati: nessuno
- Testi: la famiglia passa a Bricolage Grotesque (variabile, asse opsz), con cifre tabellari nei numeri; oggi l'app usa un'altra famiglia
- Layout: raggi 2 px per i fogli, 8 per i controlli, 14 per finestre e riquadri; superfici piatte con filetti sottili al posto delle ombre e delle sfumature di oggi
- Componenti: pulsante primario mirtillo `#3C5DDE`, secondario bianco con filetto, fantasma; segmenti, interruttore, campo, riga del pannello, fascia (rossa, ambra, mirtillo), pillola di stato
- Stati: tutti i token chiari e scuri della palette Mirtillo (tavolo `#F0F1F4`, carta `#FFFFFF`, testo `#212328`, barra laterale `#EFF3FF`; al buio tavolo `#0F1629`, pannelli `#171E32`, barra laterale `#080E21`) al posto della palette di oggi

### Stati dei controlli
- Tavola: `cp/stati.html`
- Tavola scura: `cp/stati-scuro.html`
- Scenario: pronta
- Passi: la pagina di prova `/?controlli` (solo in modo e2e, T25) mette ogni controllo in ogni stato; non si confronta a pixel
- Regione: nessuna
- Task: T25
- Task scuro: T36
- Dati: nessuno
- Testi: nessuna differenza
- Layout: nessuna differenza
- Componenti: pulsanti, segmenti, campi e voci della barra laterale come nella tavola Sistema
- Stati: sopra, premuto, scelto, fuoco da tastiera (anello di 2 px a 2 px di distanza) e spento cambiano sempre uno sfondo o un bordo, mai solo il colore del testo; oggi alcuni stati cambiano solo il testo e il fuoco non ha l'anello

### Palette Mirtillo
- Tavola: `cp/palette.html`
- Tavola scura: nessuna
- Scenario: pronta
- Passi: nessuno: scale 50–950 da cui vengono i token, si confronta con `panda.config.ts`
- Regione: nessuna
- Task: T3
- Task scuro: T36
- Dati: nessuno
- Testi: nessuna differenza
- Layout: nessuna differenza
- Componenti: nessuna differenza
- Stati: le scale Mirtillo sostituiscono i colori di oggi in tutti i token

### Riquadro dello stato aperto
- Tavola: `cp/scrivania-stato.html`
- Tavola scura: `cp/scrivania-stato-scuro.html`
- Scenario: pronta
- Passi: aprire l'app sulla Scrivania, aspettare «Pronta», fare clic sulla pillola al centro della barra del titolo
- Regione: 0,0,1120,376
- Task: T6
- Task scuro: T36
- Dati: inchiostro nero e colore di `INKS_OK` (`level: 80`, `level: 70`), cartucce `number: "302"`, carta `defaultMedia: "A4"`
- Testi: la pillola dice «Pronta · A4 nel vassoio»; il riquadro dice «Nero ≈ 150 pagine 80%», «Colore ≈ 115 pagine 70%», la nota sulla resa delle HP 302 e la soglia del 20%, «Stampante e manutenzione»; oggi queste cose stanno nel blocco di stato della barra laterale
- Layout: riquadro largo 340 px sotto la pillola, centrato su di lei, sopra il contenuto della Scrivania; la barra laterale non ha più il blocco di stato in fondo
- Componenti: pillola nuova (punto colorato, parola, carta, due cartucce mini, freccia), riquadro con due barre d'inchiostro a soglia tratteggiata e il collegamento alla pagina Stampante
- Stati: la pillola aperta ha lo sfondo del sopra; Esc o un clic fuori chiudono il riquadro

### Riquadro durante una stampa
- Tavola: `cp/scrivania-instampa.html`
- Tavola scura: `cp/scrivania-instampa-scuro.html`
- Scenario: in-stampa
- Passi: aprire un PDF di 3 pagine, stampare con i lavori trattenuti, tornare alla Scrivania e fare clic sulla pillola
- Regione: 0,0,1120,376
- Task: T6
- Task scuro: T36
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: la pillola dice «Stampa relazione.pdf · foglio 2 di 3»; il riquadro ha la riga del lavoro «relazione.pdf · Foglio 2 di 3, circa 1 minuto» con «Apri» (la stima conta 20 secondi per foglio, quello in corso compreso, arrotondata ai minuti); prima di T6 l'avanzamento stava nel blocco di stato e nell'editor
- Layout: come il riquadro dello stato, con la riga del lavoro in cima; la pillola ha una barra di avanzamento di 3 px sul bordo basso
- Componenti: riga del lavoro con miniatura, testo e pulsante «Apri»
- Stati: la barra di avanzamento cresce a ogni foglio; a stampa finita la pillola torna «Pronta»

### Le parole della pillola
- Tavola: nessuna
- Perché: le parole sono testo della pillola, già nelle tavole delle schermate (Scrivania, Editor, Stampante): questa voce le elenca tutte insieme
- Scenario: pronta
- Passi: cambiare scenario con `setScenario` e leggere la pillola: pronta, in-stampa, carta-finita, carta-inceppata, coperchio-aperto, inchiostro-basso, risparmio-energetico, non-risponde, stampa-bloccata, nuovo-indirizzo
- Task: T5
- Dati: nessuno
- Testi: «Pronta», «Stampa <file> · foglio N di M», «Serve carta», «Carta inceppata», «Sportello aperto», «Pronta · colore al 12%», «A riposo», «Non risponde · ultimo contatto alle …», «Non stampa», «Non risponde · all'indirizzo vecchio»; oggi le stesse parole, con il punto finale, stanno nel blocco di stato
- Layout: una pillola sola al centro della barra del titolo, alta 34 px a 9 px dall'alto, larga quanto le sue parole e almeno 300 px come nelle tavole (nell'app dentro un pulsante di 360 px fissi, che non cambia misura: oltre i 360 px un nome lungo si accorcia con i puntini)
- Componenti: punto colorato (verde fatto, mirtillo lavoro in corso, ambra avviso, rosso blocco, grigio a riposo; token `pillDot.*`), parola in grassetto, dettaglio secondario, cartucce mini
- Lavori in corso (T5): «Stampa <file> · foglio N di M» con la barra di avanzamento, «In scansione · pagina N», «Fotocopia · copia N di M», «Pulisce le testine» (e «Allinea le cartucce», «Stampa la prova») «· dura qualche minuto», «Gira i fogli · fronti stampati»
- Stati: un clic apre il riquadro; con un blocco la pillola resta, e la fascia in alto dice il rimedio

### Risparmio energetico nella barra
- Tavola: nessuna
- Perché: il blocco di stato della barra laterale sparisce; il risparmio energetico si legge nella pillola («A riposo») e nella pagina Stampante (tavola `cp/stampante-riposo.html`)
- Scenario: risparmio-energetico
- Passi: aprire l'app nello scenario, aspettare «Pronta», guardare la barra laterale
- Task: T6
- Dati: `powerSave: true`
- Testi: «Risparmio energetico» sparisce dalla barra laterale; la pillola dice «A riposo · si sveglia da sola»
- Layout: la barra laterale ha solo le tre voci (Scrivania, Documenti, Stampante), senza blocco in fondo
- Componenti: via il blocco di stato (`src/components/StatusBlock.tsx`, non più usato da T6)
- Stati: lo screenshot della barra diventa quello della barra senza blocco (T6: il test resta perché `src/lib/aree.test.ts` lo elenca fra gli screenshot della Stampante)
- Test: barra: risparmio energetico

### Barra stretta con carta finita
- Tavola: nessuna
- Perché: la barra stretta a icone sparisce: nessuna tavola la disegna; la carta finita si vede nella pillola e nella fascia (tavola `cp/scrivania-cartafinita.html`)
- Scenario: carta-finita
- Passi: aprire l'app in `/?barra-stretta` nello scenario carta-finita
- Task: T6
- Dati: `media-empty`
- Testi: niente icona di stato nella barra stretta; «Serve carta» nella pillola
- Layout: la finestra stretta tiene la barra laterale intera, larga 220 px
- Componenti: via la variante stretta della barra laterale
- Stati: lo screenshot resta e mostra la Scrivania normale con la barra intera (T6: il test resta perché `src/lib/aree.test.ts` lo elenca fra gli screenshot della Scrivania)
- Test: barra stretta: serve carta
