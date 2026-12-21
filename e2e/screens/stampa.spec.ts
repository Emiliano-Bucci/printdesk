// Screenshot di confronto dell'editor di stampa: la stampa in corso.
import { expect, holdJobs, openMoreOptions, openPrint, optionSwitch, printButton, setScenario, test } from "../fixtures";
import { pagesDrawn, snap } from "./aiuti";

test.describe("schermate", () => {
  test("editor: in corso e finita", async ({ page }) => {
    await openPrint(page);
    await pagesDrawn(page, 4);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(page.getByText(/^0 di 3 fogli stampati · pagina 1/)).toBeVisible({ timeout: 10_000 });
    await pagesDrawn(page, 4);
    await snap(page, "editor-in-corso");

    await holdJobs(page, false);
    await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 15_000 });
    await pagesDrawn(page, 4);
    await snap(page, "editor-finita");
  });

  test("editor: serve carta durante la stampa", async ({ page }) => {
    await openPrint(page);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(page.getByText(/^0 di 3 fogli stampati · pagina 1/)).toBeVisible({ timeout: 10_000 });
    await setScenario(page, "carta-finita-in-stampa");
    await expect(page.getByRole("heading", { name: "Carica la carta" })).toBeVisible({ timeout: 3_000 });
    await pagesDrawn(page, 4);
    await snap(page, "editor-serve-carta");
  });

  test("editor: gira i fogli e foglio di prova", async ({ page }) => {
    await openPrint(page);
    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await pagesDrawn(page, 3);
    await snap(page, "editor-gira-fogli");

    await page.getByRole("button", { name: "Non stampare i retro" }).click();
    await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
    await page.getByRole("button", { name: "Torna alle opzioni" }).click();
    await openMoreOptions(page);
    await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await expect(page.getByRole("heading", { name: "Foglio di prova", exact: true })).toBeVisible({ timeout: 15_000 });
    await snap(page, "editor-foglio-di-prova");
  });
});
