// Screenshot di confronto dell'editor di stampa: la stampa in corso.
import { expect, holdJobs, openMoreOptions, openPrint, optionSwitch, printButton, setScenario, test } from "../fixtures";
import { firstSheetWaiting, runPanel, runTitle, testSheetTitle, turnTitle } from "../aiuti/stampa";
import { pagesDrawn, snap } from "./aiuti";

test.describe("schermate", () => {
  test("editor: in corso e finita", async ({ page }) => {
    await openPrint(page);
    await pagesDrawn(page, 4);
    await holdJobs(page, true);
    await printButton(page).click();
    await expect(firstSheetWaiting(page)).toBeVisible({ timeout: 10_000 });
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
    await expect(firstSheetWaiting(page)).toBeVisible({ timeout: 10_000 });
    await setScenario(page, "carta-finita-in-stampa");
    await expect(runTitle(page, "Stampa in pausa")).toBeVisible({ timeout: 3_000 });
    await pagesDrawn(page, 4);
    await snap(page, "editor-serve-carta");

    // La stessa pausa con la fascia della carta inceppata e poi dello sportello
    await setScenario(page, "carta-inceppata");
    await expect(runPanel(page).getByText("Carta inceppata", { exact: true })).toBeVisible({ timeout: 10_000 });
    await page.mouse.move(0, 0);
    await snap(page, "editor-carta-inceppata");
    await setScenario(page, "coperchio-aperto");
    await expect(runPanel(page).getByText("Sportello aperto", { exact: true })).toBeVisible({ timeout: 10_000 });
    await page.mouse.move(0, 0);
    await snap(page, "editor-sportello-aperto");
  });

  test("editor: gira i fogli e foglio di prova", async ({ page }) => {
    await openPrint(page);
    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await printButton(page).click();
    await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
    await pagesDrawn(page, 3);
    await snap(page, "editor-gira-fogli");

    await page.getByRole("button", { name: "Non stampare i retro" }).click();
    await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
    await pagesDrawn(page, 4);
    await page.mouse.move(0, 0);
    await snap(page, "editor-annullata");
    await page.getByRole("button", { name: "Torna alle opzioni" }).click();
    await openMoreOptions(page);
    await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await expect(testSheetTitle(page)).toBeVisible({ timeout: 15_000 });
    await snap(page, "editor-foglio-di-prova");
  });
});
