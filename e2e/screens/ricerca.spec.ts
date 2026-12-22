// Screenshot di confronto della ricerca della stampante.
import { expect, openApp, SCAN_NOW, test } from "../fixtures";
import { searchTitle } from "../aiuti/ricerca";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("ricerca", async ({ page }) => {
    await openApp(page, { savedPrinter: false });
    // T10: a ricerca finita lo dice il titolo («Ricerca finita.» non c'è più)
    await expect(searchTitle(page, "Ho trovato 1 stampante")).toBeVisible();
    await snap(page, "ricerca");
  });

  test("ricerca: in corso", async ({ page }) => {
    // Con l'orologio fermo la ricerca del finto backend non risponde mai: lo stato resta
    await page.clock.install({ time: SCAN_NOW });
    await page.clock.pauseAt(SCAN_NOW + 1_000);
    await openApp(page, { savedPrinter: false });
    await expect(searchTitle(page, "Cerco la stampante")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await snap(page, "ricerca-in-corso");
  });
});
