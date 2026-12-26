// La prova che la misura degli spostamenti funzioni davvero in tutti e due i motori.
import type { Page } from "@playwright/test";
import { expect, expectNoLayoutShift, openApp, restartLayoutWatch, test, zoneWord } from "../fixtures";

/** L'errore di expectNoLayoutShift, o null se la misura non ha visto niente */
const layoutError = (page: Page) => expectNoLayoutShift(page).then(
  () => null,
  (e: Error) => e.message,
);

test.describe("la misura degli spostamenti", () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta");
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
    expect(error, "nomina quello che è sotto il banner").toMatch(/Stampante in uso/);
    if (browserName === "chromium") {
      const cls = await page.evaluate(() => (window.__layout.flush(), window.__layout.cls));
      expect(cls, "anche il CLS del browser").toBeGreaterThan(0);
    }
  });

  test("vede un pezzo rimontato in un altro posto", async ({ page }) => {
    // Lo stesso pulsante tolto e rimesso 30 px più in basso: è un elemento nuovo
    // («Scegli un file» della zona Stampa un file, da T7)
    await page.evaluate(() => {
      const button = [...document.querySelectorAll("main button")].find((b) => b.textContent?.includes("Scegli un file"));
      if (!button?.parentElement) throw new Error("manca il pulsante");
      const copy = button.cloneNode(true) as HTMLElement;
      copy.style.marginTop = "30px";
      button.replaceWith(copy);
    });
    expect(await layoutError(page)).toMatch(/Scegli un file.*\(rimontato\)/);
  });

  // Il nome è di quando c'era il blocco di stato: da T6 lo stato è la pillola,
  // e la misura controlla la sua
  test("vede il blocco di stato che cambia misura", async ({ page }) => {
    await page.evaluate(() => {
      const zone = document.querySelector<HTMLElement>('button[aria-label^="Stato della stampante"]');
      if (!zone) throw new Error("manca la pillola");
      zone.style.height = `${zone.offsetHeight - 20}px`;
    });
    expect(await layoutError(page)).toMatch(/la pillola di stato ha cambiato misura/);
  });

  test("non vede niente se niente si muove", async ({ page }) => {
    expect(await layoutError(page)).toBeNull();
  });
});
