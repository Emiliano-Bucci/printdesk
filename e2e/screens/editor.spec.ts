// Screenshot di confronto dell'editor di stampa: le opzioni.
import { choosePages, expect, openPrint, optionSwitch, sheetsBox, test } from "../fixtures";
import { pagesDrawn, snap } from "./aiuti";

test.describe("schermate", () => {
  test("editor: pronto e altre opzioni", async ({ page }) => {
    await openPrint(page);
    await expect(sheetsBox(page)).toHaveText("3 pagine, solo fronte, a colori: 3 fogli A4.");
    await pagesDrawn(page, 4);
    await snap(page, "editor-pronto");

    // Dal T13 fronte e retro e pagine sono righe del pannello, senza «Altre opzioni»
    await optionSwitch(page, "Fronte e retro").click();
    await choosePages(page, "1-3");
    await expect(sheetsBox(page)).toHaveText("3 pagine, fronte e retro, a colori: 2 fogli A4.");
    await snap(page, "editor-altre-opzioni");
  });
});
