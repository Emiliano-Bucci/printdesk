// Gli aiuti comuni del modo scuro (lotto 6, T1), divisi per area in
// e2e/scuro/<area>.spec.ts: senza una scelta nella barra laterale
// l'app segue il Mac. Con `colorScheme: "dark"` `data-theme` su <html> diventa
// `dark` e i ruoli dei colori prendono i valori `_dark` di panda.config.ts.
//
// Cosa si controlla, come colori calcolati dal browser (palette Mirtillo):
// - `body`: sfondo #0F1629 (zone scuro) e testo #E8ECF7 (text scuro);
// - la barra laterale (l'<aside> con la navigazione "Sezioni"): sfondo pieno
//   #080E21 (prussian scuro), senza sfumature sopra; le voci con testo
//   #CED4E2, #FFFFFF o #9CA4B8;
// - nessun elemento visibile con sfondo pieno #FFFFFF o #F0F1F4 (card e zone
//   del modo chiaro) e nessun testo visibile #212328 o #676A71 (text e muted
//   del modo chiaro), fuori dal foglio (`bg_paper`, bianco anche al buio) e
//   dalla manopola degli interruttori (`bg_onPrimary`) e dai loro discendenti.
//
// Più gli screenshot al buio delle stesse schermate (regressione, non sono
// criteri): i riferimenti si generano con
// `pnpm exec playwright test e2e/scuro/ --update-snapshots` quando il modo
// scuro c'è. Prima di ogni screenshot si controlla lo sfondo scuro, così un
// riferimento chiaro non si scrive per sbaglio.
import type { Locator, Page } from "@playwright/test";
import config from "../../panda.config";
import { expect, sections, sidebar } from "../fixtures";

export const DARK = {
  zone: "#0F1629",
  text: "#E8ECF7",
  card: "#171E32",
  prussian: "#080E21",
};
const LIGHT_ZONE = "#F0F1F4";
/** I colori delle voci della barra laterale scura (testo, voce scelta, conteggi) */
const NAV_TEXT = ["#CED4E2", "#FFFFFF", "#9CA4B8"];
/** Sfondi del modo chiaro che al buio non devono restare (card, zone) */
const FORBIDDEN_BG = ["#FFFFFF", LIGHT_ZONE];
/** Testi del modo chiaro che al buio non devono restare (text, muted) */
const FORBIDDEN_TEXT = ["#212328", "#676A71"];

/**
 * Il valore chiaro e scuro di `zone` com'è scritto in panda.config.ts: il
 * passaggio da chiaro a scuro si prova con i valori della configurazione,
 * qualunque palette ci sia.
 */
export function zoneOf(mode: "base" | "_dark"): string {
  const colors = config.theme?.semanticTokens?.colors as Record<string, { value?: Record<string, string> }> | undefined;
  const hex = colors?.zone?.value?.[mode];
  if (!hex) throw new Error(`zone (${mode}) non c'è in panda.config.ts`);
  return hex.toUpperCase();
}
/** Il foglio e la manopola degli interruttori: restano chiari anche al buio */
const EXEMPT = ".bg_paper, .bg_onPrimary";

/** Ora e tempi relativi cambiano a ogni giro: si coprono negli screenshot (come in e2e/screens/aiuti.ts) */
const moving = (page: Page) =>
  [page.getByText(/^Aggiornato alle/), page.getByText(/^Ultimo contatto /i)].map((l) => l.filter({ visible: true }));
export const snap = (page: Page, name: string) => expect(page).toHaveScreenshot(`${name}.png`, { mask: moving(page) });

