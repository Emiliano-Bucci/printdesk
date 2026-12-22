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
- Componenti: pulsante primario verde pino `#2E5B44` (al buio giada `#A9D0C1` con testo `#10201A`), secondario bianco con filetto, fantasma; segmenti, interruttore, campo, riga del pannello, fascia (rossa, ambra, domanda), pillola di stato
- Stati: tutti i token chiari e scuri della palette Argilla e pino (tavolo `#F3EEE6`, carta `#FFFFFF`, testo `#22261F`, barra laterale `#E5DCCF`; al buio tavolo `#161C1A`, pannelli `#1F2725`, barra laterale `#111615`) al posto della palette di oggi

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
- Stati: sopra, premuto, scelto, fuoco da tastiera (anello di 2 px a 2 px di distanza) e spento cambiano sempre uno sfondo o un bordo, mai solo il colore del testo; fatto in T25 per i pulsanti (`buttonPrimary`, `buttonSecondary`, `textLink`, `buttonDanger` di `src/ui.tsx`), `Segmented`, `NavItem` della barra, `menuButton`, `switchTrack`, `listRow`, `field` e `checkbox`; gli interruttori e le caselle delle schermate che hanno uno stile proprio passano a quelli comuni quando le corsie le rifanno. Unica eccezione, i pulsanti testuali e quelli con la X (senza fondo né bordo propri, `.btn.g`): sopra e premuto cambiano solo il colore del testo e dell'icona, in chiaro più scuro del riposo, in scuro bianco sopra e verde spento premuto (token `ctl.ghostHover` e `ctl.ghostActive`), e lo sfondo resta trasparente (T43). La maniglia che sposta una pagina tiene lo sfondo: sta sopra la miniatura, e senza si perderebbe su una pagina scura

Valori attesi, letti da `cp/stati.html` (chiaro) e `cp/stati-scuro.html` (scuro): sfondo composto fino al primo fondo opaco, colore del bordo (anche inset) e del testo, come `#RRGGBB`; `—` = non si controlla. Sopra, premuto e fuoco si provano sull'esemplare a riposo; nel segmento il riposo è l'opzione non scelta (`B/N`) e «scelto» quella scelta (`Colori`); il fuoco è un anello (outline) e non cambia sfondo, bordo e testo, salvo il campo, il cui bordo prende il colore del primario.

