// La pagina Stampante al buio (lotto 6, T1), con i dati fissi di e2e/screens/stampante.spec.ts.
import type { Page } from "@playwright/test";
import { expect, goTo, openApp, test, zoneWord } from "../fixtures";
import { bgOf, DARK, darkBody, expectDark, snap } from "./aiuti";

const printerSection = (page: Page) => page.getByRole("region", { name: "La stampante", exact: true });

async function openPrinter(page: Page) {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await goTo(page, "Stampante");
  await expect(page.getByRole("main")).toContainText("1.284 in tutto");
  await expect(printerSection(page)).toBeVisible();
}

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  test("scuro-stampante: al buio la pagina Stampante è scura, con la sezione La stampante su card scuro", async ({ page }) => {
    await openPrinter(page);
    await expectDark(page);
    expect(await bgOf(printerSection(page)), "la sezione La stampante").toBe(DARK.card);
  });
});

// ——— Regressione: lo screenshot al buio (non è un criterio) ———

test.describe("regressione al buio", () => {
  test.use({ colorScheme: "dark" });

  test("regressione al buio: Stampante", async ({ page }) => {
    await openPrinter(page);
    await darkBody(page);
    await snap(page, "stampante-scuro");
  });
});
