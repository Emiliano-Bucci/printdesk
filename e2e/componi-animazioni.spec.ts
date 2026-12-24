// T14: menu, finestre e selezione del foglio si muovono con react-spring; trascinando l'elemento segue il mouse.
import type { Page } from "@playwright/test";
import { addButton, addFrom, composeInput, documentsDialog, expectDrawn, openCompose, PHOTO, theSheet, elementAction } from "./aiuti/componi";
import { cropHandle } from "./aiuti/componi-schermate";
import { expectMoves, expectStill, type Piece } from "./aiuti/movimento";
import { expect, test } from "./fixtures";

test.describe.configure({ timeout: 90_000 });

const photo = (page: Page) => theSheet(page).getByRole("button", { name: "Scegli mare.png" });

const PIECES: Piece[] = [
  { name: "menu Aggiungi", selector: "[role=menu]", open: (p) => addButton(p).click(), close: (p) => p.keyboard.press("Escape") },
  {
    name: "scelta del documento",
    selector: "div:has(> [role=dialog][aria-modal=true])",
    open: (p) => addFrom(p, "Un documento"),
    close: (p) => documentsDialog(p).getByRole("button", { name: "Annulla", exact: true }).click(),
  },
  { name: "selezione", selector: "[data-selection]", open: (p) => photo(p).click(), close: (p) => p.keyboard.press("Escape") },
];
/** La cornice del ritaglio: si apre dall'elemento scelto */
const CROP: Piece = { name: "ritaglio", selector: "[data-crop-layer]", open: (p) => elementAction(p, "Ritaglia"), close: (p) => p.keyboard.press("Escape") };

async function sheetWithPhoto(page: Page) {
  await openCompose(page, { motion: true });
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-selection]")).toHaveCount(0);
}

test.describe("componi: animazioni", () => {
  test("menu, finestra e selezione entrano ed escono", async ({ page }) => {
    await sheetWithPhoto(page);
    for (const piece of PIECES) await test.step(piece.name, () => expectMoves(page, piece));
    await photo(page).click();
    await test.step(CROP.name, () => expectMoves(page, CROP));
  });

  test("con meno movimento appaiono e spariscono subito", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sheetWithPhoto(page);
    for (const piece of PIECES) await test.step(piece.name, () => expectStill(page, piece));
    await photo(page).click();
    await test.step(CROP.name, () => expectStill(page, CROP));
  });

  test("trascinando, l'elemento e il suo bordo sono sotto il mouse già al fotogramma dopo", async ({ page }) => {
    await sheetWithPhoto(page);
    const box = (await photo(page).boundingBox())!;
    // Su un pixel intero: WebKit dà le posizioni del mouse intere
    const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    // Con Cmd non si aggancia alle guide
    await page.keyboard.down("Meta");
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.evaluate(({ x, y }) => {
      const late: number[] = [];
      Object.assign(window, { __late: late });
      const canvas = document.querySelector("[data-sheet] canvas")!;
      const middle = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      };
      const start = middle(canvas);
      document.addEventListener("pointermove", (e) => {
        // Quello che questo fotogramma sta per disegnare
        requestAnimationFrame(() => {
          const to = { x: start.x + e.clientX - x, y: start.y + e.clientY - y };
          for (const el of [canvas, document.querySelector("[data-selbox]")!]) {
            const now = middle(el);
            late.push(Math.hypot(now.x - to.x, now.y - to.y));
          }
        });
      });
    }, at);
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at.x + i * 4, at.y + i * 6);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    await page.mouse.up();
    await page.keyboard.up("Meta");
    const late = await page.evaluate(() => (window as unknown as { __late: number[] }).__late);
    expect(late.length).toBeGreaterThanOrEqual(40);
    expect(Math.max(...late), "pixel di ritardo").toBeLessThan(1);
  });

  test("ritagliando, il lato è sotto il mouse già al fotogramma dopo", async ({ page }) => {
    await sheetWithPhoto(page);
    await photo(page).click();
    await elementAction(page, "Ritaglia");
    const side = cropHandle(page, "1,0");
    const box = (await side.boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.evaluate((x) => {
      const late: number[] = [];
      Object.assign(window, { __late: late });
      const el = document.querySelector('[data-crop-handle="1,0"]')!;
      const middle = () => el.getBoundingClientRect().x + el.getBoundingClientRect().width / 2;
      const start = middle();
      document.addEventListener("pointermove", (e) => requestAnimationFrame(() => late.push(Math.abs(middle() - (start + e.clientX - x)))));
    }, at.x);
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at.x - i * 3, at.y);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    await page.mouse.up();
    const late = await page.evaluate(() => (window as unknown as { __late: number[] }).__late);
    expect(late.length).toBeGreaterThanOrEqual(20);
    expect(Math.max(...late), "pixel di ritardo").toBeLessThan(1);
  });
});
