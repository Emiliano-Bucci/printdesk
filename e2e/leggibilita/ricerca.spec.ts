// La leggibilità della Ricerca (T28/AC3 e T28/AC4), in chiaro e in scuro: un test
// per ogni voce del catalogo (docs/design/catalogo/ricerca.md) con
// `Task scuro: T28`. Come si misura sta in e2e/aiuti/leggibilita.ts.
//
// «Stampanti trovate» si misura anche con «Scrivi il suo indirizzo» aperto. La
// radice è tutta l'app (`#root`): la Ricerca non ha barra laterale.
import type { Page } from "@playwright/test";
import { provaLeggibilita, type Voce } from "../aiuti/leggibilita";
import { addressField, connect, noAnswer, searchTitle, useThis, writeAddress } from "../aiuti/ricerca";
import { expect, openApp } from "../fixtures";

const ADDRESS = "192.168.1.20";
const radice = (page: Page) => page.locator("#root");

async function trovate(page: Page) {
  await openApp(page, { scenario: "cp-ricerca-due", savedPrinter: false });
  await expect(searchTitle(page, "Ho trovato 2 stampanti")).toBeVisible({ timeout: 10_000 });
  await expect(useThis(page)).toHaveCount(2);
}

const VOCI: Voce[] = [
  {
    voce: "Stampanti trovate",
    apri: [
      async (page) => {
        await trovate(page);
        return [radice(page)];
      },
      async (page) => {
        await trovate(page);
        await writeAddress(page).click();
        await expect(addressField(page)).toBeVisible();
        return [radice(page)];
      },
    ],
  },
  {
    voce: "Nessuna stampante e indirizzo a mano",
    apri: async (page) => {
      await openApp(page, { scenario: "cp-ricerca-nessuna", savedPrinter: false });
      await expect(searchTitle(page, "Non ho trovato stampanti")).toBeVisible({ timeout: 10_000 });
      await addressField(page).fill(ADDRESS);
      await connect(page).click();
      await expect(page.getByText(noAnswer(ADDRESS), { exact: true })).toBeVisible();
      await expect(connect(page)).toBeEnabled();
      return [radice(page)];
    },
  },
];

provaLeggibilita("ricerca", VOCI, radice);
