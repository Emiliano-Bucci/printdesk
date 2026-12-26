// La leggibilità del foglio da comporre, in chiaro e in scuro: un test per ogni voce del catalogo
// (docs/design/catalogo/componi.md) con `Task scuro: T14`, T19 o T31. Come si misura sta in e2e/aiuti/leggibilita.ts.
import type { Page } from "@playwright/test";
import { PRINTS_NOW } from "../../src/e2e/scenarios";
import { barButton, composePanel, composeTile, documentsDialog, elementDots, openCompose, openScan, pagesDialog, scanDialog, sheetDots, sheetStrip, theSheet } from "../aiuti/componi";
import { askDocument, askPages, choosePhoto, cropPhoto, openAddMenu, photoOutside, scanSheet, turnPhoto, twoSheets } from "../aiuti/componi-schermate";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { desk, expect, openApp, openPrint, zoneWord } from "../fixtures";

const sheet = (page: Page) => page.getByRole("main", { name: "Componi un foglio" });
const menu = (page: Page) => page.getByRole("menu", { name: "Aggiungi" });
const tools = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" });

const onSheet = (then?: (page: Page) => Promise<unknown>, root = sheet) => async (page: Page) => {
  await openCompose(page);
  await then?.(page);
  return [root(page)];
};
async function withRecents(page: Page) {
  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(composeTile(page)).toBeVisible();
}

const FOGLIO: Voce[] = [
  { voce: "Foglio vuoto", apri: onSheet() },
  { voce: "Un elemento scelto", apri: onSheet(choosePhoto) },
  { voce: "Ritagliare un elemento", apri: onSheet((p) => cropPhoto(p)) },
  { voce: "Un elemento ritagliato", apri: onSheet((p) => cropPhoto(p, true)) },
  { voce: "Un elemento girato", apri: onSheet(turnPhoto) },
  {
    voce: "Più elementi su due fogli",
    apri: async (page) => {
      await onSheet((p) => twoSheets(p, true))(page);
      // Non le foto: premendone un'altra la scheda dell'elemento, con i suoi campi, diventa la sua
      return [page.getByRole("toolbar", { name: "Il foglio" }), sheetStrip(page)];
    },
  },
  { voce: "Un elemento fuori dall'area di stampa", apri: onSheet(photoOutside) },
  {
    voce: "Due fogli da stampare",
    apri: async (page) => {
      await onSheet((p) => twoSheets(p))(page);
      // Senza la navigazione completa da tastiera del Mac, Tab in WebKit salta i pulsanti e arriva alle foto: ne sceglierebbe una, e il pannello diventerebbe il suo
      await theSheet(page).evaluate((el: HTMLElement) => void (el.inert = true));
      return [sheetStrip(page), composePanel(page)];
    },
  },
];
provaLeggibilita("componi", FOGLIO, sheet);

provaLeggibilita("componi", [{ voce: "Menu Aggiungi", apri: onSheet(openAddMenu, menu) }], menu);
provaLeggibilita("componi", [{ voce: "Quali pagine di un PDF", apri: onSheet(askPages, pagesDialog) }], pagesDialog);
provaLeggibilita(
  "componi",
  [
    {
      voce: "Quale documento salvato",
      apri: async (page) => {
        await openCompose(page, { scenario: "archivio" });
        await askDocument(page);
        return [documentsDialog(page)];
      },
    },
  ],
  documentsDialog,
);
const SCANSIONE: Voce[] = [
  { voce: "Una scansione da aggiungere", apri: onSheet(openScan, scanDialog) },
  { voce: "La scansione arrivata", apri: onSheet(scanSheet, scanDialog) },
];
provaLeggibilita("componi", SCANSIONE, scanDialog);

const SCRIVANIA: Voce[] = [
  {
    voce: "La terza azione sulla Scrivania",
    apri: async (page) => {
      await withRecents(page);
      return [composeTile(page).locator("..")];
    },
  },
  {
    voce: "Recenti a schede larghe",
    apri: async (page) => {
      await withRecents(page);
      return [desk(page).getByRole("region", { name: "Recenti" })];
    },
  },
];
provaLeggibilita("componi", SCRIVANIA, desk);
provaLeggibilita(
  "componi",
  [
    {
      voce: "Componi nella barra dell'editor",
      apri: async (page) => {
        await openPrint(page);
        return [tools(page)];
      },
    },
  ],
  tools,
);

// Uno dei tre puntini, o la domanda di Elimina, dentro la finestra e non nel foglio
const actions = (page: Page) => page.getByRole("menu", { name: /^Azioni per/ });
const question = (page: Page) => page.getByRole("alertdialog");
const MENU: Voce[] = [
  {
    voce: "Il menu di un elemento",
    apri: onSheet(async (p) => {
      await choosePhoto(p);
      await elementDots(p).click();
    }, actions),
  },
  {
    voce: "Il menu di un foglio",
    apri: onSheet(async (p) => {
      await twoSheets(p);
      await sheetDots(p, 1).click();
    }, actions),
  },
  {
    voce: "Il menu di un recente",
    apri: async (page) => {
      await withRecents(page);
      await desk(page).getByRole("button", { name: /^Azioni per/ }).first().click();
      return [actions(page)];
    },
  },
];
provaLeggibilita("componi", MENU, actions);
provaLeggibilita(
  "componi",
  [
    {
      voce: "Eliminare il foglio aperto",
      apri: onSheet(async (p) => {
        await choosePhoto(p);
        await barButton(p, "Elimina").click();
      }, question),
    },
  ],
  question,
);
