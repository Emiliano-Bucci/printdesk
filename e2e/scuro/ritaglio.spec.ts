// Il ritaglio al buio (lotto 6, T1).
import type { Page } from "@playwright/test";
import { openPrint, test } from "../fixtures";
import { crookedSheet, openCrop } from "../aiuti/ritaglio";
import { darkBody, expectDark, snap } from "./aiuti";

async function openDark(page: Page) {
  await openPrint(page, { file: crookedSheet() });
  await openCrop(page);
  await page.mouse.move(0, 0);
}

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("scuro-ritaglio: al buio il ritaglio non ha colori del modo chiaro", async ({ page }) => {
    await openDark(page);
    // Il ritaglio sta nell'editor, a finestra intera: senza barra laterale (T6)
    await expectDark(page, { sidebar: false });
  });
});

// ——— Regressione: lo screenshot al buio (non è un criterio) ———

test.describe("regressione al buio", () => {
  test.use({ colorScheme: "dark" });

  test("regressione al buio: ritaglio", async ({ page }) => {
    await openDark(page);
    await darkBody(page);
    await snap(page, "ritaglio-scuro");
  });
});
