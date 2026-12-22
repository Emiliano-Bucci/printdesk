import { defineConfig } from "@pandacss/dev";

// Colori e regole della contro-proposta, palette Mirtillo (tavole Sistema e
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
    html: { colorScheme: "light" },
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
        prussian: { value: { base: "#EFF3FF", _dark: "#080E21" } },
        primary: { value: { base: "#3C5DDE", _dark: "#3C5DDE" } },
        primaryHover: { value: { base: "#3250D0", _dark: "#3350D0" } },
        zone: { value: { base: "#F0F1F4", _dark: "#0F1629" } },
        card: { value: { base: "#FFFFFF", _dark: "#171E32" } },
        text: { value: { base: "#212328", _dark: "#E8ECF7" } },
        muted: { value: { base: "#676A71", _dark: "#AAAEB8" } },
        fieldBorder: { value: { base: "#8B8D94", _dark: "#6B7591" } },
        divider: { value: { base: "#E4E5E9", _dark: "#293147" } },
        soft: { value: { base: "#E9EAEE", _dark: "#1F273B" } },
        softHover: { value: { base: "#DFE1E6", _dark: "#252D42" } },
        // Il blocco (Segnale), l'avviso (Ambra) e il fatto (Verde). Avviso e
        // fatto come testo stanno solo su card: sul tavolo sono pallini, bordi e icone
        error: { value: { base: "#C2410C", _dark: "#F08A5D" } },
        errorSoft: { value: { base: "#FFF4EE", _dark: "#2A1A14" } },
        warning: { value: { base: "#B7791F", _dark: "#E0A84A" } },
        // L'avviso scritto piccolo su card («In esaurimento» della pagina Stampante): 4,5:1
        warningText: { value: { base: "#8F5F14", _dark: "#E0A84A" } },
        success: { value: { base: "#2F855A", _dark: "#5FC08E" } },
        // La fascia comune (tavola Sistema, .band): blocco, avviso e domanda
        band: {
          rosso: { value: { base: "#FFF4EE", _dark: "#2A1A14" } },
          rossoBorder: { value: { base: "#F1C5AE", _dark: "#7A3A22" } },
          ambra: { value: { base: "#FFF8E8", _dark: "#2A2212" } },
          ambraBorder: { value: { base: "#ECD49C", _dark: "#7A5D20" } },
          blu: { value: { base: "#EFF3FF", _dark: "#162249" } },
          bluBorder: { value: { base: "#CBD7F5", _dark: "#2034B3" } },
          text: { value: { base: "#484B52", _dark: "#AAAEB8" } },
        },
        // La barra del titolo, in cima alla finestra
        titleBar: { value: { base: "#F8F9FC", _dark: "#141B2F" } },
        // La Scrivania (tavole cp/scrivania*): la zona «Stampa un file», le
        // schede Fotocopia e Scansiona, i fogli disegnati e la zona di rilascio
        desk: {
          drop: { value: { base: "#E7E8EC", _dark: "#273045" } },
          dropLine: { value: { base: "#B7B9BE", _dark: "#5A5E67" } },
          dropText: { value: { base: "#5C5F66", _dark: "#BBC0CA" } },
          kbd: { value: { base: "rgba(0,0,0,.2)", _dark: "rgba(0,0,0,.26)" } },
          icon: { value: { base: "#E8EEFF", _dark: "#232A3F" } },
          chevron: { value: { base: "#96989F", _dark: "#B2B7C1" } },
          cover: { value: { base: "rgba(238,239,242,.95)", _dark: "rgba(20,27,47,.95)" } },
          sheetLine: { value: { base: "#E6E7EB", _dark: "#E3E7F2" } },
          sheetHeading: { value: { base: "#D0D2D6", _dark: "#CDD2DC" } },
          sheetSmallHeading: { value: { base: "#C4C6CB", _dark: "#C2C6D1" } },
          sheetMark: { value: { base: "#D07A55", _dark: "#D07A55" } },
        },
        // Sopra la barra laterale
        onPrussian: {
          DEFAULT: { value: { base: "#33353B", _dark: "#CED4E2" } },
          sky: { value: { base: "#3C5DDE", _dark: "#80A1FE" } },
          soft: { value: { base: "#33353B", _dark: "#CED4E2" } },
          muted: { value: { base: "#5B5D65", _dark: "#9CA4B8" } },
          bar: { value: { base: "#B7791F", _dark: "#E0A84A" } },
          // La voce scelta e la guida delle barrette di livello
          track: { value: { base: "#D1DEFE", _dark: "#263873" } },
          // Il testo della voce scelta
          current: { value: { base: "#253CBC", _dark: "#FFFFFF" } },
          // Il filo che separa la barra dal tavolo
          edge: { value: { base: "#DCDEE2", _dark: "#192135" } },
          // Una voce della barra sotto il puntatore
          hover: { value: { base: "#E1E9FE", _dark: "#171E32" } },
          // Una voce della barra premuta
          pressed: { value: { base: "#C7D7FF", _dark: "#232B3F" } },
          alert: { value: { base: "#C2410C", _dark: "#F08A5D" } },
          alertText: { value: { base: "#FFFFFF", _dark: "#2A1208" } },
          // Il punto della barra a icone quando è tutto a posto
          ok: { value: { base: "#2F855A", _dark: "#5FC08E" } },
          // Gli aloni del punto della barra a icone, dello stesso colore più chiari
          okHalo: { value: { base: "rgba(47,133,90,.25)", _dark: "rgba(95,192,142,.25)" } },
          alertHalo: { value: { base: "rgba(194,65,12,.25)", _dark: "rgba(240,138,93,.3)" } },
        },
        // Il pallino della pillola di stato (tavola Sistema): pronta, un lavoro
        // in corso, da fare o da guardare, un blocco, a riposo o senza risposta
        // (al buio i pallini della tavola Sistema scura, sul fondo `pill.bg`)
        pillDot: {
          ok: { value: { base: "#2F9E6B", _dark: "#2F9E6B" } },
          busy: { value: { base: "#3C5DDE", _dark: "#3C5DDE" } },
          warn: { value: { base: "#D69E2E", _dark: "#D69E2E" } },
          block: { value: { base: "#C2410C", _dark: "#C2410C" } },
          idle: { value: { base: "#96989F", _dark: "#9498A2" } },
        },
        // La pillola che si vede (`.pill` delle tavole): fondo, filo, freccia e
        // barra di avanzamento (al buio più chiara del primario, come `--ink`)
        pill: {
          bg: { value: { base: "#FFFFFF", _dark: "#1C2338" } },
          border: { value: { base: "#E4E5E9", _dark: "#31394F" } },
          arrow: { value: { base: "#96989F", _dark: "#B2B7C1" } },
          progress: { value: { base: "#3C5DDE", _dark: "#80A1FE" } },
        },
        // Il riquadro della pillola (`.pop` delle tavole) e la riga della stampa in corso
        popover: {
          bg: { value: { base: "#FFFFFF", _dark: "#1F273B" } },
          divider: { value: { base: "#E4E5E9", _dark: "#232B40" } },
          job: { value: { base: "#EFF3FF", _dark: "#162249" } },
          jobTrack: { value: { base: "#DFE1E6", _dark: "#17259D" } },
          // Il foglietto della riga: resta carta anche al buio
          sheetEdge: { value: { base: "#E4E5E9", _dark: "#D7DBE5" } },
          sheetHeading: { value: { base: "#C4C6CB", _dark: "#C2C6D1" } },
          sheetLine: { value: { base: "#E9EAEE", _dark: "#E3E7F2" } },
        },
        // Le cartucce disegnate (`.cart` delle tavole): fondo, filo, soglia e il nero
        cartridge: {
          bg: { value: { base: "#F0F1F4", _dark: "#0F1629" } },
          line: { value: { base: "#8B8D94", _dark: "#3756D7" } },
          mark: { value: { base: "#8B8D94", _dark: "#AAAEB8" } },
          black: { value: { base: "#212328", _dark: "#666A73" } },
        },
        // Il pannello blu della Ricerca (tavole cp/ricerca e cp/ricerca-nessuna):
        // fondo, testi e i due fogli disegnati in basso, che restano carta
        welcome: {
          bg: { value: { base: "#2035B4", _dark: "#0A1124" } },
          text: { value: { base: "#FFFFFF", _dark: "#FFFFFF" } },
          caption: { value: { base: "#BABCC1", _dark: "#B8BCC6" } },
          detail: { value: { base: "#D4D5DA", _dark: "#D1D6E0" } },
          sheetEdge: { value: { base: "#DEE0E4", _dark: "#DCE0EA" } },
          sheetHeading: { value: { base: "#D0D2D6", _dark: "#D0D2D6" } },
          sheetLine: { value: { base: "#E6E7EB", _dark: "#E3E7F2" } },
        },
        // L'elenco delle stampanti trovate: il filo fra le righe e il riquadro dell'icona
        found: {
          rowLine: { value: { base: "#EFF0F3", _dark: "#232B40" } },
          tile: { value: { base: "#E8EEFF", _dark: "#232A3F" } },
        },
        // Sopra il blu primario (pulsanti, scelte attive, la scheda in evidenza della schermata Stato)
        onPrimary: {
          DEFAULT: { value: "#FFFFFF" },
          muted: { value: "#E3E9FC" },
          // Veli bianchi: il cerchio dell'icona e l'etichetta "Prossimamente"
          tint: { value: "rgba(255,255,255,.14)" },
          badge: { value: "rgba(255,255,255,.18)" },
        },
        // L'anello del fuoco da tastiera: 3:1 almeno sul fondo intorno, in chiaro e in scuro
        focusRing: { value: { base: "#3C5DDE", _dark: "#80A1FE" } },
        // Gli stati dei controlli (tavole cp/stati.html e cp/stati-scuro.html,
        // valori nel catalogo docs/design/catalogo/sistema.md, «Stati dei controlli»).
        // Ogni stato cambia uno sfondo o un bordo, mai solo il colore del testo;
        // da spento il fondo diventa piatto e il testo resta a 4,5:1.
        ctl: {
          primaryActive: { value: { base: "#2943C2", _dark: "#2942C2" } },
          // Un pulsante spento: fondo piatto e testo grigio leggibile
          off: { value: { base: "#E9EAEE", _dark: "#232B40" } },
          offText: { value: { base: "#62656C", _dark: "#9DA1AB" } },
          // Il pulsante secondario, i menu e i pulsanti di pericolo: fondo e filetto
          surface: { value: { base: "#FFFFFF", _dark: "#1C2338" } },
          line: { value: { base: "#D4D6DA", _dark: "#434C63" } },
          lineHover: { value: { base: "#C2C4C9", _dark: "#5A5E67" } },
          secondaryHover: { value: { base: "#F5F7F9", _dark: "#252D42" } },
          secondaryActive: { value: { base: "#ECEDF1", _dark: "#152196" } },
          dangerHover: { value: { base: "#FFF4EE", _dark: "#2A1A14" } },
          dangerActive: { value: { base: "#FEECE3", _dark: "#341F17" } },
          dangerLine: { value: { base: "#EFC7B5", _dark: "#7A3A22" } },
          dangerLineActive: { value: { base: "#E9B49B", _dark: "#7A3A22" } },
          // Il pulsante di testo
          ghostText: { value: { base: "#3C5DDE", _dark: "#80A1FE" } },
          ghostHover: { value: { base: "#EFF3FF", _dark: "#0D0F7C" } },
          ghostActive: { value: { base: "#E1EAFF", _dark: "#141E91" } },
          // La scelta a segmenti: veli bianchi sulla guida `soft`
          segText: { value: { base: "#676A71", _dark: "#B2B7C1" } },
          segHover: { value: { base: "rgba(255,255,255,.55)", _dark: "rgba(255,255,255,.06)" } },
          segActive: { value: { base: "rgba(255,255,255,.85)", _dark: "rgba(255,255,255,.12)" } },
          segActiveText: { value: { base: "#212328", _dark: "#FFFFFF" } },
          segOn: { value: { base: "#FFFFFF", _dark: "#1C2DAB" } },
          segOnText: { value: { base: "#212328", _dark: "#FFFFFF" } },
          // I menu: sopra, premuto, aperto, spento
          menuHover: { value: { base: "#F9FAFD", _dark: "#232A3F" } },
          menuActive: { value: { base: "#F0F1F4", _dark: "#273045" } },
          menuOpen: { value: { base: "#F2F5FF", _dark: "#121B8D" } },
          // Campi, menu e caselle spenti
          fieldOff: { value: { base: "#F5F7F9", _dark: "#171E32" } },
          // L'interruttore
          switchTrack: { value: { base: "#D0D2D6", _dark: "#3A4259" } },
          switchHover: { value: { base: "#C2C4C9", _dark: "#464F66" } },
          switchOff: { value: { base: "#E4E5E9", _dark: "#293147" } },
          switchKnobOff: { value: { base: "#F5F7F9", _dark: "#414A61" } },
          // La riga di un elenco
          rowHover: { value: { base: "#F5F8FF", _dark: "#1E253A" } },
          rowActive: { value: { base: "#E8EEFF", _dark: "#232A3F" } },
          rowOn: { value: { base: "#F2F5FF", _dark: "#121B8D" } },
          // La guida della barra di avanzamento dentro una riga (tavola cp/stampante-puliziaincorso)
          rowTrack: { value: { base: "#E7E8EC", _dark: "#273045" } },
          // Il campo
          field: { value: { base: "#FFFFFF", _dark: "#141B2F" } },
          fieldLine: { value: { base: "#D4D6DA", _dark: "#434C63" } },
          fieldLineHover: { value: { base: "#AEB1B6", _dark: "#3756D7" } },
          fieldHalo: { value: { base: "rgba(60,93,222,.18)", _dark: "rgba(128,161,254,.2)" } },
          // La casella
          checkLine: { value: { base: "#8B8D94", _dark: "#898D97" } },
          checkLineHover: { value: { base: "#676A71", _dark: "#B2B7C1" } },
          checkOff: { value: { base: "#F0F1F4", _dark: "#1C2338" } },
          checkOffLine: { value: { base: "#D4D6DA", _dark: "#31394F" } },
        },
        // Il foglio disegnato (anteprima vuota della scansione, foglietto dell'archivio):
        // resta bianco anche al buio, come la carta
        paper: {
          DEFAULT: { value: "#FFFFFF" },
          heading: { value: "#B9CCE4" },
          line: { value: "#DCE6F2" },
          edge: { value: "#CFDDEE" },
          tint: { value: "#9CC3E4" },
        },
        // Il foglio disegnato delle tavole cp (`.sheet` e `.ln`): il titolo e le righe
        sketch: {
          heading: { value: { base: "#D0D2D6", _dark: "#CDD2DC" } },
          line: { value: { base: "#E6E7EB", _dark: "#E3E7F2" } },
        },
        // La stampante disegnata del foglio Fotocopia (cp/fotocopia*.html): il
        // corpo, la cornice e il coperchio, la fessura dell'alimentatore, il vetro
        scanner: {
          body: { value: { base: "#373940", _dark: "#31394F" } },
          rim: { value: { base: "#484A51", _dark: "#414A61" } },
          slot: { value: { base: "#65686F", _dark: "#646871" } },
          glassFrom: { value: { base: "#565960", _dark: "#555962" } },
          glassTo: { value: { base: "#42454C", _dark: "#3C445B" } },
        },
        // Il filo fra le righe delle opzioni (`.row` delle tavole cp)
        rowDivider: { value: { base: "#EFF0F3", _dark: "#232B40" } },
        // Il velo sotto un foglio (`.scrim` delle tavole cp)
        scrim: { value: { base: "rgba(33,35,40,.28)", _dark: "rgba(3,7,24,.6)" } },
        // Il fondo scuro del ritaglio e i veli sopra la Scrivania: restano scuri
        // anche in modo chiaro, ora che la barra laterale (prussian) è chiara
        // (scritto con base e _dark uguali: tutti i ruoli di primo livello hanno la stessa forma)
        stage: { value: { base: "#080E21", _dark: "#080E21" } },
        // Sopra il fondo scuro del ritaglio: i valori scuri della barra laterale
        onStage: {
          DEFAULT: { value: "#CED4E2" },
          sky: { value: "#80A1FE" },
          bar: { value: "#E0A84A" },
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
        paper: { value: { base: "0 10px 24px -14px rgba(33,35,40,.45)", _dark: "0 16px 32px -14px rgba(0,0,0,.85)" } },
        // Il bordo sottile del foglietto dell'archivio
        paperEdge: { value: "0 0 0 1px {colors.paper.edge}" },
        // Una scheda della schermata Stato sollevata al passaggio
        tileHover: { value: { base: "0 16px 30px -18px rgba(33,35,40,.4)", _dark: "0 16px 30px -18px rgba(0,0,0,.8)" } },
        // Il riquadro della pillola: un filo e un'ombra lunga sotto
        popover: {
          value: {
            base: "0 0 0 1px rgba(33,35,40,.08), 0 24px 50px -20px rgba(33,35,40,.45)",
            _dark: "0 0 0 1px rgba(255,255,255,.08), 0 24px 50px -20px rgba(0,0,0,.8)",
          },
        },
        // Un foglio sopra il velo (`.dlg` delle tavole cp)
        dialog: {
          value: {
            base: "0 30px 70px -20px rgba(33,35,40,.55)",
            _dark: "0 0 0 1px rgba(255,255,255,.08), 0 24px 50px -20px rgba(0,0,0,.8)",
          },
        },
        // I fogli disegnati della Scrivania e della Fotocopia (`.sheet` delle tavole cp): un filo sotto e un'ombra lunga
        deskSheet: {
          value: {
            base: "0 1px 0 #DEE0E4, 0 14px 30px -14px rgba(13,14,122,.4)",
            _dark: "0 0 0 1px rgba(255,255,255,.06), 0 16px 32px -14px rgba(0,0,0,.85)",
          },
        },
        // I foglietti del primo uso, con il bordo sottile
        deskSheetEdge: { value: { base: "0 0 0 1px #D9DBDF", _dark: "0 0 0 1px rgba(255,255,255,.06)" } },
        // I fogli disegnati nel pannello blu della Ricerca
        welcomeSheet: {
          value: {
            base: "0 1px 0 {colors.welcome.sheetEdge}, 0 14px 30px -14px rgba(13,14,122,.4)",
            _dark: "0 0 0 1px rgba(255,255,255,.06), 0 16px 32px -14px rgba(0,0,0,.85)",
          },
        },
        // La manopola dell'interruttore sopra la sua guida
        knob: { value: "0 1px 2px rgba(0,0,0,.2)" },
        // L'alone della riga di luce durante la scansione
        scanLight: { value: "0 0 14px 4px rgba(60,93,222,.35)" },
      },
      dropShadows: {
        // L'anteprima vera segue la forma della pagina: drop-shadow, non box-shadow
        preview: { value: { base: "drop-shadow(0 10px 14px rgba(33,35,40,.22))", _dark: "drop-shadow(0 10px 14px rgba(0,0,0,.6))" } },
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
            base: "linear-gradient(180deg, #EFF3FF 0%, #E4EBFE 100%)",
            _dark: "linear-gradient(180deg, #080E21 0%, #0A1124 100%)",
          },
        },
      },
    },
  },
});
