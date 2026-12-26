// Più stampanti e il cambio, dalla pillola e dalla fascia della Scrivania (docs/plans/cambio-stampante.md).
import type { Page } from "@playwright/test";
import { BROTHER, FOUND } from "../src/e2e/scenarios/printer";
import { ENVY } from "../src/e2e/scenarios/stampanti";
import { composeInput, composePanel, expectDrawn, openCompose, PHOTO, sheetBar } from "./aiuti/componi";
import { firstSheetWaiting, rejectSheet, resumeRun, runTitle } from "./aiuti/stampa";
import { backend, editorTitle, expect, goTo, holdJobs, openApp, openMoreOptions, openPrint, pill, pillDetail, pillPanel, pillWord, printButton, sentPages, setScenario, test } from "./fixtures";

interface Saved {
  name?: string;
  found: typeof FOUND;
}
const CASA: Saved = { name: "Casa", found: FOUND };
const STUDIO: Saved = { name: "Studio", found: BROTHER };
const MARTA: Saved = { name: "Da Marta", found: ENVY };

/** Le stampanti ricordate, la prima in uso. Prima di aprire l'app; ricaricando resta quella scelta */
async function remember(page: Page, ...all: Saved[]) {
  await page.addInitScript(
    (all) => {
      if (localStorage.getItem("printdesk.printers")) return;
      localStorage.setItem("printdesk.printers", JSON.stringify(all));
      localStorage.setItem("printdesk.printer", JSON.stringify(all[0]));
    },
    all.map(({ name, found: f }) => ({
      target: { host: f.address, port: f.port, path: f.path },
      label: f.model!.replace(/^HP /, ""),
      uuid: f.uuid!.replace("urn:uuid:", ""),
      ...(name && { name }),
    })),
  );
}

const strip = (page: Page) => page.getByRole("region", { name: "Stampante in uso" });
const change = (page: Page) => page.getByRole("main").getByRole("button", { name: "Cambia stampante" });
const list = (page: Page) => page.getByRole("dialog", { name: "Cambia stampante" });
const use = (scope: ReturnType<typeof list>, name: string) => scope.getByRole("button", { name: `Usa ${name}`, exact: true });
const callsOf = async (page: Page, cmd: string) => (await backend(page, "calls")).filter((c) => c.cmd === cmd);
const hosts = async (page: Page) => (await sentPages(page)).map((p) => p.host);

/** Dalla pillola, su qualunque schermata */
async function switchTo(page: Page, name: string) {
  await pill(page).click();
  await use(pillPanel(page), name).click();
  await expect(pillPanel(page)).toHaveCount(0);
}

