# stampanti

Più stampanti: si cambia dalla pillola, dalla Scrivania e dalla pagina Stampanti. Le tavole stanno in `design/proposte-ux/stampanti/`, i task in `docs/plans/cambio-stampante.md`; la voce scura di tutte è T27. Gli spec passano da `e2e/aiuti/stampanti-design.ts`, che dice per ogni tavola quali parti si confrontano. Dietro ai riquadri aperti `pillola` e `altra` hanno ancora la Scrivania senza la fascia, e nei Recenti di tutte c'è il pulsante con i cursori al posto dei tre puntini: valgono `insieme` per la fascia e `recenti/menu` per i Recenti.

### La pillola con le altre stampanti
- Tavola: `stampanti/pillola.html`
- Tavola scura: `stampanti/pillola-scuro.html`
- Scenario: stampanti-tre
- Passi: premere la pillola con tre stampanti salvate e aspettare «non trovata» su Da Marta
- Regione: 0,0,1120,720
- Task: T23
- Task scuro: T27
- Dati: `192.168.1.20`, Brother HL-L2350DW a `192.168.1.77`, HP Envy 6000 che non risponde
- Testi: «Casa · OfficeJet 3830, pronta · In uso»; l'inchiostro con le pagine stimate; «Passa a» con Studio e Da Marta e «Usa»; «Aggiungi stampante», «Dettagli»
- Layout: riquadro di 380 px, 7 px sotto la pillola, che aperta ha il bordo verde pino
- Componenti: righe delle stampanti, cartucce piccole, pulsanti di testo
- Stati: quella non trovata ha il pallino grigio e «Usa» senza bordo; durante una stampa «Usa» e «Aggiungi stampante» sono spenti, con il motivo; con tante stampanti il riquadro scorre
- Spec: e2e/design/stampanti-pillola.spec.ts
- Spec scuro: e2e/design/stampanti-pillola-scuro.spec.ts
- Fatto: sì

### Un'altra stampante in uso
- Tavola: `stampanti/altra.html`
- Tavola scura: `stampanti/altra-scuro.html`
- Scenario: stampanti-da-marta
- Passi: aprire l'app con Da Marta in uso e premere la pillola
- Regione: 0,0,1120,720
- Task: T23
- Task scuro: T27
- Dati: livelli delle cartucce della Envy, 45% e 62%
- Testi: le percentuali senza pagine; «Non conosco la resa di queste cartucce, quindi non stimo le pagine.»
- Layout: come la pillola con le altre stampanti, con la frase sotto l'inchiostro
- Componenti: come la pillola con le altre stampanti
- Stati: le cartucce si chiamano per nome e si stimano solo se sono HP 302
- Spec: e2e/design/stampanti-altra.spec.ts
- Spec scuro: e2e/design/stampanti-altra-scuro.spec.ts
- Fatto: sì

### Aggiungere una stampante
- Tavola: `stampanti/aggiungi.html`
- Tavola scura: `stampanti/aggiungi-scuro.html`
- Scenario: stampanti-nuove
- Passi: «Cambia» sulla Scrivania, «Aggiungi stampante», scrivere «Da Marta»
- Regione: 0,0,1120,720
- Task: T24
- Task scuro: T27
- Dati: HP Envy 6000 a `192.168.1.60`, Brother HL-L2350DW a `192.168.1.77`
- Testi: «Aggiungi stampante», «Queste sono sulla tua stessa rete Wi-Fi.», «Scelta» e «Scegli», «Cerca di nuovo», «Scrivi l'indirizzo», «Come la chiami?», «Solo aggiungi», «Aggiungi e usa»
- Layout: finestra di 500 px sopra la Scrivania velata
- Componenti: righe delle stampanti trovate, campo dell'indirizzo che si apre, campo del nome
- Stati: la prima nuova è già scelta; quella che c'è già dice «In uso» o «Usa»; senza una scelta non si può aggiungere
- Spec: e2e/design/stampanti-aggiungi.spec.ts
- Spec scuro: e2e/design/stampanti-aggiungi-scuro.spec.ts
- Fatto: sì

