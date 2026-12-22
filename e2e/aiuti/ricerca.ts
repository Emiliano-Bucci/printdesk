// Aiuti dei test della Ricerca della stampante (T10): il titolo della pagina,
// i comandi e il campo dell'indirizzo, cercati per ruolo e testo.
import type { Locator, Page } from "@playwright/test";

/** Il titolo della ricerca finita: «Ho trovato N stampanti», «Non ho trovato stampanti» */
export const searchTitle = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

/** «Cerca di nuovo» */
export const searchAgain = (page: Page) => page.getByRole("button", { name: "Cerca di nuovo" });

/** I pulsanti «Usa questa», uno per stampante trovata */
export const useThis = (page: Page) => page.getByRole("button", { name: "Usa questa" });

/** Il collegamento «Scrivi il suo indirizzo» (un link, o un pulsante con l'aspetto di un link) */
export const writeAddress = (page: Page) =>
  page
    .getByRole("link", { name: "Scrivi il suo indirizzo" })
    .or(page.getByRole("button", { name: "Scrivi il suo indirizzo" }));

/** Il campo dell'indirizzo scritto a mano: l'unica casella di testo della pagina */
export const addressField = (page: Page) => page.getByRole("textbox");

/** «Collega» */
export const connect = (page: Page) => page.getByRole("button", { name: "Collega" });

/** Il testo dell'errore sotto il campo per l'indirizzo che non risponde */
export const noAnswer = (address: string) =>
  `Nessuna risposta da ${address}: controlla l'indirizzo e che sia accesa.`;

/**
 * Un colore CSS rosso o arancio bruciato come il segnale della tavola
 * (#c2410c): il rosso nettamente sopra verde e blu.
 */
const isSignal = (css: string) =>
  [...css.matchAll(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/g)].some(([, r, g, b, a]) => {
    const [R, G, B] = [Number(r), Number(g), Number(b)];
    return (a === undefined || Number(a) > 0.5) && R >= 150 && R - G >= 80 && R - B >= 100;
  });

/**
 * Il campo ha il bordo rosso: il colore del bordo, l'ombra interna o il
 * contorno del campo, o del riquadro che lo contiene (la tavola lo disegna
 * con un'ombra interna di 1,5 px), è quello del segnale.
 */
export async function hasSignalBorder(field: Locator): Promise<boolean> {
  const styles = await field.evaluate((el) => {
    const read = (node: Element | null) => {
      if (!node) return "";
      const s = getComputedStyle(node);
      const sides = ["Top", "Right", "Bottom", "Left"].filter(
        (side) => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0,
      );
      return [
        ...sides.map((side) => s.getPropertyValue(`border-${side.toLowerCase()}-color`)),
        s.boxShadow,
        parseFloat(s.outlineWidth) > 0 && s.outlineStyle !== "none" ? s.outlineColor : "",
      ].join(" ");
    };
    return [read(el), read(el.parentElement)];
  });
  return styles.some(isSignal);
}
