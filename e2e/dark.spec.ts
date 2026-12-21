// Il modo scuro (lotto 6, T1): l'app segue il Mac. Con `colorScheme: "dark"`
// (prefers-color-scheme) i ruoli dei colori prendono i valori `_dark` di
// panda.config.ts, senza attributi né preferenze nell'app.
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
// `pnpm exec playwright test e2e/dark.spec.ts --update-snapshots` quando il
// modo scuro c'è. Prima di ogni screenshot si controlla lo sfondo scuro, così
// un riferimento chiaro non si scrive per sbaglio.
import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import config from "../panda.config";
import { docCard, docPanel, editorTitle, expect, goTo, openApp, openPrint, openSection, SCAN_NOW, sidebar, test, zoneWord } from "./fixtures";

const DARK = {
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
function zoneOf(mode: "base" | "_dark"): string {
  const colors = config.theme?.semanticTokens?.colors as Record<string, { value?: Record<string, string> }> | undefined;
  const hex = colors?.zone?.value?.[mode];
  if (!hex) throw new Error(`zone (${mode}) non c'è in panda.config.ts`);
  return hex.toUpperCase();
}
/** Il foglio e la manopola degli interruttori: restano chiari anche al buio */
const EXEMPT = ".bg_paper, .bg_onPrimary";

/** Ora e tempi relativi cambiano a ogni giro: si coprono negli screenshot (come in e2e/screens.spec.ts) */
const moving = (page: Page) =>
  [page.getByText(/^Aggiornato alle/), page.getByText(/^Ultimo contatto /)].map((l) => l.filter({ visible: true }));
const snap = (page: Page, name: string) => expect(page).toHaveScreenshot(`${name}.png`, { mask: moving(page) });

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
async function lightLeftovers(page: Page): Promise<string[]> {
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
const bar = (page: Page) => sidebar(page).filter({ has: page.getByRole("navigation", { name: "Sezioni" }) });
const navButtons = (page: Page) => page.getByRole("navigation", { name: "Sezioni" }).getByRole("button");

/** Le condizioni comuni di AC1: body, barra laterale e voci, niente colori chiari rimasti */
async function expectDark(page: Page) {
  await expect.poll(async () => colorsOf(page.locator("body")), { message: "body al buio" }).toMatchObject({ bg: DARK.zone, color: DARK.text });

  const side = await colorsOf(bar(page));
  expect(side.bg, "la barra laterale ha lo sfondo prussian scuro").toBe(DARK.prussian);
  expect(side.image, "la barra laterale al buio è piena, senza la sfumatura del modo chiaro sopra").toBe("none");

  await expect(navButtons(page)).toHaveCount(3);
  for (const item of await navButtons(page).all()) {
    const { color } = await colorsOf(item);
    expect(NAV_TEXT, `voce "${await item.textContent()}" con testo ${color}`).toContain(color);
  }

  await expect.poll(() => lightLeftovers(page), { message: "nessuno sfondo o testo del modo chiaro rimasto" }).toEqual([]);
}

/** Sfondo pieno di un elemento, come #RRGGBB */
const bgOf = async (el: Locator) => (await colorsOf(el)).bg;

// ——— Come si aprono le schermate (dati fissi come in e2e/screens.spec.ts) ———

async function openDesk(page: Page) {
  await page.clock.setFixedTime(SCAN_NOW);
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  const thumbs = page.getByRole("region", { name: "Recenti" }).locator("img");
  await expect(thumbs).toHaveCount(3);
  for (const img of await thumbs.all()) {
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  }
}

async function openChosenDocument(page: Page) {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const imgs = page.getByRole("main").locator("img");
  await expect(imgs).toHaveCount(24);
  await expect.poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
  await docCard(page, "Bolletta luce").click();
  await expect(docPanel(page).locator("img")).toHaveCount(1);
  await expect.poll(() => docPanel(page).locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await page.mouse.move(0, 0);
}

const printerSection = (page: Page) => page.getByRole("region", { name: "La stampante", exact: true });

async function openPrinter(page: Page) {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await goTo(page, "Stampante");
  await expect(page.getByRole("main")).toContainText("1.284 in tutto");
  await expect(printerSection(page)).toBeVisible();
}

const panel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
const tab = (page: Page, name: "Stampa" | "Salva") =>
  panel(page).getByRole("tablist", { name: "Cosa fare col documento" }).getByRole("tab", { name, exact: true });
/** Il foglio dell'anteprima: l'elemento `bg_paper` dell'editor con la pagina disegnata dentro */
const previewSheet = (page: Page) => page.getByRole("main").locator(".bg_paper").filter({ has: page.locator("img") }).first();

async function openSaveTab(page: Page) {
  await openPrint(page);
  const imgs = page.getByRole("main").locator("img");
  await expect.poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.length > 0 && all.every((i) => i.complete && i.naturalWidth > 0)), {
    timeout: 10_000,
  }).toBe(true);
  await tab(page, "Salva").click();
  await expect(tab(page, "Salva")).toHaveAttribute("aria-selected", "true");
  await expect(panel(page).getByRole("tabpanel", { name: "Salva", exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
}

const crookedSheet = () => ({
  name: "foglio.jpg",
  mimeType: "image/jpeg",
  buffer: readFileSync(new URL("./crop/foglio-storto.jpg", import.meta.url)),
});
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });

async function openCrop(page: Page) {
  await openPrint(page, { file: crookedSheet() });
  const cropButton = page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("button", { name: "Ritaglia" });
  await expect(cropButton).toBeEnabled();
  await cropButton.click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(page.getByText(/^(Bordi del foglio trovati|Bordi non trovati)/)).toBeVisible({ timeout: 10_000 });
  await page.mouse.move(0, 0);
}

// ——— I criteri ———

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("scuro-scrivania: al buio la Scrivania ha body, barra e voci scuri e nessun colore del modo chiaro", async ({ page }) => {
    await openDesk(page);
    await expectDark(page);
  });

  test("scuro-documenti: al buio Documenti con una scansione scelta non ha colori del modo chiaro", async ({ page }) => {
    await openChosenDocument(page);
    await expectDark(page);
  });

  test("scuro-stampante: al buio la pagina Stampante è scura, con la sezione La stampante su card scuro", async ({ page }) => {
    await openPrinter(page);
    await expectDark(page);
    expect(await bgOf(printerSection(page)), "la sezione La stampante").toBe(DARK.card);
  });

  test("scuro-editor-salva: al buio l'editor sulla scheda Salva è scuro, il pannello su card scuro e il foglio bianco", async ({ page }) => {
    await openSaveTab(page);
    await expectDark(page);
    expect(await bgOf(panel(page)), "il pannello dell'editor").toBe(DARK.card);
    await expect(previewSheet(page)).toBeVisible();
    expect(await bgOf(previewSheet(page)), "il foglio dell'anteprima resta bianco").toBe("#FFFFFF");
  });

  test("scuro-ritaglio: al buio il ritaglio non ha colori del modo chiaro", async ({ page }) => {
    await openCrop(page);
    await expectDark(page);
  });
});

