// Screenshot di confronto della Fotocopia.
import { copyTile, expect, openApp, settle, test, zoneWord } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("fotocopia", async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta");
    await copyTile(page).click();
    const sheet = page.getByRole("dialog", { name: "Fotocopia" });
    // I valori di partenza: vetro, 1 copia, bianco e nero, l'interruttore spento
    await expect(sheet.getByRole("button", { name: "Fai 1 copia" })).toBeVisible();
    // T11: l'interruttore si chiama «Prima fammela vedere» (tavola cp/fotocopia)
    await expect(sheet.getByRole("switch", { name: "Prima fammela vedere" })).not.toBeChecked();
    await page.mouse.move(0, 0);
    await settle(page);
    await snap(page, "fotocopia");
  });
});