| Controllo | Stato | sfondo chiaro | bordo chiaro | testo chiaro | sfondo scuro | bordo scuro | testo scuro |
| --- | --- | --- | --- | --- | --- | --- | --- |
| principale | riposo | `#2E5B44` | — | `#FFFFFF` | `#A9D0C1` | — | `#10201A` |
| principale | sopra | `#264E3A` | — | `#FFFFFF` | `#BCDCCF` | — | `#10201A` |
| principale | premuto | `#1D3F2E` | — | `#FFFFFF` | `#8FBBAA` | — | `#10201A` |
| principale | fuoco | `#2E5B44` | — | `#FFFFFF` | `#A9D0C1` | — | `#10201A` |
| principale | spento | `#E4DCD0` | — | `#595C53` | `#2D3835` | — | `#A9B0A8` |
| secondario | riposo | `#FFFFFF` | `#CFC6B7` | `#22261F` | `#242E2B` | `#4C5753` | `#E9E8E0` |
| secondario | sopra | `#F5F1EA` | `#BFB6A7` | `#22261F` | `#2F3B37` | `#5B6661` | `#E9E8E0` |
| secondario | premuto | `#E8E1D6` | `#BFB6A7` | `#22261F` | `#354841` | `#5B6661` | `#E9E8E0` |
| secondario | fuoco | `#FFFFFF` | `#CFC6B7` | `#22261F` | `#242E2B` | `#4C5753` | `#E9E8E0` |
| secondario | spento | `#E4DCD0` | — | `#595C53` | `#2D3835` | — | `#A9B0A8` |
| testo | riposo | — | — | `#2E5B44` | — | — | `#B3D6C9` |
| testo | sopra | — | — | `#1D3F2E` | — | — | `#FFFFFF` |
| testo | premuto | — | — | `#0F2419` | — | — | `#8FBBAA` |
| testo | fuoco | — | — | `#2E5B44` | — | — | `#B3D6C9` |
| testo | spento | — | — | `#595C53` | — | — | `#A9B0A8` |
| pericolo | riposo | `#FFFFFF` | `#EFC7B5` | `#B53A0A` | `#242E2B` | `#7A3A22` | `#F08A5D` |
| pericolo | sopra | `#FFF4EE` | `#EFC7B5` | `#B53A0A` | `#2A1A14` | `#7A3A22` | `#F08A5D` |
| pericolo | premuto | `#FEECE3` | `#E9B49B` | `#B53A0A` | `#341F17` | `#7A3A22` | `#F08A5D` |
| pericolo | fuoco | `#FFFFFF` | `#EFC7B5` | `#B53A0A` | `#242E2B` | `#7A3A22` | `#F08A5D` |
| pericolo | spento | `#E4DCD0` | — | `#595C53` | `#2D3835` | — | `#A9B0A8` |
| segmento | riposo | `#E4DCD0` | — | `#5E6057` | `#131817` | — | `#ADB3AB` |
| segmento | sopra | `#F3EFEA` | — | `#22261F` | `#212625` | — | `#E9E8E0` |
| segmento | premuto | `#FBFAF8` | — | `#22261F` | `#2F3433` | — | `#FFFFFF` |
| segmento | scelto | `#FFFFFF` | — | `#22261F` | `#46564F` | — | `#FFFFFF` |
| segmento | fuoco | `#E4DCD0` | — | `#5E6057` | `#131817` | — | `#ADB3AB` |
| segmento | spento | `#E4DCD0` | — | `#595C53` | `#131817` | — | `#A9B0A8` |
| menu | riposo | `#FFFFFF` | `#CFC6B7` | `#22261F` | `#242E2B` | `#4C5753` | `#E9E8E0` |
| menu | sopra | `#FBF8F3` | `#BFB6A7` | `#22261F` | `#2C3734` | `#5B6661` | `#E9E8E0` |
| menu | premuto | `#F3EEE6` | `#BFB6A7` | `#22261F` | `#323F3B` | `#5B6661` | `#E9E8E0` |
| menu | scelto | `#F2F5F1` | `#2E5B44` | `#22261F` | `#2B3D37` | `#B3D6C9` | `#E9E8E0` |
| menu | fuoco | `#FFFFFF` | `#CFC6B7` | `#22261F` | `#242E2B` | `#4C5753` | `#E9E8E0` |
| menu | spento | `#F5F1EA` | `#DDD4C6` | `#595C53` | `#1F2725` | `#33403C` | `#A9B0A8` |
| interruttore | riposo | `#CBC2B3` | — | — | `#434F4A` | — | — |
| interruttore | sopra | `#BFB6A7` | — | — | `#4E5A55` | — | — |
| interruttore | acceso | `#2E5B44` | — | — | `#A9D0C1` | — | — |
| interruttore | fuoco | `#CBC2B3` | — | — | `#434F4A` | — | — |
| interruttore | spento | `#DDD4C6` | — | — | `#33403C` | — | — |
| voce | riposo | `#E5DCCF` | — | `#393D35` | `#111615` | — | `#CCCFC7` |
| voce | sopra | `#E1E9E0` | — | `#393D35` | `#1F2725` | — | `#CCCFC7` |
| voce | premuto | `#D5E0D3` | — | `#393D35` | `#2C3834` | — | `#CCCFC7` |
| voce | scelto | `#2E5B44` | — | `#FFFFFF` | `#E3E2DA` | — | `#161C1A` |
| voce | fuoco | `#E5DCCF` | — | `#393D35` | `#111615` | — | `#CCCFC7` |
| voce | spento | `#E5DCCF` | — | `#53554D` | `#111615` | — | `#9AA29A` |
| riga | riposo | `#FFFFFF` | — | `#22261F` | `#1F2725` | — | `#E9E8E0` |
| riga | sopra | `#F7F3ED` | — | `#22261F` | `#26302D` | — | `#E9E8E0` |
| riga | premuto | `#E4EBE2` | — | `#22261F` | `#2C3734` | — | `#E9E8E0` |
| riga | scelto | `#F2F5F1` | `#2E5B44` | `#22261F` | `#2B3D37` | `#B3D6C9` | `#E9E8E0` |
| riga | fuoco | `#FFFFFF` | — | `#22261F` | `#1F2725` | — | `#E9E8E0` |
| riga | spento | `#FFFFFF` | — | `#595C53` | `#1F2725` | — | `#A9B0A8` |
| campo | riposo | `#FFFFFF` | `#CFC6B7` | `#22261F` | `#1B2321` | `#4C5753` | `#E9E8E0` |
| campo | sopra | `#FFFFFF` | `#ABA496` | `#22261F` | `#1B2321` | `#636E68` | `#E9E8E0` |
| campo | fuoco | `#FFFFFF` | `#2E5B44` | `#22261F` | `#1B2321` | `#B3D6C9` | `#E9E8E0` |
| campo | errore | `#FFFFFF` | `#B53A0A` | `#22261F` | `#1B2321` | `#F08A5D` | `#E9E8E0` |
| campo | spento | `#F5F1EA` | `#DDD4C6` | `#595C53` | `#1F2725` | `#33403C` | `#A9B0A8` |
| casella | riposo | `#FFFFFF` | `#848176` | — | `#1B2321` | `#868E87` | — |
| casella | sopra | `#FFFFFF` | `#5E6057` | — | `#1B2321` | `#ADB3AB` | — |
| casella | acceso | `#2E5B44` | — | — | `#A9D0C1` | — | — |
| casella | fuoco | `#FFFFFF` | `#848176` | — | `#1B2321` | `#868E87` | — |
| casella | spento | `#F3EEE6` | `#CFC6B7` | — | `#242E2B` | `#3B4743` | — |