test.describe("stampanti", () => {
  test("stampanti: dalla fascia, si vede come stanno e si passa a un'altra", async ({ page }) => {
    await remember(page, CASA, STUDIO, MARTA);
    await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
    await expect(strip(page)).toContainText("Casa");
    await expect(strip(page)).toContainText("OfficeJet 3830");
    await expect(pillDetail(page)).toHaveText("Casa, A4 nel vassoio");
    // Finché l'elenco è chiuso non si cerca niente
    expect(await callsOf(page, "discover_printers")).toHaveLength(0);
    await change(page).click();
    const rows = list(page).getByRole("listitem");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("In uso");
    await expect(rows.nth(1)).toContainText("Brother HL-L2350DW, pronta");
    await expect(rows.nth(2)).toContainText("Envy 6000, non trovata");
    await use(list(page), "Studio").click();
    await expect(list(page)).toHaveCount(0);
    await expect(strip(page)).toContainText("Studio");
    await expect(pillWord(page)).toHaveText("Pronta");
    await expect(pillDetail(page)).toHaveText("Studio, A4 nel vassoio");
    await expect(change(page)).toBeFocused();
    // Riaperta l'app è ancora lei
    await page.reload();
    await expect(strip(page)).toContainText("Studio");
  });

  test("stampanti: dalla pillola, in ogni schermata", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
    await switchTo(page, "Studio");
    await expect(strip(page)).toContainText("Studio");
    await goTo(page, "Documenti");
    await switchTo(page, "Casa");
    await expect(pillDetail(page)).toHaveText("Casa, A4 nel vassoio");
    await expect(pill(page)).toBeFocused();
    await goTo(page, "Scrivania");
    await expect(strip(page)).toContainText("Casa");
    await pill(page).click();
    await pillPanel(page).getByRole("button", { name: "Dettagli" }).click();
    await expect(page.getByRole("complementary").getByRole("button", { name: /^Stampant/ })).toHaveAttribute("aria-current", "page");
  });

  test("stampanti: da tastiera", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
    for (const [button, panel] of [[change(page), list(page)], [pill(page), pillPanel(page)]]) {
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(panel).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(panel.getByRole("button", { name: /^Usa/ })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      await expect(button).toBeFocused();
    }
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(strip(page)).toContainText("Studio");
  });

  test("stampanti: una sola, senza nome: il modello e il suo indirizzo", async ({ page }) => {
    await openApp(page);
    await expect(strip(page)).toContainText("OfficeJet 3830");
    await expect(strip(page)).toContainText(FOUND.address);
    await expect(pillDetail(page)).toHaveText("A4 nel vassoio");
    await change(page).click();
    await expect(list(page).getByRole("listitem")).toHaveCount(1);
    await expect(list(page).getByRole("button", { name: "Aggiungi stampante" })).toBeVisible();
    expect(await callsOf(page, "discover_printers")).toHaveLength(0);
  });

  test("stampanti: su un'altra rete, si propone prima una conosciuta", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openApp(page, { scenario: "stampanti-fuori", savedPrinter: false });
    const notice = page.getByRole("region", { name: "Un'altra stampante" });
    // La Envy è trovata per prima, ma la Brother è già fra le sue
    await expect(notice).toContainText("Casa non risponde. Qui c'è Studio", { timeout: 15_000 });
    await expect(notice).toContainText("Casa resta fra le tue stampanti");
    await expect(page.getByRole("main").getByRole("button", { name: "Riprova ora" })).toHaveCount(0);
    await notice.getByRole("button", { name: "Usa questa" }).click();
    await expect(strip(page)).toContainText("Studio");
    await expect(change(page)).toBeFocused();
    await expect(pillWord(page)).toHaveText("Pronta");
    await change(page).click();
    await expect(list(page).getByRole("listitem").nth(1)).toContainText("Casa");
  });

  test("stampanti: l'elenco aperto resta se quella in uso smette di rispondere", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
    await expect(pillWord(page)).toHaveText("Pronta");
    await change(page).click();
    await expect(list(page)).toContainText(", pronta");
    await setScenario(page, "stampanti-fuori");
    await expect(pillWord(page)).toHaveText("Non risponde", { timeout: 20_000 });
    await expect(list(page)).toBeVisible();
    await use(list(page), "Studio").click();
    await expect(strip(page)).toContainText("Studio");
    await expect(list(page)).toHaveCount(0);
  });

  test("stampanti: chiuso l'elenco con Esc, il fuoco resta anche se non risponde", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
    await expect(pillWord(page)).toHaveText("Pronta");
    await change(page).click();
    await setScenario(page, "non-risponde-documenti");
    await expect(pillWord(page)).toHaveText("Non risponde", { timeout: 20_000 });
    await page.keyboard.press("Escape");
    await expect(change(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(strip(page)).toHaveCount(0);
  });

  test("stampanti: tante, l'elenco scorre dentro la finestra", async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    const more = Array.from({ length: 9 }, (_, i) => ({ name: `Ufficio ${i}`, found: { ...ENVY, address: `192.168.2.${i}`, uuid: `${ENVY.uuid}${i}` } }));
    await remember(page, CASA, ...more);
    await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
    for (const [button, panel] of [[change(page), list(page)], [pill(page), pillPanel(page)]]) {
      await button.click();
      await expect(panel).toContainText("non trovata");
      const box = (await panel.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(640);
      await panel.getByRole("button", { name: "Aggiungi stampante" }).scrollIntoViewIfNeeded();
      await expect(panel.getByRole("button", { name: "Aggiungi stampante" })).toBeInViewport();
      await page.keyboard.press("Escape");
    }
  });

  test("stampanti: su un'altra rete, una mai vista; senza nessuna resta «Riprova ora»", async ({ page }) => {
    await remember(page, CASA);
    await openApp(page, { scenario: "non-risponde-documenti", savedPrinter: false });
    const main = page.getByRole("main");
    await expect(main.getByRole("button", { name: "Riprova ora" })).toBeVisible();
    await expect(strip(page)).toHaveCount(0);
    await page.reload();
    await setScenario(page, "stampanti-fuori");
    await main.getByRole("button", { name: "Usa questa" }).click({ timeout: 15_000 });
    await expect(strip(page)).toContainText("Envy 6000");
    await expect(pillWord(page)).toHaveText("Pronta");
  });

  for (const width of [960, 1120]) {
    test(`stampanti: nomi lunghi, a ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      const long = "La stampante dello studio al secondo piano, quella vicino alla finestra grande";
      await remember(page, { ...CASA, name: long }, { ...STUDIO, name: `${long} bis` });
      await openApp(page, { scenario: "stampanti-tre", savedPrinter: false });
      await expect(pillDetail(page)).toContainText("A4 nel vassoio");
      const fits = async (part: ReturnType<typeof strip>) => {
        expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        const box = (await part.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      };
      await fits(strip(page));
      const [button, row] = [(await change(page).boundingBox())!, (await strip(page).boundingBox())!];
      expect(button.x + button.width).toBeLessThanOrEqual(row.x + row.width);
      await change(page).click();
      await expect(list(page)).toContainText(", pronta");
      await fits(list(page));
      await page.keyboard.press("Escape");
      await pill(page).click();
      await fits(pillPanel(page));
    });
  }

  test("stampanti: il lavoro resta, il documento va alla nuova con scelte valide", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openPrint(page, { scenario: "stampanti-tre", savedPrinter: false });
    await openMoreOptions(page);
    const paper = page.getByRole("combobox", { name: "Formato" });
    await paper.selectOption("om_small-photo_100x150mm");
    await switchTo(page, "Studio");
    // Lo stesso documento, su una carta che questa ha
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expect(paper).toHaveValue("iso_a4_210x297mm");
    await expect(paper.locator('option[value="om_small-photo_100x150mm"]')).toHaveCount(0);
    await printButton(page).click();
    await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
    expect(await hosts(page)).toEqual([BROTHER.address, BROTHER.address, BROTHER.address]);
    expect((await sentPages(page)).map((p) => p.options.widthHmm)).toEqual([21000, 21000, 21000]);
  });

  test("stampanti: il lavoro resta, un foglio in composizione", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openCompose(page, { scenario: "stampanti-tre", savedPrinter: false });
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await switchTo(page, "Studio");
    await expectDrawn(page, 1);
    await expect(sheetBar(page)).toBeVisible();
    await composePanel(page).getByRole("button", { name: /^Stampa il foglio/ }).click();
    await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
    expect(await hosts(page)).toEqual([BROTHER.address]);
  });

  test("stampanti: bloccato durante una stampa, con il motivo", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openPrint(page, { scenario: "stampanti-tre", savedPrinter: false });
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(firstSheetWaiting(page)).toBeVisible({ timeout: 10_000 });
    await pill(page).click();
    for (const name of ["Usa Studio", "Aggiungi stampante"]) {
      await expect(pillPanel(page).getByRole("button", { name })).toBeDisabled();
      await expect(pillPanel(page).getByRole("button", { name })).toHaveAttribute("title", "Non durante una stampa");
    }
    // Mentre stampa non si cercano le altre
    expect(await callsOf(page, "discover_printers")).toHaveLength(0);
    await holdJobs(page, false);
    await expect(use(pillPanel(page), "Studio")).toBeEnabled({ timeout: 20_000 });
  });

  test("stampanti: riprendere, solo sulla sua stampante", async ({ page }) => {
    await remember(page, CASA, STUDIO);
    await openPrint(page, { scenario: "stampanti-tre", savedPrinter: false });
    await rejectSheet(page, 2);
    await printButton(page).click();
    await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
    await switchTo(page, "Studio");
    await expect(resumeRun(page)).toBeDisabled();
    await switchTo(page, "Casa");
    await expect(resumeRun(page)).toBeEnabled();
    await resumeRun(page).click();
    await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
    expect(await hosts(page)).toEqual([FOUND.address, FOUND.address, FOUND.address]);
  });
});
