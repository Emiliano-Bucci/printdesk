# Design Context

Last updated: 2026-12-21
Fonte: panda.config.ts (colori e font dell'app), tavole della contro-proposta (canvas Design), risposte dell'utente del 2026-12-21.

## Brand Identity
- **Name:** PrintDesk
- **Tagline:** —
- **Mission:** Stampare, fotocopiare e scansionare con la HP OfficeJet 3830 dal Mac senza pensieri.
- **Industry:** App desktop per la casa (Tauri 2 + React 19 + Rust), una sola stampante.

## Color System
Palette **Mirtillo**, scelta dall'utente il 2026-12-21 tra tre proposte giocose. Sostituisce il blu prussia «variante E · Blu» di panda.config.ts (che va aggiornato nel codice). Scale generate con la skill color-palette: marchio OKLCH h 268, chroma di picco 0.20; neutri h 268, chroma 0.012. Riferimento visivo: canvas Design, tavola «Palette Mirtillo, scale 50–950» e pagine «Contro-proposta» e «Contro-proposta, scura».

| Role | Hex | Usage |
|------|-----|-------|
| Primary | #3C5DDE | pulsanti principali (testo bianco), link, selezione, anello del fuoco |
| Primary Light | #6C91FE | brand-400: dettagli su fondo scuro |
| Primary Dark | #253CBC | testo della voce selezionata nella barra laterale |
| Secondary | #DFE8FE | brand-100: fondi tinti, sopra e premuto dei pulsanti di testo |
| Accent | #EFF3FF | barra laterale chiara |
| Neutral 50 | #F4F5F8 | fondi chiari |
| Neutral 100 | #E6E8EB | fondi dei controlli a segmenti |
| Neutral 200 | #D2D4D8 | bordi |
| Neutral 500 | #6E7179 | testo spento |
| Neutral 800 | #303339 | testo della barra laterale |
| Neutral 900 | #1D1F24 | titoli |
| Success | #2F855A | fatto, pronta |
| Warning | #B7791F | avvisi |
| Error | #C2410C | blocchi |

Scale complete:
- Marchio 50–950: #F1F5FF #DFE8FE #C3D4FE #99B5FE #6C91FE #4163E4 #304CCC #1E31B1 #121A8C #090069 #030039
- Neutri 50–950: #F4F5F8 #E6E8EB #D2D4D8 #B5B7BD #95989F #6E7179 #5B5D65 #45484E #303339 #1D1F24 #0C0D11

Ruoli della modalità chiara: tavolo #F0F1F4, pannelli e fogli #FFFFFF, testo #212328, testo secondario #676A71, linee #E4E5E9, selezione #F2F5FF; pulsante #3C5DDE, sopra #3250D0, premuto #2943C2. Barra laterale: fondo #EFF3FF, testo #33353B, conteggi #5B5D65, voce scelta #D1DEFE con testo #253CBC, sopra #E1E9FE, premuto #C7D7FF, filetto #DCDEE2.

Ruoli della modalità scura (fondi con la tinta del mirtillo): tavolo #0F1629, pannelli #171E32, barra del titolo #141B2F, testo #E8ECF7, testo secondario #AAAEB8, linee #293147, marchio come testo e selezione #80A1FE, pulsanti #3C5DDE con testo bianco. Barra laterale: fondo #080E21, testo #CED4E2, conteggi #9CA4B8, voce scelta #263873 con testo #FFFFFF.

Restano fissi:

| Ruolo | Chiaro | Scuro | Uso |
|-------|--------|-------|-----|
| Error | #C2410C | #F08A5D | blocchi: carta, sportello, cartuccia, non risponde |
| Warning | #B7791F | #E0A84A | avvisi: inchiostro basso |
| Success | #2F855A | #5FC08E | fatto, pronta |
| Cartucce | #1EA7D6 / #D94A92 / #F0C330 | uguali | colori fisici dell'inchiostro, mai ricolorati |

Regole del colore:
- I pulsanti principali hanno testo bianco: il marchio deve reggere almeno 5,5:1 sul bianco, così regge 4,5:1 anche come testo sui fondi tinti.
- La modalità scura usa fondi scuri con la tinta del marchio (non grafite neutra, non blu notte generico).
- La barra laterale è chiara in modalità chiara, come in Things.
- Fogli disegnati e foto restano chiari anche in modalità scura: sono la carta vera.
- Ogni stato (sopra, premuto, selezionato, fuoco, spento) cambia uno sfondo o un bordo, mai solo il colore del testo; il fuoco da tastiera è un anello sempre visibile.

## Typography
- **Heading Font:** Bricolage Grotesque (tavole della contro-proposta); l'app oggi usa Fredoka (design/fredoka.woff2)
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
- **Logo:** Stampante frontale «pronta» (design/logo/01a-pronta-frontale-*.svg), oggi in blu prussia: da ricolorare con la palette scelta
- **Logo Files:** design/logo/01a-pronta-frontale-logotipo.svg, design/logo/01a-pronta-frontale-logotipo-scuro.svg, design/logo/01a-pronta-frontale-icona.svg
- **Reference Images:** canvas Design, pagine «Contro-proposta» e «Contro-proposta, scura»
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
