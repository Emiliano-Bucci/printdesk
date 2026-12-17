// Salva in Documenti (lotto 3, T4). Dal lotto 6 (T4) il salvataggio sta
// nella scheda Salva del pannello dell'editor e il pulsante "Salva in
// Documenti" dell'intestazione non c'è più: i casi del lotto 3 (le pagine
// mandate a save_pages, il documento nuovo in cima a Documenti, l'errore)
// sono in e2e/editor-out.spec.ts, con la scheda.
//
// Qui resta quello che vale prima e dopo il lotto 6: senza pagine ritagliate,
// e dopo un ritaglio annullato con Esc, l'intestazione dell'editor non ha
// "Salva in Documenti" e niente chiama save_pages.
import type { Page } from "@playwright/test";
import { expect, makePdf, openPrint, printButton, test } from "./fixtures";

const SAVE = "Salva in Documenti";

const relazione = () => ({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });

/** L'intestazione dell'editor: il nome del documento, cosa contiene, Chiudi */
const docHead = (page: Page) =>
  page.getByRole("main").locator("header").filter({ has: page.getByRole("heading", { level: 2 }) });

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" });
const cropButton = (page: Page) => toolbar(page).getByRole("button", { name: "Ritaglia" });
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
/** La riga che dice com'è andata la ricerca dei bordi ("già dritti", "raddrizzati di N°", "non trovati") */
const EDGES = /^(Bordi del foglio trovati|Bordi non trovati)/;

const saveCalls = (page: Page) => page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "save_pages").length);

test("salva-in-documenti-non-nell-intestazione-senza-ritaglio: senza pagine ritagliate, anche dopo un ritaglio annullato, l'intestazione non ha Salva in Documenti", async ({
  page,
}) => {
  await openPrint(page, { file: relazione() });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  await expect(docHead(page)).toBeVisible();
  await expect(docHead(page).getByRole("button", { name: SAVE, exact: true })).toHaveCount(0);

  // Un ritaglio annullato con Esc non conta
  await expect(cropButton(page)).toBeEnabled();
  await cropButton(page).click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(page.getByText(EDGES)).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();
  await expect(docHead(page).getByRole("button", { name: SAVE, exact: true })).toHaveCount(0);

  // Niente è stato salvato
  expect(await saveCalls(page)).toBe(0);
});
