// L'editor sulla scheda Salva al buio (lotto 6, T1).
import type { Page } from "@playwright/test";
import { expect, openPrint, test } from "../fixtures";
import { bgOf, DARK, darkBody, expectDark, previewSheet, snap } from "./aiuti";

const panel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
const tab = (page: Page, name: "Stampa" | "Salva") =>
  panel(page).getByRole("tablist", { name: "Cosa fare col documento" }).getByRole("tab", { name, exact: true });

async function openSaveTab(page: Page) {
  await openPrint(page);
  const imgs = page.getByRole("main").locator("img");
  await expect.poll(() => imgs.evaluateAll((all: HTMLImageElement[]) => all.length > 0 && all.every((i) => i.complete && i.naturalWidth > 0)), {
    timeout: 10_000,
  }).toBe(true);
  await tab(page, "Salva").click();
  await expect(tab(page, "Salva")).toHaveAttribute("aria-selected", "true");
  await expect(panel(page).getByRole("tabpanel", { name: "Salva", exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
}

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("scuro-editor-salva: al buio l'editor sulla scheda Salva è scuro, il pannello su card scuro e il foglio bianco", async ({ page }) => {
    await openSaveTab(page);
    // L'editor è a finestra intera: senza barra laterale (T6)
    await expectDark(page, { sidebar: false });
    expect(await bgOf(panel(page)), "il pannello dell'editor").toBe(DARK.card);
    await expect(previewSheet(page)).toBeVisible();
    expect(await bgOf(previewSheet(page)), "il foglio dell'anteprima resta bianco").toBe("#FFFFFF");
  });
});

// ——— Regressione: lo screenshot al buio (non è un criterio) ———

test.describe("regressione al buio", () => {
  test.use({ colorScheme: "dark" });

  test("regressione al buio: editor sulla scheda Salva", async ({ page }) => {
    await openSaveTab(page);
    await darkBody(page);
    await snap(page, "editor-salva-scuro");
  });
});
