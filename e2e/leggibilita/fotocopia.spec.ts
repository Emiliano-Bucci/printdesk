// La leggibilità della Fotocopia (T29/AC5 e T29/AC6), in chiaro e in scuro: un test
// per ogni voce del catalogo (docs/design/catalogo/fotocopia.md) con
// `Task scuro: T29`. Come si misura sta in e2e/aiuti/leggibilita.ts.
//
// La radice è il foglio Fotocopia: sotto il velo la Scrivania non si usa.
import type { Page } from "@playwright/test";
import { copySheet, copySource, holdWhenScanned, makeCopies, moreCopies } from "../aiuti/fotocopia";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { copyTile, expect, holdJobs, openApp, zoneWord, type ScenarioName } from "../fixtures";

async function apriFoglio(page: Page, scenario: ScenarioName) {
  await openApp(page, { scenario });
  await expect(zoneWord(page)).toHaveText("Pronta", { timeout: 10_000 });
  await copyTile(page).click();
  await expect(copySheet(page)).toBeVisible();
}

/** Due copie dal vetro, pronte da fare */
async function dueCopie(page: Page) {
  await apriFoglio(page, "pronta");
  await moreCopies(page).click();
  await expect(makeCopies(page)).toHaveText("Fai 2 copie");
  await expect(copySource(page, "Dal vetro")).toHaveAttribute("aria-pressed", "true");
}

/** La prima copia in stampa, con il lavoro trattenuto */
async function inCorso(page: Page) {
  await dueCopie(page);
  await holdWhenScanned(page);
  await makeCopies(page).click();
  await expect(copySheet(page).getByText("Copia 1 di 2", { exact: true })).toBeVisible({ timeout: 15_000 });
}

const VOCI: Voce[] = [
  {
    voce: "Dal vetro",
    apri: async (page) => {
      await dueCopie(page);
      return [copySheet(page)];
    },
  },
  {
    voce: "Dall'alimentatore vuoto",
    apri: async (page) => {
      await apriFoglio(page, "alimentatore-vuoto");
      await copySource(page, "Dall'alimentatore").click();
      await expect(copySource(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
      const empty = copySheet(page).getByText("L'alimentatore è vuoto: metti i fogli a faccia in su.", { exact: true });
      await expect(empty).toBeVisible({ timeout: 10_000 });
      return [copySheet(page)];
    },
  },
  {
    voce: "Copia in corso",
    apri: async (page) => {
      await inCorso(page);
      return [copySheet(page)];
    },
  },
  {
    voce: "Copia finita",
    apri: async (page) => {
      await inCorso(page);
      await holdJobs(page, false);
      await expect(copySheet(page).getByText("Sono uscite 2 copie", { exact: true })).toBeVisible({ timeout: 20_000 });
      return [copySheet(page)];
    },
  },
];

provaLeggibilita("fotocopia", VOCI, copySheet);
