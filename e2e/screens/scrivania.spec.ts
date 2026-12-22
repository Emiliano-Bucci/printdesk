// Screenshot di confronto della Scrivania.
import { expect, openApp, SCAN_NOW, sidebar, test, zoneWord } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("scrivania: pronta, con i recenti", async ({ page }) => {
    await page.clock.setFixedTime(SCAN_NOW);
    await openApp(page, { scenario: "archivio" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    const thumbs = page.getByRole("region", { name: "Recenti" }).locator("img");
    await expect(thumbs).toHaveCount(3);
    for (const img of await thumbs.all()) {
      await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
    }
    await snap(page, "scrivania-pronta");
  });

  test("scrivania: carta finita", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita" });
    await expect(zoneWord(page)).toHaveText("Serve carta");
    await snap(page, "scrivania-carta-finita");
  });

  test("scrivania: non risponde", async ({ page }) => {
    // L'ora dell'ultimo contatto sta nella pillola: con l'orologio fermo la sua larghezza non cambia
    await page.clock.setFixedTime(SCAN_NOW);
    await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non risponde");
    await snap(page, "scrivania-non-risponde");
  });

  test("scrivania: stampa bloccata", async ({ page }) => {
    await openApp(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non stampa");
    await snap(page, "scrivania-stampa-bloccata");
  });

  // Da T6 la barra stretta non c'è più: con `/?barra-stretta` la Scrivania è
  // quella normale, con la barra laterale intera e «Serve carta» nella
  // pillola (catalogo, sistema.md, «Barra stretta con carta finita»)
  test("barra stretta: serve carta", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita", path: "/?barra-stretta" });
    await expect(zoneWord(page)).toHaveText("Serve carta");
    expect((await sidebar(page).boundingBox())!.width).toBe(220);
    await snap(page, "barra-stretta-serve-carta");
  });
});
