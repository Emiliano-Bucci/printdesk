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
- Stati: sopra, premuto, scelto, fuoco da tastiera (anello di 2 px a 2 px di distanza) e spento cambiano sempre uno sfondo o un bordo, mai solo il colore del testo; fatto in T25 per i pulsanti (`buttonPrimary`, `buttonSecondary`, `textLink`, `buttonDanger` di `src/ui.tsx`), `Segmented`, `NavItem` della barra, `menuButton`, `switchTrack`, `listRow`, `field` e `checkbox`; gli interruttori e le caselle delle schermate che hanno uno stile proprio passano a quelli comuni quando le corsie le rifanno

Valori attesi, letti da `cp/stati.html` (chiaro) e `cp/stati-scuro.html` (scuro): sfondo composto fino al primo fondo opaco, colore del bordo (anche inset) e del testo, come `#RRGGBB`; `—` = non si controlla. Sopra, premuto e fuoco si provano sull'esemplare a riposo; nel segmento il riposo è l'opzione non scelta (`B/N`) e «scelto» quella scelta (`Colori`); il fuoco è un anello (outline) e non cambia sfondo, bordo e testo, salvo il campo, il cui bordo diventa blu.

| Controllo | Stato | sfondo chiaro | bordo chiaro | testo chiaro | sfondo scuro | bordo scuro | testo scuro |
| --- | --- | --- | --- | --- | --- | --- | --- |
| principale | riposo | `#3C5DDE` | — | `#FFFFFF` | `#3C5DDE` | — | `#FFFFFF` |
| principale | sopra | `#3250D0` | — | `#FFFFFF` | `#3350D0` | — | `#FFFFFF` |
| principale | premuto | `#2943C2` | — | `#FFFFFF` | `#2942C2` | — | `#FFFFFF` |
| principale | fuoco | `#3C5DDE` | — | `#FFFFFF` | `#3C5DDE` | — | `#FFFFFF` |
| principale | spento | `#E9EAEE` | — | `#62656C` | `#232B40` | — | `#9DA1AB` |
| secondario | riposo | `#FFFFFF` | `#D4D6DA` | `#212328` | `#1C2338` | `#434C63` | `#E8ECF7` |
| secondario | sopra | `#F5F7F9` | `#C2C4C9` | `#212328` | `#252D42` | `#5A5E67` | `#E8ECF7` |
| secondario | premuto | `#ECEDF1` | `#C2C4C9` | `#212328` | `#152196` | `#5A5E67` | `#E8ECF7` |
| secondario | fuoco | `#FFFFFF` | `#D4D6DA` | `#212328` | `#1C2338` | `#434C63` | `#E8ECF7` |
| secondario | spento | `#E9EAEE` | — | `#62656C` | `#232B40` | — | `#9DA1AB` |
| testo | riposo | — | — | `#3C5DDE` | — | — | `#80A1FE` |
| testo | sopra | `#EFF3FF` | — | `#3C5DDE` | `#0D0F7C` | — | `#80A1FE` |
| testo | premuto | `#E1EAFF` | — | `#3C5DDE` | `#141E91` | — | `#80A1FE` |
| testo | fuoco | — | — | `#3C5DDE` | — | — | `#80A1FE` |
| testo | spento | — | — | `#62656C` | — | — | `#9DA1AB` |
| pericolo | riposo | `#FFFFFF` | `#EFC7B5` | `#C2410C` | `#1C2338` | `#7A3A22` | `#F08A5D` |
| pericolo | sopra | `#FFF4EE` | `#EFC7B5` | `#C2410C` | `#2A1A14` | `#7A3A22` | `#F08A5D` |
| pericolo | premuto | `#FEECE3` | `#E9B49B` | `#C2410C` | `#341F17` | `#7A3A22` | `#F08A5D` |
| pericolo | fuoco | `#FFFFFF` | `#EFC7B5` | `#C2410C` | `#1C2338` | `#7A3A22` | `#F08A5D` |
| pericolo | spento | `#E9EAEE` | — | `#62656C` | `#232B40` | — | `#9DA1AB` |
| segmento | riposo | `#E9EAEE` | — | `#676A71` | `#1F273B` | — | `#B2B7C1` |
| segmento | sopra | `#F5F6F7` | — | `#212328` | `#2C3447` | — | `#E8ECF7` |
| segmento | premuto | `#FCFCFC` | — | `#212328` | `#3A4153` | — | `#FFFFFF` |
| segmento | scelto | `#FFFFFF` | — | `#212328` | `#1C2DAB` | — | `#FFFFFF` |
| segmento | fuoco | `#E9EAEE` | — | `#676A71` | `#1F273B` | — | `#B2B7C1` |
| segmento | spento | `#E9EAEE` | — | `#62656C` | `#1F273B` | — | `#9DA1AB` |
| menu | riposo | `#FFFFFF` | `#D4D6DA` | `#212328` | `#1C2338` | `#434C63` | `#E8ECF7` |
| menu | sopra | `#F9FAFD` | `#C2C4C9` | `#212328` | `#232A3F` | `#5A5E67` | `#E8ECF7` |
| menu | premuto | `#F0F1F4` | `#C2C4C9` | `#212328` | `#273045` | `#5A5E67` | `#E8ECF7` |
| menu | scelto | `#F2F5FF` | `#3C5DDE` | `#212328` | `#121B8D` | `#80A1FE` | `#E8ECF7` |
| menu | fuoco | `#FFFFFF` | `#D4D6DA` | `#212328` | `#1C2338` | `#434C63` | `#E8ECF7` |
| menu | spento | `#F5F7F9` | `#E4E5E9` | `#62656C` | `#171E32` | `#293147` | `#9DA1AB` |
| interruttore | riposo | `#D0D2D6` | — | — | `#3A4259` | — | — |
| interruttore | sopra | `#C2C4C9` | — | — | `#464F66` | — | — |
| interruttore | acceso | `#3C5DDE` | — | — | `#3C5DDE` | — | — |
| interruttore | fuoco | `#D0D2D6` | — | — | `#3A4259` | — | — |
| interruttore | spento | `#E4E5E9` | — | — | `#293147` | — | — |
| voce | riposo | `#EFF3FF` | — | `#33353B` | `#080E21` | — | `#CED4E2` |
| voce | sopra | `#E1E9FE` | — | `#33353B` | `#171E32` | — | `#CED4E2` |
| voce | premuto | `#C7D7FF` | — | `#33353B` | `#232B3F` | — | `#CED4E2` |
| voce | scelto | `#D1DEFE` | — | `#253CBC` | `#263873` | — | `#FFFFFF` |
| voce | fuoco | `#EFF3FF` | — | `#33353B` | `#080E21` | — | `#CED4E2` |
| voce | spento | `#EFF3FF` | — | `#5B5D65` | `#080E21` | — | `#9CA4B8` |
| riga | riposo | `#FFFFFF` | — | `#212328` | `#171E32` | — | `#E8ECF7` |
| riga | sopra | `#F5F8FF` | — | `#212328` | `#1E253A` | — | `#E8ECF7` |
| riga | premuto | `#E8EEFF` | — | `#212328` | `#232A3F` | — | `#E8ECF7` |
| riga | scelto | `#F2F5FF` | `#3C5DDE` | `#212328` | `#121B8D` | `#80A1FE` | `#E8ECF7` |
| riga | fuoco | `#FFFFFF` | — | `#212328` | `#171E32` | — | `#E8ECF7` |
| riga | spento | `#FFFFFF` | — | `#62656C` | `#171E32` | — | `#9DA1AB` |
| campo | riposo | `#FFFFFF` | `#D4D6DA` | `#212328` | `#141B2F` | `#434C63` | `#E8ECF7` |
| campo | sopra | `#FFFFFF` | `#AEB1B6` | `#212328` | `#141B2F` | `#3756D7` | `#E8ECF7` |
| campo | fuoco | `#FFFFFF` | `#3C5DDE` | `#212328` | `#141B2F` | `#80A1FE` | `#E8ECF7` |
| campo | errore | `#FFFFFF` | `#C2410C` | `#212328` | `#141B2F` | `#F08A5D` | `#E8ECF7` |
| campo | spento | `#F5F7F9` | `#E4E5E9` | `#62656C` | `#171E32` | `#293147` | `#9DA1AB` |
| casella | riposo | `#FFFFFF` | `#8B8D94` | — | `#141B2F` | `#898D97` | — |
| casella | sopra | `#FFFFFF` | `#676A71` | — | `#141B2F` | `#B2B7C1` | — |
| casella | acceso | `#3C5DDE` | — | — | `#3C5DDE` | — | — |
| casella | fuoco | `#FFFFFF` | `#8B8D94` | — | `#141B2F` | `#898D97` | — |
| casella | spento | `#F0F1F4` | `#D4D6DA` | — | `#1C2338` | `#31394F` | — |

