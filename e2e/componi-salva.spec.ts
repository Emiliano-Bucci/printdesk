// T12: il foglio si salva da solo in Documenti, si riapre modificabile, e se non si riesce a salvarlo non va perso.
import type { Page } from "@playwright/test";
import { composeInput, composePanel, elementsOf, expectDrawn, holdCapabilities, holdCommand, openCompose, paperButton, PHOTO, placeMm, sheetStage, sheetStrip, sheetThumbs, theSheet } from "./aiuti/componi";
import { docCard, docPanel, expect, expectBackendHealthy, goTo, makePdf, test } from "./fixtures";

const NAME = "Foglio senza titolo";
const compose = (page: Page) => page.getByRole("main", { name: "Componi un foglio" });
const head = (page: Page) => compose(page).locator("[data-titlebar]");
const close = (page: Page) => page.getByRole("button", { name: "Chiudi", exact: true });
const question = (page: Page) => page.getByRole("alertdialog", { name: "Il foglio non è salvato" });
const element = (page: Page) => theSheet(page).getByRole("button", { name: "Scegli mare.png" });
const fieldOf = (page: Page, label: string) => composePanel(page).getByLabel(new RegExp(`^${label},`));
const onDesk = (page: Page) => expect(page.getByRole("heading", { name: "Recenti" })).toBeVisible();

/** Quante composizioni ci sono nell'archivio, e gli elementi per foglio dell'ultima */
const saved = (page: Page) =>
  page.evaluate(() => {
    const all = Object.values(window.__e2e.compositions);
    const last = all[all.length - 1];
    return { count: all.length, elements: last?.composition.sheets.map((s) => s.elements.length), files: last?.sources.map((s) => s.fileName) };
  });
const failSaving = (page: Page, message: string | null) =>
  page.evaluate((m) => void (window.__e2e.compositionError = m === null ? null : { kind: "archive", message: m }), message);

async function setLeft(page: Page, mm: string) {
  await fieldOf(page, "Da sinistra").fill(mm);
  await fieldOf(page, "Da sinistra").press("Enter");
}

async function reopen(page: Page, name = NAME) {
  await goTo(page, "Documenti");
  await docCard(page, name).click();
  await docPanel(page).getByRole("button", { name: "Apri" }).click();
  await expect(compose(page)).toBeVisible();
}

test("componi: salva e riapri", async ({ page }) => {
  await openCompose(page);
  await expect(head(page)).toContainText("1 foglio, A4");
  await expect(head(page)).not.toContainText("salva");
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await expect(head(page)).toContainText("1 foglio, A4, salvato", { timeout: 1500 });
  expect(await saved(page)).toEqual({ count: 1, elements: [1], files: ["mare.png"] });

  // Un secondo foglio, con un PDF, e subito dopo Chiudi: si salva prima di lasciarlo
  await element(page).click();
  await setLeft(page, "20");
  await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
  await composeInput(page).setInputFiles({ name: "uno.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
  await expectDrawn(page, 1);
  await close(page).click();
  await onDesk(page);
  expect(await saved(page)).toEqual({ count: 1, elements: [1, 1], files: ["mare.png", "uno.pdf"] });

  await goTo(page, "Documenti");
  await docCard(page, NAME).click();
  await expect(docPanel(page)).toContainText("Modificato oggi");
  await expect(docPanel(page).getByRole("button", { name: "Condividi" })).toHaveCount(0);
  await docPanel(page).getByRole("button", { name: "Rinomina" }).click();
  await docPanel(page).getByLabel("Nome").fill("Inviti");
  await docPanel(page).getByLabel("Nome").press("Enter");
  await docPanel(page).getByRole("button", { name: "Apri" }).click();

  await expect(head(page)).toContainText("Inviti");
  await expect(head(page)).toContainText("2 fogli, A4, salvato");
  await expect(sheetThumbs(page)).toHaveCount(2);
  await expectDrawn(page, 1);
  expect((await placeMm(page, "mare.png", 210)).x).toBeCloseTo(20, 0);
  // Ancora spostabile, e si salva nello stesso documento
  await element(page).click();
  await setLeft(page, "50");
  await expect.poll(async () => (await placeMm(page, "mare.png", 210)).x).toBeCloseTo(50, 0);
  await expect(head(page)).toContainText("salvato", { timeout: 1500 });
  expect((await saved(page)).count).toBe(1);
  // Chiudi torna alla Scrivania, come dall'editor
  await close(page).click();
  await onDesk(page);
  await expectBackendHealthy(page);
});

test("componi: salvataggio non riuscito", async ({ page }) => {
  await openCompose(page);
  await failSaving(page, "disco pieno");
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await element(page).click();
  const band = sheetStage(page).getByRole("alert", { name: "Non ho salvato in Documenti" });
  await expect(band).toContainText("Il motivo: disco pieno.");
  await expect(head(page)).toContainText("non salvato");

  // Chiudendo si chiede: Esc resta sul foglio, con quello che c'era
  await close(page).click();
  await expect(question(page)).toBeFocused();
  await expect(question(page)).toContainText("disco pieno");
  // I tasti sono della finestra: l'elemento scelto resta
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await expect(question(page)).toBeHidden();
  await expect(theSheet(page)).toBeFocused();
  await expect(elementsOf(page)).toHaveCount(1);

  // Alla modifica dopo riprova da solo
  await failSaving(page, null);
  await element(page).click();
  await setLeft(page, "20");
  await expect(head(page)).toContainText("A4, salvato");
  await expect(band).toBeHidden();
  expect((await saved(page)).count).toBe(1);

  // Di nuovo, e Riprova dalla finestra salva e chiude
  await failSaving(page, "disco pieno");
  await setLeft(page, "40");
  await close(page).click();
  await question(page).getByRole("button", { name: "Riprova" }).click();
  await expect(question(page).getByRole("button", { name: "Riprova" })).toBeEnabled();
  await failSaving(page, null);
  await question(page).getByRole("button", { name: "Riprova" }).click();
  await onDesk(page);
  await reopen(page);
  await expectDrawn(page, 1);
  expect((await placeMm(page, "mare.png", 210)).x).toBeCloseTo(40, 0);

  // Senza salvare: resta la versione di prima
  await failSaving(page, "disco pieno");
  await element(page).click();
  await setLeft(page, "80");
  await close(page).click();
  await question(page).getByRole("button", { name: "Chiudi senza salvare" }).click();
  await onDesk(page);
  await reopen(page);
  await expectDrawn(page, 1);
  expect((await placeMm(page, "mare.png", 210)).x).toBeCloseTo(40, 0);
  await expectBackendHealthy(page);
});

test("componi: Chiudi aspetta il salvataggio, e se intanto si resta non chiude", async ({ page }) => {
  const letSave = await holdCommand(page, "save_composition");
  await openCompose(page);
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await close(page).click();
  await expect(head(page)).toContainText("salvo e chiudo");
  await letSave();
  await onDesk(page);
  expect((await saved(page)).count).toBe(1);
});

test("componi: scelto di restare mentre riprova, il foglio non si chiude", async ({ page }) => {
  await openCompose(page);
  await failSaving(page, "disco pieno");
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await close(page).click();
  await expect(question(page)).toBeFocused();
  // Il prossimo salvataggio si ferma finché non si dice
  await page.evaluate(() => {
    const w = window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, ...rest: unknown[]) => Promise<unknown> }; letGo: () => void };
    const real = w.__TAURI_INTERNALS__.invoke;
    const gate = new Promise<void>((resolve) => (w.letGo = resolve));
    w.__TAURI_INTERNALS__.invoke = async (cmd, ...rest) => {
      if (cmd === "save_composition") await gate;
      return real(cmd, ...rest);
    };
    window.__e2e.compositionError = null;
  });
  await question(page).getByRole("button", { name: "Riprova" }).click();
  await question(page).getByRole("button", { name: "Resta sul foglio" }).click();
  await expect(question(page)).toBeHidden();
  await page.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
  await expect(head(page)).toContainText("A4, salvato");
  await expect(elementsOf(page)).toHaveCount(1);
  await expect(compose(page)).toBeVisible();
});

