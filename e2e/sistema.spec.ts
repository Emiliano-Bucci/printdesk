// Il sistema della contro-proposta (T3): palette Mirtillo chiara e scura e
// font Bricolage Grotesque, come nelle tavole Sistema e Sistema scuro
// (design/proposte-ux/cp/sistema.html e sistema-scuro.html).
//
// Cosa si controlla, come valori calcolati dal browser sulla Scrivania:
// - il font di `body` è "Bricolage Grotesque", caricato davvero (una FontFace
//   con quel nome in stato "loaded") e scaricato da /fonts/bricolage-grotesque.woff2
//   (la risposta registrata dalla pagina, con stato 200: l'orologio finto di
//   `page.clock` sostituisce `performance`, così l'elenco delle risorse resta vuoto);
// - in modo chiaro: `body` su #F0F1F4 con testo #212328, la barra laterale
//   piena #EFF3FF (senza la sfumatura di prima) e le voci non scelte in #33353B;
// - in modo scuro: `body` su #0F1629 con testo #E8ECF7, la barra laterale
//   #080E21, la barra del titolo (la striscia `data-tauri-drag-region` in
//   cima alla finestra) #141B2F, e i fogli delle miniature dei Recenti bianchi.
import type { Locator, Page } from "@playwright/test";
import { expect, openApp, SCAN_NOW, sidebar, test, zoneWord } from "./fixtures";

const FONT = "Bricolage Grotesque";
const FONT_URL = "/fonts/bricolage-grotesque.woff2";

const LIGHT = { zone: "#F0F1F4", text: "#212328", side: "#EFF3FF", nav: "#33353B" };
const DARK = { zone: "#0F1629", text: "#E8ECF7", side: "#080E21", titleBar: "#141B2F" };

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

/** La barra laterale: l'<aside> con la navigazione "Sezioni" */
const bar = (page: Page) => sidebar(page).filter({ has: page.getByRole("navigation", { name: "Sezioni" }) });
/** Le voci della barra laterale che non sono la pagina scelta */
const otherNavButtons = (page: Page) => page.getByRole("navigation", { name: "Sezioni" }).locator("button:not([aria-current])");
/** La barra del titolo: la striscia in cima alla finestra da cui si trascina */
const titleBar = (page: Page) => page.locator("[data-tauri-drag-region]").first();
const recentThumbs = (page: Page) => page.getByRole("region", { name: "Recenti" }).locator("img");

/** La Scrivania con i dati fissi dell'archivio, miniature caricate (come in e2e/dark.spec.ts) */
async function openDesk(page: Page) {
  await page.clock.setFixedTime(SCAN_NOW);
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  const thumbs = recentThumbs(page);
  await expect(thumbs).toHaveCount(3);
  for (const img of await thumbs.all()) {
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  }
  await page.mouse.move(1100, 700);
}

test("sistema: font Bricolage Grotesque", async ({ page }) => {
  // Le risposte del file del font, registrate prima di aprire la Scrivania
  const fontStatuses: number[] = [];
  page.on("response", (res) => {
    if (new URL(res.url()).pathname === FONT_URL) fontStatuses.push(res.status());
  });

  await openDesk(page);
  await page.evaluate(() => document.fonts.ready);

  const family = await page.locator("body").evaluate((b) => getComputedStyle(b).fontFamily);
  expect(family.split(",")[0].trim().replace(/["']/g, ""), `famiglia di body: ${family}`).toBe(FONT);

  const font = await page.evaluate(
    (name) => ({
      // check() da solo è vero anche quando nessuna FontFace ha quel nome
      faces: [...document.fonts].filter((f) => f.family.replace(/["']/g, "") === name).map((f) => f.status),
      check: document.fonts.check(`15px "${name}"`),
    }),
    FONT,
  );
  expect(font.faces, `una FontFace "${FONT}" caricata`).toContain("loaded");
  expect(font.check, `document.fonts.check('15px "${FONT}"')`).toBe(true);
  await expect.poll(() => fontStatuses, { message: `il font scaricato da ${FONT_URL} con stato 200` }).toContain(200);
});

test.describe("in modo chiaro", () => {
  test.use({ colorScheme: "light" });

  test("sistema: colori di base", async ({ page }) => {
    await openDesk(page);
    await expect.poll(async () => colorsOf(page.locator("body")), { message: "body in modo chiaro" }).toMatchObject({
      bg: LIGHT.zone,
      color: LIGHT.text,
    });

    const side = await colorsOf(bar(page));
    expect(side.bg, "la barra laterale ha lo sfondo chiaro Mirtillo").toBe(LIGHT.side);
    expect(side.image, "la barra laterale è piena, senza sfumatura sopra").toBe("none");

    const items = await otherNavButtons(page).all();
    expect(items.length, "le voci non scelte della barra laterale").toBeGreaterThan(0);
    for (const item of items) {
      const { color } = await colorsOf(item);
      expect(color, `voce "${await item.textContent()}"`).toBe(LIGHT.nav);
    }
  });
});

test.describe("in modo scuro", () => {
  test.use({ colorScheme: "dark" });

  test("sistema: colori scuri", async ({ page }) => {
    await openDesk(page);
    await expect.poll(async () => colorsOf(page.locator("body")), { message: "body in modo scuro" }).toMatchObject({
      bg: DARK.zone,
      color: DARK.text,
    });

    const side = await colorsOf(bar(page));
    expect(side.bg, "la barra laterale scura").toBe(DARK.side);
    expect(side.image, "la barra laterale è piena, senza sfumatura sopra").toBe("none");

    await expect(titleBar(page)).toBeAttached();
    expect((await colorsOf(titleBar(page))).bg, "la barra del titolo scura").toBe(DARK.titleBar);

    for (const img of await recentThumbs(page).all()) {
      const sheet = await img.evaluate((i) => getComputedStyle(i.parentElement as HTMLElement).backgroundColor);
      expect(hexOf(sheet), "il foglio della miniatura resta bianco al buio").toBe("#FFFFFF");
    }
  });
});