/** Un colore calcolato ("rgb(…)", "rgba(…)", "color(srgb …)") come #RRGGBB, o null se non è pieno */
function hexOf(css: string): string | null {
  const nums = css.match(/[\d.]+/g)?.map(Number);
  if (!nums || nums.length < 3) return null;
  const srgb = css.startsWith("color(");
  const [r, g, b, a = 1] = nums;
  if (a < 1) return null;
  const to255 = (v: number) => Math.round(srgb ? v * 255 : v);
  return `#${[r, g, b].map((v) => to255(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** Lo sfondo e il colore del testo calcolati di un elemento, come #RRGGBB (null se non pieno) */
async function colorsOf(el: Locator) {
  const raw = await el.evaluate((e) => {
    const s = getComputedStyle(e);
    return { bg: s.backgroundColor, color: s.color, image: s.backgroundImage };
  });
  return { bg: hexOf(raw.bg), color: hexOf(raw.color), image: raw.image };
}

/**
 * Gli elementi visibili che hanno ancora uno sfondo o un testo del modo
 * chiaro, fuori dal foglio e dalla manopola. Il browser dà i colori grezzi,
 * qui si confrontano.
 */
export async function lightLeftovers(page: Page): Promise<string[]> {
  const found = await page.evaluate((exempt) => {
    const out: { what: string; bg: string; color: string; text: boolean }[] = [];
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      if (el.closest(exempt)) continue;
      if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      const s = getComputedStyle(el);
      const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      const name = el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? "";
      out.push({
        what: `<${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? ` class="${el.className.slice(0, 80)}"` : ""}> "${name}"`,
        bg: s.backgroundColor,
        color: s.color,
        text: ownText || field,
      });
    }
    return out;
  }, EXEMPT);
  const problems: string[] = [];
  for (const { what, bg, color, text } of found) {
    const b = hexOf(bg);
    if (b && FORBIDDEN_BG.includes(b)) problems.push(`sfondo ${b}: ${what}`);
    const c = hexOf(color);
    if (text && c && FORBIDDEN_TEXT.includes(c)) problems.push(`testo ${c}: ${what}`);
  }
  return problems;
}

/** La barra laterale: l'<aside> con la navigazione "Sezioni" */
const bar = (page: Page) => sidebar(page).filter({ has: sections(page) });
const navButtons = (page: Page) => sections(page).getByRole("button");

/**
 * Le condizioni comuni di AC1: body, barra laterale e voci, niente colori
 * chiari rimasti. Nell'editor, a finestra intera (T6), la barra laterale non
 * c'è: `{ sidebar: false }` controlla che manchi, e il resto
 */
export async function expectDark(page: Page, opts: { sidebar?: boolean } = {}) {
  await expect.poll(async () => colorsOf(page.locator("body")), { message: "body al buio" }).toMatchObject({ bg: DARK.zone, color: DARK.text });

  if (opts.sidebar === false) {
    await expect(sections(page)).toBeHidden();
  } else {
    const side = await colorsOf(bar(page));
    expect(side.bg, "la barra laterale ha lo sfondo prussian scuro").toBe(DARK.prussian);
    expect(side.image, "la barra laterale al buio è piena, senza la sfumatura del modo chiaro sopra").toBe("none");

    await expect(navButtons(page)).toHaveCount(3);
    for (const item of await navButtons(page).all()) {
      const { color } = await colorsOf(item);
      expect(NAV_TEXT, `voce "${await item.textContent()}" con testo ${color}`).toContain(color);
    }
  }

  await expect.poll(() => lightLeftovers(page), { message: "nessuno sfondo o testo del modo chiaro rimasto" }).toEqual([]);
}

/** Sfondo pieno di un elemento, come #RRGGBB */
export const bgOf = async (el: Locator) => (await colorsOf(el)).bg;

/** Il modo scuro c'è davvero, prima di scattare: niente riferimenti chiari scritti per sbaglio */
export const darkBody = (page: Page) => expect.poll(() => bgOf(page.locator("body"))).toBe(DARK.zone);

/** Il foglio dell'anteprima: l'elemento `bg_paper` dell'editor con la pagina disegnata dentro */
export const previewSheet = (page: Page) => page.getByRole("main").locator(".bg_paper").filter({ has: page.locator("img") }).first();
