// Documenti al buio (lotto 6, T1), con i dati fissi di e2e/screens/documenti.spec.ts.
import type { Page } from "@playwright/test";
import { docCard, docPanel, expect, openSection, test } from "../fixtures";
import { darkBody, expectDark, snap } from "./aiuti";

async function openChosenDocument(page: Page) {
  await openSection(page, "Documenti", { scenario: "documenti" });
  const imgs = page.getByRole("main").locator("img");
  await expect(imgs).toHaveCount(24);
  await expect.poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
  await docCard(page, "Bolletta luce").click();
  await expect(docPanel(page).locator("img")).toHaveCount(1);
  await expect.poll(() => docPanel(page).locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await page.mouse.move(0, 0);
}

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("scuro-documenti: al buio Documenti con una scansione scelta non ha colori del modo chiaro", async ({ page }) => {
    await openChosenDocument(page);
    await expectDark(page);
  });
});

// ——— Regressione: lo screenshot al buio (non è un criterio) ———

test.describe("regressione al buio", () => {
  test.use({ colorScheme: "dark" });

  test("regressione al buio: Documenti con una scansione scelta", async ({ page }) => {
    await openChosenDocument(page);
    await darkBody(page);
    await snap(page, "documenti-scuro");
  });
});
