// Aiuti dei test dell'editor: il titolo del documento e il pannello Stampa
// (pulsante, scontrino, «Altre opzioni»).
import { expect, type Page } from "@playwright/test";

/** Il pulsante che stampa, in fondo al pannello dell'editor: "Stampa 3 pagine", "Stampa 3 pagine × 2", "Stampa i fronti (1° giro)" */
export const printButton = (page: Page) =>
  page.getByRole("main").getByRole("button", { name: /^Stampa( 1 pagina| \d+ pagine)?( × \d+)?$|^Stampa i fronti \(1° giro\)$/ });
/** Il riquadro sopra il pulsante: i fogli che escono, o perché non si stampa */
export const sheetsBox = (page: Page) => page.getByRole("complementary", { name: "Pannello" }).locator("[aria-live]").last();
/** Il titolo dell'editor: il nome del documento */
export const editorTitle = (page: Page, name: string | RegExp) => page.getByRole("main").getByRole("heading", { level: 2, name });
/** L'editor è aperto: il suo pulsante Chiudi, in alto */
export const editorClose = (page: Page) => page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true });

/** Apre «Altre opzioni» nel pannello Stampa, se è chiuso */
export async function openMoreOptions(page: Page) {
  const fold = page.getByRole("main").getByRole("button", { name: /^Altre opzioni/ });
  if ((await fold.getAttribute("aria-expanded")) === "false") await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
}
/** Un interruttore di «Altre opzioni»: "Fronte e retro", "Senza bordi" */
export const optionSwitch = (page: Page, name: string) => page.getByRole("main").getByRole("switch", { name });
/** Le pagine da stampare scritte a mano: «Altre opzioni» → Pagine → Scegli */
export async function choosePages(page: Page, range: string) {
  await openMoreOptions(page);
  const field = page.getByRole("textbox", { name: "Quali pagine" });
  if (!(await field.count())) await page.getByRole("group", { name: "Pagine" }).getByRole("button", { name: "Scegli" }).click();
  await field.fill(range);
}
