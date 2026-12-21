// Screenshot di confronto della pagina Stampante.
import { expect, goTo, openApp, sidebar, test, zone, zoneWord } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("stampante", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await goTo(page, "Stampante");
    await expect(page.getByRole("main")).toContainText("1.284 in tutto");
    await snap(page, "stampante");
  });

  test("stampante: pulizia in corso", async ({ page }) => {
    await openApp(page, { scenario: "pulizia-in-corso" });
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await goTo(page, "Stampante");
    const maintenance = page.getByRole("region", { name: "Manutenzione" });
    await maintenance.getByRole("button", { name: /^Pulisci le testine/ }).click();
    await expect(maintenance.getByRole("group", { name: /^Conferma/ })).toBeVisible();
    await snap(page, "stampante-pulizia-conferma");
    await maintenance.getByRole("group", { name: /^Conferma/ }).getByRole("button", { name: "Pulisci le testine" }).click();
    await expect(maintenance.getByRole("status")).toContainText("Sta pulendo le testine");
    await snap(page, "stampante-pulizia");
  });

  test("barra: risparmio energetico", async ({ page }) => {
    await openApp(page, { scenario: "risparmio-energetico" });
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await expect(zone(page).getByText("Risparmio energetico")).toBeVisible();
    await expect(sidebar(page)).toHaveScreenshot("barra-risparmio-energetico.png");
  });
});
