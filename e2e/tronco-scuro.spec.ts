// Il tronco al buio (T36): le fasce e la pillola con il Mac in modo scuro
// (`colorScheme: "dark"`, prefers-color-scheme), nei colori della tavola
// Sistema scura (design/proposte-ux/cp/sistema-scuro.html, `.w.dark`). Le
// costanti qui sotto sono lette da quella tavola, con il selettore da cui
// vengono; il catalogo (docs/design/catalogo/sistema.md, voce «Fasce al buio»)
// riporta gli stessi valori.
//
// Come si trovano le parti (le firme di Band.tsx e StatusPill.tsx):
// - la fascia ha `data-band` e `data-tone` = "rosso" | "ambra" | "blu"; il
//   titolo `data-part="title"`, il pulsante principale `data-part="primary"`,
//   gli altri sono i pulsanti senza `data-part` (per nome);
// - la pillola è il pulsante «Stato della stampante…»; dentro, la pillola che
//   si vede è `data-part="face"`, poi `dot`, `word`, `detail` e `progress`.
import type { Locator, Page } from "@playwright/test";
import {
  expect,
  holdJobs,
  openApp,
  openMoreOptions,
  openPrint,
  optionSwitch,
  pill,
  pillDetail,
  pillPart,
  pillWord,
  printButton,
  test,
  type ScenarioName,
} from "./fixtures";

/** Il pulsante principale della tavola: `.w.dark .btn.p{background:#3c5dde;color:#ffffff}` */
const PRIMARY = { bg: "#3C5DDE", color: "#FFFFFF" };
/**
 * Il pulsante secondario della tavola:
 * `.w.dark .btn.s{background:#1c2338;color:var(--testo);box-shadow:inset 0 0 0 1px #434c63}`,
 * con `--testo:#e8ecf7` (`.w.dark{…}`)
 */
const SECONDARY = { bg: "#1C2338", color: "#E8ECF7", ring: "#434C63" };
/** Il pulsante di solo testo della tavola: `.w.dark .btn.g{color:#80a1fe}`, senza fondo né filo */
const PLAIN = { color: "#80A1FE" };

type Tone = "rosso" | "ambra" | "blu";

/**
 * Le fasce al buio. Fondo e bordo da
 * `.w.dark .band.err{background:#2a1a14;border-color:#7a3a22}` (rossa),
 * `.w.dark .band.warn{background:#2a2212;border-color:#7a5d20}` (ambra),
 * `.w.dark .band.info{background:#162249;border-color:#2034b3}` (mirtillo);
 * il titolo (`.band b`) eredita `--testo:#e8ecf7` di `.w.dark`.
 */
const BAND_DARK: Record<Tone, { bg: string; border: string; title: string }> = {
  rosso: { bg: "#2A1A14", border: "#7A3A22", title: "#E8ECF7" },
  ambra: { bg: "#2A2212", border: "#7A5D20", title: "#E8ECF7" },
  blu: { bg: "#162249", border: "#2034B3", title: "#E8ECF7" },
};

/**
 * La pillola al buio: `.w.dark .pill{background:#1c2338;border-color:#31394f}`,
 * la parola (`.pill b`) in `--testo:#e8ecf7`, il dettaglio (`.pill .s`) in
 * `--grafite:#aaaeb8`, la barra di avanzamento `.w.dark .pill .pr{background:#80a1fe}`.
 */
const PILL_DARK = { bg: "#1C2338", border: "#31394F", word: "#E8ECF7", detail: "#AAAEB8", progress: "#80A1FE" };

/**
 * Il pallino di ogni stato, dai `.dot` delle pillole della tavola Sistema
 * scura («Lo stato vive in una pillola»): `style="background:…"`.
 */
const DOT_DARK = {
  /** Pronta: `.dot` `background:#2f9e6b` */
  ok: "#2F9E6B",
  /** Stampa relazione.pdf: `background:#3c5dde` */
  busy: "#3C5DDE",
  /** Gira i fogli: `background:#d69e2e` */
  warn: "#D69E2E",
  /** Serve carta: `background:#c2410c` */
  block: "#C2410C",
  /** A riposo e Non risponde: `background:#9498a2` */
  idle: "#9498A2",
} as const;