### Fasce al buio
- Tavola: `cp/sistema.html`
- Tavola scura: `cp/sistema-scuro.html`
- Scenario: non-risponde
- Passi: con il Mac in modo scuro, aprire gli scenari non-risponde (fascia rossa), inchiostro-basso (ambra) e nuovo-indirizzo (mirtillo); per la pillola, gli stati di T5 (pronta, una stampa, gira i fogli, carta-finita, risparmio-energetico, non-risponde); non si confronta a pixel
- Regione: nessuna
- Task: T36
- Task scuro: T36
- Dati: nessuno
- Testi: nessuna differenza
- Layout: nessuna differenza
- Componenti: la fascia (`Band.tsx`) con il pulsante principale e i secondari comuni (`buttonPrimary`, `buttonSecondary`); la pillola (`StatusPill.tsx`) con pallino, parola, dettaglio e barra di avanzamento
- Stati: al buio fondo, bordo, titolo e pulsanti delle fasce e fondo, bordo, pallino e parole della pillola hanno i valori qui sotto (token `band.*`, `ctl.*`, `pill.*`, `pillDot.*`); le stesse costanti stanno in `e2e/tronco-scuro.spec.ts`

Valori attesi al buio, letti da `cp/sistema-scuro.html` (`.w.dark`), come `#RRGGBB`. Il titolo della fascia eredita `--testo`; il filetto del pulsante secondario è un'ombra inset.

