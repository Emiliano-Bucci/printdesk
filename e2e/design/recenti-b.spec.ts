// T13: i Recenti a schede larghe, contro recenti/b e recenti/b-scuro (design/proposte-ux/recenti). I documenti della
// tavola non sono quelli delle prove: si confrontano posto e misure di schede, miniature e pulsanti, e i colori.
import type { Page } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { expect, openApp, settle, test, zoneWord } from "../fixtures";
import { WINDOW } from "../aiuti/design";

/** Posto e colori delle quattro schede, uguali per la tavola e per l'app */
const readCards = (page: Page, card: string, buttons: string) =>
  page.locator(card).evaluateAll(
    (cards, buttons) => {
      const win = (document.querySelector(".win") ?? document.documentElement).getBoundingClientRect();
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return [r.x - win.x, r.y - win.y, r.width, r.height].map(Math.round);
      };
      return cards.map((el) => {
        const [preview, text] = el.children;
        const style = getComputedStyle(el);
        return {
          card: box(el),
          preview: box(preview),
          heights: [...text.querySelectorAll(buttons)].map((b) => box(b)[3]),
          buttonsAt: box(text.querySelector(buttons)!).slice(0, 2),
          background: style.backgroundColor,
          previewBackground: getComputedStyle(preview).backgroundColor,
          name: getComputedStyle(text.querySelector("b")!).fontSize,
        };
      });
    },
    buttons,
  );

for (const colorScheme of ["light", "dark"] as const) {
  const board = colorScheme === "dark" ? "recenti/b-scuro" : "recenti/b";
  test.describe(colorScheme, () => {
    test.use({ colorScheme });
    test(`${board}: posto, misure e colori delle schede`, async ({ page, browser }) => {
      const drawing = await browser.newPage({ viewport: WINDOW, deviceScaleFactor: 1 });
      await drawing.goto(pathToFileURL(new URL(`../../design/proposte-ux/${board}.html`, import.meta.url).pathname).href);
      await drawing.evaluate(() => document.fonts.ready);
      const drawn = await readCards(drawing, ".rc", ".btn");
      await drawing.close();
      expect(drawn).toHaveLength(4);

      await page.clock.setFixedTime(PRINTS_NOW);
      await openApp(page, { scenario: "documenti-stampe" });
      await expect(zoneWord(page)).toHaveText("Pronta");
      await expect(page.getByRole("region", { name: "Recenti" }).locator("img")).toHaveCount(4);
      await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
      await settle(page);
      const cards = await readCards(page, 'section[aria-labelledby="recenti"] li', "button");
      // La prima è una stampa e la seconda una scansione, come nella tavola; delle altre due si guarda il resto
      const rest = (all: typeof cards) => all.map(({ heights, ...card }, i) => (i < 2 ? { ...card, heights } : card));
      expect(rest(cards)).toEqual(rest(drawn));
    });
  });
}
