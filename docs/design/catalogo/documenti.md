# documenti

La pagina Documenti: elenco per giorni, filtri, ricerca, il documento scelto con i suoi comandi, rinomina, Cestino con Annulla, spazio delle copie delle stampe. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara.

Le miniature dell'elenco e l'anteprima del documento scelto sono pagine vere nell'app: con un documento scelto la regione è il pannello sotto l'anteprima (da y 300); senza, è la testata sopra le schede.

Sparisce il filtro «Questa settimana» (restano Tutti, Scansioni, Stampe e i gruppi Oggi, Ieri e le date) e il doppio clic sul cestino: al suo posto «Sposta nel Cestino», con la conferma e l'Annulla di 6 secondi. Rinomina, Mostra nel Finder, Apri, Ristampa così e Cambia e stampa restano nel pannello del documento scelto.

### Una stampa scelta
- Tavola: `cp/documenti.html`
- Tavola scura: `cp/documenti-scuro.html`
- Scenario: documenti-stampe
- Passi: aprire Documenti all'ora dello scenario, aspettare le miniature, scegliere `relazione`
- Regione: 800,300,320,420
- Task: T19
- Task scuro: T33
- Dati: la stampa `relazione` (`2026-12-15T10:40`, `copies: 2`, `bytes: 1_200_000`, tutte e 3 le pagine, `duplex: false`, come nella tavola), le 24 scansioni di `ARCHIVE_24` e le 4 stampe di `PRINTS`, all'ora `PRINTS_NOW`
- Testi: «Cerca per nome», filtri «Tutti · Scansioni · Stampe», gruppi «Oggi» e «Ieri»; sotto ogni scheda «Stampa, 3 pagine» e «×2»; pannello «relazione.pdf · Stampata oggi alle 10.40», «Ne ho tenuto una copia: la ristampi anche se sposti o cancelli il file originale.», righe «Copie», «Pagine», «Colore», «Carta: A4, comune», «Margini: Normali», «Fronte e retro», «Ristampa così», «Cambia e stampa»; in fondo «Copie delle stampe: 38 MB · Tienile per 90 giorni»; oggi «Impostazioni usate» e «Copia del file salvata.»
- Layout: elenco a griglia di tre colonne con le schede di miniatura alta 124 px, pannello largo 320 px a destra con l'anteprima alta 226 px, le righe e i pulsanti
- Componenti: campo di ricerca, segmenti dei filtri, schede con il badge delle copie, pannello del documento scelto, riga dello spazio con il menu dei giorni
- Stati: la scheda scelta ha l'anello del primario di 2 px
- Note: voce scura fatta in T33, confronto `cp/documenti-scuro` e leggibilità verdi
- Spec: e2e/design/cp-documenti.spec.ts
- Spec scuro: e2e/design/cp-documenti-scuro.spec.ts
- Fatto: sì

### Una scansione scelta
- Tavola: `cp/documenti-scansione.html`
- Tavola scura: `cp/documenti-scansione-scuro.html`
- Scenario: documenti
- Passi: aprire Documenti all'ora fissa, aspettare le 24 miniature, scegliere `Bolletta luce`, togliere il mouse
- Regione: 800,300,320,420
- Task: T19
- Task scuro: T33
- Dati: la scansione `Bolletta luce` (`2026-12-15T09:12`, `pages: 2`, `bytes: 842_000`), le 24 di `ARCHIVE_24`, all'ora `SCAN_NOW`
- Testi: pannello con il nome, «Scansionata oggi alle 9.12», righe «Formato: PDF», «Pagine», «Colore: A colori», «Qualità: 300 dpi», «Dimensione», pulsanti «Apri» e «Stampa»; oggi le righe «File», «Formato», «Pagine», «Qualità», «Colore», «Dimensione» e «Mostra nel Finder» come pulsante
- Layout: come «Una stampa scelta», senza le righe delle impostazioni di stampa
- Componenti: pannello del documento scelto con due pulsanti, menu a tre punti per Rinomina, Mostra nel Finder e Sposta nel Cestino
- Stati: la scheda scelta ha l'anello del primario
- Test: documenti con una scansione scelta
- Note: voce scura fatta in T33, confronto `cp/documenti-scansione-scuro` e leggibilità verdi
- Spec: e2e/design/cp-documenti-scansione.spec.ts
- Spec scuro: e2e/design/cp-documenti-scansione-scuro.spec.ts
- Fatto: sì

