// T33/AC5: al buio, l'avviso con Annulla dopo lo spostamento nel Cestino,
// contro la tavola cp/documenti-annullabile-scuro
// (design/proposte-ux/cp/documenti-annullabile-scuro.html, .win 1120 × 720).
// Riferimento: cp-documenti-annullabile-scuro.png qui accanto
// (e2e/aiuti/design.ts).
//
// Come cp-documenti-annullabile.spec.ts, con il Mac in modo scuro
// (`colorScheme: "dark"`). La regione del catalogo
// (docs/design/catalogo/documenti.md, «Eliminazione annullabile», tavola
// scura) è 0,0,800,200: barra laterale con il conteggio sceso di uno,
// testata, ricerca e filtri. Si confronta quella regione, con la tolleranza
// dell'AC. I semafori della finestra si aggiungono dove li mette la tavola.
//
// L'app nello stato della tavola: lo scenario "documenti", Documenti, il
// filtro Scansioni (scelto nella tavola, al buio la differenza del segmento
// scelto si vede), clic su Bolletta luce, Elimina, Sposta nel Cestino, l'avviso visibile (entro i 6
// secondi dell'Annulla), il mouse lontano.
import { docCard, docCards, docPanel, expect, openSection, settle, test } from "../fixtures";
import { boardParts, drawWindowButtons, expectPartMatches, WINDOW } from "../aiuti/design";

const BOARD = "cp/documenti-annullabile-scuro";
/** Regione del catalogo, documenti.md: x,y,larghezza,altezza */
const REGION = { x: 0, y: 0, width: 800, height: 200 };

test.use({ colorScheme: "dark" });

test("cp/documenti-annullabile-scuro: al buio, l'avviso con Annulla", async ({ page, browser }) => {
  const board = await boardParts(browser, BOARD, {});

  await openSection(page, "Documenti", { scenario: "documenti" });
  await expect(docCards(page)).toHaveCount(24);
  // La tavola ha il filtro Scansioni scelto: nello scenario sono tutte scansioni
  await page.getByRole("main").getByRole("button", { name: /^Scansioni\s*\d+$/ }).click();
  await expect(docCards(page)).toHaveCount(24);
  await docCard(page, "Bolletta luce").click();
  await docPanel(page).getByRole("button", { name: "Elimina", exact: true }).click();
  const confirm = page.getByRole("button", { name: "Sposta nel Cestino", exact: true });
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expect(page.getByText("Bolletta luce è nel Cestino", { exact: true })).toBeVisible();
  await expect(docCards(page)).toHaveCount(23);
  await expect(docPanel(page).getByText("Scegli un documento", { exact: true })).toBeVisible();
  await page.mouse.move(WINDOW.width - 20, 8);
  await page.evaluate(() => document.fonts.ready);
  await drawWindowButtons(page, board.lights);
  await settle(page);

  await expectPartMatches(page, browser, board.png, REGION, "cp-documenti-annullabile-scuro-testata");
});
