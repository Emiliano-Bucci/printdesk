// T13: il foglio da comporre si apre dalla Scrivania, dai Recenti e dall'editor; i Recenti a schede larghe.
import type { Page } from "@playwright/test";
import { PRINTS_NOW } from "../src/e2e/scenarios";
import type { Placed } from "../src/lib/composition";
import { barButton, composeInput, composePanel, composeTile, elementsOf, expectDrawn, openCompose, pagesDialog, PHOTO, placeMm, sheetStrip, theSheet } from "./aiuti/componi";
import { crookedSheet, cropPanel, openCrop } from "./aiuti/ritaglio";
import { printRejectedAtSheet } from "./aiuti/scrivania";
import { cancelRun, rejectSheet, resumeRun, runPanel, runTitle } from "./aiuti/stampa";
import { editorTitle, expect, expectBackendHealthy, goTo, holdJobs, makePdf, openApp, openPrint, printButton, printTile, sentPages, test, zoneWord } from "./fixtures";

const NAME = "Foglio senza titolo";
const compose = (page: Page) => page.getByRole("main", { name: "Componi un foglio" });
const close = (page: Page) => page.getByRole("button", { name: "Chiudi", exact: true });
const recents = (page: Page) => page.getByRole("region", { name: "Recenti" });
const composeButton = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("button", { name: "Componi" });
const printSheet = (page: Page) => composePanel(page).getByRole("button", { name: "Stampa il foglio", exact: true });
/** Gli elementi salvati dell'ultima composizione, foglio per foglio */
const savedPages = (page: Page) =>
  page.evaluate(() => {
    const all = Object.values(window.__e2e.compositions);
    return all[all.length - 1]?.composition.sheets.map((s) => (s.elements as unknown as Placed[]).map((e) => [e.page, e.angle]));
  });
const deliver = (page: Page, pages = 1) =>
  page.evaluate((base64) => window.__e2e.deliver([{ fileName: "ricevuta.pdf", mime: "application/pdf", base64 }]), makePdf(pages).toString("base64"));

test.describe("componi: dalla Scrivania", () => {
  test("la scheda apre un foglio vuoto, e dai Recenti si riapre quello salvato", async ({ page }) => {
    await openCompose(page);
    await expect(elementsOf(page)).toHaveCount(0);
    await close(page).click();
    await expect(composeTile(page)).toBeFocused();
    await expect(recents(page).getByRole("listitem")).toHaveCount(0);

    await composeTile(page).click();
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await close(page).click();
    const open = recents(page).getByRole("button", { name: `Apri ${NAME}` });
    await expect(recents(page).getByRole("listitem")).toContainText("1 foglio composto · oggi alle");
    await open.click();
    await expect(compose(page)).toBeVisible();
    await expectDrawn(page, 1);
    await close(page).click();
    await expect(open).toBeFocused();

    // La scheda apre sempre un foglio nuovo
    await composeTile(page).click();
    await expect(compose(page)).toBeVisible();
    await expect(elementsOf(page)).toHaveCount(0);
    await expectBackendHealthy(page);
  });

  test("durante la stampa di un foglio porta lì; finita, ne apre uno nuovo senza il suo risultato", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await holdJobs(page, true);
    await printSheet(page).click();
    await expect(runTitle(page, "Stampa in corso")).toBeVisible({ timeout: 10_000 });
    await close(page).click();
    await composeTile(page).click();
    await expect(runTitle(page, "Stampa in corso")).toBeVisible();

    await close(page).click();
    await holdJobs(page, false);
    await expect.poll(async () => (await sentPages(page)).length).toBe(1);
    await expect(zoneWord(page)).not.toHaveText(/in corso|^Stampa Foglio/, { timeout: 15_000 });
    await composeTile(page).click();
    await expect(elementsOf(page)).toHaveCount(0);
    await expect(runTitle(page, "Stampa finita")).toHaveCount(0);
    await expect(composePanel(page).getByRole("heading", { name: "Foglio e stampa" })).toBeVisible();
  });

  test("con la stampa di un foglio da riprendere porta lì, senza perderla", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
    await expect(elementsOf(page)).toHaveCount(0);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await rejectSheet(page, 2);
    await composePanel(page).getByRole("button", { name: "Stampa 2 fogli", exact: true }).click();
    await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
    await close(page).click();
    await composeTile(page).click();
    await expect(runTitle(page, "Stampa non riuscita")).toBeVisible();
    await expect(resumeRun(page, "Riprendi dal foglio 2")).toBeEnabled();
  });

  test("una stampa dell'editor da riprendere resta, e il foglio dice che stampando si perde", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta");
    await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
    const resume = page.getByRole("button", { name: "Riprendi dal foglio 2" });
    await expect(resume).toBeVisible();
    await composeTile(page).click();
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await expect(composePanel(page)).toContainText("Stampando il foglio non potrai più riprendere la stampa di relazione.pdf.");
    await close(page).click();
    await expect(resume).toBeVisible();
  });

  test("un documento arrivato dal Mac si mette sul foglio, o si apre chiudendolo", async ({ page }) => {
    await openCompose(page);
    await deliver(page);
    const place = composePanel(page).getByRole("button", { name: "Mettilo su questo foglio" });
    await expect(composePanel(page)).toContainText("È arrivato un documento dal Mac. Si apre quando chiudi il foglio.");
    await place.click();
    await expectDrawn(page, 1);
    await expect(place).toHaveCount(0);

    // Annullata la scelta delle pagine, il documento aspetta ancora
    await deliver(page, 3);
    await place.click();
    await pagesDialog(page).getByRole("button", { name: "Annulla" }).click();
    await expect(pagesDialog(page)).toHaveCount(0);
    await expect(place).toBeEnabled();
    await expect(elementsOf(page)).toHaveCount(1);
    await close(page).click();
    await expect(editorTitle(page, "ricevuta.pdf")).toBeVisible();
  });
});

