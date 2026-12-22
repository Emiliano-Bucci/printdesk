// Documenti e Scrivania aprono l'editor (lotto 3, T5): in Documenti "Apri"
// di una scansione e sulla Scrivania "Modifica <nome>" di un recente chiamano
// read_document con l'id del documento e aprono l'editor con le sue pagine e
// il suo nome, al posto dell'app predefinita (open_scan, che l'interfaccia non
// usa più). "Mostra nel Finder" resta com'è.
//
// La busta di read_document è quella di archive/pages.rs (T1): 4 byte con la
// lunghezza dell'intestazione (u32 little endian), l'intestazione JSON
// `{ name, files: [{ fileName, mime, bytes }] }`, poi i byte di ogni file. Il
// finto backend serve una scansione PDF come un PDF A4 di tante pagine quante
// ne dice la voce, e ogni JPG come l'anteprima JPEG; i file di un id in
// `__e2e.missingFiles` non ci sono più (`not-found`).
//
// Scenario "archivio" (src/e2e/scenarios/archive.ts): Bolletta luce (PDF, 2
// pagine), Ricetta nonna (2 JPG) e Contratto affitto (PDF, 6 pagine).
import type { Page } from "@playwright/test";
import { ARCHIVE } from "../src/e2e/scenarios";
import {
  A4_300DPI,
  backend,
  docCard,
  docCards,
  docPanel,
  editorTitle,
  expect,
  expectNoLayoutShift,
  openApp,
  openSection,
  printButton,
  sentPages,
  test,
  zoneWord,
} from "./fixtures";

const [bolletta, ricetta, contratto] = ARCHIVE;

/** La riga dei messaggi di Documenti, sotto l'elenco: c'è solo con un errore */
const messageLine = (page: Page) => page.getByRole("main").getByRole("status");
/** Il titolo della pagina Documenti */
const documentsHeading = (page: Page) => page.getByRole("heading", { name: "Documenti", level: 2 });
const panelButton = (page: Page, name: string) => docPanel(page).getByRole("button", { name, exact: true });
/** Il titolo dell'editor con il nome del documento, con o senza l'estensione del file */
const titleOf = (page: Page, name: string, ext: string) => editorTitle(page, new RegExp(`^${name}(\\.${ext})?$`));

/** Gli id passati a read_document, nell'ordine */
const readIds = (page: Page) =>
  page.evaluate(() => window.__e2e.calls.filter((c) => c.cmd === "read_document").map((c) => (c.args as { id?: unknown }).id));

/** In Documenti sceglie la scansione e preme Apri nel pannello */
async function openFromDocuments(page: Page, name: string) {
  await docCard(page, name).click();
  await expect(docPanel(page).getByRole("heading", { name })).toBeVisible();
  await panelButton(page, "Apri").click();
}

test("documenti-apri-nell-editor: Apri chiama read_document con l'id della scansione e apre l'editor con le sue pagine e il suo nome", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await openFromDocuments(page, "Bolletta luce");
  await expect.poll(() => readIds(page)).toEqual([bolletta.id]);

  // L'editor al posto di Documenti, con il nome e le 2 pagine del PDF
  await expect(titleOf(page, "Bolletta luce", "pdf")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine", { timeout: 10_000 });
  await expect(documentsHeading(page)).toHaveCount(0);
  await expect(docPanel(page)).toHaveCount(0);
  // Non più l'app predefinita
  expect(await backend(page, "opened")).toEqual([]);
  expect((await backend(page, "calls")).filter((c) => c.cmd === "open_scan")).toEqual([]);
});

test("documenti-apri-nell-editor: una scansione in più JPG si apre con tutte le sue pagine e il nome della scansione", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await openFromDocuments(page, "Ricetta nonna");
  await expect.poll(() => readIds(page)).toEqual([ricetta.id]);
  // Il nome della scansione, non quello del primo file ("Ricetta nonna – 1.jpg e un altro")
  await expect(titleOf(page, "Ricetta nonna", "jpg")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine", { timeout: 10_000 });
  expect(await backend(page, "opened")).toEqual([]);
});

