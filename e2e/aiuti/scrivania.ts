// Aiuti dei test della Scrivania: i riquadri e il passaggio da una pagina
// all'altra. I testi dei riquadri si cercano solo da qui (e dagli spec della
// Scrivania): gli altri spec passano da questi aiuti.
import { expect, type Page } from "@playwright/test";
import { makePdf, navItem, pillDetail, pillWord, sections, type Place } from "../fixtures";
import { editorClose, printButton } from "./editor";

/** I nomi interi delle schede Fotocopia e Scansiona, come li legge un lettore di schermo */
export const TILE_NAMES = {
  copy: "Fotocopia Dal vetro o dall'alimentatore",
  scan: "Scansiona In PDF o JPG, anche più pagine",
} as const;

/** «Scegli un file ⌘O» nella zona Stampa un file della Scrivania: apre la scelta del file */
export const printTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Scegli un file/ });
/** Il riquadro Fotocopia della Scrivania: apre il foglio Fotocopia */
export const copyTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Fotocopia/ });
/** La scheda Scansiona della Scrivania ("Scansiona In PDF o JPG, anche più pagine") */
export const scanTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Scansiona In PDF/ });

/**
 * La Scrivania: il suo `main`, con l'etichetta accessibile `Scrivania` (T6).
 * Gli spec delle altre aree la riconoscono da qui, non dal titolo.
 */
export const desk = (page: Page, opts: { includeHidden?: boolean } = {}) =>
  page.getByRole("main", { name: "Scrivania", exact: true, ...opts });

/**
 * Va a una pagina: Scrivania, Documenti e Stampante con la barra laterale,
 * Stampa e Scansione con i riquadri della Scrivania (come l'utente). Stampa
 * solo durante una stampa, che il riquadro riporta all'editor: altrimenti apre
 * la scelta del file (openPrint, o il campo file). Scansione apre l'editor in
 * modalità scansione, o durante una stampa l'editor con la stampa: chi chiama
 * controlla quale dei due. Dall'editor, a finestra intera senza barra
 * laterale (T6), prima `Chiudi`, che riporta alla Scrivania: la stampa in
 * corso continua, e una stampa fallita che si può riprendere resta.
 */
export async function goTo(page: Page, where: Place | "Stampa" | "Scansione") {
  if (where === "Stampa" || where === "Scansione") {
    await goTo(page, "Scrivania");
    const tile = where === "Stampa" ? printTile(page) : scanTile(page);
    await tile.click();
    await expect(tile).toHaveCount(0);
    return;
  }
  const close = editorClose(page);
  if (!(await sections(page).isVisible()) && (await close.isVisible())) {
    await close.click();
    await expect(sections(page)).toBeVisible();
  }
  await navItem(page, where).click();
  await expect(navItem(page, where)).toHaveAttribute("aria-current", "page");
}

/**
 * Dalla Scrivania stampa `name` (un PDF di `pages` pagine) e la ferma al foglio
 * `sheet`: i lavori si trattengono nel fotogramma in cui la pillola dice
 * «foglio <sheet> di <pages>», come nella tavola cp/scrivania-instampa. Si
 * resta nell'editor, con la stampa ferma lì: chi chiama la libera
 * (holdJobs(page, false)) o la lascia ferma.
 */
export async function printHeldAtSheet(page: Page, { name, pages, sheet }: { name: string; pages: number; sheet: number }) {
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  await (await chooser).setFiles({ name, mimeType: "application/pdf", buffer: makePdf(pages) });
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });
  await page.evaluate((at) => {
    const observer = new MutationObserver(() => {
      const detail = document.querySelector('button[aria-label^="Stato della stampante"] [data-part="detail"]');
      if (detail?.textContent !== at) return;
      window.__e2e.hold(true);
      observer.disconnect();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  }, `foglio ${sheet} di ${pages}`);
  await printButton(page).click();
  await expect(pillDetail(page)).toHaveText(`foglio ${sheet} di ${pages}`, { timeout: 15_000 });
  await expect(pillWord(page)).toHaveText(`Stampa ${name}`);
}

/**
 * Dalla Scrivania stampa `name` (un PDF di `pages` pagine) e fa rifiutare dalla
 * stampante il foglio `sheet` (codice IPP 0x040B, come lo scenario
 * "stampa-rifiutata"): escono `sheet - 1` fogli, l'editor dice «Stampa non
 * riuscita». Poi `Chiudi` riporta alla Scrivania, con la stampa da riprendere
 * dal foglio `sheet` (catalogo, scrivania.md, «Stampa da riprendere»).
 */
export async function printRejectedAtSheet(page: Page, { name, pages, sheet }: { name: string; pages: number; sheet: number }) {
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  await (await chooser).setFiles({ name, mimeType: "application/pdf", buffer: makePdf(pages) });
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });
  await page.evaluate((send) => {
    window.__e2e.faults.push({
      send,
      error: { kind: "rejected", message: "la stampante non accetta queste opzioni o questo formato (codice IPP 0x040B)" },
    });
  }, sheet);
  await printButton(page).click();
  const panel = page.getByRole("complementary", { name: "Pannello" });
  await expect(panel.getByRole("heading", { name: "Stampa non riuscita" })).toBeVisible({ timeout: 15_000 });
  await editorClose(page).click();
  await expect(desk(page)).toBeVisible();
}

/** Trascina `name` (un PDF di 3 pagine) sopra la finestra, senza lasciarlo: il velo di rilascio resta aperto */
export async function dragFileOver(page: Page, name: string) {
  await page.evaluate(
    ({ name, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
      const target = document.querySelector("main") ?? document.body;
      for (const type of ["dragenter", "dragover"]) {
        target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
      }
    },
    { name, bytes: [...makePdf(3)] },
  );
}