test("componi: un foglio mai riempito non si salva", async ({ page }) => {
  await openCompose(page);
  await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
  await expect(sheetThumbs(page)).toHaveCount(2);
  await close(page).click();
  await onDesk(page);
  expect((await saved(page)).count).toBe(0);
});

test("componi: riaperto porta la sua carta, senza cambiare quella delle impostazioni", async ({ page }) => {
  await openCompose(page);
  const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.printSettings") ?? "{}").media as string | undefined);
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await expect(head(page)).toContainText("salvato");
  await close(page).click();
  await onDesk(page);
  // Come se fosse stata fatta su un A5
  await page.evaluate(() => {
    const [c] = Object.values(window.__e2e.compositions);
    (c.composition as unknown as { paper: object }).paper = { media: "iso_a5_148x210mm", width: 148, height: 210 };
  });
  const before = await settings();
  await reopen(page);
  await expect(paperButton(page)).toContainText("A5");
  await expect(head(page)).toContainText("1 foglio, A5, salvato");
  expect(await settings()).toBe(before);
});

test("componi: la carta delle impostazioni arrivata dopo il primo salvataggio si salva anche lei", async ({ page }) => {
  const letCapabilities = await holdCapabilities(page);
  await page.addInitScript(() => localStorage.setItem("printdesk.printSettings", JSON.stringify({ media: "iso_a5_148x210mm" })));
  await openCompose(page, { waiting: true });
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await expect(head(page)).toContainText("salvato");
  await letCapabilities();
  await expect(paperButton(page)).toContainText("A5");
  const paper = () =>
    page.evaluate(() => (Object.values(window.__e2e.compositions)[0].composition as unknown as { paper: { media: string } }).paper.media);
  await expect.poll(paper).toBe("iso_a5_148x210mm");
});

test("componi: file spariti, Documenti dice perché e il foglio non si apre", async ({ page }) => {
  await openCompose(page);
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await close(page).click();
  await onDesk(page);
  await page.evaluate(() => window.__e2e.missingFiles.push(...Object.keys(window.__e2e.compositions)));
  await goTo(page, "Documenti");
  await docCard(page, NAME).click();
  await docPanel(page).getByRole("button", { name: "Apri" }).click();
  await expect(page.getByText("Il foglio non c'è più")).toBeVisible();
  await expect(compose(page)).toHaveCount(0);
});