/** "rgb(…)", "rgba(…)" o "color(srgb …)" come #RRGGBB (con trasparenza: null) */
function hex(css: string): string | null {
  const nums = css.match(/[\d.]+/g)?.map(Number);
  if (!nums || nums.length < 3) return null;
  const srgb = css.startsWith("color(");
  const [r, g, b, a = 1] = nums;
  if (a < 1) return null;
  const to255 = (v: number) => Math.round(srgb ? v * 255 : v);
  return `#${[r, g, b].map((v) => to255(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** I colori di una `box-shadow` calcolata, come #RRGGBB */
function shadowColors(css: string): string[] {
  return (css.match(/(rgba?|color)\([^)]*\)/g) ?? []).map((c) => hex(c)).filter((c): c is string => c !== null);
}

/** Sfondo, testo, bordi (i quattro lati) e ombre calcolati di un elemento */
async function look(el: Locator) {
  const raw = await el.evaluate((e) => {
    const s = getComputedStyle(e);
    return {
      bg: s.backgroundColor,
      color: s.color,
      borders: [s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor],
      widths: [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map((w) => parseFloat(w) || 0),
      shadow: s.boxShadow,
    };
  });
  const borders = raw.borders.map(hex);
  return {
    bg: hex(raw.bg),
    color: hex(raw.color),
    borders,
    /** Solo i lati con un bordo che si vede (spessore > 0) */
    drawnBorders: borders.filter((c, i) => raw.widths[i] > 0 && c !== null) as string[],
    shadow: shadowColors(raw.shadow),
  };
}

/** Il mouse lontano da pillola e fasce: niente colori del sopra */
async function mouseAway(page: Page) {
  const size = page.viewportSize()!;
  await page.mouse.move(size.width - 4, size.height - 4);
}

const bands = (page: Page, tone: Tone) => page.locator(`[data-band][data-tone="${tone}"]`);

interface BandCase {
  tone: Tone;
  scenario: ScenarioName;
  savedStatus?: ScenarioName;
  title: string;
  /** Il rimedio (`data-part="primary"`), se c'è */
  primary: string | null;
  /** Gli altri pulsanti */
  secondary: string[];
  /** I pulsanti di solo testo (cp/scrivania-nuovoindirizzo-scuro) */
  plain?: string[];
}

/** Una fascia per colore, con i suoi pulsanti (come in fascia.spec.ts) */
const BANDS: BandCase[] = [
  {
    tone: "rosso",
    scenario: "non-risponde",
    savedStatus: "pronta",
    title: "La stampante non risponde",
    primary: "Riprova ora",
    secondary: ["Cosa controllare"],
  },
  { tone: "ambra", scenario: "inchiostro-basso", title: "Colore quasi finito", primary: null, secondary: ["Compra cartucce"] },
  {
    tone: "blu",
    scenario: "nuovo-indirizzo",
    savedStatus: "pronta",
    title: "La stampante ha un indirizzo nuovo",
    primary: "Usa il nuovo indirizzo",
    secondary: [],
    plain: ["No, lascia stare"],
  },
];

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("tronco scuro: colori delle fasce", async ({ page }) => {
    test.setTimeout(90_000);
    const problems: string[] = [];
    const check = (what: string, got: unknown, want: unknown) => {
      if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`${what}: ${JSON.stringify(got)} invece di ${JSON.stringify(want)}`);
    };

    for (const b of BANDS) {
      await openApp(page, { scenario: b.scenario, ...(b.savedStatus && { savedStatus: b.savedStatus }) });
      const band = bands(page, b.tone).first();
      await expect(band).toBeVisible({ timeout: 10_000 });
      await expect(band.locator('[data-part="title"]')).toHaveText(b.title);
      await mouseAway(page);
      const want = BAND_DARK[b.tone];

      const box = await look(band);
      check(`fascia ${b.tone}, fondo`, box.bg, want.bg);
      check(`fascia ${b.tone}, bordo`, box.borders, [want.border, want.border, want.border, want.border]);
      check(`fascia ${b.tone}, titolo`, (await look(band.locator('[data-part="title"]'))).color, want.title);

      if (b.primary) {
        const primary = band.locator('[data-part="primary"]');
        await expect(primary).toHaveText(b.primary);
        const p = await look(primary);
        check(`fascia ${b.tone}, «${b.primary}» fondo`, p.bg, PRIMARY.bg);
        check(`fascia ${b.tone}, «${b.primary}» testo`, p.color, PRIMARY.color);
      }
      for (const name of b.secondary) {
        const button = band.getByRole("button", { name, exact: true });
        await expect(button).toBeVisible();
        const s = await look(button);
        check(`fascia ${b.tone}, «${name}» fondo`, s.bg, SECONDARY.bg);
        check(`fascia ${b.tone}, «${name}» testo`, s.color, SECONDARY.color);
        // Il filo intorno: un'ombra inset o un bordo vero, come preferisce l'app
        const ring = [...s.shadow, ...s.drawnBorders];
        if (!ring.includes(SECONDARY.ring)) problems.push(`fascia ${b.tone}, «${name}» bordo: ${JSON.stringify(ring)} senza ${SECONDARY.ring}`);
      }
      for (const name of b.plain ?? []) {
        const s = await look(band.getByRole("button", { name, exact: true }));
        check(`fascia ${b.tone}, «${name}» testo`, s.color, PLAIN.color);
        // null: trasparente, si vede la fascia
        check(`fascia ${b.tone}, «${name}» fondo`, s.bg, null);
        check(`fascia ${b.tone}, «${name}» filo`, [...s.shadow, ...s.drawnBorders], []);
      }
    }

    expect(problems, "le fasce al buio hanno i colori della tavola Sistema scura").toEqual([]);
  });

  test("tronco scuro: pillola", async ({ page }) => {
    test.setTimeout(150_000);
    const problems: string[] = [];

    /** Fondo, bordo, pallino, parola, dettaglio (e barra) della pillola nello stato in cui è */
    const checkPill = async (state: string, dot: string, opts: { progress?: boolean } = {}) => {
      await mouseAway(page);
      const face = pill(page).locator('[data-part="face"]');
      await expect(face, `${state}: la pillola che si vede`).toBeVisible();
      const f = await look(face);
      const want: Record<string, unknown> = {
        fondo: PILL_DARK.bg,
        bordo: [PILL_DARK.border, PILL_DARK.border, PILL_DARK.border, PILL_DARK.border],
        pallino: dot,
        parola: PILL_DARK.word,
      };
      const got: Record<string, unknown> = {
        fondo: f.bg,
        bordo: f.borders,
        pallino: (await look(pillPart(page, "dot"))).bg,
        parola: (await look(pillWord(page))).color,
      };
      if ((await pillDetail(page).count()) > 0) {
        want.dettaglio = PILL_DARK.detail;
        got.dettaglio = (await look(pillDetail(page))).color;
      }
      if (opts.progress) {
        want.avanzamento = PILL_DARK.progress;
        got.avanzamento = (await look(pillPart(page, "progress").locator("span").first())).bg;
      }
      for (const key of Object.keys(want)) {
        if (JSON.stringify(got[key]) !== JSON.stringify(want[key])) {
          problems.push(`${state}, ${key}: ${JSON.stringify(got[key])} invece di ${JSON.stringify(want[key])}`);
        }
      }
    };

    // Pronta
    await openApp(page);
    await expect(pillWord(page)).toHaveText("Pronta", { timeout: 10_000 });
    await checkPill("Pronta", DOT_DARK.ok);

    // Una stampa in corso, con la barra di avanzamento
    await openPrint(page);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(pillWord(page)).toHaveText("Stampa relazione.pdf", { timeout: 10_000 });
    await expect(pillPart(page, "progress")).toBeVisible({ timeout: 10_000 });
    await checkPill("Stampa relazione.pdf", DOT_DARK.busy, { progress: true });
    await holdJobs(page, false);

    // Gira i fogli
    await openPrint(page);
    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await expect(optionSwitch(page, "Fronte e retro")).toHaveAttribute("aria-checked", "true");
    await printButton(page).click();
    await expect(pillWord(page)).toHaveText("Gira i fogli", { timeout: 15_000 });
    await checkPill("Gira i fogli", DOT_DARK.warn);

    // Serve carta
    await openApp(page, { scenario: "carta-finita" });
    await expect(pillWord(page)).toHaveText("Serve carta", { timeout: 10_000 });
    await checkPill("Serve carta", DOT_DARK.block);

    // A riposo
    await openApp(page, { scenario: "risparmio-energetico" });
    await expect(pillWord(page)).toHaveText("A riposo", { timeout: 10_000 });
    await checkPill("A riposo", DOT_DARK.idle);

    // Non risponde
    await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
    await expect(pillWord(page)).toHaveText("Non risponde", { timeout: 10_000 });
    await checkPill("Non risponde", DOT_DARK.idle);

    expect(problems, "la pillola al buio ha i colori della tavola Sistema scura in ogni stato").toEqual([]);
  });
});