test("scuro-segue-il-sistema: il Mac passa da chiaro a scuro con un documento aperto e i colori cambiano subito, senza ricaricare", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openPrint(page);
  expect(zoneOf("base"), "zone chiaro e scuro sono diversi").not.toBe(zoneOf("_dark"));
  await expect.poll(() => bgOf(page.locator("body"))).toBe(zoneOf("base"));
  // Un segno sulla pagina: se si ricarica, sparisce
  await page.evaluate(() => {
    (window as unknown as { __senzaRicaricare: boolean }).__senzaRicaricare = true;
  });

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => bgOf(page.locator("body")), { message: "body al buio, subito", timeout: 2_000 }).toBe(zoneOf("_dark"));
  expect(await page.evaluate(() => (window as unknown as { __senzaRicaricare?: boolean }).__senzaRicaricare), "la pagina non si è ricaricata").toBe(true);
  await expect(editorTitle(page, "relazione.pdf"), "lo stesso documento è ancora aperto").toBeVisible();
});

// Il controllo dei colori chiari non è vuoto: in modo chiaro li vede, e salta il foglio
test("il controllo dei colori chiari li trova in modo chiaro, fuori dal foglio", async ({ page }) => {
  await openPrint(page);
  await expect(previewSheet(page)).toBeVisible();
  const problems = await lightLeftovers(page);
  expect(problems.some((p) => p.startsWith("sfondo #FFFFFF")), "vede le card bianche").toBe(true);
  expect(problems.some((p) => p.startsWith("testo #212328")), "vede il testo text chiaro").toBe(true);
  expect(problems.some((p) => p.includes("bg_paper")), "salta il foglio").toBe(false);
});

// ——— Regressione: gli screenshot al buio (non sono criteri) ———

test.describe("regressione al buio", () => {
  test.use({ colorScheme: "dark" });

  /** Il modo scuro c'è davvero, prima di scattare: niente riferimenti chiari scritti per sbaglio */
  const darkBody = (page: Page) => expect.poll(() => bgOf(page.locator("body"))).toBe(DARK.zone);

  test("regressione al buio: Scrivania", async ({ page }) => {
    await openDesk(page);
    await darkBody(page);
    await snap(page, "scrivania-scuro");
  });

  test("regressione al buio: Documenti con una scansione scelta", async ({ page }) => {
    await openChosenDocument(page);
    await darkBody(page);
    await snap(page, "documenti-scuro");
  });

  test("regressione al buio: Stampante", async ({ page }) => {
    await openPrinter(page);
    await darkBody(page);
    await snap(page, "stampante-scuro");
  });

  test("regressione al buio: editor sulla scheda Salva", async ({ page }) => {
    await openSaveTab(page);
    await darkBody(page);
    await snap(page, "editor-salva-scuro");
  });

  test("regressione al buio: ritaglio", async ({ page }) => {
    await openCrop(page);
    await darkBody(page);
    await snap(page, "ritaglio-scuro");
  });
});
