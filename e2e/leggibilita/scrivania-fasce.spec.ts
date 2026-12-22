// La leggibilità della Scrivania con una fascia in cima (T27/AC6 e T27/AC7),
// in chiaro e in scuro: un test per ogni voce del catalogo
// (docs/design/catalogo/scrivania.md) con `Task scuro: T27`. Come si misura
// sta in e2e/aiuti/leggibilita.ts.
//
// I testi si leggono in tutta la Scrivania; gli stati dei controlli solo nella
// fascia, perché il resto è quello di e2e/leggibilita/scrivania.spec.ts.
import type { Page } from "@playwright/test";
import { PRINTS_NOW, type ScenarioName } from "../../src/e2e/scenarios";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { desk, goTo, printHeldAtSheet, printRejectedAtSheet } from "../aiuti/scrivania";
import { expect, openApp, pillWord, setScenario } from "../fixtures";

async function apriPronta(page: Page, scenario: ScenarioName) {
  await page.clock.setFixedTime(PRINTS_NOW);
  await openApp(page, { scenario });
  await expect(pillWord(page)).toHaveText("Pronta");
}

const VOCI: Voce[] = [
  {
    voce: "Carta finita",
    apri: async (page) => {
      await apriPronta(page, "documenti-stampe-24");
      await printHeldAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
      await setScenario(page, "carta-finita");
      await goTo(page, "Scrivania");
      return [desk(page).getByRole("alert", { name: "Carta finita" })];
    },
  },
  {
    voce: "Non risponde",
    apri: async (page) => {
      await page.clock.setFixedTime(PRINTS_NOW);
      await openApp(page, { scenario: "non-risponde-documenti", savedStatus: "pronta" });
      const band = desk(page).getByRole("region", { name: "La stampante non risponde" });
      await expect(band).toBeVisible();
      return [band];
    },
  },
  {
    voce: "Inchiostro in esaurimento",
    apri: async (page) => {
      await apriPronta(page, "inchiostro-basso-documenti");
      const band = desk(page).getByRole("region", { name: "Colore quasi finito" });
      await expect(band).toBeVisible({ timeout: 10_000 });
      return [band];
    },
  },
  {
    voce: "Stampa da riprendere",
    apri: async (page) => {
      await apriPronta(page, "documenti-stampe-24");
      await printRejectedAtSheet(page, { name: "relazione.pdf", pages: 3, sheet: 2 });
      return [desk(page).getByRole("alert", { name: "relazione.pdf non è finita", exact: true })];
    },
  },
  {
    voce: "Nuovo indirizzo",
    apri: async (page) => {
      await page.clock.setFixedTime(PRINTS_NOW);
      await openApp(page, { scenario: "nuovo-indirizzo-documenti", savedStatus: "pronta" });
      const use = desk(page).getByRole("button", { name: "Usa il nuovo indirizzo", exact: true });
      await expect(use).toBeVisible({ timeout: 10_000 });
      return [desk(page).getByRole("alert", { name: "Nuovo indirizzo", exact: true })];
    },
  },
];

provaLeggibilita("scrivania con le fasce", VOCI, desk);
