# Design Context

Last updated: 2026-12-22
Fonte: panda.config.ts (colori e font dell'app), tavole della contro-proposta (canvas Design), risposte dell'utente del 2026-12-21.

## Brand Identity
- **Name:** PrintDesk
- **Tagline:** —
- **Mission:** Stampare, fotocopiare e scansionare con la HP OfficeJet 3830 dal Mac senza pensieri.
- **Industry:** App desktop per la casa (Tauri 2 + React 19 + Rust), una sola stampante.

## Color System
Palette **Argilla e pino**, scelta dall'utente il 2026-12-22 al posto di Mirtillo, che non convinceva al buio. Interfaccia neutra e calda, un solo accento; il colore lo portano documenti e foto. Scale generate con la skill color-palette: marchio OKLCH h 160, chroma di picco 0.063; neutri h 80, chroma 0.018. Riferimento visivo: `design/proposte-ux/cp/palette.html`, `sistema.html` e `sistema-scuro.html`.

| Role | Hex | Usage |
|------|-----|-------|
| Primary | #2E5B44 | pino: pulsanti principali (testo bianco), link, selezione, anello del fuoco |
| Primary Light | #A9D0C1 | giada: gli stessi ruoli al buio, con testo #10201A |
| Primary Dark | #1D3F2E | pulsante premuto |
| Secondary | #DDE6DC | fondi tinti: selezione, sopra e premuto |
| Accent | #E5DCCF | argilla: barra laterale chiara, riquadro «Stampa un file» |
| Neutral 50 | #F7F5F1 | fondi chiari |
| Neutral 100 | #EAE7E3 | fondi dei controlli a segmenti |
| Neutral 200 | #D7D4CE | bordi |
| Neutral 500 | #777166 | testo spento |
| Neutral 800 | #37322A | testo della barra laterale |
| Neutral 900 | #231F18 | titoli |
| Success | #2A7850 | fatto, pronta |
| Warning | #B7791F | avvisi |
| Error | #B53A0A | blocchi |

Scale complete:
- Marchio 50–950: #EBF9F1 #DAEDE2 #C3DBCD #A0C1AE #7CA38D #507D65 #3C6951 #25523C #133C28 #032617 #001208
- Neutri 50–950: #F7F5F1 #EAE7E3 #D7D4CE #BCB7AF #9D978E #777166 #635D52 #4D473D #37322A #231F18 #100D07

Ruoli della modalità chiara: tavolo #F3EEE6, pannelli e fogli #FFFFFF, barra del titolo #F6F1EA, testo #22261F, testo secondario #5F6158, linee #DCD3C4, selezione #F2F5F1; pulsante #2E5B44, sopra #264E3A, premuto #1D3F2E. Barra laterale: fondo #E5DCCF, testo #393D35, conteggi #53554D, voce scelta #2E5B44 con testo #FFFFFF, sopra #E1E9E0, premuto #D5E0D3, filetto #D6CDBE.

Ruoli della modalità scura (verde quasi nero e osso): tavolo #161C1A, pannelli #1F2725, barra del titolo #1A211F, riquadro «Stampa un file» #26302D, testo #E9E8E0, testo secondario #A3AAA2, linee #33403C, link, pulsanti di testo e anello del fuoco #B3D6C9; pulsanti e icone in evidenza #A9D0C1 con testo #10201A, sopra #BCDCCF, premuto #8FBBAA. Barra laterale: fondo #111615, testo #CCCFC7, conteggi #9AA29A, voce scelta #E3E2DA con testo #161C1A.

Colori di stato e colori fisici:

| Ruolo | Chiaro | Scuro | Uso |
|-------|--------|-------|-----|
| Error | #B53A0A | #F08A5D | blocchi: carta, sportello, cartuccia, non risponde |
| Warning | #B7791F | #E0A84A | avvisi: inchiostro basso |
| Success | #2A7850 | #5FC08E | fatto, pronta |
| Cartucce | #1EA7D6 / #D94A92 / #F0C330 | uguali | colori fisici dell'inchiostro, mai ricolorati |

Regole del colore:
- Un solo accento: pulsante principale, link, selezione e fuoco. Il resto è neutro, il colore lo portano documenti e foto.
- In chiaro i pulsanti principali hanno testo bianco sul pino, al buio testo #10201A sulla giada; il marchio regge almeno 5,5:1 sul bianco, così regge 4,5:1 anche come testo sui fondi tinti.
- La modalità scura usa fondi verde quasi nero e testo osso (non grafite neutra, non blu notte generico).
- La barra laterale è chiara in modalità chiara, come in Things.
- Fogli disegnati e foto restano chiari anche in modalità scura: sono la carta vera.
- Ogni stato (sopra, premuto, selezionato, fuoco, spento) cambia uno sfondo o un bordo, mai solo il colore del testo; il fuoco da tastiera è un anello sempre visibile.

## Typography
- **Heading Font:** Bricolage Grotesque (`public/fonts/bricolage-grotesque.woff2`)
- **Body Font:** come sopra, con numeri tabellari
- **Mono Font:** —
- **Base Size:** 15px
- **Scale Ratio:** titoli 30 / 18 / 15 / 13
- **Heading Weight:** 650–700
- **Body Weight:** 400–500

## Design Style
- **Primary Style:** Giocoso (colori vivi, forme morbide, tono amichevole), curato e pulito come Things e Bear
- **Border Radius:** 8–14px (pulsanti 8, liste 10, pannelli 14)
- **Shadow Style:** leggera, solo su fogli e finestre sovrapposte
- **Spacing System:** base 4px

## Audience
- **Primary:** Chi usa il Mac a casa e stampa ogni tanto, senza competenze tecniche
- **Aesthetic:** App del Mac curate e calde: Things, Bear
- **Tone:** Amichevole e diretto, frasi brevi in italiano

## Brand Marks
- **Logo:** Stampante frontale «pronta» (design/logo/01a-pronta-frontale-*.svg), pino #2E5B44 → #1D3F2E, carta argilla #E5DCCF, spia verde #5FC08E
- **Logo Files:** design/logo/01a-pronta-frontale-logotipo.svg, design/logo/01a-pronta-frontale-logotipo-scuro.svg, design/logo/01a-pronta-frontale-icona.svg
- **Reference Images:** tavole di `design/proposte-ux/cp/`, le stesse del canvas Design (pagine Scrivania, Editor, Documenti, Stampante, Logo e colori)
- **Icon Style:** Lucide, tratto 2px, angoli arrotondati

## Brand Rules
- **Always:** un problema alla volta, in una fascia in alto con il suo rimedio; il foglio è l'eroe; testo almeno 4,5:1
- **Never:** opzioni grigie che non si possono usare; selezioni con fondo chiaro sotto testo chiaro
- **Voice samples:** «Stampa un file», «Ristampa così», «Ho messo la carta»

## Platform Priority
- Web: Low (solo come guscio Tauri)
- Mobile: Low
- Social: Low
- Print: Medium (i fogli stampati devono somigliare alle anteprime)
- Desktop macOS: High
