// Aiuti dei test di Documenti: la griglia delle schede e il pannello a destra.
import type { Page } from "@playwright/test";

/** In Documenti, le schede della griglia (una per documento) */
export const docCards = (page: Page) => page.getByRole("main").getByRole("listitem");
/** In Documenti, la scheda di un documento: il pulsante che la sceglie */
export const docCard = (page: Page, name: string) =>
  docCards(page).filter({ has: page.getByText(name, { exact: true }) }).getByRole("button");
/** In Documenti, il pannello a destra: la scansione scelta, o l'invito a sceglierne una */
export const docPanel = (page: Page) => page.getByRole("region", { name: "Documento scelto" });
