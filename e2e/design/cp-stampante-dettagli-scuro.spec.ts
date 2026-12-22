// T34/AC2: come cp-stampante-dettagli.spec.ts, con il Mac in modo scuro, contro la tavola
// cp/stampante-dettagli-scuro (design/proposte-ux/cp/stampante-dettagli-scuro.html, .win 1120 × 720). Riferimento:
// cp-stampante-dettagli-scuro.png qui accanto (e2e/aiuti/design.ts).
import { expect, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";
import { openPrinterPage, printerList, printerTitle, technicalRow } from "../aiuti/stampante";

const BOARD = "cp/stampante-dettagli-scuro";
/** Regione del catalogo, stampante.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/stampante-dettagli-scuro: al buio, la pagina Stampante con i dettagli tecnici aperti", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openPrinterPage(page, "stampante-colore-basso");
  await expect(printerTitle(page, "Pronta")).toBeVisible();
  await technicalRow(page).click();
  await expect(technicalRow(page)).toHaveAttribute("aria-expanded", "true");
  await expect(printerList(page, "Collegamento").getByText("Stato IPP", { exact: true })).toBeVisible();
  await expect(printerList(page, "Dalle altre app").getByRole("button", { name: /^Aggiungi\b/ })).toBeVisible();
  await page.mouse.move(WINDOW.width - 10, WINDOW.height - 10);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-stampante-dettagli-scuro-finestra");
});