### Le tue stampanti
- Tavola: `stampanti/pagina.html`
- Tavola scura: `stampanti/pagina-scuro.html`
- Scenario: stampanti-tre
- Passi: voce «Stampanti» della barra laterale
- Regione: 0,0,1120,720
- Task: T24
- Task scuro: T27
- Dati: le tre stampanti salvate; livelli e manutenzione di `DETAILS`
- Testi: «Le tue stampanti», «Aggiungi», «Rinomina Casa», «Togli»; sotto, stato e cartucce di quella in uso
- Layout: a sinistra l'elenco, poi lo stato con le cartucce; a destra le sezioni della pagina Stampante
- Componenti: scheda con le stampanti, pulsanti di testo
- Stati: «Rinomina» apre il campo al suo posto; «Togli» chiede prima; durante una stampa non si cambia
- Spec: e2e/design/stampanti-pagina.spec.ts
- Spec scuro: e2e/design/stampanti-pagina-scuro.spec.ts
- Fatto: sì

### La fascia della stampante in uso
- Tavola: `stampanti/insieme.html`
- Tavola scura: `stampanti/insieme-scuro.html`
- Scenario: stampanti-tre
- Passi: aprire l'app sulla Scrivania
- Regione: 0,0,1120,408
- Task: T23
- Task scuro: T27
- Dati: le tre stampanti salvate
- Testi: «Casa», «OfficeJet 3830», «80% ≈ 150 pagine», «70% ≈ 115 pagine», «Cambia»
- Layout: fascia di 60 px sopra le azioni; i Recenti scendono e restano fuori dal confronto
- Componenti: icona, nome, cartucce piccole, pulsante
- Stati: durante una stampa «Cambia» è spento, con il motivo
- Spec: e2e/design/stampanti-insieme.spec.ts
- Spec scuro: e2e/design/stampanti-insieme-scuro.spec.ts
- Fatto: sì

### Cambia stampante dalla Scrivania
- Tavola: `stampanti/insieme-cambia.html`
- Tavola scura: `stampanti/insieme-cambia-scuro.html`
- Scenario: stampanti-tre
- Passi: premere «Cambia» nella fascia
- Regione: 0,0,1120,720
- Task: T23
- Task scuro: T27
- Dati: le tre stampanti salvate
- Testi: le stampanti con «In uso» o «Usa», «Aggiungi stampante», «Dettagli»
- Layout: riquadro di 380 px sotto la fascia, allineato a destra
- Componenti: le stesse righe della pillola
- Stati: aperto, «Cambia» ha il bordo verde pino; Esc e un clic fuori lo chiudono
- Spec: e2e/design/stampanti-insieme-cambia.spec.ts
- Spec scuro: e2e/design/stampanti-insieme-cambia-scuro.spec.ts
- Fatto: sì

### Casa non risponde, qui c'è un'altra
- Tavola: `stampanti/insieme-fuori.html`
- Tavola scura: `stampanti/insieme-fuori-scuro.html`
- Scenario: stampanti-fuori-envy
- Passi: aprire l'app con Casa spenta e la Envy in rete
- Regione: 0,0,1120,408
- Task: T23
- Task scuro: T27
- Dati: HP Envy 6000 a `192.168.1.60`
- Testi: «Casa non risponde. Qui c'è Envy 6000», «Puoi usare questa: Casa resta fra le tue stampanti.», «Usa questa», «Cambia»
- Layout: l'avviso sta al posto della fascia, con il fondo verde chiaro
- Componenti: icona del Wi-Fi, pulsante primario, «Cambia»
- Stati: compare solo se Casa non risponde e in rete ce n'è un'altra: il cambio non è mai automatico
- Spec: e2e/design/stampanti-insieme-fuori.spec.ts
- Spec scuro: e2e/design/stampanti-insieme-fuori-scuro.spec.ts
- Fatto: sì

### A schermo intero
- Tavola: `stampanti/insieme-intero.html`
- Tavola scura: `stampanti/insieme-intero-scuro.html`
- Scenario: stampanti-tre
- Passi: mettere la finestra a schermo intero
- Regione: 0,0,1120,408
- Task: T26
- Task scuro: T27
- Dati: le tre stampanti salvate
- Testi: gli stessi della Scrivania
- Layout: senza i tre pulsanti della finestra le voci della barra laterale salgono in cima
- Componenti: barra laterale, barra del titolo
- Stati: uscendo dallo schermo intero le voci tornano giù
- Spec: e2e/design/stampanti-insieme-intero.spec.ts
- Spec scuro: e2e/design/stampanti-insieme-intero-scuro.spec.ts
- Fatto: sì
