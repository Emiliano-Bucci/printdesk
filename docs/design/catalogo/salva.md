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
- Testi: barra «Scansione 15 dic · 3 pagine, PDF, da Documenti»; «Dove: In Documenti · In una cartella», «Formato: PDF · JPEG», «Con il ritaglio · La pagina 1 è ritagliata», «Nuovo · Sostituisci», «Si salvano tutte le pagine, nell'ordine della colonna.» e «Salva in Documenti»; oggi le stesse scelte con altri testi e un altro ordine
- Layout: righe del pannello come in Stampa, pulsante grande in fondo sullo stesso fondo dello scontrino
- Componenti: segmenti per Dove, Formato e Nuovo/Sostituisci, nota sotto la riga del ritaglio
- Stati: «Sostituisci» si mostra solo per un documento che viene da Documenti; il pulsante dice dove salva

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
- Stati: il pulsante apre il pannello di condivisione del Mac
