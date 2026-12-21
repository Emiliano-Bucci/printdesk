// La Scrivania al buio (lotto 6, T1), con i dati fissi di e2e/screens/scrivania.spec.ts.
import type { Page } from "@playwright/test";
import { expect, openApp, SCAN_NOW, test, zoneWord } from "../fixtures";
import { darkBody, expectDark, snap } from "./aiuti";

async function openDesk(page: Page) {
  await page.clock.setFixedTime(SCAN_NOW);
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  const thumbs = page.getByRole("region", { name: "Recenti" }).locator("img");
  await expect(thumbs).toHaveCount(3);
  for (const img of await thumbs.all()) {
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
  }
}

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("scuro-scrivania: al buio la Scrivania ha body, barra e voci scuri e nessun colore del modo chiaro", async ({ page }) => {
    await openDesk(page);
    await expectDark(page);
  });
});

// ——— Regressione: lo screenshot al buio (non è un criterio) ———

test.describe("regressione al buio", () => {
  test.use({ colorScheme: "dark" });

  test("regressione al buio: Scrivania", async ({ page }) => {
    await openDesk(page);
    await darkBody(page);
    await snap(page, "scrivania-scuro");
  });
});
