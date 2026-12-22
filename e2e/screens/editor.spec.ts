// Screenshot di confronto dell'editor di stampa: le opzioni.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { PRINTS } from "../../src/e2e/scenarios";
import { cropButton, cropHeading, cropPanel, EDGES, openCrop, crookedSheet, whiteOnWhite } from "../aiuti/ritaglio";
import {
  chooseFiles,
  choosePages,
  docCard,
  docPanel,
  editorTitle,
  expect,
  makePdf,
  makePng,
  openApp,
  openMoreOptions,
  openPrint,
  openSection,
  optionSwitch,
  printButton,
  setScenario,
  sheetsBox,
  test,
} from "../fixtures";
import { pagesDrawn, snap } from "./aiuti";

/** Ogni stato riparte pulito: le scelte del pannello restano salvate fra un'apertura e l'altra */
const forget = (page: Page) => page.evaluate(() => localStorage.clear());

test.describe("schermate", () => {
  test("editor: pronto e altre opzioni", async ({ page }) => {
    // Dopo le due del pannello, gli stati senza tavola di editor.md e ritaglio.md
    test.slow();
    await openPrint(page);
    await expect(sheetsBox(page)).toHaveText("3 pagine, solo fronte, a colori: 3 fogli A4.");
    await pagesDrawn(page, 4);
    await snap(page, "editor-pronto");

    // Dal T13 fronte e retro e pagine sono righe del pannello, senza «Altre opzioni»
    await optionSwitch(page, "Fronte e retro").click();
    await choosePages(page, "1-3");
    await expect(sheetsBox(page)).toHaveText("3 pagine, fronte e retro, a colori: 2 fogli A4.");
    await snap(page, "editor-altre-opzioni");

    await forget(page);
    await openPrint(page, { scenario: "senza-bordi-busta", file: { name: "mare.png", mimeType: "image/png", buffer: makePng(1500, 1000) } });
    await openMoreOptions(page);
    const format = page.getByRole("combobox", { name: "Formato" });
    const margins = page.getByRole("group", { name: "Margini", exact: true });
    await format.selectOption("om_small-photo_100x150mm");
    await margins.getByRole("button", { name: "Senza bordi", exact: true }).click();
    await format.selectOption("iso_dl_110x220mm");
    await expect(margins).toHaveAccessibleDescription("Con le buste non si stampa senza bordi.");
    await expect(sheetsBox(page)).toHaveText("1 pagina, solo fronte, a colori: 1 foglio Busta DL.");
    await pagesDrawn(page, 2);
    await page.mouse.move(0, 0);
    await snap(page, "editor-senza-bordi-busta");

    // La lettura del PDF non finisce mai: l'editor resta in apertura
    await forget(page);
    await openApp(page);
    await page.evaluate(() => {
      const read = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        return this instanceof File && this.name === "relazione.pdf" ? new Promise<ArrayBuffer>(() => {}) : read.call(this);
      };
    });
    await chooseFiles(page, { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
    await expect(page.getByRole("main").getByText("Apro il file…", { exact: true }).first()).toBeVisible();
    await page.mouse.move(0, 0);
    await snap(page, "editor-apertura");

    await forget(page);
    await openPrint(page, { file: { name: "appunti.txt", mimeType: "text/plain", buffer: Buffer.from("la spesa") } });
    await expect(page.getByRole("main").getByText("Non si può stampare", { exact: true })).toBeVisible();
    await page.mouse.move(0, 0);
    await snap(page, "editor-file-non-stampabile");

    await forget(page);
    await openPrint(page, { scenario: "inchiostro-basso" });
    await expect(page.getByText("Colore quasi finito: circa 20 pagine", { exact: true })).toBeVisible({ timeout: 10_000 });
    await pagesDrawn(page, 4);
    await page.mouse.move(0, 0);
    await snap(page, "editor-avviso-inchiostro");

    // Con un ritaglio non salvato il documento arrivato resta da parte, con l'avviso
    await forget(page);
    await openPrint(page, { file: crookedSheet() });
    await openCrop(page);
    await cropPanel(page).getByRole("button", { name: "Applica", exact: true }).click();
    await expect(cropHeading(page)).toHaveCount(0);
    await expect(cropButton(page)).toBeEnabled();
    await page.evaluate(
      (base64) => window.__e2e.deliver([{ fileName: "Bolletta.pdf", mime: "application/pdf", base64 }]),
      makePdf(2).toString("base64"),
    );
    await expect(page.getByRole("button", { name: "Apri il documento arrivato" })).toBeVisible({ timeout: 10_000 });
    await pagesDrawn(page, 2);
    await page.mouse.move(0, 0);
    await snap(page, "editor-documento-arrivato");

    await forget(page);
    await openPrint(page, { file: whiteOnWhite() });
    await openCrop(page);
    await expect(page.getByText(EDGES)).toContainText("Bordi non trovati");
    await page.mouse.move(0, 0);
    await snap(page, "ritaglio-bordi-non-trovati");

    // La stampa di foto-mare, riaperta su una stampante senza il 10 × 15
    await forget(page);
    await openSection(page, "Documenti", { scenario: "documenti-stampe" });
    await setScenario(page, "senza-10x15");
    const { entry, record } = PRINTS[2];
    await page.evaluate(
      ([id, settings, bytes]) => {
        const print = window.__e2e.prints[id];
        print.settings = settings;
        print.file = new Uint8Array(bytes);
      },
      [entry.id, JSON.stringify(record), [...readFileSync(new URL("../../src/e2e/scan-preview.jpg", import.meta.url))]] as const,
    );
    await docCard(page, "foto-mare.jpg").click();
    await docPanel(page).getByRole("button", { name: "Cambia e stampa", exact: true }).click();
    await expect(editorTitle(page, "foto-mare.jpg")).toBeVisible();
    await expect(page.getByText("Alcune impostazioni non ci sono più: le ho cambiate").first()).toBeVisible({ timeout: 10_000 });
    await expect(printButton(page)).toBeEnabled();
    await pagesDrawn(page, 2);
    await page.mouse.move(0, 0);
    await snap(page, "editor-impostazioni-cambiate");
  });
});
