# ricerca

La ricerca della stampante al primo avvio, senza stampante salvata: trovate, nessuna, indirizzo a mano. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. Non ci sono anteprime: la regione è tutta la finestra.

### Stampanti trovate
- Tavola: `cp/ricerca.html`
- Tavola scura: `cp/ricerca-scuro.html`
- Scenario: pronta
- Passi: aprire l'app senza stampante salvata, aspettare la fine della ricerca
- Regione: 0,0,1120,720
- Task: T10
- Task scuro: T28
- Dati: la stampante trovata `HP OfficeJet 3830 series` a `192.168.1.20`, con lo scanner (`canScan: true`)
- Testi: «Ciao.» e «Colleghiamo la tua stampante. Non servono account né programmi HP.»; «Ho trovato 1 stampante» (la tavola ne ha due d'esempio) con «Scegli quella da usare. Mac e stampante devono essere sulla stessa rete Wi-Fi.»; riga «HP OfficeJet 3830 · 192.168.1.20, stampa e scansione» con «Usa questa»; «Cerca di nuovo», «Non la vedi? Scrivi il suo indirizzo» (fatto in T10: «Ricerca finita.» non c'è più). Con una stampante già salvata («Cambia stampante») in fondo a destra c'è anche «Torna alla stampante di prima»
- Collegamento: «Scrivi il suo indirizzo» apre sotto «Cerca di nuovo» la stessa sezione «Conosci l'indirizzo?» di «Nessuna stampante», con il campo a fuoco
- Layout: finestra senza barra laterale, con il marchio in alto; un blocco centrato largo circa 560 px con saluto, titolo, elenco in una scheda e i comandi sotto
- Componenti: elenco a righe alte 58 px con icona della stampante e pulsante primario a destra, pulsante fantasma «Cerca di nuovo», collegamento per l'indirizzo a mano
- Stati: la riga sopra il mouse ha lo sfondo del sopra
- Test: ricerca
- Note: voce scura fatta in T28, confronto `cp/ricerca-scuro` e leggibilità verdi
- Spec: e2e/design/cp-ricerca.spec.ts
- Spec scuro: e2e/design/cp-ricerca-scuro.spec.ts
- Fatto: sì

### Nessuna stampante e indirizzo a mano
- Tavola: `cp/ricerca-nessuna.html`
- Tavola scura: `cp/ricerca-nessuna-scuro.html`
- Scenario: nessuna-stampante
- Passi: aprire l'app senza stampante salvata, aspettare «Non ho trovato stampanti», scrivere `192.168.1.20` nel campo e premere Collega con la risposta che non arriva
- Regione: 0,0,1120,720
- Task: T10
- Task scuro: T28
- Dati: nessuna stampante trovata (`found: []`), l'indirizzo `192.168.1.20`
- Testi: «Non ho trovato stampanti» con «Controlla che sia accesa e che la spia Wi-Fi sia fissa. Poi cerca di nuovo, o scrivi l'indirizzo.»; «Conosci l'indirizzo?» con «Lo trovi nel rapporto di rete, che si stampa dal pannello della stampante.»; errore «Nessuna risposta da 192.168.1.20: controlla l'indirizzo e che sia accesa.» (fatto in T10: via «Nessuna stampante trovata.»; «Inserisci IP a mano» resta solo nella pagina Stampante)
- Layout: il campo dell'indirizzo è già aperto sotto il messaggio, con «Collega» accanto, senza clic in più
- Componenti: campo con errore sotto, pulsante primario «Collega», pulsante «Cerca di nuovo»
- Stati: il campo in errore ha il bordo rosso e il messaggio sotto; Collega spento mentre prova
- Note: voce scura fatta in T28, confronto `cp/ricerca-nessuna-scuro` e leggibilità verdi
- Spec: e2e/design/cp-ricerca-nessuna.spec.ts
- Spec scuro: e2e/design/cp-ricerca-nessuna-scuro.spec.ts
- Fatto: sì

### Ricerca in corso
- Tavola: nessuna
- Perché: le tavole disegnano la ricerca finita; durante la ricerca la pagina è la stessa, con il titolo che lo dice e l'elenco vuoto
- Scenario: pronta
- Passi: aprire l'app senza stampante salvata e guardare prima che la ricerca finisca
- Task: T10
- Testi: titolo «Cerco la stampante» con l'indicatore di attesa; «Cerco la tua stampante sulla rete Wi‑Fi. Ci vuole qualche secondo.» resta; via «Ricerca finita.»
- Layout: come «Stampanti trovate», con l'elenco che si riempie man mano
- Componenti: indicatore di attesa nel titolo
- Stati: alla prima ricerca «Cerca di nuovo» non c'è ancora (compare sotto l'elenco, che lo sposterebbe); cercando di nuovo resta al suo posto, spento, con l'indicatore al posto della lente
- Test: ricerca: in corso
- Screenshot: ricerca-in-corso
