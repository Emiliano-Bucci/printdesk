import { defineConfig } from "@pandacss/dev";

// Colori e regole della contro-proposta, palette Argilla e pino (tavole Sistema e
// Sistema scuro, design/proposte-ux/cp/sistema.html e sistema-scuro.html).
// Ogni ruolo ha un valore chiaro e uno scuro: quale vale lo dice
// `data-theme` su <html>, dalla scelta nella barra laterale o dal Mac
// (src/lib/themeChoice.ts).
export default defineConfig({
  presets: ["@pandacss/preset-base"],
  preflight: true,
  include: ["./src/**/*.{ts,tsx}"],
  exclude: [],
  jsxFramework: "react",
  outdir: "styled-system",

  conditions: {
    extend: {
      dark: "[data-theme=dark] &",
    },
  },

  globalFontface: {
    // Variabile (asse wght 200–800), latino: @fontsource-variable/bricolage-grotesque, licenza OFL
    "Bricolage Grotesque": {
      src: 'url("/fonts/bricolage-grotesque.woff2") format("woff2")',
      fontWeight: "200 800",
      fontStyle: "normal",
      fontDisplay: "block",
    },
  },

  globalCss: {
    "html, body, #root": { height: "100%" },
    // Campi e barre di scorrimento nativi seguono il tema della pagina
    html: {
      colorScheme: "light",
      // Lo spazio per i pulsanti rosso/giallo/verde della finestra: sopra le voci della barra laterale, e prima di Chiudi
      "--lights-top": "58px",
      "--lights-left": "82px",
    },
    // A schermo intero non ci sono (src/lib/fullscreen.ts)
    "html[data-fullscreen]": { "--lights-top": "12px", "--lights-left": "16px" },
    "html[data-theme=dark]": { colorScheme: "dark" },
    body: {
      fontFamily: "body",
      color: "text",
      bg: "zone",
      WebkitFontSmoothing: "antialiased",
      userSelect: "none",
      cursor: "default",
    },
    "b, strong, h1, h2, h3, h4, h5, h6, th": { fontWeight: "semibold" },
    "button, input, select": { fontFamily: "inherit" },
    button: { cursor: "pointer" },
    "button:disabled": { cursor: "not-allowed" },
    "input, [data-selectable]": { userSelect: "text" },
    // L'anello del fuoco da tastiera (tavola Stati): 2 px a 2 px di distanza;
    // con il clic del mouse non compare (:focus-visible)
    ":focus-visible": { outline: "2px solid", outlineColor: "focusRing", outlineOffset: "2px" },
    // Il titolo che prende il focus quando si cambia pagina (Shell): non è un
    // comando, niente contorno
    "main [tabindex='-1']:focus, main[tabindex='-1']:focus": { outline: "none" },
  },

  theme: {
    keyframes: {
      spin: { to: { transform: "rotate(360deg)" } },
      // La riga di luce che scorre sulla pagina durante la scansione
      scanSweep: { from: { transform: "translateY(0)" }, to: { transform: "translateY(calc(100% - 3px))" } },
    },
    tokens: {
      // Il cambio di colore, fondo e filo dei controlli (sopra, premuto, a fuoco): un tempo e una
      // curva soli. Aperture e finestre si muovono con le molle di lib/motion.ts
      durations: { ctl: { value: "150ms" } },
      easings: { ctl: { value: "ease" } },
      fonts: {
        body: { value: '"Bricolage Grotesque", system-ui, sans-serif' },
      },
      fontWeights: {
        normal: { value: "400" },
        medium: { value: "500" },
        semibold: { value: "600" },
        // I titoli di sezione delle tavole (`h2.t`, 650) e i titoli grandi e i nomi (`h1.t`, `b`, 700)
        demibold: { value: "650" },
        bold: { value: "700" },
        // Il pannello Stampa dell'editor (cp/editor.html): le etichette delle righe
        editor: {
          row: { value: "550" },
        },
      },
      letterSpacings: {
        title: { value: "-0.035em" },
        display: { value: "-0.045em" },
        label: { value: "0.08em" },
      },
      radii: {
        // Lo spigolo dei fogli e delle barrette di livello
        sheet: { value: "2px" },
        field: { value: "8px" },
        button: { value: "8px" },
        card: { value: "14px" },
        tile: { value: "14px" },
        pill: { value: "999px" },
      },
      sizes: {
        touch: { value: "44px" },
        // La barra laterale (nell'editor non c'è: finestra intera)
        sidebar: { value: "220px" },
        // La barra del titolo, in cima alla finestra (`.bar` delle tavole)
        titleBar: { value: "52px" },
      },
    },
    semanticTokens: {
      colors: {
        // La barra laterale (il nome resta quello del blu di Prussia di prima)
        prussian: { value: { base: "#E5DCCF", _dark: "#111615" } },
        primary: { value: { base: "#2E5B44", _dark: "#A9D0C1" } },
        primaryHover: { value: { base: "#264E3A", _dark: "#BCDCCF" } },
        zone: { value: { base: "#F3EEE6", _dark: "#161C1A" } },
        card: { value: { base: "#FFFFFF", _dark: "#1F2725" } },
        text: { value: { base: "#22261F", _dark: "#E9E8E0" } },
        muted: { value: { base: "#5F6158", _dark: "#A3AAA2" } },
        fieldBorder: { value: { base: "#848176", _dark: "#717B74" } },
        divider: { value: { base: "#DCD3C4", _dark: "#33403C" } },
        soft: { value: { base: "#E4DCD0", _dark: "#131817" } },
        softHover: { value: { base: "#D9D0C1", _dark: "#2F3B37" } },
        // Premuto: il testo del pulsante morbido ci resta leggibile (4,5:1)
        softActive: { value: { base: "#CFC5B4", _dark: "#3B4843" } },
        // Il blocco (Segnale), l'avviso (Ambra) e il fatto (Verde). Avviso e
        // fatto come testo stanno solo su card: sul tavolo sono pallini, bordi e icone
        error: { value: { base: "#B53A0A", _dark: "#F08A5D" } },
        errorSoft: { value: { base: "#FFF4EE", _dark: "#2A1A14" } },
        warning: { value: { base: "#B7791F", _dark: "#E0A84A" } },
        // L'avviso scritto piccolo su card («In esaurimento» della pagina Stampante): 4,5:1
        warningText: { value: { base: "#8F5F14", _dark: "#E0A84A" } },
        success: { value: { base: "#2A7850", _dark: "#5FC08E" } },
        // La fascia comune (tavola Sistema, .band): blocco, avviso e domanda
        band: {
          rosso: { value: { base: "#FFF4EE", _dark: "#2A1A14" } },
          rossoBorder: { value: { base: "#F1C5AE", _dark: "#7A3A22" } },
          ambra: { value: { base: "#FFF8E8", _dark: "#2A2212" } },
          ambraBorder: { value: { base: "#ECD49C", _dark: "#7A5D20" } },
          blu: { value: { base: "#EFF3EE", _dark: "#263430" } },
          bluBorder: { value: { base: "#B9CDBF", _dark: "#4C6D61" } },
          text: { value: { base: "#43463E", _dark: "#C7CAC2" } },
        },
        // La barra del titolo, in cima alla finestra
        titleBar: { value: { base: "#F6F1EA", _dark: "#1A211F" } },
        // La Scrivania (tavole cp/scrivania*): la zona «Stampa un file», le
        // schede Fotocopia e Scansiona, i fogli disegnati e la zona di rilascio
        desk: {
          drop: { value: { base: "#E5DCCF", _dark: "#26302D" } },
          dropLine: { value: { base: "#22261F55", _dark: "#F0EFE755" } },
          dropText: { value: { base: "#50534A", _dark: "#B6BDB4" } },
          kbd: { value: { base: "rgba(255,255,255,.18)", _dark: "rgba(0,0,0,.12)" } },
          icon: { value: { base: "#EBE3D7", _dark: "#2F3B37" } },
          // Dietro la miniatura di un recente
          preview: { value: { base: "#EBE3D7", _dark: "#2B3633" } },
          chevron: { value: { base: "#908C80", _dark: "#ADB3AB" } },
          cover: { value: { base: "rgba(243,238,230,.95)", _dark: "rgba(22,28,26,.95)" } },
          sheetLine: { value: { base: "#E0D7CA", _dark: "#E5E4DC" } },
          sheetHeading: { value: { base: "#CBC2B3", _dark: "#CCCEC6" } },
          sheetSmallHeading: { value: { base: "#C1B8A9", _dark: "#BFC3BB" } },
          sheetMark: { value: { base: "#D07A55", _dark: "#D07A55" } },
        },
        // Sopra la barra laterale
        onPrussian: {
          DEFAULT: { value: { base: "#393D35", _dark: "#CCCFC7" } },
          sky: { value: { base: "#2E5B44", _dark: "#B3D6C9" } },
          soft: { value: { base: "#393D35", _dark: "#CCCFC7" } },
          muted: { value: { base: "#53554D", _dark: "#9AA29A" } },
          bar: { value: { base: "#B7791F", _dark: "#E0A84A" } },
          // La voce scelta e la guida delle barrette di livello
          track: { value: { base: "#2E5B44", _dark: "#E3E2DA" } },
          // Il testo della voce scelta
          current: { value: { base: "#FFFFFF", _dark: "#161C1A" } },
          // Il filo che separa la barra dal tavolo
          edge: { value: { base: "#D6CDBE", _dark: "#222A28" } },
          // Una voce della barra sotto il puntatore
          hover: { value: { base: "#E1E9E0", _dark: "#1F2725" } },
          // Una voce della barra premuta
          pressed: { value: { base: "#D5E0D3", _dark: "#2C3834" } },
          alert: { value: { base: "#B53A0A", _dark: "#F08A5D" } },
          alertText: { value: { base: "#FFFFFF", _dark: "#2A1208" } },
          // Il punto della barra a icone quando è tutto a posto
          ok: { value: { base: "#2A7850", _dark: "#5FC08E" } },
          // Gli aloni del punto della barra a icone, dello stesso colore più chiari
          okHalo: { value: { base: "rgba(42,120,80,.25)", _dark: "rgba(95,192,142,.25)" } },
          alertHalo: { value: { base: "rgba(181,58,10,.25)", _dark: "rgba(240,138,93,.3)" } },
        },
        // Il pallino della pillola di stato (tavola Sistema): pronta, un lavoro
        // in corso, da fare o da guardare, un blocco, a riposo o senza risposta
        // (al buio i pallini della tavola Sistema scura, sul fondo `pill.bg`)
        pillDot: {
          ok: { value: { base: "#2F9E6B", _dark: "#2F9E6B" } },
          busy: { value: { base: "#2E5B44", _dark: "#A9D0C1" } },
          warn: { value: { base: "#D69E2E", _dark: "#D69E2E" } },
          block: { value: { base: "#B53A0A", _dark: "#F08A5D" } },
          idle: { value: { base: "#908C80", _dark: "#909890" } },
        },
        // La pillola che si vede (`.pill` delle tavole): fondo, filo, freccia e
        // barra di avanzamento (al buio più chiara del primario, come `--ink`)
        pill: {
          bg: { value: { base: "#FFFFFF", _dark: "#242E2B" } },
          border: { value: { base: "#DDD4C6", _dark: "#3B4743" } },
          arrow: { value: { base: "#908C80", _dark: "#ADB3AB" } },
          progress: { value: { base: "#2E5B44", _dark: "#B3D6C9" } },
        },
        // Il riquadro della pillola (`.pop` delle tavole) e la riga della stampa in corso
        popover: {
          bg: { value: { base: "#FFFFFF", _dark: "#283230" } },
          divider: { value: { base: "#DDD4C6", _dark: "#2D3835" } },
          job: { value: { base: "#EFF3EE", _dark: "#263430" } },
          jobTrack: { value: { base: "#D9D0C1", _dark: "#46564F" } },
          // Il foglietto della riga: resta carta anche al buio
          sheetEdge: { value: { base: "#DDD4C6", _dark: "#D7D8D0" } },
          sheetHeading: { value: { base: "#C1B8A9", _dark: "#BFC3BB" } },
          sheetLine: { value: { base: "#E4DCD0", _dark: "#E5E4DC" } },
        },
        // Le cartucce disegnate (`.cart` delle tavole): fondo, filo, soglia e il nero
        cartridge: {
          bg: { value: { base: "#F3EEE6", _dark: "#161C1A" } },
          line: { value: { base: "#848176", _dark: "#636E68" } },
          mark: { value: { base: "#848176", _dark: "#A3AAA2" } },
          black: { value: { base: "#22261F", _dark: "#66716B" } },
        },
        // Il pannello verde pino della Ricerca (tavole cp/ricerca e cp/ricerca-nessuna):
        // fondo, testi e i due fogli disegnati in basso, che restano carta
        welcome: {
          bg: { value: { base: "#2E5B44", _dark: "#131917" } },
          text: { value: { base: "#FFFFFF", _dark: "#FFFFFF" } },
          caption: { value: { base: "#DDE6DC", _dark: "#B3B8B0" } },
          detail: { value: { base: "#CEC5B6", _dark: "#D1D2CA" } },
          sheetEdge: { value: { base: "#DCD3C4", _dark: "#DCDDD5" } },
          sheetHeading: { value: { base: "#CBC2B3", _dark: "#CCCFC7" } },
          sheetLine: { value: { base: "#E0D7CA", _dark: "#E5E4DC" } },
        },
        // L'elenco delle stampanti trovate: il filo fra le righe e il riquadro dell'icona
        found: {
          rowLine: { value: { base: "#F1EBE1", _dark: "#2D3835" } },
          tile: { value: { base: "#E4EBE2", _dark: "#2C3734" } },
        },
        // Sopra il primario (pulsanti, scelte attive): bianco sul pino, verde scurissimo sulla giada
        onPrimary: {
          DEFAULT: { value: { base: "#FFFFFF", _dark: "#10201A" } },
          muted: { value: { base: "#DDE6DC", _dark: "#2B3D37" } },
          // Veli bianchi in chiaro e scuri al buio: il cerchio dell'icona e l'etichetta "Prossimamente"
          tint: { value: { base: "rgba(255,255,255,.14)", _dark: "rgba(16,32,26,.12)" } },
          badge: { value: { base: "rgba(255,255,255,.18)", _dark: "rgba(16,32,26,.12)" } },
        },
        // L'anello del fuoco da tastiera: 3:1 almeno sul fondo intorno, in chiaro e in scuro
        focusRing: { value: { base: "#2E5B44", _dark: "#B3D6C9" } },
        // Gli stati dei controlli (tavole cp/stati.html e cp/stati-scuro.html,
        // valori nel catalogo docs/design/catalogo/sistema.md, «Stati dei controlli»).
        // Ogni stato cambia uno sfondo o un bordo, mai solo il colore del testo (salvo
        // i pulsanti di testo);
        // da spento il fondo diventa piatto e il testo resta a 4,5:1.
        ctl: {
          primaryActive: { value: { base: "#1D3F2E", _dark: "#8FBBAA" } },
          // Un pulsante spento: fondo piatto e testo grigio leggibile
          off: { value: { base: "#E4DCD0", _dark: "#2D3835" } },
          offText: { value: { base: "#595C53", _dark: "#A9B0A8" } },
          // Il pulsante secondario, i menu e i pulsanti di pericolo: fondo e filetto
          surface: { value: { base: "#FFFFFF", _dark: "#242E2B" } },
          line: { value: { base: "#CFC6B7", _dark: "#4C5753" } },
          lineHover: { value: { base: "#BFB6A7", _dark: "#5B6661" } },
          secondaryHover: { value: { base: "#F5F1EA", _dark: "#2F3B37" } },
          secondaryActive: { value: { base: "#E8E1D6", _dark: "#354841" } },
          dangerHover: { value: { base: "#FFF4EE", _dark: "#2A1A14" } },
          dangerActive: { value: { base: "#FEECE3", _dark: "#341F17" } },
          dangerLine: { value: { base: "#EFC7B5", _dark: "#7A3A22" } },
          dangerLineActive: { value: { base: "#E9B49B", _dark: "#7A3A22" } },
          // Il pulsante di testo
          ghostText: { value: { base: "#2E5B44", _dark: "#B3D6C9" } },
          // Sopra e premuto cambia solo il colore del testo e dell'icona: in
          // chiaro sempre più scuro; in scuro bianco sopra, verde spento premuto
          ghostHover: { value: { base: "#1D3F2E", _dark: "#FFFFFF" } },
          ghostActive: { value: { base: "#0F2419", _dark: "#8FBBAA" } },
          // La scelta a segmenti: veli bianchi sulla guida `soft`
          segText: { value: { base: "#5E6057", _dark: "#ADB3AB" } },
          segHover: { value: { base: "rgba(255,255,255,.55)", _dark: "rgba(255,255,255,.06)" } },
          segActive: { value: { base: "rgba(255,255,255,.85)", _dark: "rgba(255,255,255,.12)" } },
          segActiveText: { value: { base: "#22261F", _dark: "#FFFFFF" } },
          segOn: { value: { base: "#FFFFFF", _dark: "#46564F" } },
          segOnText: { value: { base: "#22261F", _dark: "#FFFFFF" } },
          // I menu: sopra, premuto, aperto, spento
          menuHover: { value: { base: "#FBF8F3", _dark: "#2C3734" } },
          menuActive: { value: { base: "#F3EEE6", _dark: "#323F3B" } },
          menuOpen: { value: { base: "#F2F5F1", _dark: "#2B3D37" } },
          // Campi, menu e caselle spenti
          fieldOff: { value: { base: "#F5F1EA", _dark: "#1F2725" } },
          // L'interruttore
          switchTrack: { value: { base: "#CBC2B3", _dark: "#434F4A" } },
          switchHover: { value: { base: "#BFB6A7", _dark: "#4E5A55" } },
          switchOff: { value: { base: "#DDD4C6", _dark: "#33403C" } },
          switchKnobOff: { value: { base: "#F5F1EA", _dark: "#4A5651" } },
          // La riga di un elenco
          rowHover: { value: { base: "#F7F3ED", _dark: "#26302D" } },
          rowActive: { value: { base: "#E4EBE2", _dark: "#2C3734" } },
          rowOn: { value: { base: "#F2F5F1", _dark: "#2B3D37" } },
          // La guida della barra di avanzamento dentro una riga (tavola cp/stampante-puliziaincorso)
          rowTrack: { value: { base: "#E5DCCF", _dark: "#323F3B" } },
          // Il campo
          field: { value: { base: "#FFFFFF", _dark: "#1B2321" } },
          fieldLine: { value: { base: "#CFC6B7", _dark: "#4C5753" } },
          fieldLineHover: { value: { base: "#ABA496", _dark: "#636E68" } },
          fieldHalo: { value: { base: "rgba(46,91,68,.18)", _dark: "rgba(169,208,193,.2)" } },
          // La casella
          checkLine: { value: { base: "#848176", _dark: "#868E87" } },
          checkLineHover: { value: { base: "#5E6057", _dark: "#ADB3AB" } },
          checkOff: { value: { base: "#F3EEE6", _dark: "#242E2B" } },
          checkOffLine: { value: { base: "#CFC6B7", _dark: "#3B4743" } },
        },
        // Il foglio disegnato (anteprima vuota della scansione, foglietto dell'archivio):
        // resta bianco anche al buio, come la carta
        paper: {
          DEFAULT: { value: "#FFFFFF" },
          heading: { value: "#C8C1B4" },
          line: { value: "#E6E0D6" },
          edge: { value: "#DCD3C4" },
          tint: { value: "#A0C1AE" },
          // Il margine che la stampante non raggiunge, nell'anteprima dell'editor
          veil: { value: "rgba(255,255,255,.75)" },
        },
        // Il foglio disegnato delle tavole cp (`.sheet` e `.ln`): il titolo e le righe
        sketch: {
          heading: { value: { base: "#CBC2B3", _dark: "#CCCEC6" } },
          line: { value: { base: "#E0D7CA", _dark: "#E5E4DC" } },
        },
        // La stampa in corso nell'editor (tavole cp/editor-incorso, -girafogli e
        // -foglioprova, chiare e scure): il cerchio di un passo da fare, il
        // foglietto accanto al nome, il numero sui fogli disegnati e il vassoio
        run: {
          todo: { value: { base: "#BFB6A7", _dark: "#A9D0C1" } },
          sheetEdge: { value: { base: "#D3CABB", _dark: "#D7D8D0" } },
          sheetNumber: { value: { base: "#848176", _dark: "#868E87" } },
          // Quello che c'è scritto sul foglio bianco: carta anche al buio
          blank: { value: { base: "#5F6158", _dark: "#66716B" } },
          tray: { value: { base: "#DDD4C6", _dark: "#33403C" } },
          trayFront: { value: { base: "#CFC6B7", _dark: "#4C5753" } },
        },
        // La stampante disegnata del foglio Fotocopia (cp/fotocopia*.html): il
        // corpo, la cornice e il coperchio, la fessura dell'alimentatore, il vetro
        scanner: {
          body: { value: { base: "#343830", _dark: "#3B4743" } },
          rim: { value: { base: "#43463E", _dark: "#4A5651" } },
          slot: { value: { base: "#5C5E55", _dark: "#646F69" } },
          glassFrom: { value: { base: "#4F5249", _dark: "#57625D" } },
          glassTo: { value: { base: "#3E4139", _dark: "#45514C" } },
        },
        // La pagina che arriva dallo scanner (cp/scansione-incorso.html e la scura):
        // la parte del foglio ancora da leggere e la linea di luce
        scan: {
          waiting: { value: { base: "#E8E1D6", _dark: "#EBEAE3" } },
          light: { value: { base: "#A9D0C1", _dark: "#B3D6C9" } },
        },
        // Il filo fra le righe delle opzioni (`.row` delle tavole cp)
        rowDivider: { value: { base: "#F1EBE1", _dark: "#2D3835" } },
        // Il velo sotto un foglio (`.scrim` delle tavole cp)
        scrim: { value: { base: "rgba(34,38,31,.28)", _dark: "rgba(6,10,8,.6)" } },
        // Il fondo scuro del ritaglio e i veli sopra la Scrivania: restano scuri
        // anche in modo chiaro, ora che la barra laterale (prussian) è chiara
        // (scritto con base e _dark uguali: tutti i ruoli di primo livello hanno la stessa forma)
        stage: { value: { base: "#111615", _dark: "#111615" } },
        // Sopra il fondo scuro del ritaglio: i valori scuri della barra laterale
        onStage: {
          DEFAULT: { value: "#CCCFC7" },
          sky: { value: "#B3D6C9" },
          bar: { value: "#E0A84A" },
        },
        // Il ritaglio (tavole cp/ritaglio.html e cp/ritaglio-scuro.html): il palco,
        // scuro nei due modi, la riga dei bordi trovati, il contorno del
        // rettangolo e le scorciatoie in fondo
        crop: {
          stage: { value: { base: "#272B24", _dark: "#2A3532" } },
          found: { value: { base: "rgba(47,133,90,.18)", _dark: "rgba(47,133,90,.18)" } },
          foundText: { value: { base: "#BFE7CF", _dark: "#BFE7CF" } },
          frame: { value: { base: "#A9D0C1", _dark: "#B3D6C9" } },
          help: { value: { base: "#C0B7A8", _dark: "#BEC2BA" } },
          key: { value: { base: "#FFFFFF", _dark: "#FFFFFF" } },
        },
        // Il pannello Stampa dell'editor (tavole cp/editor.html, cp/editor-foto.html,
        // cp/editor-pagine.html e le loro scure): il filo dei preset, il
        // fondo dello scontrino e l'inchiostro nelle barre, con la parte che si
        // consuma tratteggiata
        editor: {
          presetLine: { value: { base: "#D3CABB", _dark: "#45514C" } },
          receipt: { value: { base: "#FBF8F3", _dark: "#1A211F" } },
          inkHatch: { value: { base: "#908C80", _dark: "#909890" } },
          inkBlack: { value: { base: "#232720", _dark: "#66716B" } },
          // La colonna delle pagine: il filo delle miniature, e i segni sopra
          // una miniatura, che resta carta anche al buio
          thumbLine: { value: { base: "#D3CABB", _dark: "#D7D8D0" } },
          onThumb: { value: { base: "#5F6158", _dark: "#66716B" } },
        },
        // Quello che sta sul foglio da comporre (design/proposte-ux/componi): il foglio
        // resta bianco anche al buio, e così il riquadro del foglio vuoto
        compose: {
          margin: { value: "rgba(94,96,87,.13)" },
          dash: { value: "#ABA496" },
          check: { value: "#908C80" },
          empty: { value: "#FBF8F3" },
          ink: { value: "#22261F" },
          text: { value: "#50534A" },
          muted: { value: "#5E6057" },
          icon: { value: "#2E5B44" },
          line: { value: "#CFC6B7" },
          lineHover: { value: "#BFB6A7" },
          hover: { value: "#F5F1EA" },
          active: { value: "#E8E1D6" },
          // La scelta, le guide e quello che resta fuori dall'area stampabile
          select: { value: "#2E5B44" },
          badge: { value: "#1D3F2E" },
          guide: { value: "#C2307C" },
          // La parte che il ritaglio toglie, sulla carta bianca anche al buio
          cut: { value: "rgba(255,255,255,.72)" },
          thirds: { value: "rgba(255,255,255,.6)" },
          outside: { value: "rgba(183,121,31,.85)" },
          outsideGap: { value: "rgba(255,248,232,.85)" },
          // Lo scanner disegnato di «Aggiungi una scansione»
          scanner: { value: "#E4DCD0" },
          glassLine: { value: "#D3CABB" },
          place: { value: "#848176" },
          hint: { value: "#43463E" },
        },
        // Ciano, magenta e giallo solo nei puntini della tricromia
        ink: {
          cyan: { value: "#1EA7D6" },
          magenta: { value: "#D94A92" },
          yellow: { value: "#F0C330" },
        },
      },
      shadows: {
        // Il foglio sollevato sul riquadro dell'anteprima
        paper: { value: { base: "0 10px 24px -14px rgba(34,38,31,.45)", _dark: "0 16px 32px -14px rgba(0,0,0,.85)" } },
        // Il bordo sottile del foglietto dell'archivio
        paperEdge: { value: "0 0 0 1px {colors.paper.edge}" },
        // Una scheda della schermata Stato sollevata al passaggio
        tileHover: { value: { base: "0 16px 30px -18px rgba(34,38,31,.4)", _dark: "0 16px 30px -18px rgba(0,0,0,.8)" } },
        // Il riquadro della pillola: un filo e un'ombra lunga sotto
        popover: {
          value: {
            base: "0 0 0 1px rgba(34,38,31,.08), 0 24px 50px -20px rgba(34,38,31,.45)",
            _dark: "0 0 0 1px rgba(255,255,255,.08), 0 24px 50px -20px rgba(0,0,0,.8)",
          },
        },
        // Un foglio sopra il velo (`.dlg` delle tavole cp)
        dialog: {
          value: {
            base: "0 30px 70px -20px rgba(34,38,31,.55)",
            _dark: "0 0 0 1px rgba(255,255,255,.08), 0 24px 50px -20px rgba(0,0,0,.8)",
          },
        },
        // I fogli disegnati della Scrivania e della Fotocopia (`.sheet` delle tavole cp): un filo intorno e un'ombra lunga
        deskSheet: {
          value: {
            base: "0 0 0 1px {colors.divider}, 0 14px 26px -14px rgba(34,38,31,.3)",
            _dark: "0 0 0 1px rgba(255,255,255,.06), 0 16px 32px -14px rgba(0,0,0,.85)",
          },
        },
        // I foglietti del primo uso, con il bordo sottile
        deskSheetEdge: { value: { base: "0 0 0 1px #D3CABB", _dark: "0 0 0 1px rgba(255,255,255,.06)" } },
        // I fogli disegnati nel pannello della Ricerca
        welcomeSheet: {
          value: {
            base: "0 0 0 1px {colors.welcome.sheetEdge}, 0 14px 26px -14px rgba(34,38,31,.3)",
            _dark: "0 0 0 1px rgba(255,255,255,.06), 0 16px 32px -14px rgba(0,0,0,.85)",
          },
        },
        // La manopola dell'interruttore sopra la sua guida
        knob: { value: "0 1px 2px rgba(0,0,0,.2)" },
        // L'alone della riga di luce sulla miniatura: uguale al buio, perché la miniatura resta carta bianca
        scanLight: { value: "0 0 14px 4px rgba(46,91,68,.35)" },
        // Lo stesso alone sulla pagina grande (cp/scansione-incorso.html e la scura)
        scanBeam: { value: { base: "0 0 14px 4px rgba(46,91,68,.35)", _dark: "0 0 14px 4px rgba(169,208,193,.35)" } },
      },
      dropShadows: {
        // L'anteprima vera segue la forma della pagina: drop-shadow, non box-shadow
        preview: { value: { base: "drop-shadow(0 10px 14px rgba(34,38,31,.22))", _dark: "drop-shadow(0 10px 14px rgba(0,0,0,.6))" } },
      },
      gradients: {
        // Il vetro della stampante disegnata del foglio Fotocopia
        scannerGlass: {
          value: {
            base: "linear-gradient(135deg, {colors.scanner.glassFrom}, {colors.scanner.glassTo})",
            _dark: "linear-gradient(135deg, {colors.scanner.glassFrom}, {colors.scanner.glassTo})",
          },
        },
        // Il pannello della ricerca: la barra laterale, appena più profonda in basso
        printerZone: {
          value: {
            base: "linear-gradient(180deg, #E5DCCF 0%, #DDD3C4 100%)",
            _dark: "linear-gradient(180deg, #111615 0%, #141A18 100%)",
          },
        },
      },
    },
  },
});
