// Screenshot di confronto della pagina Stampante.
import { expect, goTo, openApp, sidebar, test, zoneWord } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("stampante", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta");
    await goTo(page, "Stampante");
    // Da T20 lo stato è il titolo a sinistra e gli elenchi stanno a destra
    await expect(page.getByRole("main").getByRole("heading", { name: "Pronta", exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("region", { name: "Dalle altre app", exact: true })).toBeVisible();
    await snap(page, "stampante");
  });

  test("stampante: pulizia in corso", async ({ page }) => {
    await openApp(page, { scenario: "pulizia-in-corso" });
    // Lo scenario è in risparmio energetico: la pillola dice «A riposo»
    await expect(zoneWord(page)).toHaveText("A riposo");
    await goTo(page, "Stampante");
    const maintenance = page.getByRole("region", { name: "Manutenzione" });
    await maintenance.getByRole("button", { name: /^Pulisci le testine/ }).click();
    await expect(maintenance.getByRole("group", { name: /^Conferma/ })).toBeVisible();
    await snap(page, "stampante-pulizia-conferma");
    await maintenance.getByRole("group", { name: /^Conferma/ }).getByRole("button", { name: "Pulisci le testine" }).click();
    await expect(maintenance.getByRole("status")).toContainText("Sta pulendo le testine");
    await snap(page, "stampante-pulizia");
  });

  // Da T6 la barra laterale ha solo le voci: il risparmio energetico è la
  // parola «A riposo» della pillola, e lo screenshot è la barra senza blocco
  // (catalogo, sistema.md, «Risparmio energetico nella barra»)
  test("barra: risparmio energetico", async ({ page }) => {
    await openApp(page, { scenario: "risparmio-energetico" });
    await expect(zoneWord(page)).toHaveText("A riposo");
    await expect(sidebar(page)).not.toContainText("Risparmio energetico");
    await expect(sidebar(page)).toHaveScreenshot("barra-risparmio-energetico.png");
  });
});
