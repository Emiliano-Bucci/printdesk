# ritaglio

Il ritaglio di una pagina nell'editor, con Annulla e Applica. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. La regione è la colonna dei controlli a destra: la pagina da ritagliare è una foto vera nell'app.

### Bordi trovati
- Tavola: `cp/ritaglio.html`
- Tavola scura: `cp/ritaglio-scuro.html`
- Scenario: pronta
- Passi: aprire nell'editor la foto del foglio storto di `e2e/crop`, fare clic su Ritaglia, aspettare «Bordi trovati e raddrizzati», togliere il mouse
- Regione: 800,0,320,720
- Task: T15
- Task scuro: T37
- Dati: nessuno: la foto viene dalla cartella e2e/crop, non da uno scenario
- Testi: barra «Annulla · Ritaglia la pagina 1»; «Bordi trovati e raddrizzati di 2,2°» e «208 × 295 mm, quasi A4»; aiuto «Trascina gli angoli · ⇧ tiene le proporzioni · ↩ applica · esc annulla»; «Proporzioni: Libero · A4 · 10×15 · 1:1», «Ruota», «Raddrizza +2,2°» con «−15° · 0° · +15°», «Torna ai bordi trovati», «Annulla» e «Applica»; prima di T15 «Ritaglia e raddrizza» come titolo e i comandi in un altro ordine
- Layout: la pagina al centro con gli angoli da trascinare, colonna dei controlli a destra larga 320 px, Annulla e Applica in fondo alla colonna
- Componenti: segmenti delle proporzioni, cursore del raddrizzamento con le tacche, pulsante fantasma «Torna ai bordi trovati»
- Stati: Applica primario, Annulla secondario; Esc annulla, Invio applica
- Note: fatta in T15, confronto `cp/ritaglio` verde; voce scura fatta in T37, confronto `cp/ritaglio-scuro` e leggibilità verdi. Quello che la tavola non disegna: larghezza e altezza in millimetri e «Riparti dalla pagina intera» (prima «Ripristina») si aprono dalle misure in fondo alla pagina (più in alto quando lì coprirebbero un angolo del rettangolo); i lati si trascinano lungo tutto il bordo, con la barretta che si vede sotto il puntatore o a fuoco; i decimi di grado si fanno con le frecce sul cursore (lo dice il suo suggerimento, «Frecce: 0,1°»), che arriva a ±15° (prima ±10°). Se i bordi ci sono ma il rettangolo non è raddrizzato su di loro (un comando toccato durante la ricerca, un altro angolo, la pagina intera) la riga in alto dice «Bordi trovati: puoi tornarci dal pannello»
- Spec: e2e/design/cp-ritaglio.spec.ts
- Spec scuro: e2e/design/cp-ritaglio-scuro.spec.ts
- Fatto: sì

### Bordi non trovati
- Tavola: nessuna
- Perché: la tavola disegna i bordi trovati; senza bordi la colonna è la stessa con il messaggio che lo dice e il riquadro su tutta la pagina
- Scenario: pronta
- Passi: aprire un'immagine senza un foglio riconoscibile, fare clic su Ritaglia
- Task: T15
- Task scuro: T37
- Testi: «Bordi non trovati: sistema gli angoli a mano» al posto di «Bordi trovati e raddrizzati»; via «Torna ai bordi trovati»
- Layout: come «Bordi trovati»
- Componenti: niente pulsante per tornare ai bordi
- Stati: Applica usabile anche senza bordi trovati
- Note: fatta in T15, leggibilità al buio in T37; la riga dei bordi è ambra al posto di verde, leggibile in chiaro e in scuro (e2e `ritaglio: bordi`)
- Test: editor: pronto e altre opzioni
- Screenshot: ritaglio-bordi-non-trovati
