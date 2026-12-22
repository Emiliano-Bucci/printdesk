# salva

I pannelli Salva e Condividi dell'editor. Le righe `Testi:`, `Layout:`, `Componenti:` e `Stati:` dicono cosa cambia fra l'app di oggi e la tavola chiara. La regione è la colonna del pannello: colonna delle pagine e anteprima sono pagine vere nell'app.

### Pannello Salva
- Tavola: `cp/editor-salva.html`
- Tavola scura: `cp/editor-salva-scuro.html`
- Scenario: documenti
- Passi: aprire da Documenti la scansione di oggi delle 9.40, ritagliare la pagina 1, scegliere la scheda Salva, togliere il mouse
- Regione: 800,0,320,720
- Task: T14
- Task scuro: T37
- Dati: la scansione `Scansione 2026-12-15 09.40` (`pages: 3`, `color: "color"`), all'ora `SCAN_NOW`
- Testi: barra «Scansione 15 dic · 3 pagine, PDF, da Documenti»; «Dove: In Documenti · In una cartella», «Formato: PDF · JPEG», «Con il ritaglio · La pagina 1 è ritagliata», «Nuovo · Sostituisci», «Si salvano tutte le pagine, nell'ordine della colonna.» e «Salva in Documenti»; prima di T14 le stesse scelte con altri testi; con più pagine ritagliate «Le pagine 1, 3 sono ritagliate»; si salva e si condivide nell'ordine della colonna, come si stampa, anche quando è riordinata, e una pagina girata dall'utente esce come la mostra l'anteprima sulla carta scelta (la rotazione che la stampa fa da sola più la sua), una non girata esce com'è; «In una cartella» e Condividi mandano il file com'è solo se è uno, nel formato scelto, senza ritagli né pagine riordinate o che escono girate; oltre 40 pagine, se è solo per quelle, l'errore dice la causa e come rimediare, per esempio «Con le pagine riordinate se ne salvano al massimo 40 alla volta. Per salvare il file com'è, vai in Stampa e premi Tutte nella riga Pagine: le pagine tornano in ordine.» (con pagine escluse finisce «, e in stampa anche quelle escluse.») e «Con la pagina 1 girata se ne salvano al massimo 40 alla volta. Per salvare il file com'è, rimettila com'era con i pulsanti Ruota sopra l'anteprima.»; con «Sostituisci» l'avviso rosso «L'originale in Documenti diventa questo documento. Non si torna indietro.»
- Layout: righe del pannello come in Stampa, pulsante grande in fondo sullo stesso fondo dello scontrino
- Componenti: segmenti per Dove, Formato e Nuovo/Sostituisci, nota sotto la riga del ritaglio
- Stati: «Sostituisci» si mostra solo per un documento che viene da Documenti; il pulsante dice dove salva; com'è andata si legge sopra il pulsante
- Note: fatta in T14, confronto `cp/editor-salva` verde; voce scura fatta in T37, confronto `cp/editor-salva-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-salva.spec.ts
- Spec scuro: e2e/design/cp-editor-salva-scuro.spec.ts
- Fatto: sì

### Pannello Condividi
- Tavola: `cp/editor-condividi.html`
- Tavola scura: `cp/editor-condividi-scuro.html`
- Scenario: pronta
- Passi: aprire `relazione.pdf` di 3 pagine, scegliere la scheda Condividi
- Regione: 800,0,320,720
- Task: T14
- Task scuro: T37
- Dati: `relazione.pdf` di `makePdf(3)`
- Testi: «Formato: PDF · JPEG», «Si apre il pannello di condivisione del Mac: AirDrop, Mail, Messaggi e le altre app.» e «Condividi»
- Layout: una riga sola e la spiegazione, pulsante grande in fondo
- Componenti: segmenti del formato, pulsante primario
- Stati: il pulsante apre il pannello di condivisione del Mac; un errore si legge sopra il pulsante
- Note: fatta in T14, confronto `cp/editor-condividi` verde; voce scura fatta in T37, confronto `cp/editor-condividi-scuro` e leggibilità verdi
- Spec: e2e/design/cp-editor-condividi.spec.ts
- Spec scuro: e2e/design/cp-editor-condividi-scuro.spec.ts
- Fatto: sì
