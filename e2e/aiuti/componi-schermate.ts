// Le schermate del foglio da comporre, da un foglio nuovo già aperto: le stesse per la leggibilità e le transizioni.
import type { Page } from "@playwright/test";
import { expect, makePdf } from "../fixtures";
import { addButton, addFrom, composeInput, composePanel, documentsDialog, expectDrawn, openScan, pagesDialog, PHOTO, placePhoto, putOnGlass, scanDialog, scanNow, sheetStrip, sheetThumbs, theSheet } from "./componi";

export async function openAddMenu(page: Page) {
  await addButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveCount(3);
}

export const choosePhoto = (page: Page) => placePhoto(page, { left: "30", top: "60" });

/** Una foto girata di 12°: c'è anche «Raddrizza» */
export async function turnPhoto(page: Page) {
  await choosePhoto(page);
  const angle = composePanel(page).getByLabel(/^Rotazione,/);
  await angle.fill("12");
  await angle.press("Enter");
  await expect(composePanel(page).getByRole("button", { name: "Raddrizza" })).toBeVisible();
}

export const cropTool = (page: Page) => page.getByRole("toolbar", { name: "Il foglio" }).getByRole("button", { name: "Ritaglia", exact: true });
/** Una maniglia della cornice: da che parte sta sulla pagina non girata, per esempio "1,0" il lato a destra */
export const cropHandle = (page: Page, at: string) => page.locator(`[data-crop-handle="${at}"]`);

/** Le tavole ritaglia e ritagliata: della foto restano 110 × 80 mm, 15 mm più a destra; `applied`: il ritaglio è applicato */
export async function cropPhoto(page: Page, applied = false) {
  await choosePhoto(page);
  await cropTool(page).click();
  for (const [label, value] of [["Larghezza", "135"], ["Altezza", "80"]]) {
    const field = composePanel(page).getByLabel(new RegExp(`^${label},`));
    await field.fill(value);
    await field.press("Enter");
  }
  // Il lato sinistro si porta dentro di 25 mm, e resta 110
  await cropHandle(page, "-1,0").focus();
  for (const key of ["Shift+ArrowRight", "Shift+ArrowRight", ...Array<string>(5).fill("ArrowRight")]) await page.keyboard.press(key);
  await expect(composePanel(page).getByLabel(/^Larghezza,/)).toHaveValue("110");
  if (applied) {
    await composePanel(page).getByRole("button", { name: "Applica" }).click();
    await expect(composePanel(page).getByRole("button", { name: "Modifica il ritaglio" })).toBeVisible();
  }
}

/** Una foto che esce a destra, con la fascia */
export async function photoOutside(page: Page) {
  await placePhoto(page, { left: "69", top: "60" });
  await expect(page.getByRole("alert")).toBeVisible();
}

/** Due fogli, il primo con tre foto; `chosen`: la prima è scelta */
export async function twoSheets(page: Page, chosen = false) {
  await composeInput(page).setInputFiles([PHOTO, PHOTO, PHOTO]);
  await expectDrawn(page, 3);
  await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await sheetThumbs(page).first().click();
  await expectDrawn(page, 3);
  if (chosen) await theSheet(page).getByRole("button", { name: /^Scegli mare\.png, 1 di 3/ }).click();
}

export async function askPages(page: Page) {
  await composeInput(page).setInputFiles({ name: "ricette.pdf", mimeType: "application/pdf", buffer: makePdf(6) });
  for (const n of [2, 5]) await pagesDialog(page).getByRole("checkbox", { name: `Pagina ${n}` }).click();
  await expect(pagesDialog(page)).toContainText("2 pagine scelte su 6");
}

export async function askDocument(page: Page) {
  await addFrom(page, "Un documento");
  await expect(documentsDialog(page).getByRole("button", { name: /pagine$/ })).toHaveCount(3);
}

/** Una scansione arrivata, con i bordi trovati */
export async function scanSheet(page: Page) {
  await openScan(page);
  await putOnGlass(page, [{ width: 119, height: 166, cx: 65, cy: 90 }]);
  await scanNow(page).click();
  await expect(scanDialog(page).getByRole("status")).toContainText("Bordi trovati");
}
