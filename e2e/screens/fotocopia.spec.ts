// Screenshot di confronto della Fotocopia.
import { expect, openApp, settle, test, zoneWord } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("fotocopia", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
    await page.getByRole("main").getByRole("button", { name: /^Fotocopia/ }).click();
    const sheet = page.getByRole("dialog", { name: "Fotocopia" });
    // I valori di partenza: vetro, 1 copia, bianco e nero, l'interruttore spento
    await expect(sheet.getByRole("button", { name: "Fai 1 copia" })).toBeVisible();
    await expect(sheet.getByRole("switch", { name: "Fammela vedere prima" })).not.toBeChecked();
    await page.mouse.move(0, 0);
    await settle(page);
    await snap(page, "fotocopia");
  });
});
