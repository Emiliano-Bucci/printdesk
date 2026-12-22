// La leggibilità della stampa in corso (T31/AC7 e T31/AC8), in chiaro e in
// scuro: un test per ogni voce del catalogo (docs/design/catalogo/stampa.md)
// con `Task scuro: T31`. Come si misura sta in e2e/aiuti/leggibilita.ts.
//
// La radice è l'editor intero: il pannello con i passi e, al centro, i fogli da
// girare o le domande sul foglio di prova. I numeri sui fogli disegnati sono
// sulla carta (`data-foglio`) e non si misurano. Dei controlli si provano
// quelli di queste schermate: il pannello e le due domande.
import type { Page } from "@playwright/test";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { printHeldAtSheet } from "../aiuti/scrivania";
import { chooseDuplex, expectStep, printTestSheet, rejectSheet, runPanel, runTitle, testQuestion, turnTitle } from "../aiuti/stampa";
import { expect, openApp, openPrint, pillWord, printButton, setScenario } from "../fixtures";

/** Il foglio 2 di 3 è nella stampante, con i lavori trattenuti */
async function inCorso(page: Page) {
  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
  await expect(runTitle(page, "Stampa in corso")).toBeVisible();
}

const VOCI: Voce[] = [
  {
    voce: "Stampa in corso",
    apri: async (page) => {
      await inCorso(page);
      await expectStep(page, "Inviate alla stampante", "in corso", "Foglio 2 di 3");
      return [runPanel(page)];
    },
  },
  {
    voce: "In pausa per la carta",
    apri: async (page) => {
      await inCorso(page);
      await setScenario(page, "carta-finita-in-stampa");
      await expect(runTitle(page, "Stampa in pausa")).toBeVisible({ timeout: 5_000 });
      return [runPanel(page)];
    },
  },
  {
    voce: "Gira i fogli",
    apri: async (page) => {
      await openPrint(page);
      // Al secondo tema la scelta è già salvata
      await chooseDuplex(page);
      await printButton(page).click();
      await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
      return [runPanel(page)];
    },
  },
  {
    voce: "Foglio di prova",
    apri: async (page) => {
      await openPrint(page);
      await printTestSheet(page);
      // Una risposta data e «Salva» acceso: tutti i controlli in vista
      await testQuestion(page, /^Dietro all'1/).getByRole("button", { name: "2", exact: true }).click();
      await testQuestion(page, /^La freccia del 2/).getByRole("button", { name: "No, è capovolta" }).click();
      return [page.getByRole("main").getByRole("region", { name: "Com'è uscito il foglio di prova?" })];
    },
  },
  {
    voce: "Stampa finita",
    apri: async (page) => {
      await openPrint(page);
      await printButton(page).click();
      await expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 20_000 });
      return [runPanel(page)];
    },
  },
  {
    voce: "Stampa non riuscita",
    apri: async (page) => {
      await openPrint(page);
      await rejectSheet(page, 2);
      await printButton(page).click();
      await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
      return [runPanel(page)];
    },
  },
];

provaLeggibilita("stampa", VOCI, (page) => page.getByRole("main"));
