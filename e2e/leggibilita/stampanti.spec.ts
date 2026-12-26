// La leggibilità del cambio stampante (T27/AC4 di docs/plans/cambio-stampante.md), in chiaro e in scuro: un test per ogni
// voce di docs/design/catalogo/stampanti.md. Gli stati sono quelli delle tavole (e2e/aiuti/stampanti-design.ts), come si
// misura sta in e2e/aiuti/leggibilita.ts.
import type { Locator, Page } from "@playwright/test";
import { provaLeggibilita } from "../aiuti/leggibilita";
import { addPrinterDialog, myPrinters, otherPrinter, printersMenu, printerStrip } from "../aiuti/stampanti";
import { openPrinterState } from "../aiuti/stampanti-design";
import { pillPanel } from "../fixtures";

const at = (slug: Parameters<typeof openPrinterState>[1], root: (page: Page) => Locator) => async (page: Page) => {
  await openPrinterState(page, slug);
  return [root(page)];
};
const sidebar = (page: Page) => page.getByRole("navigation");

provaLeggibilita(
  "stampanti",
  [
    { voce: "La pillola con le altre stampanti", apri: at("pillola", pillPanel) },
    { voce: "Un'altra stampante in uso", apri: at("altra", pillPanel) },
  ],
  pillPanel,
);
provaLeggibilita("stampanti", [{ voce: "Aggiungere una stampante", apri: at("aggiungi", addPrinterDialog) }], addPrinterDialog);
provaLeggibilita("stampanti", [{ voce: "Le tue stampanti", apri: at("pagina", myPrinters) }], (page) => page.getByRole("main"));
provaLeggibilita("stampanti", [{ voce: "La fascia della stampante in uso", apri: at("insieme", printerStrip) }], printerStrip);
provaLeggibilita("stampanti", [{ voce: "Cambia stampante dalla Scrivania", apri: at("insieme-cambia", printersMenu) }], printersMenu);
provaLeggibilita("stampanti", [{ voce: "Casa non risponde, qui c'è un'altra", apri: at("insieme-fuori", otherPrinter) }], otherPrinter);
provaLeggibilita("stampanti", [{ voce: "A schermo intero", apri: at("insieme-intero", sidebar) }], sidebar);
