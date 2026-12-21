// Screenshot di confronto della ricerca della stampante.
import { expect, openApp, test } from "../fixtures";
import { snap } from "./aiuti";

test.describe("schermate", () => {
  test("ricerca", async ({ page }) => {
    await openApp(page, { savedPrinter: false });
    await expect(page.getByText("Ricerca finita.")).toBeVisible();
    await snap(page, "ricerca");
  });
});
