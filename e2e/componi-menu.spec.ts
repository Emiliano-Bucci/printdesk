// La barra del foglio e i menu a tre puntini (T28 e T29 di docs/plans/barra-foglio.md).
import type { Page } from "@playwright/test";
import conf from "../src-tauri/tauri.conf.json" with { type: "json" };
import { barButton, composeInput, composePanel, elementDots, elementsOf, expectDrawn, menuAction, openCompose, PHOTO, placePhoto, sheetBar, sheetDots, sheetThumbs, theSheet } from "./aiuti/componi";
import { twoSheets } from "./aiuti/componi-schermate";
import { docCard, docPanel, expect, openApp, test } from "./fixtures";

const field = (page: Page, label: string) => composePanel(page).getByLabel(new RegExp(`^${label},`));
const menu = (page: Page) => page.getByRole("menu");

/** Dentro la finestra, e sopra a tutto: al suo centro c'è lui */
async function expectReachable(page: Page, locator: ReturnType<Page["locator"]>) {
  const [box, view] = [(await locator.boundingBox())!, page.viewportSize()!];
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  expect(
    await locator.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    }),
  ).toBe(true);
}

test("versione: quella dell'app, sulla Scrivania e nel foglio, senza coprire la pillola", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await openApp(page);
  const shown = page.getByText(`Versione ${conf.version}`, { exact: true });
  const pill = page.getByRole("button", { name: /^Stato della stampante/ });
  const apart = async () => {
    const [v, p] = [(await shown.boundingBox())!, (await pill.boundingBox())!];
    expect(v.x).toBeGreaterThan(p.x + p.width);
    expect(v.x + v.width).toBeLessThanOrEqual(960);
  };
  await expect(shown).toBeVisible();
  await apart();
  await page.getByRole("button", { name: /^Componi un foglio/ }).click();
  await expect(sheetBar(page)).toBeVisible();
  await expect(shown).toBeVisible();
  await apart();
});

test("barra del foglio: comandi con il testo, a finestra stretta non si sovrappongono", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await openCompose(page);
  for (const name of ["Annulla", "Ripeti", "Elimina"]) await expect(barButton(page, name)).toBeDisabled();
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await expect(barButton(page, "Annulla")).toBeEnabled();
  await expect(barButton(page, "Elimina")).toBeEnabled();
  const boxes = [];
  for (const item of [barButton(page, "Chiudi"), barButton(page, "Aggiungi"), barButton(page, "Annulla"), barButton(page, "Ripeti"), sheetBar(page).getByRole("heading"), barButton(page, "Elimina")]) {
    boxes.push((await item.boundingBox())!);
  }
  for (let i = 1; i < boxes.length; i++) expect(boxes[i].x).toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width);
  expect(boxes[boxes.length - 1].x + boxes[boxes.length - 1].width).toBeLessThanOrEqual(960);
});

test("barra del foglio: nomi lunghi, si accorciano e i comandi restano interi", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await openCompose(page);
  await composeInput(page).setInputFiles(PHOTO);
  await expect(sheetBar(page)).toContainText("salvato");
  await barButton(page, "Chiudi").click();
  await page.getByRole("button", { name: /^Documenti/ }).first().click();
  await docCard(page, "Foglio senza titolo").click();
  const doc = docPanel(page);
  await doc.getByRole("button", { name: "Rinomina" }).click();
  // Il più lungo che si può dare
  const long = "M".repeat(80);
  await doc.getByRole("textbox").fill(long);
  await doc.getByRole("textbox").press("Enter");
  await doc.getByRole("button", { name: "Apri" }).click();
  const title = sheetBar(page).getByRole("heading", { name: long });
  await expect(title).toHaveAttribute("title", long);
  const [ripeti, name, elimina] = [(await barButton(page, "Ripeti").boundingBox())!, (await title.boundingBox())!, (await barButton(page, "Elimina").boundingBox())!];
  expect(name.x).toBeGreaterThanOrEqual(ripeti.x + ripeti.width);
  expect(name.x + name.width).toBeLessThanOrEqual(elimina.x);
  expect(elimina.x + elimina.width).toBeLessThanOrEqual(960);
});

