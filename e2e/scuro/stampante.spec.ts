// La pagina Stampante al buio (lotto 6, T1), con i dati fissi di e2e/screens/stampante.spec.ts.
// Da T20 la pagina è quella della tavola cp/stampante: lo stato a sinistra e
// gli elenchi a destra, ognuno su una scheda (card).
import type { Page } from "@playwright/test";
import { expect, goTo, openApp, test, zoneWord } from "../fixtures";
import { bgOf, DARK, darkBody, expectDark, snap } from "./aiuti";

const careList = (page: Page) => page.getByRole("main").getByRole("region", { name: "Manutenzione", exact: true });

async function openPrinter(page: Page) {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Stampante");
  await expect(page.getByRole("main").getByRole("heading", { name: "Pronta", exact: true })).toBeVisible();
  await expect(careList(page)).toBeVisible();
  // La voce lasciata (Scrivania) sfuma il colore: si aspetta la fine delle transizioni
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
}

test.describe("al buio", () => {
  test.use({ colorScheme: "dark" });

  // Il nome resta quello del criterio (src/lib/aree.test.ts): da T20 la
  // sezione «La stampante» non c'è più, la card scura è quella degli elenchi
  test("scuro-stampante: al buio la pagina Stampante è scura, con la sezione La stampante su card scuro", async ({ page }) => {
    await openPrinter(page);
    await expectDark(page);
    expect(await bgOf(careList(page).getByRole("list")), "l'elenco Manutenzione").toBe(DARK.card);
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
