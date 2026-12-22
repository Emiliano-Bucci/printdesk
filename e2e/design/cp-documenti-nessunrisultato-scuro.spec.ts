// T33/AC7: al buio, la ricerca di `fattura` senza risultati, contro la tavola
// cp/documenti-nessunrisultato-scuro
// (design/proposte-ux/cp/documenti-nessunrisultato-scuro.html,
// .win 1120 × 720). Riferimento: cp-documenti-nessunrisultato-scuro.png qui
// accanto (e2e/aiuti/design.ts).
//
// Come cp-documenti-nessunrisultato.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`). La regione del catalogo
// (docs/design/catalogo/documenti.md, «Ricerca senza risultati», tavola
// scura) è tutta la finestra, 0,0,1120,720: si confronta tutta, con la
// tolleranza dell'AC. I semafori della finestra si aggiungono dove li mette
// la tavola.
//
// L'app nello stato della tavola: lo scenario "documenti", Documenti, il
// filtro Scansioni, `fattura` in «Cerca per nome», il mouse lontano.
import { docCards, expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti-nessunrisultato-scuro";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 1120, height: 720 };

test.use({ colorScheme: "dark" });

test("cp/documenti-nessunrisultato-scuro: al buio, la ricerca di fattura senza risultati", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Scansioni\s*\d+$/ }).click();
  await main.getByRole("searchbox", { name: "Cerca per nome" }).fill("fattura");
  await expect(main.getByText("Nessun documento con «fattura» nel nome", { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Cerca in Tutti", exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 20, 8);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-nessunrisultato-scuro-finestra");
});
