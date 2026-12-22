// Gli aiuti di e2e/stati.spec.ts (T25): la pagina di prova dei controlli, i
// valori della tavola Stati letti dal catalogo e i colori calcolati dal browser.
//
// La pagina di prova è `/?controlli` (src/e2e/controlli.tsx, solo in modo e2e).
// Cosa ci si aspetta di trovare:
// - un titolo `h1` «Controlli», fuori da ogni controllo: ci si porta sopra il
//   mouse per toglierlo dai controlli;
// - un contenitore `[data-prova="controlli"]` con i controlli veri dell'app;
//   ogni esemplare è l'elemento che prende il fuoco e che disegna sfondo e
//   bordo, con `data-controllo` (principale, secondario, testo, pericolo,
//   segmento, menu, interruttore, voce, riga, campo, casella) e `data-stato`
//   (riposo, scelto, acceso, spento, errore): un esemplare per ogni coppia della
//   tabella del catalogo, sopra e premuto si fanno sull'esemplare a riposo;
//   nel segmento il riposo è l'opzione non scelta `B/N` e «scelto» è `Colori`;
// - fuori da quel contenitore, l'esemplare sbagliato `[data-prova="solo-testo"]`:
//   un pulsante che sopra, premuto e a fuoco cambia solo il colore del testo.
import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";

export type Tema = "light" | "dark";
export const TEMI: Tema[] = ["light", "dark"];
export const NOME_TEMA: Record<Tema, string> = { light: "in chiaro", dark: "in scuro" };

/** Un colore come canali 0–255 e trasparenza 0–1 */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/**
 * Un colore CSS come lo dà il browser ("rgb(…)", "rgba(…)", "color(srgb …)")
 * o com'è scritto nel catalogo ("#RRGGBB"); null se non si legge.
 */
export function colore(css: string): Rgba | null {
  const s = css.trim().toLowerCase();
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (hex) {
    const n = (i: number) => parseInt(hex[1].slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex[2] ? parseInt(hex[2], 16) / 255 : 1 };
  }
  const nums = s.match(/-?[\d.]+(?:e-?\d+)?%?/g);
  if (!nums || nums.length < 3) return null;
  const value = (t: string, scale: number) => (t.endsWith("%") ? (parseFloat(t) / 100) * scale : parseFloat(t));
  const srgb = s.startsWith("color(");
  const ch = (t: string) => (srgb ? value(t, 1) * 255 : value(t, 255));
  return { r: ch(nums[0]), g: ch(nums[1]), b: ch(nums[2]), a: nums[3] === undefined ? 1 : value(nums[3], 1) };
}

/** `sopra` sopra `sotto`, con la trasparenza (sotto deve essere opaco) */
function componi(sopra: Rgba, sotto: Rgba): Rgba {
  const mix = (a: number, b: number) => a * sopra.a + b * (1 - sopra.a);
  return { r: mix(sopra.r, sotto.r), g: mix(sopra.g, sotto.g), b: mix(sopra.b, sotto.b), a: 1 };
}

/** Il fondo che si vede: i livelli dal più vicino in giù, fino al primo opaco (bianco se nessuno lo è) */
export function fondoVisto(livelli: string[]): Rgba {
  const stack: Rgba[] = [];
  for (const l of livelli) {
    const c = colore(l);
    if (!c || c.a === 0) continue;
    stack.push(c);
    if (c.a >= 1) break;
  }
  let fondo: Rgba = { r: 255, g: 255, b: 255, a: 1 };
  for (const c of stack.reverse()) fondo = componi(c, fondo);
  return fondo;
}