### Fasce al buio
- Tavola: `cp/sistema.html`
- Tavola scura: `cp/sistema-scuro.html`
- Scenario: non-risponde
- Passi: con il Mac in modo scuro, aprire gli scenari non-risponde (fascia rossa), inchiostro-basso (ambra) e nuovo-indirizzo (domanda); per la pillola, gli stati di T5 (pronta, una stampa, gira i fogli, carta-finita, risparmio-energetico, non-risponde); non si confronta a pixel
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
| fascia rossa | `#2A1A14` | `#7A3A22` | titolo `#E9E8E0` | `.w.dark .band.err` |
| fascia ambra | `#2A2212` | `#7A5D20` | titolo `#E9E8E0` | `.w.dark .band.warn` |
| fascia di domanda | `#263430` | `#4C6D61` | titolo `#E9E8E0` | `.w.dark .band.info` |
| pulsante principale della fascia | `#A9D0C1` | — | `#10201A` | `.win.w .btn.p` |
| pulsante secondario della fascia | `#242E2B` | `#4C5753` | `#E9E8E0` | `.w.dark .btn.s` |
| pillola | `#242E2B` | `#3B4743` | parola `#E9E8E0`, dettaglio `#A3AAA2` | `.w.dark .pill`, `.pill b`, `.pill .s` |
| barra di avanzamento della pillola | `#B3D6C9` | — | — | `.w.dark .pill .pr` |
| riquadro della pillola | `#283230` | filo `rgba(255,255,255,.08)` | — | `.w.dark .pop` |

Il pallino della pillola al buio (`.dot` delle pillole di «Lo stato vive in una pillola»): pronta `#2F9E6B`, una stampa `#A9D0C1`, gira i fogli `#D69E2E`, serve carta `#F08A5D`, a riposo e non risponde `#909890`.

### Palette Argilla e pino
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
- Stati: le scale Argilla e pino sostituiscono i colori di oggi in tutti i token