test.describe("componi: dall'editor", () => {
  test("le pagine non escluse, girate come nell'anteprima; chiudendo si torna al documento", async ({ page }) => {
    await openPrint(page);
    const pages = page.getByRole("main").getByRole("region", { name: "Pagine" });
    await pages.getByRole("checkbox", { name: "Stampa la pagina 1" }).uncheck();
    await pages.getByRole("button", { name: /^Mostra la pagina 3/ }).click();
    await page.getByRole("button", { name: "Ruota a destra" }).click();
    await composeButton(page).click();

    // Sono già scelte: resta da dire come metterle
    const asked = pagesDialog(page).getByRole("checkbox");
    await expect(asked).toHaveCount(2);
    await expect(pagesDialog(page).getByRole("checkbox", { name: "Pagina 2" })).toBeChecked();
    await expect(pagesDialog(page).getByRole("checkbox", { name: "Pagina 3" })).toBeChecked();
    await pagesDialog(page).getByRole("button", { name: "Metti 2 pagine" }).click();
    await expectDrawn(page, 2);
    await expect.poll(() => savedPages(page)).toEqual([[[2, 0], [3, 90]]]);

    await close(page).click();
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expect(composeButton(page)).toBeFocused();
    await expect(pages.getByRole("checkbox", { name: "Stampa la pagina 1" })).not.toBeChecked();
    // E chiudendo anche il documento si torna a chi l'aveva aperto
    await close(page).click();
    await expect(printTile(page)).toBeFocused();
    await expectBackendHealthy(page);
  });

  test("una pagina sola va subito sul foglio, ritagliata", async ({ page }) => {
    await openPrint(page, { file: crookedSheet() });
    await openCrop(page);
    await cropPanel(page).getByRole("button", { name: "Applica" }).click();
    await expect(composeButton(page)).toBeEnabled({ timeout: 10_000 });
    await composeButton(page).click();
    await expectDrawn(page, 1);
    await expect(pagesDialog(page)).toHaveCount(0);
    // 208 × 295 mm rimpiccioliti nei margini: senza ritaglio sarebbero 230 × 315, con altre proporzioni
    const { width, height } = await placeMm(page, /./, 210);
    expect(width / height).toBeCloseTo(208 / 295, 1);
    expect(Math.abs(width / height - 230 / 315)).toBeGreaterThan(0.01);
    await expect(theSheet(page)).toBeVisible();
  });

  const question = (page: Page) => page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });
  /** Un foglio ritagliato e non salvato, portato sul foglio da comporre */
  async function composeCropped(page: Page) {
    await openCrop(page);
    await cropPanel(page).getByRole("button", { name: "Applica" }).click();
    await expect(composeButton(page)).toBeEnabled({ timeout: 10_000 });
    await composeButton(page).click();
    await expectDrawn(page, 1);
  }

  test("la stampa del foglio non conta come stampa del ritaglio: chiudendo il documento si chiede ancora", async ({ page }) => {
    await openPrint(page, { file: crookedSheet() });
    await openCrop(page);
    await cropPanel(page).getByRole("button", { name: "Applica" }).click();
    await expect(composeButton(page)).toBeEnabled({ timeout: 10_000 });
    // Annullata, la stampa del documento non salva il ritaglio
    await holdJobs(page, true);
    await printButton(page).click();
    await cancelRun(page).click();
    await expect(runTitle(page, "Stampa annullata")).toBeVisible({ timeout: 10_000 });
    await holdJobs(page, false);
    await runPanel(page).getByRole("button", { name: "Torna alle opzioni", exact: true }).click();

    await composeButton(page).click();
    await expectDrawn(page, 1);
    await printSheet(page).click();
    await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 10_000 });
    await close(page).click();
    await expect(editorTitle(page, "foglio.jpg")).toBeVisible();
    await close(page).click();
    await expect(question(page)).toBeVisible();
    await question(page).getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(editorTitle(page, "foglio.jpg")).toBeVisible();
  });

  test("chiudere il foglio mentre si stampa chiede, se il documento ha un ritaglio non salvato", async ({ page }) => {
    await openPrint(page, { file: crookedSheet() });
    await composeCropped(page);
    await holdJobs(page, true);
    await printSheet(page).click();
    await expect(cancelRun(page)).toBeVisible();
    await close(page).click();
    await expect(question(page)).toContainText("Il ritaglio del documento di partenza non è salvato");
    await page.keyboard.press("Escape");
    await expect(question(page)).toHaveCount(0);
    await expect(close(page)).toBeFocused();

    // Finita la stampa la domanda se ne va da sola, e Chiudi riporta al documento con il suo ritaglio
    await close(page).click();
    await expect(question(page)).toBeVisible();
    await holdJobs(page, false);
    await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 10_000 });
    await expect(question(page)).toHaveCount(0);
    await close(page).click();
    await expect(editorTitle(page, "foglio.jpg")).toBeVisible();
    await expectBackendHealthy(page);
  });

  test("eliminare il foglio con la stampa da riprendere riporta al documento, con il suo ritaglio", async ({ page }) => {
    await openPrint(page, { file: crookedSheet() });
    await composeCropped(page);
    await rejectSheet(page, 1);
    await printSheet(page).click();
    await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
    await barButton(page, "Elimina").click();
    await page.getByRole("alertdialog", { name: "Spostare nel Cestino?" }).getByRole("button", { name: "Sposta nel Cestino" }).click();
    await expect(editorTitle(page, "foglio.jpg")).toBeVisible();
    await close(page).click();
    await expect(question(page)).toContainText("ritaglio non è salvato");
  });

  test("a stampa in corso si può chiudere lo stesso, e senza ritaglio non si chiede", async ({ page }) => {
    await openPrint(page, { file: crookedSheet() });
    await composeCropped(page);
    await holdJobs(page, true);
    await printSheet(page).click();
    await close(page).click();
    await question(page).getByRole("button", { name: "Chiudi senza salvare" }).click();
    await expect(composeTile(page)).toBeVisible();
    // Riaperto dalla Scrivania il foglio non ha più un documento dietro
    await composeTile(page).click();
    await expect(cancelRun(page)).toBeVisible();
    await close(page).click();
    await expect(composeTile(page)).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await holdJobs(page, false);
  });
});

