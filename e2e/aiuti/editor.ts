// Aiuti dei test dell'editor: il titolo del documento e il pannello Stampa
// (pulsante, scontrino, le righe e il menu Carta).
import { expect, type Page } from "@playwright/test";
import { titleBar } from "../fixtures";

/** Il pulsante che stampa, in fondo al pannello dell'editor: "Stampa 3 pagine", "Stampa 3 pagine × 2", "Stampa i fronti (1° giro)" */
export const printButton = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: /^Stampa( 1 pagina| \d+ pagine| la foto)?( × \d+)?$|^Stampa i fronti \(1° giro\)$/ });
/** Il riquadro sopra il pulsante: i fogli che escono, o perché non si stampa */
export const sheetsBox = (page: Page) => page.getByRole("complementary", { name: "Pannello" }).locator("[aria-live]").last();
/**
 * Il titolo dell'editor: il nome del documento, nella barra del titolo (T6;
 * prima nell'intestazione dell'editor, che non lo ripete più)
 */
export const editorTitle = (page: Page, name: string | RegExp) => titleBar(page).getByRole("heading", { name });
/** L'editor è aperto: il suo pulsante Chiudi, a sinistra nella barra del titolo */
export const editorClose = (page: Page) => page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true });

/**
 * Mostra tutte le scelte del pannello Stampa. Dal T13 non c'è più «Altre
 * opzioni»: le scelte sono righe. Si riapre la riga che riassume colore, carta
 * e margini (con il campo delle pagine aperto) e il menu Carta, con i campi
 * Formato e Tipo.
 */
export async function openMoreOptions(page: Page) {
  const panel = page.getByRole("complementary", { name: "Pannello" });
  await expect(panel.getByRole("switch", { name: "Fronte e retro" }).or(panel.getByText(/^Una foto sola/))).toBeVisible();
  const folded = panel.getByRole("button", { name: /^Colore, carta, margini/ });
  if (await folded.count()) await folded.click();
  const paper = panel.getByRole("button", { name: /^Carta\b/ });
  await expect(paper).toBeEnabled({ timeout: 10_000 });
  if ((await paper.getAttribute("aria-expanded")) === "false") await paper.click();
  await expect(paper).toHaveAttribute("aria-expanded", "true");
}
/** Un interruttore del pannello Stampa: "Fronte e retro" */
export const optionSwitch = (page: Page, name: string) => page.getByRole("main").getByRole("switch", { name });
/** Le pagine da stampare scritte a mano: la riga Pagine → Scegli */
export async function choosePages(page: Page, range: string) {
  const field = page.getByRole("textbox", { name: "Quali pagine" });
  if (!(await field.count())) await page.getByRole("group", { name: "Pagine" }).getByRole("button", { name: "Scegli" }).click();
  await field.fill(range);
}