### Rinomina con un nome già usato
- Tavola: `cp/documenti-rinomina.html`
- Tavola scura: `cp/documenti-rinomina-scuro.html`
- Scenario: documenti
- Passi: scegliere `Bolletta luce`, «Rinomina», scrivere `Bolletta gas`
- Regione: 800,300,320,420
- Task: T19
- Task scuro: T33
- Dati: i nomi `Bolletta luce` e `Bolletta gas`
- Testi: campo del nome con «C'è già un documento con questo nome», «Annulla» e «Rinomina»; oggi «Nome non valido»
- Layout: il nome nel pannello diventa un campo, con i pulsanti sotto
- Componenti: campo in errore, pulsante secondario e primario
- Stati: Rinomina spento finché il nome è già usato; Esc annulla
- Note: voce scura fatta in T33, confronto `cp/documenti-rinomina-scuro` e leggibilità verdi
- Spec: e2e/design/cp-documenti-rinomina.spec.ts
- Spec scuro: e2e/design/cp-documenti-rinomina-scuro.spec.ts
- Fatto: sì

### Spostare nel Cestino
- Tavola: `cp/documenti-elimina.html`
- Tavola scura: `cp/documenti-elimina-scuro.html`
- Scenario: documenti
- Passi: scegliere `Bolletta luce`, dal menu a tre punti «Sposta nel Cestino»
- Regione: 800,300,320,420
- Task: T19
- Task scuro: T33
- Dati: la scansione `Bolletta luce`
- Testi: «Spostare nel Cestino?» con «… va nel Cestino del Mac: la recuperi da lì finché non lo svuoti.», «No» e «Sposta nel Cestino»; oggi «Clicca di nuovo il cestino per eliminarla dal Mac.» e il doppio clic
- Layout: riquadro largo 290 px in basso a destra, sopra il pannello
- Componenti: riquadro di conferma con pulsante secondario e pulsante rosso
- Stati: Esc o «No» chiudono senza toccare il documento
- Note: voce scura fatta in T33, confronto `cp/documenti-elimina-scuro` e leggibilità verdi
- Spec: e2e/design/cp-documenti-elimina.spec.ts
- Spec scuro: e2e/design/cp-documenti-elimina-scuro.spec.ts
- Fatto: sì

### Eliminazione annullabile
- Tavola: `cp/documenti-annullabile.html`
- Tavola scura: `cp/documenti-annullabile-scuro.html`
- Scenario: documenti
- Passi: spostare nel Cestino `Bolletta luce` e guardare entro 6 secondi
- Regione: 0,0,800,200
- Task: T19
- Task scuro: T33
- Dati: la scansione `Bolletta luce`, le 24 di `ARCHIVE_24`
- Testi: avviso in basso «… è nel Cestino» con «Annulla»; il conteggio di Documenti nella barra laterale scende di uno; il pannello torna «Scegli un documento»
- Layout: avviso scuro centrato in basso sull'elenco, il pannello vuoto a destra
- Componenti: avviso con un pulsante, pannello vuoto
- Stati: «Annulla» rimette il documento al suo posto; dopo 6 secondi l'avviso sparisce
- Note: voce scura fatta in T33, confronto `cp/documenti-annullabile-scuro` e leggibilità verdi
- Spec: e2e/design/cp-documenti-annullabile.spec.ts
- Spec scuro: e2e/design/cp-documenti-annullabile-scuro.spec.ts
- Fatto: sì

### Al primo uso
- Tavola: `cp/documenti-vuoti.html`
- Tavola scura: `cp/documenti-vuoti-scuro.html`
- Scenario: pronta
- Passi: aprire Documenti con l'archivio vuoto
- Regione: 0,0,1120,720
- Task: T19
- Task scuro: T33
- Dati: nessun documento: lo scenario pronta non ha archive
- Testi: «Qui finisce tutto quello che fai con PrintDesk» con «Le scansioni restano finché non le elimini. Le stampe si tengono per 90 giorni, così le ristampi uguali con un clic.», «Stampa un file» e «Scansiona un foglio»; oggi «Ancora nessun documento.» e «Quello che scansioni con PrintDesk compare qui, dal più recente.»
- Layout: messaggio centrato con due pulsanti al posto dell'elenco; niente pannello a destra
- Componenti: stato vuoto con pulsante primario e secondario
- Stati: niente ricerca né filtri finché l'archivio è vuoto
- Test: documenti vuoti
- Note: voce scura fatta in T33, confronto `cp/documenti-vuoti-scuro` e leggibilità verdi
- Spec: e2e/design/cp-documenti-vuoti.spec.ts
- Spec scuro: e2e/design/cp-documenti-vuoti-scuro.spec.ts
- Fatto: sì

