import { defineConfig } from "@pandacss/dev";

// Colori e regole della variante E · Blu (docs/PIANO.md, «Stile grafico»).
// Ogni ruolo ha un valore chiaro e uno scuro: il modo scuro segue il Mac
// (prefers-color-scheme), senza attributi né preferenze nell'app.
export default defineConfig({
  presets: ["@pandacss/preset-base"],
  preflight: true,
  include: ["./src/**/*.{ts,tsx}"],
  exclude: [],
  jsxFramework: "react",
  outdir: "styled-system",

  conditions: {
    extend: {
      dark: "@media (prefers-color-scheme: dark)",
    },
  },

  globalFontface: {
    Fredoka: {
      src: 'url("/fonts/fredoka.woff2") format("woff2")',
      // Solo 400–600: il 700 non esiste nell'app
      fontWeight: "400 600",
      fontStyle: "normal",
      fontDisplay: "block",
    },
  },

  globalCss: {
    "html, body, #root": { height: "100%" },
    // Campi e barre di scorrimento nativi seguono il modo del Mac
    html: { colorScheme: "light dark" },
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
    ":focus-visible": { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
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
        body: { value: '"Fredoka", system-ui, sans-serif' },
      },
      fontWeights: {
        normal: { value: "400" },
        medium: { value: "500" },
        semibold: { value: "600" },
      },
      letterSpacings: {
        title: { value: "-0.035em" },
        display: { value: "-0.045em" },
        label: { value: "0.08em" },
      },
      radii: {
        field: { value: "12px" },
        button: { value: "14px" },
        card: { value: "20px" },
        tile: { value: "22px" },
        pill: { value: "999px" },
      },
      sizes: {
        touch: { value: "44px" },
        // La barra laterale: piena, e a icone quando un documento è aperto
        sidebar: { value: "256px" },
        rail: { value: "84px" },
      },
    },
    semanticTokens: {
      colors: {
        prussian: { value: { base: "#12305C", _dark: "#0D2445" } },
        primary: { value: { base: "#1F4F96", _dark: "#2F6CC7" } },
        primaryHover: { value: { base: "#1A4483", _dark: "#3F7AD0" } },
        zone: { value: { base: "#E8F0F9", _dark: "#0F213D" } },
        card: { value: { base: "#FFFFFF", _dark: "#172E52" } },
        text: { value: { base: "#12305C", _dark: "#EAF1FA" } },
        muted: { value: { base: "#4A6488", _dark: "#A3B7D3" } },
        fieldBorder: { value: { base: "#6F87AB", _dark: "#6F8DB8" } },
        divider: { value: { base: "#E1EAF5", _dark: "#22406B" } },
        soft: { value: { base: "#DCE8F5", _dark: "#22406B" } },
        softHover: { value: { base: "#CFDFF1", _dark: "#2A4B7C" } },
        error: { value: { base: "#B4432F", _dark: "#F4A48E" } },
        errorSoft: { value: { base: "#FBEAE5", _dark: "#3A1E1A" } },
        // Sopra il blu di Prussia
        onPrussian: {
          DEFAULT: { value: "#EEF3FA" },
          sky: { value: "#CFE0F5" },
          soft: { value: "#C3D3EA" },
          muted: { value: "#A9BEDC" },
          bar: { value: "#7FB2E5" },
          track: { value: "rgba(207,224,245,.16)" },
          // Il velo di una voce della barra sotto il puntatore (metà di track)
          hover: { value: "rgba(207,224,245,.08)" },
          alert: { value: "#F4A48E" },
          alertText: { value: "#3A1208" },
          // Il punto della barra a icone quando è tutto a posto
          ok: { value: "#7FD39B" },
          // Gli aloni del punto della barra a icone, dello stesso colore più chiari
          okHalo: { value: "rgba(127,211,155,.25)" },
          alertHalo: { value: "rgba(244,164,142,.3)" },
        },
        // Sopra il blu primario (pulsanti, scelte attive, la scheda in evidenza della schermata Stato)
        onPrimary: {
          DEFAULT: { value: "#FFFFFF" },
          muted: { value: "{colors.onPrussian.sky}" },
          // Veli bianchi: il cerchio dell'icona e l'etichetta "Prossimamente"
          tint: { value: "rgba(255,255,255,.14)" },
          badge: { value: "rgba(255,255,255,.18)" },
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
        // Ciano, magenta e giallo solo nei puntini della tricromia
        ink: {
          cyan: { value: "#3FA9D6" },
          magenta: { value: "#D8589A" },
          yellow: { value: "#E9C443" },
        },
      },
      shadows: {
        // Il foglio sollevato sul riquadro dell'anteprima
        paper: { value: "0 10px 24px -14px rgba(18,48,92,.6)" },
        // Il bordo sottile del foglietto dell'archivio
        paperEdge: { value: "0 0 0 1px {colors.paper.edge}" },
        // Una scheda della schermata Stato sollevata al passaggio
        tileHover: { value: "0 16px 30px -18px rgba(18,48,92,.55)" },
        // La manopola dell'interruttore sopra la sua guida
        knob: { value: "0 1px 3px rgba(18,48,92,.35)" },
        // L'alone della riga di luce durante la scansione
        scanLight: { value: "0 0 14px 4px rgba(31,79,150,.35)" },
      },
      dropShadows: {
        // L'anteprima vera segue la forma della pagina: drop-shadow, non box-shadow
        preview: { value: "drop-shadow(0 10px 14px rgba(18,48,92,.28))" },
      },
      gradients: {
        printerZone: {
          value:
            "radial-gradient(120% 80% at 0% 0%, #1E4A86 0%, #12305C 55%, #0E2749 100%)",
        },
      },
    },
  },
});