test("menu: elemento, ogni voce ha icona e testo e fa la sua cosa", async ({ page }) => {
  await openCompose(page);
  await placePhoto(page, { left: "30", top: "60" });
  await elementDots(page).click();
  const items = page.getByRole("menuitem");
  await expect(items).toHaveText(["Ritaglia", "Gira a sinistra", "Gira a destra", "Porta avanti", "Porta dietro", "Duplica", /^Togli dal foglio/]);
  for (const item of await items.all()) await expect(item.locator("svg")).toHaveCount(1);
  // Un elemento solo: non c'è niente davanti né dietro
  await expect(menuAction(page, "Porta avanti")).toBeDisabled();
  await menuAction(page, "Gira a destra").click();
  await expect(field(page, "Rotazione")).toHaveValue("90");
  await elementDots(page).click();
  await menuAction(page, "Duplica").click();
  await expect(elementsOf(page)).toHaveCount(2);
  // Il menu è già quello della copia, con il fuoco
  await expect(elementDots(page)).toBeFocused();
  // Tolta la copia, il fuoco resta sul foglio e l'originale c'è ancora
  await elementDots(page).click();
  await menuAction(page, "Togli dal foglio").click();
  await expect(elementsOf(page)).toHaveCount(1);
  await expect(theSheet(page)).toBeFocused();
});

test("menu: da tastiera, e un clic fuori lo chiude senza togliere la scelta", async ({ page }) => {
  await openCompose(page);
  await placePhoto(page, { left: "30", top: "60" });
  await elementDots(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(menuAction(page, "Ritaglia")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(menuAction(page, "Togli dal foglio")).toBeFocused();
  // Le frecce muovono nel menu, non l'elemento
  await expect(field(page, "Da sinistra")).toHaveValue("30");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(elementDots(page)).toBeFocused();
  await elementDots(page).click();
  await expect(menu(page)).toBeVisible();
  await composePanel(page).getByText("Rotazione").first().click();
  await expect(menu(page)).toHaveCount(0);
  await expect(elementDots(page)).toBeVisible();
});

test("menu: sul bordo, piccolo, grande o girato, i tre puntini e il menu si raggiungono", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await openCompose(page);
  const cases: [width: string, left: string, top: string][] = [
    ["100", "3", "3"],
    ["100", "107", "240"],
    ["204", "3", "100"],
    ["20", "187", "284"],
    ["260", "-20", "-10"],
  ];
  await placePhoto(page, { left: "30", top: "60" });
  for (const [width, left, top] of cases) {
    for (const [label, value] of [["Larghezza", width], ["Da sinistra", left], ["Dall'alto", top]]) {
      await field(page, label).fill(value);
      await field(page, label).press("Enter");
    }
    await expectReachable(page, elementDots(page));
    // Non copre le maniglie
    for (const h of await page.locator("[data-handle]").all()) {
      const [a, b] = [(await elementDots(page).boundingBox())!, (await h.boundingBox())!];
      expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${width} ${left} ${top}`).toBe(false);
    }
    await elementDots(page).click();
    await expect(menu(page)).toBeVisible();
    await expect(menu(page)).toHaveCSS("opacity", "1");
    await expectReachable(page, menuAction(page, "Ritaglia"));
    await expectReachable(page, menuAction(page, "Togli dal foglio"));
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
  }
});

test("menu: foglio, si sposta e si elimina", async ({ page }) => {
  await openCompose(page);
  await twoSheets(page);
  await sheetDots(page, 2).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Sposta prima", "Sposta dopo", "Elimina il foglio"]);
  await expect(menuAction(page, "Sposta dopo")).toBeDisabled();
  await menuAction(page, "Sposta prima").click();
  await sheetThumbs(page).first().click();
  await expectDrawn(page, 1);
  await sheetDots(page, 1).click();
  await menuAction(page, "Elimina il foglio").click();
  await expect(sheetThumbs(page)).toHaveCount(1);
  await expectDrawn(page, 3);
  await expect(sheetDots(page, 1)).toHaveCount(0);
});