### Ricerca senza risultati
- Tavola: `cp/documenti-nessunrisultato.html`
- Tavola scura: `cp/documenti-nessunrisultato-scuro.html`
- Scenario: documenti
- Passi: scrivere `fattura` in «Cerca per nome» con il filtro Scansioni
- Regione: 0,0,1120,720
- Task: T19
- Task scuro: T33
- Dati: le 24 scansioni di `ARCHIVE_24`, nessuna con «fattura» nel nome
- Testi: «Nessun documento con «fattura» nel nome», «Prova con una parte del nome, o cerca in Tutti.» e «Cerca in Tutti»; pannello «Scegli un documento» con «Qui vedi l'anteprima e i comandi per riaprirlo o ristamparlo.»; oggi «Prova con una parte del nome, o scegli Tutti.» e «Qui vedi la sua anteprima, i dettagli e i comandi per aprirlo.»
- Layout: messaggio al posto dell'elenco, pannello vuoto a destra
- Componenti: stato vuoto con pulsante fantasma
- Stati: «Cerca in Tutti» passa al filtro Tutti con lo stesso testo
- Note: voce scura fatta in T33, confronto `cp/documenti-nessunrisultato-scuro` e leggibilità verdi
- Spec: e2e/design/cp-documenti-nessunrisultato.spec.ts
- Spec scuro: e2e/design/cp-documenti-nessunrisultato-scuro.spec.ts
- Fatto: sì

### Elenco senza un documento scelto
- Tavola: nessuna
- Perché: le tavole disegnano l'elenco con un documento scelto; senza, l'elenco è quello di `cp/documenti-scansione.html` e il pannello vuoto quello di `cp/documenti-nessunrisultato.html`
- Scenario: documenti
- Passi: aprire Documenti all'ora fissa, aspettare le 24 miniature
- Task: T19
- Dati: le 24 scansioni di `ARCHIVE_24`, all'ora `SCAN_NOW`
- Testi: «Scegli un documento» nel pannello; via «Questa settimana» dai filtri
- Layout: griglia a tre colonne con il pannello vuoto a destra
- Componenti: come «Una scansione scelta», con il pannello vuoto
- Stati: nessuna scheda scelta
- Test: documenti
- Screenshot: documenti

### Filtro Scansioni o Stampe
- Tavola: nessuna
- Perché: le tavole disegnano il filtro Tutti; Scansioni e Stampe sono lo stesso elenco ristretto
- Scenario: documenti-stampe
- Passi: aprire Documenti, scegliere il filtro Stampe (poi Scansioni)
- Task: T19
- Dati: le 4 stampe di `PRINTS`
- Testi: «Ancora nessuna stampa.» quando il filtro è vuoto; via «Niente di questa settimana.» e «Le scansioni degli ultimi sette giorni compaiono qui.»
- Layout: come «Una stampa scelta»
- Componenti: segmenti dei filtri
- Stati: il filtro scelto ha lo sfondo bianco del segmento scelto
- Test: documenti: filtro Stampe
- Screenshot: documenti-filtro-stampe

### Spazio delle copie delle stampe
- Tavola: nessuna
- Perché: la riga dello spazio c'è in fondo a ogni tavola di Documenti; questa voce ne prova i numeri, la pulizia e gli errori con gli scenari dello spazio
- Scenario: documenti-spazio
- Passi: aprire Documenti nello scenario, cambiare «Tienile per», provare anche gli scenari con la pulizia che fallisce o resta ferma
- Task: T19
- Dati: le stampe `ricevuta-recente`, `biglietto-concerto` e `vecchio-modulo` da `bytes: MB`, la scansione `Atto notarile`
- Testi: «Copie delle stampe: 3 MB · Tienile per 90 giorni»; gli errori «permesso negato (os error 13)» e «cartella stampe illeggibile» detti in una riga sotto
- Layout: una riga in fondo all'elenco, a tutta larghezza
- Componenti: menu dei giorni, riga d'errore
- Stati: la riga dice quando la pulizia è in corso
- Test: documenti: spazio delle copie
- Screenshot: documenti-spazio
