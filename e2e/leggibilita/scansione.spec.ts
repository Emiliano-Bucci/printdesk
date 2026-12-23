// La leggibilità della scansione (T32/AC5 e T32/AC6), in chiaro e in scuro: un
// test per ogni voce del catalogo (docs/design/catalogo/scansione.md) con
// `Task scuro: T32`. Come si misura sta in e2e/aiuti/leggibilita.ts.
//
// La radice è l'editor (`main`): la barra laterale e la barra del titolo sono
// del tronco (e2e/leggibilita/tronco.spec.ts).
import type { Page } from "@playwright/test";
import { editorClose } from "../aiuti/editor";
import { expect } from "../fixtures";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { jamAfterTwo, openScanMode, scanGlassPages, secondPageUnderway } from "../aiuti/scansione";

const editor = (page: Page) => page.getByRole("main");

/** Le voci con `Task scuro: T32` nel catalogo, con i passi degli spec di design */
const VOCI: Voce[] = [
  {
    voce: "Pronta, dal vetro",
    apri: async (page) => {
      await openScanMode(page);
      return [editor(page)];
    },
  },
  {
    voce: "Scansione in corso",
    apri: async (page) => {
      await secondPageUnderway(page);
      return [editor(page)];
    },
  },
  {
    voce: "Più pagine dal vetro",
    apri: async (page) => {
      await openScanMode(page);
      await scanGlassPages(page, 3);
      return [editor(page)];
    },
  },
  {
    voce: "Chiudere senza salvare",
    apri: async (page) => {
      await openScanMode(page);
      await scanGlassPages(page, 3);
      await editorClose(page).click();
      const question = page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });
      await expect(question).toBeVisible();
      return [question];
    },
  },
  {
    voce: "Dall'alimentatore, incompleta",
    apri: async (page) => {
      await jamAfterTwo(page);
      return [editor(page)];
    },
  },
];

provaLeggibilita("scansione", VOCI, editor);
