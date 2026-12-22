// Screenshot di confronto di Documenti, all'ora fissa delle prove
// (openSection): nomi e date delle scansioni non cambiano da un giro all'altro.
import type { Page } from "@playwright/test";
import { docCard, docCards, docPanel, expect, openSection, test } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate di scansione e documenti", () => {
  /** Le 24 schede dello scenario "documenti", con tutte le miniature disegnate */
  async function openDocuments(page: Page) {
    await openSection(page, "Documenti", { scenario: "documenti" });
    const imgs = page.getByRole("main").locator("img");
    await expect(imgs).toHaveCount(24);
    await expect.poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
  }

  test("documenti", async ({ page }) => {
    await openDocuments(page);
    await snap(page, "documenti");
  });

  test("documenti con una scansione scelta", async ({ page }) => {
    await openDocuments(page);
    await docCard(page, "Bolletta luce").click();
    await expect(docPanel(page).locator("img")).toHaveCount(1);
    await expect.poll(() => docPanel(page).locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
    await page.mouse.move(0, 0);
    await snap(page, "documenti-selezione");
  });

  test("documenti vuoti", async ({ page }) => {
    await openSection(page, "Documenti");
    await expect(page.getByText("Qui finisce tutto quello che fai con PrintDesk")).toBeVisible();
    await snap(page, "documenti-vuoti");
  });

  /** Le miniature delle schede in elenco tutte disegnate */
  const thumbsDrawn = (page: Page) =>
    expect.poll(() => page.getByRole("main").locator("img").evaluateAll((all: HTMLImageElement[]) => all.length > 0 && all.every((img) => img.complete && img.naturalWidth > 0))).toBe(true);

  test("documenti: filtro Stampe", async ({ page }) => {
    await openSection(page, "Documenti", { scenario: "documenti-stampe" });
    await page.getByRole("main").getByRole("button", { name: /^Stampe/ }).click();
    await expect(docCards(page)).toHaveCount(4);
    await thumbsDrawn(page);
    await page.mouse.move(0, 0);
    await snap(page, "documenti-filtro-stampe");
  });

  test("documenti: spazio delle copie", async ({ page }) => {
    await openSection(page, "Documenti", { scenario: "documenti-spazio" });
    await expect(docCards(page)).toHaveCount(4);
    await expect(page.getByRole("main").getByText(/Copie delle stampe: 3 MB/)).toBeVisible();
    await thumbsDrawn(page);
    await page.mouse.move(0, 0);
    await snap(page, "documenti-spazio");
  });
});
