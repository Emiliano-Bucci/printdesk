// Screenshot di confronto della scansione, all'ora fissa delle prove
// (openSection): nomi e date delle scansioni non cambiano da un giro all'altro.
import type { Page } from "@playwright/test";
import { editorTitle, expect, holdJobs, zone, openSection, scanButton, scanPanel, statusLine, test, type ScenarioName } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate di scansione e documenti", () => {
  /** Le immagini dell'editor tutte disegnate (le pagine temporanee arrivano come JPEG) */
  const imagesDrawn = (page: Page) =>
    page
      .getByRole("main")
      .locator("img")
      .evaluateAll((els) => els.every((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0));
  const feeder = (page: Page) =>
    scanPanel(page).getByRole("group", { name: "Da dove" }).getByRole("button", { name: "Alimentatore" }).click();
  /** Le righe sotto le miniature della colonna: "1", "2", "1 · in corso" */
  const pageLabels = (page: Page) => page.getByRole("region", { name: "Pagine" }).getByText(/^\d+( · in corso)?$/);
  const anotherButton = (page: Page) => scanPanel(page).getByRole("button", { name: "Un'altra pagina", exact: true });

  /** L'editor in modalità scansione dal riquadro Scansiona (T6), scanner trovato */
  async function openScanMode(page: Page, scenario?: ScenarioName) {
    await openSection(page, "Scansione", { scenario });
    await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
    await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  }

  test("scansione: pronta, in corso e con la prima pagina", async ({ page }) => {
    await openScanMode(page);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-pronta");

    await holdJobs(page, true);
    await scanButton(page).click();
    await expect(pageLabels(page)).toHaveText(["1 · in corso"]);
    // La pillola passa da «preparo lo scanner» a «pagina 1»: si aspetta la seconda
    await expect(zone(page)).toContainText("pagina 1");
    await page.mouse.move(0, 0);
    await snap(page, "scansione-in-corso");

    // Arrivata, la pagina è nella colonna e nell'anteprima; il ritaglio non si apre da solo
    await holdJobs(page, false);
    await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
    await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => imagesDrawn(page), { timeout: 10_000 }).toBe(true);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-salvata");

    // "Fatto": la scansione è in Documenti, con la fascia verde sopra l'anteprima
    await scanPanel(page).getByRole("button", { name: "Fatto: 1 pagina in un PDF", exact: true }).click();
    await expect(page.getByRole("main").locator('[data-band][data-tone="verde"]')).toContainText("Salvata in Documenti", { timeout: 20_000 });
    await expect.poll(() => imagesDrawn(page), { timeout: 10_000 }).toBe(true);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-fatta");
  });

  test("scansione: più pagine dal vetro", async ({ page }) => {
    await openScanMode(page);
    await scanButton(page).click();
    await expect(pageLabels(page)).toHaveText(["1"], { timeout: 10_000 });
    for (const n of [2, 3]) {
      await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
      await anotherButton(page).click();
      await expect(pageLabels(page)).toHaveText(Array.from({ length: n }, (_, i) => String(i + 1)), { timeout: 10_000 });
    }
    await expect(anotherButton(page)).toBeEnabled({ timeout: 10_000 });
    await expect.poll(() => imagesDrawn(page), { timeout: 10_000 }).toBe(true);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-piu-pagine");
  });

  test("scansione: incompleta", async ({ page }) => {
    await openScanMode(page, "alimentatore-inceppato");
    await feeder(page);
    await scanButton(page).click();
    // Le 2 pagine arrivate nella colonna, e l'avviso nel pannello
    await expect(pageLabels(page)).toHaveText(["1", "2"], { timeout: 10_000 });
    await expect(statusLine(page)).toHaveText(/^Sono arrivate 2 pagine\. Il foglio 3 si è inceppato/, { timeout: 10_000 });
    await expect.poll(() => imagesDrawn(page), { timeout: 10_000 }).toBe(true);
    await page.mouse.move(0, 0);
    await snap(page, "scansione-incompleta");
  });

  test("scansione: alimentatore vuoto", async ({ page }) => {
    await openScanMode(page, "alimentatore-vuoto");
    await feeder(page);
    await scanButton(page).click();
    await expect(statusLine(page)).toHaveText(/^Non ci sono fogli nell'alimentatore/, { timeout: 10_000 });
    await expect(scanButton(page)).toBeEnabled();
    await page.mouse.move(0, 0);
    await snap(page, "alimentatore-vuoto");

    // Dalle scelte di partenza: senza l'Alimentatore appena scelto
    await page.evaluate(() => localStorage.clear());
    await openSection(page, "Scansione", { scenario: "scanner-assente" });
    await expect(statusLine(page)).toContainText("Non trovo lo scanner", { timeout: 10_000 });
    await page.mouse.move(0, 0);
    await snap(page, "scanner-non-trovato");
  });
});
