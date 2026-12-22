// Screenshot di confronto della Scrivania.
import {
  copyTile,
  desk,
  expect,
  goTo,
  navItem,
  openApp,
  pillDetail,
  pillWord,
  printTile,
  SCAN_NOW,
  scanTile,
  setScenario,
  sidebar,
  test,
  zoneWord,
} from "../fixtures";
import { printHeldAtSheet } from "../aiuti/scrivania";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("scrivania: pronta, con i recenti", async ({ page }) => {
    await page.clock.setFixedTime(SCAN_NOW);
    await openApp(page, { scenario: "archivio" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    const thumbs = page.getByRole("region", { name: "Recenti" }).locator("img");
    await expect(thumbs).toHaveCount(3);
    for (const img of await thumbs.all()) {
      await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBeGreaterThan(0);
    }
    await snap(page, "scrivania-pronta");
  });

  // T8/AC1 (catalogo, scrivania.md, «Carta finita»): la carta finisce mentre
  // relazione.pdf (3 pagine) è al foglio 2. Sulla Scrivania la pillola «Serve
  // carta · relazione.pdf in pausa al foglio 2» e, in cima, sopra le tre
  // azioni, la fascia rossa «Carta finita» con il testo della tavola e «Ho
  // messo la carta». Le azioni restano usabili.
  test("scrivania: carta finita", async ({ page }) => {
    await openApp(page, { scenario: "pronta" });
    await expect(zoneWord(page)).toHaveText("Pronta");
    await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
    await setScenario(page, "carta-finita");
    await goTo(page, "Scrivania");

    await expect(pillWord(page)).toHaveText("Serve carta", { timeout: 5_000 });
    await expect(pillDetail(page)).toHaveText("relazione.pdf in pausa al foglio 2");

    const band = desk(page).getByRole("alert", { name: "Carta finita" });
    await expect(band).toBeVisible();
    await expect(band).toContainText(
      "Metti fogli A4 nel vassoio: la stampa di relazione.pdf riparte da sola dal foglio 2.",
    );
    const done = band.getByRole("button", { name: "Ho messo la carta" });
    await expect(done).toBeEnabled();

    // In cima alla Scrivania, sopra le tre azioni, che restano usabili
    const bandBox = (await band.boundingBox())!;
    for (const tile of [printTile(page), copyTile(page), scanTile(page)]) {
      await expect(tile).toBeEnabled();
      expect(bandBox.y + bandBox.height).toBeLessThanOrEqual((await tile.boundingBox())!.y);
    }
    // Nient'altro sopra la fascia nella Scrivania
    const deskTop = (await desk(page).boundingBox())!.y;
    expect(bandBox.y - deskTop).toBeLessThanOrEqual(40);

    await page.mouse.move(1110, 710);
    await snap(page, "scrivania-carta-finita");
  });

  // T8/INV1 (catalogo, scrivania.md, «Non risponde»): la fascia «La stampante
  // non risponde» sulla Scrivania, con «Riprova ora» e «Cosa controllare», che
  // porta alla pagina Stampante
  test("scrivania: non risponde", async ({ page }) => {
    // L'ora dell'ultimo contatto sta nella pillola: con l'orologio fermo la sua larghezza non cambia
    await page.clock.setFixedTime(SCAN_NOW);
    await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non risponde");
    await snap(page, "scrivania-non-risponde");

    const band = desk(page).getByRole("region", { name: "La stampante non risponde" });
    await expect(band).toBeVisible();
    await expect(band.getByRole("button", { name: "Riprova ora" })).toBeEnabled();
    // In cima, sopra le azioni, che restano visibili
    const bandBox = (await band.boundingBox())!;
    for (const tile of [printTile(page), copyTile(page), scanTile(page)]) {
      await expect(tile).toBeVisible();
      expect(bandBox.y + bandBox.height).toBeLessThanOrEqual((await tile.boundingBox())!.y);
    }
    await band.getByRole("button", { name: "Cosa controllare" }).click();
    await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  });

  test("scrivania: stampa bloccata", async ({ page }) => {
    await openApp(page, { scenario: "stampa-bloccata", savedStatus: "pronta" });
    await expect(zoneWord(page)).toHaveText("Non stampa");
    await snap(page, "scrivania-stampa-bloccata");
  });

  // Da T6 la barra stretta non c'è più: con `/?barra-stretta` la Scrivania è
  // quella normale, con la barra laterale intera e «Serve carta» nella
  // pillola (catalogo, sistema.md, «Barra stretta con carta finita»)
  test("barra stretta: serve carta", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita", path: "/?barra-stretta" });
    await expect(zoneWord(page)).toHaveText("Serve carta");
    expect((await sidebar(page).boundingBox())!.width).toBe(220);
    await snap(page, "barra-stretta-serve-carta");
  });
});
