// Il modo scuro segue il Mac (lotto 6, T1): il cambio di modo senza ricaricare
// e la prova che il controllo dei colori chiari non sia vuoto.
import { pagesDrawn } from "../screens/aiuti";
import { editorTitle, expect, openPrint, settle, test } from "../fixtures";
import { bgOf, lightLeftovers, previewSheet, snap, zoneOf } from "./aiuti";

test("scuro-segue-il-sistema: il Mac passa da chiaro a scuro con un documento aperto e i colori cambiano subito, senza ricaricare", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openPrint(page);
  expect(zoneOf("base"), "zone chiaro e scuro sono diversi").not.toBe(zoneOf("_dark"));
  await expect.poll(() => bgOf(page.locator("body"))).toBe(zoneOf("base"));
  // Un segno sulla pagina: se si ricarica, sparisce
  await page.evaluate(() => {
    (window as unknown as { __senzaRicaricare: boolean }).__senzaRicaricare = true;
  });

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => bgOf(page.locator("body")), { message: "body al buio, subito", timeout: 2_000 }).toBe(zoneOf("_dark"));
  expect(await page.evaluate(() => (window as unknown as { __senzaRicaricare?: boolean }).__senzaRicaricare), "la pagina non si è ricaricata").toBe(true);
  await expect(editorTitle(page, "relazione.pdf"), "lo stesso documento è ancora aperto").toBeVisible();
});

// Il controllo dei colori chiari non è vuoto: in modo chiaro li vede, e salta il foglio
test("il controllo dei colori chiari li trova in modo chiaro, fuori dal foglio", async ({ page }) => {
  await openPrint(page);
  await expect(previewSheet(page)).toBeVisible();
  const problems = await lightLeftovers(page);
  expect(problems.some((p) => p.startsWith("sfondo #FFFFFF")), "vede le card bianche").toBe(true);
  expect(problems.some((p) => p.startsWith("testo #22261F")), "vede il testo text chiaro").toBe(true);
  expect(problems.some((p) => p.includes("bg_paper")), "salta il foglio").toBe(false);
});

test("regressione al buio: il Mac passa da chiaro a scuro", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openPrint(page);
  await expect(previewSheet(page)).toBeVisible();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => bgOf(page.locator("body"))).toBe(zoneOf("_dark"));
  await pagesDrawn(page, 4);
  await page.mouse.move(0, 0);
  await settle(page);
  await snap(page, "chiaro-scuro");
});
