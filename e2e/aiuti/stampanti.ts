// Le stampanti ricordate e i posti da cui si cambiano, per le prove che passano da una all'altra.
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

/** La fascia della Scrivania con quella in uso, e «Cambia» con il suo elenco */
export const printerStrip = (page: Page) => page.getByRole("region", { name: "Stampante in uso" });
export const changePrinter = (page: Page) => page.getByRole("main").getByRole("button", { name: "Cambia stampante" });
export const printersMenu = (page: Page) => page.getByRole("dialog", { name: "Cambia stampante" });
export const addPrinterDialog = (page: Page) => page.getByRole("dialog", { name: "Aggiungi stampante" });
/** L'avviso al posto della fascia: quella in uso non risponde e in rete ce n'è un'altra */
export const otherPrinter = (page: Page) => page.getByRole("region", { name: "Un'altra stampante" });
/** L'elenco nella pagina Stampanti */
export const myPrinters = (page: Page) => page.getByRole("region", { name: "Le tue stampanti" });

/** Entra o esce dallo schermo intero: durante l'animazione la pagina si ridimensiona e la finestra dice ancora com'era, poi manda il suo evento */
export const setFullscreen = (page: Page, on: boolean) =>
  page.evaluate(async (on) => {
    window.dispatchEvent(new Event("resize"));
    await new Promise((r) => setTimeout(r, 400));
    window.__e2e.fullscreen = on;
    const tauri = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    await tauri.invoke("plugin:event|emit", { event: "tauri://resize", payload: { width: 1512, height: 982 } });
  }, on);
