// Screenshot di confronto della ricerca della stampante.
import { expect, openApp, test } from "../fixtures";
import { searchTitle } from "../aiuti/ricerca";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("ricerca", async ({ page }) => {
    await openApp(page, { savedPrinter: false });
    // T10: a ricerca finita lo dice il titolo («Ricerca finita.» non c'è più)
    await expect(searchTitle(page, "Ho trovato 1 stampante")).toBeVisible();
    await snap(page, "ricerca");
  });
});
