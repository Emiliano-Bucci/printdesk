// Il ritaglio al buio (lotto 6, T1).
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, openPrint, test } from "../fixtures";
import { darkBody, expectDark, snap } from "./aiuti";

const crookedSheet = () => ({
  name: "foglio.jpg",
  mimeType: "image/jpeg",
  buffer: readFileSync(new URL("../crop/foglio-storto.jpg", import.meta.url)),
});
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });

async function openCrop(page: Page) {
  await openPrint(page, { file: crookedSheet() });
  const cropButton = page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("button", { name: "Ritaglia" });
  await expect(cropButton).toBeEnabled();
  await cropButton.click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(page.getByText(/^(Bordi del foglio trovati|Bordi non trovati)/)).toBeVisible({ timeout: 10_000 });
  await page.mouse.move(0, 0);
}

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("scuro-ritaglio: al buio il ritaglio non ha colori del modo chiaro", async ({ page }) => {
    await openCrop(page);
    // Il ritaglio sta nell'editor, a finestra intera: senza barra laterale (T6)
    await expectDark(page, { sidebar: false });
  });
});

// ——— Regressione: lo screenshot al buio (non è un criterio) ———

test.describe("regressione al buio", () => {
  test.use({ colorScheme: "dark" });

  test("regressione al buio: ritaglio", async ({ page }) => {
    await openCrop(page);
    await darkBody(page);
    await snap(page, "ritaglio-scuro");
  });
});
