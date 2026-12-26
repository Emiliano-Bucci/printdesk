// Le stampanti ricordate, per le prove che passano da una all'altra.
import type { Page } from "@playwright/test";
import { ENVY } from "../../src/e2e/scenarios/stampanti";
import { BROTHER, FOUND } from "../../src/e2e/scenarios/printer";

export interface Saved {
  name?: string;
  found: typeof FOUND;
}
export const CASA: Saved = { name: "Casa", found: FOUND };
export const STUDIO: Saved = { name: "Studio", found: BROTHER };
export const MARTA: Saved = { name: "Da Marta", found: ENVY };

/** Le stampanti ricordate, la prima in uso. Prima di aprire l'app; ricaricando resta quella scelta */
export async function remember(page: Page, ...all: Saved[]) {
  await page.addInitScript(
    (all) => {
      if (localStorage.getItem("printdesk.printers")) return;
      localStorage.setItem("printdesk.printers", JSON.stringify(all));
      localStorage.setItem("printdesk.printer", JSON.stringify(all[0]));
    },
    all.map(({ name, found: f }) => ({
      target: { host: f.address, port: f.port, path: f.path },
      label: f.model!.replace(/^HP /, ""),
      uuid: f.uuid!.replace("urn:uuid:", ""),
      ...(name && { name }),
    })),
  );
}