### Riquadro dello stato aperto
- Tavola: `cp/scrivania-stato.html`
- Tavola scura: `cp/scrivania-stato-scuro.html`
- Scenario: pronta
- Passi: aprire l'app sulla Scrivania, aspettare «Pronta», fare clic sulla pillola al centro della barra del titolo
- Regione: 0,0,1120,376
- Task: T6
- Task scuro: T36
- Dati: inchiostro nero e colore di `INKS_OK` (`level: 80`, `level: 70`), cartucce `number: "302"`, carta `defaultMedia: "A4"`
- Testi: la pillola dice «Pronta · A4 nel vassoio»; il riquadro dice «Nero ≈ 150 pagine 80%», «Colore ≈ 115 pagine 70%», la nota sulla resa delle HP 302 e la soglia del 20%, senza collegamenti (T39); oggi queste cose stanno nel blocco di stato della barra laterale
- Layout: riquadro largo 340 px sotto la pillola, centrato su di lei, sopra il contenuto della Scrivania; la barra laterale non ha più il blocco di stato in fondo
- Componenti: pillola nuova (punto colorato, parola, carta, due cartucce mini, freccia), riquadro con due barre d'inchiostro a soglia tratteggiata
- Stati: la pillola aperta ha lo sfondo del sopra; Esc o un clic fuori chiudono il riquadro
- Spec: e2e/design/cp-scrivania-stato.spec.ts
- Spec scuro: e2e/design/cp-scrivania-stato-scuro.spec.ts
- Fatto: sì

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
- Spec: e2e/design/cp-scrivania-instampa.spec.ts
- Spec scuro: e2e/design/cp-scrivania-instampa-scuro.spec.ts
- Fatto: sì

### Le parole della pillola
- Tavola: nessuna
- Perché: le parole sono testo della pillola, già nelle tavole delle schermate (Scrivania, Editor, Stampante): questa voce le elenca tutte insieme
- Scenario: pronta
- Passi: cambiare scenario con `setScenario` e leggere la pillola: pronta, in-stampa, carta-finita, carta-inceppata, coperchio-aperto, inchiostro-basso, risparmio-energetico, non-risponde, stampa-bloccata, nuovo-indirizzo
- Task: T5
- Dati: nessuno
- Testi: «Pronta», «In stampa · sta stampando», «Serve carta», «Carta inceppata», «Sportello aperto», «Pronta · colore al 12%», «A riposo», «Non risponde · ultimo contatto alle …», «Non stampa», «Non risponde · all'indirizzo vecchio»; oggi le stesse parole, con il punto finale, stanno nel blocco di stato
- Layout: una pillola sola al centro della barra del titolo, alta 34 px a 9 px dall'alto, larga quanto le sue parole e almeno 300 px come nelle tavole (nell'app dentro un pulsante di 360 px fissi, che non cambia misura: oltre i 360 px un nome lungo si accorcia con i puntini)
- Componenti: punto colorato (verde fatto, verde pino lavoro in corso, ambra avviso, rosso blocco, grigio a riposo; token `pillDot.*`), parola in grassetto, dettaglio secondario, cartucce mini
- Lavori in corso (T5): «Stampa <file> · foglio N di M» con la barra di avanzamento, «In scansione · pagina N», «Fotocopia · copia N di M», «Pulisce le testine» (e «Allinea le cartucce», «Stampa la prova») «· al massimo 3 minuti» con la barra di avanzamento (T21, prima «· dura qualche minuto»), «Gira i fogli · fronti stampati»
- Stati: un clic apre il riquadro; con un blocco la pillola resta, e la fascia in alto dice il rimedio
- Test: pillola: le parole
- Screenshot: pillola-pronta

### Risparmio energetico nella barra
- Tavola: nessuna
- Perché: il blocco di stato della barra laterale sparisce; il risparmio energetico si legge nella pillola («A riposo») e nella pagina Stampante (tavola `cp/stampante-riposo.html`)
- Scenario: risparmio-energetico
- Passi: aprire l'app nello scenario, aspettare «Pronta», guardare la barra laterale
- Task: T6
- Dati: `powerSave: true`
- Testi: «Risparmio energetico» sparisce dalla barra laterale; la pillola dice «A riposo · si sveglia da sola»
- Layout: la barra laterale ha solo le tre voci (Scrivania, Documenti, Stampante), e in fondo solo il tema (Chiaro, Scuro, Sistema; T42)
- Componenti: via il blocco di stato (`src/components/StatusBlock.tsx`, non più usato da T6)
- Stati: lo screenshot della barra diventa quello della barra senza blocco (T6: il test resta perché `src/lib/aree.test.ts` lo elenca fra gli screenshot della Stampante)
- Test: barra: risparmio energetico
- Screenshot: barra-risparmio-energetico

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
- Screenshot: barra-stretta-serve-carta