test("componi: recenti a schede larghe", async ({ page }) => {
  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const long = "Contratto di affitto della casa al lago, con gli allegati e le ricevute della caparra";
  await page.evaluate((name) => {
    const entry = window.__e2e.archive.find((e) => e.name === "Bolletta luce")!;
    Object.assign(entry, { name, files: [`${name}.pdf`] });
  }, long);
  await goTo(page, "Documenti");
  await goTo(page, "Scrivania");

  const cards = recents(page).getByRole("listitem");
  await expect(cards).toHaveCount(4);
  const boxes = await Promise.all([0, 1, 2, 3].map(async (i) => (await cards.nth(i).boundingBox())!));
  expect(boxes[1].y).toBe(boxes[0].y);
  expect(boxes[3].y).toBe(boxes[2].y);
  expect(boxes[2].x).toBe(boxes[0].x);
  expect(boxes[2].y).toBeGreaterThan(boxes[0].y + boxes[0].height);
  // I pulsanti dentro il bordo, anche nella finestra più stretta
  await page.setViewportSize({ width: 960, height: 640 });
  for (const card of await cards.all()) {
    const box = (await card.boundingBox())!;
    for (const button of await card.getByRole("button").all()) {
      const b = (await button.boundingBox())!;
      expect(b.x).toBeGreaterThan(box.x);
      expect(b.x + b.width).toBeLessThan(box.x + box.width);
      expect(b.y + b.height).toBeLessThan(box.y + box.height);
    }
  }
  // Il nome va a capo una volta, poi si taglia: intero sta nel title
  const name = cards.nth(2).getByTitle(`${long}.pdf`).first();
  const lines = await name.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
  expect(Math.round(lines)).toBe(2);
});