test("documenti-apri-e-stampa: Stampa nell'editor aperto da Documenti manda a print_page le pagine del documento", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await openFromDocuments(page, "Bolletta luce");
  await expect(titleOf(page, "Bolletta luce", "pdf")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine", { timeout: 10_000 });
  await expect(printButton(page)).toBeEnabled();
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

  // Le 2 pagine A4 del PDF della scansione, nell'ordine, a 300 dpi
  const sent = await sentPages(page);
  expect(sent).toHaveLength(2);
  expect(sent[0].jobName).toMatch(/^Bolletta luce.* · pagina 1 di 2\b/);
  expect(sent[1].jobName).toMatch(/^Bolletta luce.* · pagina 2 di 2\b/);
  for (const p of sent) expect({ width: p.width, height: p.height }).toEqual(A4_300DPI);
  expect(await readIds(page)).toEqual([bolletta.id]);
});

test("scrivania-modifica-nell-editor: Modifica <nome> di un recente chiama read_document con il suo id e apre l'editor con quel documento", async ({ page }) => {
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const recent = page.getByRole("region", { name: "Recenti" });
  await expect(recent.locator("img")).toHaveCount(3);
  // "Modifica" al posto di "Apri"
  await expect(recent.getByRole("button", { name: /^Modifica / })).toHaveCount(3);
  await expect(recent.getByRole("button", { name: /^Apri / })).toHaveCount(0);

  await recent.getByRole("button", { name: /^Modifica Bolletta luce/ }).click();
  await expect.poll(() => readIds(page)).toEqual([bolletta.id]);
  await expect(titleOf(page, "Bolletta luce", "pdf")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine", { timeout: 10_000 });
  expect(await backend(page, "opened")).toEqual([]);
});

test("documenti-apri-file-sparito: se read_document risponde not-found la pagina resta com'è e la riga dei messaggi dice che il file non c'è più", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  // Cancellato dal Finder dopo l'ultima lettura dell'elenco: la voce c'è, i file no
  await page.evaluate((id) => window.__e2e.missingFiles.push(id), contratto.id);
  await openFromDocuments(page, "Contratto affitto");
  await expect.poll(() => readIds(page)).toEqual([contratto.id]);
  await expect(messageLine(page)).toHaveText(/non c'è più/);

  // Documenti com'era: la stessa scelta, il suo pannello, nessun editor
  await expect(documentsHeading(page)).toBeVisible();
  await expect(docCards(page)).toHaveCount(3);
  await expect(docCard(page, "Contratto affitto")).toHaveAttribute("aria-pressed", "true");
  await expect(docPanel(page).getByRole("heading", { name: "Contratto affitto" })).toBeVisible();
  // Nessun editor: il pulsante Stampa della scansione scelta sì, quello dell'editor («Stampa N pagine») no
  await expect(page.getByRole("main").getByRole("button", { name: /^Stampa \d+ pagin[ae]/ })).toHaveCount(0);
  expect(await backend(page, "opened")).toEqual([]);
  await expectNoLayoutShift(page);
});

test("documenti-finder-invariato: Mostra nel Finder chiama reveal_scan con l'id e resta in Documenti; Apri accanto porta all'editor", async ({ page }) => {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, "Contratto affitto").click();
  await panelButton(page, "Mostra nel Finder").click();
  await expect.poll(() => backend(page, "revealed")).toEqual([contratto.id]);

  // Il Finder non apre l'editor e non legge i file
  await expect(documentsHeading(page)).toBeVisible();
  await expect(docPanel(page).getByRole("heading", { name: "Contratto affitto" })).toBeVisible();
  // Nessun errore: la riga dei messaggi non c'è (T19, la tavola non la disegna)
  await expect(messageLine(page)).toHaveCount(0);
  expect(await readIds(page)).toEqual([]);
  expect(await backend(page, "opened")).toEqual([]);

  // Apri, accanto, è l'altra strada: l'editor, con il Finder fermo a una volta
  await panelButton(page, "Apri").click();
  await expect.poll(() => readIds(page)).toEqual([contratto.id]);
  await expect(titleOf(page, "Contratto affitto", "pdf")).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 6 pagine", { timeout: 10_000 });
  expect(await backend(page, "revealed")).toEqual([contratto.id]);
});
