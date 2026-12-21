// Aiuti dei test della Scrivania: i riquadri e il passaggio da una pagina
// all'altra. I testi dei riquadri si cercano solo da qui (e dagli spec della
// Scrivania): gli altri spec passano da questi aiuti.
import { expect, type Page } from "@playwright/test";
import { navItem, type Place } from "../fixtures";

/** I nomi interi dei riquadri, come li legge un lettore di schermo */
export const TILE_NAMES = {
  copy: "Fotocopia Copie dal vetro o dall'alimentatore",
  scan: "Scansiona In PDF, anche più pagine",
} as const;

/** Il riquadro Stampa un file della Scrivania: apre la scelta del file */
export const printTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Stampa un file/ });
/** Il riquadro Fotocopia della Scrivania: apre il foglio Fotocopia */
export const copyTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Fotocopia/ });
/** Il riquadro Scansiona della Scrivania ("Scansiona In PDF, anche più pagine") */
export const scanTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Scansiona In PDF/ });

/**
 * Va a una pagina: Scrivania, Documenti e Stampante con la barra laterale,
 * Stampa e Scansione con i riquadri della Scrivania (come l'utente). Stampa
 * solo durante una stampa, che il riquadro riporta all'editor: altrimenti apre
 * la scelta del file (openPrint, o il campo file). Scansione apre l'editor in
 * modalità scansione, o durante una stampa l'editor con la stampa (T6): chi
 * chiama controlla quale dei due.
 */
export async function goTo(page: Page, where: Place | "Stampa" | "Scansione") {
  if (where === "Stampa" || where === "Scansione") {
    await goTo(page, "Scrivania");
    const tile = where === "Stampa" ? printTile(page) : scanTile(page);
    await tile.click();
    await expect(tile).toHaveCount(0);
    return;
  }
  await navItem(page, where).click();
  await expect(navItem(page, where)).toHaveAttribute("aria-current", "page");
}
