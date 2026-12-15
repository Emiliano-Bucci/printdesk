// Screenshot di confronto delle schermate principali, più la prova che la
// misura degli spostamenti funzioni davvero in tutti e due i motori.
//
// Aggiornare i riferimenti dopo un cambio voluto: pnpm test:e2e:update
import type { Page } from "@playwright/test";
import { expect, expectNoLayoutShift, holdJobs, makePdf, openApp, restartLayoutWatch, test } from "./fixtures";

const zoneWord = (page: Page) =>
  page.getByRole("region", { name: "Stato della stampante" }).getByRole("heading", { level: 1 });

/** Ora e tempi relativi cambiano a ogni giro: si coprono */
const moving = (page: Page) => [page.getByText(/^Aggiornato alle/), page.getByText(/^Ultimo contatto/)];

const snap = (page: Page, name: string) => expect(page).toHaveScreenshot(`${name}.png`, { mask: moving(page) });

/** L'errore di expectNoLayoutShift, o null se la misura non ha visto niente */
const layoutError = (page: Page) => expectNoLayoutShift(page).then(
  () => null,
  (e: Error) => e.message,
);

test.describe("la misura degli spostamenti", () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await restartLayoutWatch(page);
  });

  test("vede un banner che spinge giù la pagina", async ({ page, browserName }) => {
    // Compare in cima alla schermata, senza nessun clic
    await page.evaluate(() => {
      const banner = document.createElement("div");
      banner.style.height = "40px";
      document.querySelector("main")?.prepend(banner);
    });
    const error = await layoutError(page);
    expect(error).toMatch(/elementi che si sono spostati/);
    expect(error, "nomina quello che è sotto il banner").toMatch(/Stampa un file/);
    if (browserName === "chromium") {
      const cls = await page.evaluate(() => (window.__layout.flush(), window.__layout.cls));
      expect(cls, "anche il CLS del browser").toBeGreaterThan(0);
    }
  });

  test("vede un pezzo rimontato in un altro posto", async ({ page }) => {
    // Lo stesso pulsante tolto e rimesso 30 px più in basso: è un elemento nuovo
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("main button")].find((b) => b.textContent?.includes("Stampa un file"));
      if (!button?.parentElement) throw new Error("manca il pulsante");
      const copy = button.cloneNode(true) as HTMLElement;
      copy.style.marginTop = "30px";
      button.replaceWith(copy);
    });
    expect(await layoutError(page)).toMatch(/Stampa un file.*\(rimontato\)/);
  });

  test("vede la zona stampante che cambia misura", async ({ page }) => {
    await page.evaluate(() => {
      const zone = document.querySelector<HTMLElement>('section[aria-label="Stato della stampante"]');
      if (zone) zone.style.height = `${zone.offsetHeight - 20}px`;
    });
    expect(await layoutError(page)).toMatch(/la zona stampante ha cambiato misura/);
  });

  test("non vede niente se niente si muove", async ({ page }) => {
    expect(await layoutError(page)).toBeNull();
  });
});

test.describe("schermate", () => {
  test("ricerca", async ({ page }) => {
    await openApp(page, { savedPrinter: false });
    await expect(page.getByText("Ricerca finita.")).toBeVisible();
    await snap(page, "ricerca");
  });

  test("stato: pronta", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await snap(page, "stato-pronta");
  });

  test("stato: carta finita", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita" });
    await expect(zoneWord(page)).toHaveText("Serve carta.");
    await snap(page, "stato-carta-finita");
  });

  test("stato: non risponde", async ({ page }) => {
    await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non risponde.");
    await snap(page, "stato-non-risponde");
  });

  test("stampa: file scelto", async ({ page }) => {
    await openApp(page);
    await page.getByText("Stampa un file").click();
    await page.locator('input[type="file"]').setInputFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
    await expect(page.getByRole("main").getByText(/^3 pagine · a colori/)).toBeVisible();
    await snap(page, "stampa-file");
  });

  test("stampa: in corso e finita", async ({ page }) => {
    await openApp(page);
    await page.getByText("Stampa un file").click();
    await page.locator('input[type="file"]').setInputFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
    await holdJobs(page, true);
    await page.getByRole("main").getByRole("button", { name: "Stampa", exact: true }).click();
    await expect(page.getByText(/^0 di 3 fogli stampati · pagina 1/)).toBeVisible({ timeout: 10_000 });
    await snap(page, "stampa-in-corso");

    await holdJobs(page, false);
    await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
    await snap(page, "stampa-finita");
  });
});
