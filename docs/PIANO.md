# PrintDesk – piano di sviluppo

App per la HP OfficeJet 3833 (serie 3830, cartucce HP 302) che funziona senza software né cloud HP, su Mac, iPhone e Android.

Piano approvato dall'utente il 2026-12-15.

## Stack e vincoli

- **Tecnologie:** Tauri 2, React e TypeScript per l'interfaccia, Panda CSS per lo stile, Rust per il codice che parla con la stampante.
- **Protocolli:** mDNS (`_ipp._tcp`, `_uscan._tcp`) per trovare la stampante, IPP (porta 631) per stampa e stato, eSCL per la scansione, il pannello web della stampante (EWS) per la manutenzione.
- **Formato di stampa:** la stampante non accetta PDF. Ogni pagina va mandata come PWG raster, oppure JPEG se `document-format-supported` lo ammette.
- **Fronte-retro:** solo manuale. Il verso in cui rimettere i fogli è ancora da verificare sulla stampante vera.
- **Senza bordi:** non consentito con buste e formato Legal.
- **Inchiostro basso:** sotto circa il 20%.
- **Fax:** fuori dal progetto.

## Stile grafico

- **Variante:** E · Blu, carattere Fredoka. Spessori 400, 500 e 600; titoli e numeri grandi a 600; niente 700.
- **Disegni di riferimento:** i mockup del redesign in `design/proposte-ux/` (galleria in `index.html`), il logo in `design/logo/`, il font in `design/fredoka.woff2`.
  - Tela online, divisa in pagine (Scrivania, Editor, Documenti, Stampante, Telefono, Logo e colori): https://claude.ai/artifact/DA1viS14EcPBd4mxsidj74
  - Colori e regole: la palette qui sotto, in codice `panda.config.ts`.
- **Palette chiara:**
  - zona `#E8F0F9`, testo `#12305C`, testo secondario `#4A6488`
  - bordo dei campi `#6F87AB`, colore principale `#1F4F96`, errore `#B4432F`
- **Palette scura:**
  - zona `#0F213D`, schede `#172E52`, testo `#EAF1FA`, testo secondario `#A3B7D3`
  - colore principale `#2F6CC7`, link `#8DB8EE`, errore `#F4A48E`
- **Zona della stampante:** sfondo `radial-gradient(120% 80% at 0% 0%, #1E4A86 0%, #12305C 55%, #0E2749 100%)`.
  - Mostra lo stato con una parola: Pronta., In stampa., In pausa., Serve carta., Non risponde.
  - Su Mac sta a sinistra, sul telefono in alto.
- **Accessibilità:** pulsanti alti almeno 44 px su Mac e 48 px sul telefono. Lo stato non si comunica mai solo con il colore.

## Prerequisiti (verificati il 2026-12-15)

| Strumento | Stato | Serve dalla tappa |
|---|---|---|
| Xcode | presente | 1 |
| Node 22, npm | presenti | 1 |
| Rust (rustup) | **manca** | 1 |
| pnpm | **rotto** (errore del loader all'avvio): reinstallare, ad esempio con `corepack enable pnpm` | 1 |
| CocoaPods | manca | 6 |
| Android Studio, SDK, NDK | mancano | 7 |
| Java 17 | c'è la 14, troppo vecchia | 7 |

## Tappe

Ogni tappa finisce con qualcosa da provare sulla stampante vera.

1. **Prototipo Mac: stato e inchiostro.**
   - Progetto Tauri, React e Panda con lo stile Blu e Fredoka.
   - Ricerca della stampante via mDNS, con indirizzo IP inserito a mano se non la trova.
   - IPP `Get-Printer-Attributes`: `printer-state`, `printer-state-reasons`, `marker-names`, `marker-levels`, `marker-colors`, `media-ready`.
   - Una sola schermata, Stato, che si aggiorna da sola, con l'avviso sotto il 20%.
   - *Prova:* i valori coincidono con il pannello web della stampante.
2. **Stampa semplice (Mac).**
   - Immagine o PDF, ogni pagina convertita in PWG raster o JPEG e inviata con `Print-Job`.
   - Opzioni: formato, copie, qualità, colore o bianco e nero.
   - Monitoraggio con `Get-Job-Attributes` nella schermata "In stampa".
   - Errori come carta finita o coperchio aperto.
3. **Stampa completa (Mac).**
   - Intervallo di pagine, anteprima ed editor.
   - Senza bordi, bloccato per buste e Legal.
   - Fronte-retro guidato, verificando il verso dei fogli.
4. **Scansione eSCL (Mac).**
   - `ScannerCapabilities`, poi `ScanJobs` e `NextDocument`.
   - Salvataggio in PDF o JPEG e Archivio locale.
5. **Mac completo.**
   - "Stampa con PrintDesk" nel menu PDF della finestra di stampa (PDF Services).
   - Modalità scura e rifiniture.
6. **iPhone.**
   - CocoaPods e firma dell'app.
   - Permesso rete locale (`NSLocalNetworkUsageDescription`, `NSBonjourServices`).
   - mDNS: su iOS i socket multicast di mdns-sd richiedono l'entitlement
     `com.apple.developer.networking.multicast`, da chiedere ad Apple. In alternativa si passa
     alla ricerca di sistema con `NWBrowser`.
   - Tauri mobile unisce `src-tauri/Info.plist` (voci comuni) e un eventuale
     `src-tauri/Info.ios.plist` (voci solo iOS) nel plist del progetto Xcode generato: va
     verificato che le voci della rete locale ci arrivino.
   - Condivisione dalle altre app.
7. **Android.**
   - SDK, NDK e Java 17.
   - `MulticastLock` per mDNS e condivisione dalle altre app.
8. **Pannello stampante, manutenzione e pacchetto finale.**
   Quello che il pannello web (EWS) della stampante sa fare, portato nell'app: si aggiunge solo ciò che si usa davvero.
   - Leggere (facile e sicuro): dettagli delle cartucce, pagine stampate in tutto, stato della rete, versione del software della stampante.
   - Comandare (pulsanti che avviano un'operazione): pulizia e allineamento delle testine, pagina di prova, report di qualità.
   - Cambiare impostazioni (delicato: canale non documentato da HP, da provare con attenzione): modalità silenziosa, spegnimento automatico, risparmio energetico.
   - Resta al pannello web, con un pulsante "Apri pannello web": impostazioni Wi‑Fi e aggiornamento del software della stampante, perché se qualcosa va storto la stampante può sparire dalla rete.
   - Prove finali e app installabili.