| Parte | fondo | bordo | testo | selettore della tavola |
| --- | --- | --- | --- | --- |
| fascia rossa | `#2A1A14` | `#7A3A22` | titolo `#E8ECF7` | `.w.dark .band.err` |
| fascia ambra | `#2A2212` | `#7A5D20` | titolo `#E8ECF7` | `.w.dark .band.warn` |
| fascia mirtillo | `#162249` | `#2034B3` | titolo `#E8ECF7` | `.w.dark .band.info` |
| pulsante principale della fascia | `#3C5DDE` | — | `#FFFFFF` | `.w.dark .btn.p` |
| pulsante secondario della fascia | `#1C2338` | `#434C63` | `#E8ECF7` | `.w.dark .btn.s` |
| pillola | `#1C2338` | `#31394F` | parola `#E8ECF7`, dettaglio `#AAAEB8` | `.w.dark .pill`, `.pill b`, `.pill .s` |
| barra di avanzamento della pillola | `#80A1FE` | — | — | `.w.dark .pill .pr` |
| riquadro della pillola | `#1F273B` | filo `rgba(255,255,255,.08)` | — | `.w.dark .pop` |

Il pallino della pillola al buio (`.dot` delle pillole di «Lo stato vive in una pillola»): pronta `#2F9E6B`, una stampa `#3C5DDE`, gira i fogli `#D69E2E`, serve carta `#C2410C`, a riposo e non risponde `#9498A2`.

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
- Lavori in corso (T5): «Stampa <file> · foglio N di M» con la barra di avanzamento, «In scansione · pagina N», «Fotocopia · copia N di M», «Pulisce le testine» (e «Allinea le cartucce», «Stampa la prova») «· al massimo 3 minuti» con la barra di avanzamento (T21, prima «· dura qualche minuto»), «Gira i fogli · fronti stampati»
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
