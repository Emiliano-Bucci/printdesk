// Screenshot di confronto della Fotocopia.
import type { Page } from "@playwright/test";
import { copySheet, copySource, makeCopies, openCopySheet } from "../aiuti/fotocopia";
import { copyTile, expect, openApp, settle, test, zoneWord, type ScenarioName } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("fotocopia", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta");
    await copyTile(page).click();
    const sheet = page.getByRole("dialog", { name: "Fotocopia" });
    // I valori di partenza: vetro, 1 copia, bianco e nero, l'interruttore spento
    await expect(sheet.getByRole("button", { name: "Fai 1 copia" })).toBeVisible();
    // T11: l'interruttore si chiama «Prima fammela vedere» (tavola cp/fotocopia)
    await expect(sheet.getByRole("switch", { name: "Prima fammela vedere" })).not.toBeChecked();
    await page.mouse.move(0, 0);
    await settle(page);
    await snap(page, "fotocopia");
  });

  /** Il foglio Fotocopia con «Dall'alimentatore» scelto, la riga dello stato e il pulsante come dice il catalogo */
  async function openFeeder(page: Page, scenario: ScenarioName, line: string, usable = false) {
    await openCopySheet(page, scenario);
    await copySource(page, "Dall'alimentatore").click();
    await expect(copySource(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
    await expect(copySheet(page).getByText(line)).toBeVisible({ timeout: 10_000 });
    await expect(makeCopies(page)).toBeEnabled({ enabled: usable });
    await page.mouse.move(0, 0);
    await settle(page);
  }

  test("fotocopia: alimentatore con i fogli", async ({ page }) => {
    await openFeeder(page, "pronta", "Fogli pronti nell'alimentatore.", true);
    await snap(page, "fotocopia-alimentatore-fogli");
  });

  test("fotocopia: alimentatore al lavoro", async ({ page }) => {
    await openFeeder(page, "alimentatore-al-lavoro", "L'alimentatore sta già lavorando: aspetta che finisca.");
    await snap(page, "fotocopia-alimentatore-al-lavoro");
  });

  test("fotocopia: foglio inceppato", async ({ page }) => {
    await openFeeder(page, "alimentatore-foglio-inceppato", "Foglio inceppato nell'alimentatore: toglilo e riprova.");
    await snap(page, "fotocopia-foglio-inceppato");
  });

  test("fotocopia: foglio non preso", async ({ page }) => {
    await openFeeder(page, "alimentatore-foglio-non-preso", "Il foglio non è stato preso: rimettilo e riprova.");
    await snap(page, "fotocopia-foglio-non-preso");
  });

  test("fotocopia: più fogli presi insieme", async ({ page }) => {
    await openFeeder(page, "alimentatore-piu-fogli", "Ha preso più fogli insieme: sistemali e riprova.");
    await snap(page, "fotocopia-piu-fogli");
  });

  test("fotocopia: sportello aperto", async ({ page }) => {
    await openFeeder(page, "alimentatore-sportello-aperto", "Lo sportello dell'alimentatore è aperto: chiudilo.");
    await snap(page, "fotocopia-sportello-aperto");
  });

  test("fotocopia: senza alimentatore", async ({ page }) => {
    await openCopySheet(page, "senza-alimentatore");
    await expect(makeCopies(page)).toBeEnabled({ timeout: 10_000 });
    await expect(copySource(page, "Dall'alimentatore")).toHaveCount(0);
    // Sotto il vetro non si manda a un alimentatore che non c'è
    await expect(copySheet(page).getByText("Foglio sul vetro a faccia in giù, nell'angolo con la freccia.", { exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    await settle(page);
    await snap(page, "fotocopia-senza-alimentatore");
  });
});
