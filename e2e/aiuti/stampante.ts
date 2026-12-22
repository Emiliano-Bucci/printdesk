// Aiuti dei test della pagina Stampante (T20, tavole cp/stampante*.html): la
// pagina aperta in uno scenario e le sue parti, cercate per ruolo e per
// testo. A sinistra il modello, lo stato come titolo, le cartucce e la nota;
// a destra gli elenchi `Manutenzione`, `Energia`, `Collegamento` e `Dalle
// altre app`, ognuno una regione con il nome del suo titolo. Quando la
// stampante non risponde, a destra c'è la regione `Proviamo a ritrovarla`.
import { expect, type Locator, type Page } from "@playwright/test";
import { goTo, navItem, openApp, zoneWord, type ScenarioName } from "../fixtures";

/** Il `main` della pagina Stampante */
export const printerMain = (page: Page) => page.getByRole("main");

/** Il titolo dello stato a sinistra ("Pronta", "A riposo", "Non risponde") */
export const printerTitle = (page: Page, word: string) => printerMain(page).getByRole("heading", { name: word, exact: true });

/** Uno degli elenchi a destra: la regione con il nome del suo titolo */
export const printerList = (page: Page, name: "Manutenzione" | "Energia" | "Collegamento" | "Dalle altre app") =>
  printerMain(page).getByRole("region", { name, exact: true });

/** La riga richiudibile «Dettagli tecnici» nell'elenco Collegamento */
export const technicalRow = (page: Page) => printerList(page, "Collegamento").getByRole("button", { name: /^Dettagli tecnici/ });

/** La colonna destra quando la stampante non risponde */
export const findAgain = (page: Page) => printerMain(page).getByRole("region", { name: "Proviamo a ritrovarla", exact: true });

/** «Compra cartucce HP 302», pulsante o collegamento */
export const buyCartridges = (page: Page) => {
  const name = "Compra cartucce HP 302";
  return printerMain(page).getByRole("button", { name, exact: true }).or(printerMain(page).getByRole("link", { name, exact: true }));
};

/** Il disegno di una cartuccia, con il nome che dice colore e livello ("Nero al 80 per cento") */
export const cartridge = (page: Page, ink: "Nero" | "Colore", level: number) =>
  printerMain(page).getByRole("img", { name: new RegExp(`^${ink}\\b.*\\b${level}\\b`) });

/**
 * Apre l'app nello scenario e va alla pagina Stampante dalla barra laterale,
 * dopo la prima lettura dello stato. `savedStatus` come in openApp.
 */
export async function openPrinterPage(page: Page, scenario: ScenarioName, opts: { savedStatus?: boolean | ScenarioName } = {}) {
  await openApp(page, { scenario, ...opts });
  await expect(zoneWord(page)).not.toHaveText("Un attimo", { timeout: 10_000 });
  await goTo(page, "Stampante");
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
}

/** L'opacità che arriva all'elemento: il prodotto delle opacità fino al `main` */
export const shownOpacity = (locator: Locator) =>
  locator.evaluate((el) => {
    let value = 1;
    for (let at: Element | null = el; at && at.tagName !== "MAIN"; at = at.parentElement) value *= Number(getComputedStyle(at).opacity);
    return value;
  });