export const esa = (c: Rgba) =>
  `#${[c.r, c.g, c.b]
    .map((v) => Math.round(v).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;

/** Due colori uguali a meno di 2 su ogni canale (arrotondamenti della composizione) */
export function uguali(a: Rgba | null, b: Rgba | null): boolean {
  if (!a || !b) return false;
  return Math.abs(a.r - b.r) <= 2 && Math.abs(a.g - b.g) <= 2 && Math.abs(a.b - b.b) <= 2;
}

/** Luminanza relativa WCAG di un colore opaco */
function luminanza(c: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Il rapporto di contrasto WCAG fra due colori opachi */
export function rapportoFra(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminanza(a), luminanza(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ---------------------------------------------------------------------------
// Il catalogo

/** Una riga della tabella «Stati dei controlli» di docs/design/catalogo/sistema.md */
export interface Atteso {
  controllo: string;
  stato: string;
  /** Per tema: sfondo, bordo e testo attesi come #RRGGBB, null se non si controlla */
  valori: Record<Tema, { sfondo: string | null; bordo: string | null; testo: string | null }>;
}

const CATALOGO = new URL("../../docs/design/catalogo/sistema.md", import.meta.url);

/** Le righe della tabella sotto «### Stati dei controlli» */
export function attesiDalCatalogo(): Atteso[] {
  const lines = readFileSync(CATALOGO, "utf8").split("\n");
  const start = lines.findIndex((l) => l.trim() === "### Stati dei controlli");
  if (start < 0) throw new Error("manca la voce «Stati dei controlli» in docs/design/catalogo/sistema.md");
  const rows: Atteso[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,3} /.test(line)) break;
    if (!line.startsWith("|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim().replace(/^`(.*)`$/, "$1"));
    if (cells.length !== 8 || cells[0] === "Controllo" || /^-+$/.test(cells[0])) continue;
    const v = (c: string) => (/^#[0-9A-Fa-f]{6}$/.test(c) ? c.toUpperCase() : null);
    rows.push({
      controllo: cells[0],
      stato: cells[1],
      valori: {
        light: { sfondo: v(cells[2]), bordo: v(cells[3]), testo: v(cells[4]) },
        dark: { sfondo: v(cells[5]), bordo: v(cells[6]), testo: v(cells[7]) },
      },
    });
  }
  if (rows.length === 0) throw new Error("la voce «Stati dei controlli» del catalogo non ha la tabella dei valori");
  return rows;
}

// ---------------------------------------------------------------------------
// La pagina di prova

export const radice = (page: Page) => page.locator('[data-prova="controlli"]');
export const soloTesto = (page: Page) => page.locator('[data-prova="solo-testo"]');
export const esemplare = (page: Page, controllo: string, stato: string) =>
  radice(page).locator(`[data-controllo="${controllo}"][data-stato="${stato}"]`).first();

/** Apre la pagina di prova nel tema chiesto, senza transizioni (i colori si leggono subito) */
export async function apriControlli(page: Page, tema: Tema) {
  await page.emulateMedia({ colorScheme: tema });
  await page.goto("/?controlli");
  await expect(radice(page), 'la pagina di prova /?controlli con [data-prova="controlli"]').toBeVisible({ timeout: 10_000 });
  await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
}

/** Toglie mouse e fuoco dai controlli */
export async function aRiposo(page: Page) {
  await page.mouse.up();
  await page.getByRole("heading", { level: 1, name: "Controlli" }).hover();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/**
 * Il fuoco dalla tastiera: si mette il fuoco sul controllo, poi Maiusc+Tab e
 * Tab lo riportano lì come farebbe chi usa la tastiera. Dice se il controllo
 * ha il fuoco ed è `:focus-visible`.
 */
export async function fuocoDaTastiera(page: Page, el: Locator): Promise<boolean> {
  await el.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  return el.evaluate((e) => e === document.activeElement && e.matches(":focus-visible"));
}

/** Gli stili calcolati che servono, dell'elemento e dei suoi fondi */
export interface Aspetto {
  /** Lo sfondo che si vede, composto fino al primo fondo opaco */
  sfondo: Rgba;
  /** Lo sfondo che si vede sotto l'elemento (quello del genitore) */
  fondoIntorno: Rgba;
  testo: Rgba | null;
  /** I colori dei bordi visibili e delle ombre interne */
  bordi: Rgba[];
  outline: { stile: string; spessore: number; scostamento: number; colore: Rgba | null };
}

/** Divide un `box-shadow` calcolato nelle sue ombre (le virgole dentro rgb() non contano) */
function ombre(boxShadow: string): string[] {
  if (boxShadow === "none") return [];
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of boxShadow) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export async function aspetto(el: Locator): Promise<Aspetto> {
  const raw = await el.evaluate((e) => {
    const fondi = (from: Element | null) => {
      const out: string[] = [];
      for (let n = from; n; n = n.parentElement) out.push(getComputedStyle(n).backgroundColor);
      return out;
    };
    const s = getComputedStyle(e);
    const lati = ["Top", "Right", "Bottom", "Left"].map((l) => ({
      w: parseFloat(s.getPropertyValue(`border-${l.toLowerCase()}-width`)),
      stile: s.getPropertyValue(`border-${l.toLowerCase()}-style`),
      c: s.getPropertyValue(`border-${l.toLowerCase()}-color`),
    }));
    return {
      fondi: fondi(e),
      intorno: fondi(e.parentElement),
      testo: s.color,
      lati,
      boxShadow: s.boxShadow,
      outline: { stile: s.outlineStyle, w: s.outlineWidth, off: s.outlineOffset, c: s.outlineColor },
    };
  });
  const bordi: Rgba[] = [];
  for (const l of raw.lati) {
    const c = colore(l.c);
    if (l.w > 0 && l.stile !== "none" && l.stile !== "hidden" && c && c.a > 0) bordi.push(c);
  }
  for (const o of ombre(raw.boxShadow)) {
    if (!/\binset\b/.test(o)) continue;
    const m = /(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{6,8})/i.exec(o);
    const c = m ? colore(m[1]) : null;
    if (c && c.a > 0) bordi.push(c);
  }
  return {
    sfondo: fondoVisto(raw.fondi),
    fondoIntorno: fondoVisto(raw.intorno),
    testo: colore(raw.testo),
    bordi,
    outline: {
      stile: raw.outline.stile,
      spessore: parseFloat(raw.outline.w) || 0,
      scostamento: parseFloat(raw.outline.off) || 0,
      colore: colore(raw.outline.c),
    },
  };
}

/**
 * Porta il controllo della riga nello stato e confronta sfondo, bordo e testo
 * con il catalogo. Restituisce le differenze trovate, a parole.
 */
export async function differenze(page: Page, tema: Tema, a: Atteso, attendi?: (page: Page) => Promise<void>): Promise<string[]> {
  const chi = `${a.controllo} ${a.stato} ${NOME_TEMA[tema]}`;
  const base = ["sopra", "premuto", "fuoco"].includes(a.stato) ? "riposo" : a.stato;
  const el = esemplare(page, a.controllo, base);
  await aRiposo(page);
  if ((await el.count()) === 0) return [`${chi}: nella pagina di prova manca [data-controllo="${a.controllo}"][data-stato="${base}"]`];

  if (a.stato === "sopra") await el.hover();
  if (a.stato === "premuto") {
    await el.hover();
    await page.mouse.down();
  }
  if (a.stato === "fuoco" && !(await fuocoDaTastiera(page, el))) return [`${chi}: non prende il fuoco dalla tastiera`];

  // Con le transizioni accese (e2e/transizioni.spec.ts) si legge a transizioni concluse
  await attendi?.(page);
  const visto = await aspetto(el);
  if (a.stato === "premuto") {
    // Si lascia il tasto fuori dal controllo: niente clic
    await page.getByRole("heading", { level: 1, name: "Controlli" }).hover();
    await page.mouse.up();
  }

  const out: string[] = [];
  const v = a.valori[tema];
  if (v.sfondo && !uguali(visto.sfondo, colore(v.sfondo))) out.push(`${chi}: sfondo ${esa(visto.sfondo)}, la tavola dice ${v.sfondo}`);
  if (v.bordo && !visto.bordi.some((b) => uguali(b, colore(v.bordo ?? "")))) {
    out.push(`${chi}: bordo ${visto.bordi.map(esa).join(", ") || "nessuno"}, la tavola dice ${v.bordo}`);
  }
  if (v.testo && !uguali(visto.testo, colore(v.testo))) out.push(`${chi}: testo ${visto.testo ? esa(visto.testo) : "?"}, la tavola dice ${v.testo}`);
  return out;
}
