// Le stampe nei Recenti della Scrivania (lotto 8, T1; tavola cp/scrivania da
// T7): scansioni e stampe insieme, dalla più recente, fino a cinque. La scheda
// di una scansione è il pulsante "Modifica <nome>" (read_document, come
// prima); quella di una stampa non è un pulsante: sotto le due righe ha
// "Ristampa così <nome>" e "Modifica e stampa <nome>", che rileggono la stampa
// (document_file e print_settings) come Ristampa così e Cambia e stampa in
// Documenti (e2e/reprint.spec.ts). I due pulsanti si vedono sul recente
// scelto (il primo, o l'ultimo preso con un clic o col fuoco), al passaggio
// del mouse e col fuoco su di loro.
//
// Scenario "documenti-stampe" (src/e2e/scenarios/archive.ts): le 24 scansioni
// di "documenti" più 4 stampe, alle 11.00 del 15 dicembre 2026. La copia del
// file di una stampa, che il finto backend tiene vuota, si scrive qui prima
// di riaprirla.
import type { Page } from "@playwright/test";
import { ARCHIVE_24, PRINTS, PRINTS_NOW, SCENARIOS } from "../src/e2e/scenarios";
import type { PrintRecord } from "../src/lib/printRecord";
import type { PrintSettings } from "../src/lib/printOptions";
import { backend, editorTitle, expect, goTo, holdJobs, makePdf, navItem, openApp, openPrint, printButton, sentPages, test, zoneWord } from "./fixtures";
import { firstSheetWaiting } from "./aiuti/stampa";

/** relazione.pdf: oggi alle 10.40, 3 pagine, 2 copie delle pagine 1-2 */
const RELAZIONE = PRINTS[0].entry;
const PDF = makePdf(3);
const REOPEN_ERROR = "Non riesco a riaprire questa stampa";
const PRINTING = "Non durante una stampa";

/** Una stampa di relazione.pdf con tutto diverso dal solito: A5, carta opaca, alta, bianco e nero, 2 copie */
const A5_MATTE: PrintSettings = {
  media: "iso_a5_148x210mm",
  mediaType: "com.hp.specialty-matte",
  quality: "high",
  color: false,
  copies: 2,
  borderless: false,
  duplex: false,
};

const record = (patch: Partial<PrintRecord>): PrintRecord => ({
  version: 1,
  settings: A5_MATTE,
  pages: 3,
  order: [3, 1],
  fit: "fit",
  turns: {},
  duplex: null,
  ...patch,
});

const main = (page: Page) => page.getByRole("main");
const recents = (page: Page) => page.getByRole("region", { name: "Recenti" });
const recentItems = (page: Page) => recents(page).getByRole("listitem");
const reprintButton = (page: Page, name: string) => recents(page).getByRole("button", { name: `Ristampa così ${name}`, exact: true });
/** "Modifica <nome>": la scheda di una scansione */
const editButton = (page: Page, name: string) => recents(page).getByRole("button", { name: `Modifica ${name}`, exact: true });
/** "Modifica e stampa <nome>": il pulsante accanto a Ristampa così di una stampa */
const editPrintButton = (page: Page, name: string) => recents(page).getByRole("button", { name: `Modifica e stampa ${name}`, exact: true });
/** Sceglie una scansione col fuoco: le stampe non sono più scelte, i loro pulsanti si nascondono */
const chooseScan = (page: Page, name: string) => editButton(page, name).focus();
const allDocuments = (page: Page) => recents(page).getByRole("button", { name: "Tutti i documenti" });
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
const callsOf = async (page: Page, cmd: string) => (await backend(page, "calls")).filter((c) => c.cmd === cmd);
/** I nomi dei lavori senza il nome del file e il riferimento della stampa */
const sentNames = async (page: Page) => (await sentPages(page)).map((p) => p.jobName.replace(/^relazione\.pdf · | · #[0-9a-f]{4}$/g, ""));

/** Il tempo in cui una stampa partita da sola avrebbe già chiamato print_page */
const AUTO_START_GRACE_MS = 1_000;

/** Scrive nel finto backend la copia del file e l'impostazioni.json di una stampa */
async function storePrint(page: Page, id: string, settings: object, file: Buffer) {
  await page.evaluate(
    ([id, text, bytes]) => {
      const print = window.__e2e.prints[id];
      print.settings = text;
      print.file = new Uint8Array(bytes);
    },
    [id, JSON.stringify(settings, null, 2), [...file]] as const,
  );
}

/** La Scrivania con le stampe in archivio, la stampante pronta e l'orologio fermo all'ora dello scenario */
async function openDesk(page: Page, scenario: "documenti-stampe" | "scrivania-stampa-una-copia" = "documenti-stampe") {
  await page.clock.setFixedTime(SCENARIOS[scenario].now);
  await openApp(page, { scenario });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await expect(recentItems(page)).toHaveCount(5);
}

/**
 * L'opacità con cui si vedono i due pulsanti di una stampa: quella
 * dell'elemento più vicino che li contiene tutti e due, per quelle dei suoi
 * genitori fino alla scheda.
 */
async function veilOpacity(page: Page, name: string) {
  const edit = await editPrintButton(page, name).elementHandle();
  return reprintButton(page, name).evaluate((reprint, edit) => {
    let veil: HTMLElement | null = reprint.parentElement;
    while (veil && edit && !veil.contains(edit)) veil = veil.parentElement;
    let opacity = 1;
    for (let el = veil; el && el.tagName !== "LI"; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
    return opacity;
  }, edit);
}

test("scrivania-recenti-con-stampe: i 5 documenti più recenti, scansioni e stampe insieme, con le due righe di ognuno", async ({ page }) => {
  await openDesk(page);
  const items = recentItems(page);
  const names = ["relazione.pdf", "Scansione 2026-12-15 09.40", "Bolletta luce", "Modulo iscrizione", "Ricetta nonna"];
  for (const [i, name] of names.entries()) await expect(items.nth(i)).toContainText(name);
  // modulo-firmato.pdf (ieri, prima di Ricetta nonna) è più vecchio: non c'è
  await expect(recents(page).getByText(/modulo-firmato/)).toHaveCount(0);

  await expect(items.nth(0).getByText("3 pagine, 2 copie", { exact: true })).toBeVisible();
  await expect(items.nth(0).getByText("oggi alle 10.40", { exact: true })).toBeVisible();
  await expect(items.nth(2).getByText("2 pagine, PDF", { exact: true })).toBeVisible();
  await expect(items.nth(2).getByText("oggi alle 09.12", { exact: true })).toBeVisible();

  // La stampa ha i suoi due pulsanti; le scansioni restano un pulsante "Modifica <nome>"
  await expect(reprintButton(page, "relazione.pdf")).toHaveCount(1);
  await expect(editPrintButton(page, "relazione.pdf")).toHaveCount(1);
  for (const name of ["Scansione 2026-12-15 09.40.pdf", "Bolletta luce.pdf", "Modulo iscrizione.pdf"]) await expect(editButton(page, name)).toHaveCount(1);
  await expect(recents(page).getByRole("button", { name: /^Ristampa così / })).toHaveCount(1);
});

test("scrivania-riga-stampa-una-copia: una stampa di una copia dice le pagine, senza le copie", async ({ page }) => {
  await openDesk(page, "scrivania-stampa-una-copia");
  const first = recentItems(page).nth(0);
  await expect(first).toContainText("modulo-firmato.pdf");
  await expect(first.getByText("1 pagina", { exact: true })).toBeVisible();
  await expect(first.getByText("oggi alle 15.00", { exact: true })).toBeVisible();
  await expect(first.getByText(/copi[ae]/)).toHaveCount(0);
  await expect(reprintButton(page, "modulo-firmato.pdf")).toHaveCount(1);
});

test("scrivania-ristampa-cosi: l'editor si apre e la stampa parte da sola, con le opzioni e i fogli della stampa archiviata", async ({ page }) => {
  await openDesk(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);

  await recentItems(page).nth(0).hover();
  await expect(reprintButton(page, "relazione.pdf")).toBeEnabled();
  await reprintButton(page, "relazione.pdf").click();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();

  // Nessun clic su Stampa: 2 pagine × 2 copie, cioè 4 fogli come la stampa archiviata
  await expect.poll(async () => (await sentPages(page)).length, { timeout: 15_000 }).toBe(4);
  await finished(page);
  const sent = await sentPages(page);
  expect(sent).toHaveLength(4);
  for (const p of sent) {
    expect(p.options).toMatchObject({
      widthHmm: 14800,
      heightHmm: 21000,
      mediaType: "com.hp.specialty-matte",
      quality: "high",
      color: false,
      borderless: false,
    });
  }
  expect(await sentNames(page)).toEqual([
    "pagina 3 di 3 · copia 1 di 2",
    "pagina 1 di 3 · copia 1 di 2",
    "pagina 3 di 3 · copia 2 di 2",
    "pagina 1 di 3 · copia 2 di 2",
  ]);
  expect((await callsOf(page, "document_file")).map((c) => (c.args as { id?: unknown }).id)).toEqual([RELAZIONE.id]);
});

test("scrivania-modifica-stampa: l'editor si apre con il file e le impostazioni della stampa, senza read_document e senza stampare", async ({ page }) => {
  await openDesk(page);
  const saved = record({ settings: { ...A5_MATTE, media: "iso_a4_210x297mm", mediaType: "stationery", quality: "normal" }, order: [1, 2] });
  await storePrint(page, RELAZIONE.id, saved, PDF);

  await recentItems(page).nth(0).hover();
  await expect(editPrintButton(page, "relazione.pdf")).toBeEnabled();
  await editPrintButton(page, "relazione.pdf").click();

  // Il file di document_file, con il suo nome: un PDF di 3 pagine
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(main(page).getByText(/^3 pagine, .*dal Mac$/)).toBeVisible({ timeout: 10_000 });
  // Pagine e ordine di print_settings: 1 e 2, la 3 esclusa; 2 copie
  const rows = main(page).getByRole("region", { name: "Pagine" }).getByRole("listitem");
  await expect(rows).toHaveText(["1", "2", "3 · esclusa"]);
  await expect(printButton(page)).toHaveText("Stampa 2 pagine × 2", { timeout: 10_000 });

  expect((await callsOf(page, "document_file")).map((c) => (c.args as { id?: unknown }).id)).toEqual([RELAZIONE.id]);
  expect((await callsOf(page, "print_settings")).map((c) => (c.args as { id?: unknown }).id)).toEqual([RELAZIONE.id]);
  expect(await callsOf(page, "read_document")).toEqual([]);
  // Modifica e stampa non parte da sola
  await page.waitForTimeout(AUTO_START_GRACE_MS);
  expect(await callsOf(page, "print_page")).toEqual([]);
});

test("scrivania-ristampa-spenta-durante-una-stampa: Ristampa così e Modifica e stampa delle stampe spenti, con il motivo", async ({ page }) => {
  await page.clock.setFixedTime(PRINTS_NOW);
  // Un altro file: finita la stampa, la sua scheda nei Recenti non si confonde con relazione.pdf
  await openPrint(page, { scenario: "documenti-stampe", file: { name: "volantino.pdf", mimeType: "application/pdf", buffer: makePdf(3) } });
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(firstSheetWaiting(page)).toBeVisible({ timeout: 10_000 });

  // Dall'editor a finestra intera (T6): Chiudi, e la stampa continua
  await goTo(page, "Scrivania");
  for (const button of [reprintButton(page, "relazione.pdf"), editPrintButton(page, "relazione.pdf")]) {
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute("title", PRINTING);
  }

  // Finita la stampa, si accendono
  await holdJobs(page, false);
  await expect(reprintButton(page, "relazione.pdf")).toBeEnabled({ timeout: 20_000 });
  await expect(editPrintButton(page, "relazione.pdf")).toBeEnabled();
  expect(await sentPages(page)).toHaveLength(3);
});

for (const broken of ["brokenDocumentFiles", "brokenPrintSettings"] as const) {
  test(`scrivania-ristampa-errore: ${broken === "brokenDocumentFiles" ? "document_file" : "print_settings"} fallisce, si resta sulla Scrivania con il messaggio sotto i Recenti`, async ({
    page,
  }) => {
    await openDesk(page);
    await storePrint(page, RELAZIONE.id, record({}), PDF);
    await page.evaluate(([key, id]) => window.__e2e[key].push(id), [broken, RELAZIONE.id] as const);

    await recentItems(page).nth(0).hover();
    await expect(reprintButton(page, "relazione.pdf")).toBeEnabled();
    await reprintButton(page, "relazione.pdf").click();

    const message = recents(page).getByRole("status");
    await expect(message).toHaveCount(1);
    await expect(message).toContainText(REOPEN_ERROR, { timeout: 10_000 });
    await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");
    await expect(editorTitle(page, "relazione.pdf")).toHaveCount(0);
    await expect(recentItems(page)).toHaveCount(5);
    // Il pulsante torna acceso
    await expect(reprintButton(page, "relazione.pdf")).toBeEnabled();
    expect(await callsOf(page, "print_page")).toEqual([]);
  });
}

test("scrivania-ristampa-un-clic-solo: due clic di fila su Ristampa così rileggono la stampa una volta e avviano un solo lavoro", async ({ page }) => {
  await openDesk(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);

  await recentItems(page).nth(0).hover();
  await expect(reprintButton(page, "relazione.pdf")).toBeEnabled();
  // Due clic nello stesso giro, prima che la stampa sia riaperta
  await reprintButton(page, "relazione.pdf").evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect.poll(async () => (await sentPages(page)).length, { timeout: 15_000 }).toBe(4);
  await finished(page);
  // Il tempo per un secondo lavoro, se fosse partito
  await page.waitForTimeout(AUTO_START_GRACE_MS);

  expect(await callsOf(page, "document_file")).toHaveLength(1);
  expect(await callsOf(page, "print_settings")).toHaveLength(1);
  expect(await sentPages(page)).toHaveLength(4);
  expect(await sentNames(page)).toEqual([
    "pagina 3 di 3 · copia 1 di 2",
    "pagina 1 di 3 · copia 1 di 2",
    "pagina 3 di 3 · copia 2 di 2",
    "pagina 1 di 3 · copia 2 di 2",
  ]);
});

test("scrivania-azioni-stampa-da-tastiera: da Tutti i documenti, Tab porta a Ristampa così e poi a Modifica e stampa, e i pulsanti si vedono", async ({ page }) => {
  await openDesk(page);
  await expect(reprintButton(page, "relazione.pdf")).toHaveCount(1);
  await expect(editPrintButton(page, "relazione.pdf")).toHaveCount(1);
  // relazione.pdf, il primo, è scelto: i suoi pulsanti si vedono già
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(1);
  await page.mouse.move(0, 0);
  // Scelta una scansione, relazione.pdf non lo è più
  await chooseScan(page, "Bolletta luce.pdf");
  await allDocuments(page).focus();
  await expect(allDocuments(page)).toBeFocused();
  // Né scelta né focus né mouse sulla scheda: i pulsanti non si vedono
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(0);

  await page.keyboard.press("Tab");
  await expect(reprintButton(page, "relazione.pdf")).toBeFocused();
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(1);

  await page.keyboard.press("Tab");
  await expect(editPrintButton(page, "relazione.pdf")).toBeFocused();
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(1);

  // Il focus torna altrove: relazione.pdf resta scelta, i pulsanti restano
  await allDocuments(page).focus();
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(1);
});

test("scrivania-modifica-stampa-focus-al-ritorno: chiuso l'editor aperto da Modifica e stampa, il focus torna lì", async ({ page }) => {
  await openDesk(page);
  await storePrint(page, RELAZIONE.id, record({ order: [1, 2] }), PDF);

  await recentItems(page).nth(0).hover();
  await expect(editPrintButton(page, "relazione.pdf")).toBeEnabled();
  await editPrintButton(page, "relazione.pdf").click();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(main(page).getByText(/^3 pagine, .*dal Mac$/)).toBeVisible({ timeout: 10_000 });

  await main(page).getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "page");
  await expect(editPrintButton(page, "relazione.pdf")).toBeFocused();
});

test("scrivania-modifica-nell-editor: con le stampe nei Recenti, Modifica di una scansione chiama read_document con il suo id e apre l'editor", async ({
  page,
}) => {
  await openDesk(page);
  const bolletta = ARCHIVE_24[1];
  await editButton(page, "Bolletta luce.pdf").click();
  await expect
    .poll(async () => (await callsOf(page, "read_document")).map((c) => (c.args as { id?: unknown }).id))
    .toEqual([bolletta.id]);
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine", { timeout: 10_000 });
  expect(await callsOf(page, "document_file")).toEqual([]);
  expect(await backend(page, "opened")).toEqual([]);
});

/**
 * Il pulsante che riceverebbe un clic al centro di "Ristampa così <nome>",
 * senza passare il mouse sopra (il primo clic su una finestra non attiva):
 * il nome accessibile, o null se lì non c'è un pulsante
 */
async function buttonAtReprint(page: Page, name: string) {
  const box = await reprintButton(page, name).boundingBox();
  if (!box) throw new Error(`Ristampa così ${name} non ha una posizione`);
  return page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label") ?? null,
    [box.x + box.width / 2, box.y + box.height / 2] as const,
  );
}

test("scrivania-velo-nascosto-non-si-clicca: con i pulsanti invisibili un clic sotto una stampa non la ristampa", async ({ page }) => {
  await openDesk(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);
  await page.mouse.move(0, 0);
  await chooseScan(page, "Bolletta luce.pdf");
  await allDocuments(page).focus();
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(0);

  // I pulsanti non si vedono: un clic lì (hit-test senza hover) non arriva a Ristampa così
  expect(await buttonAtReprint(page, "relazione.pdf")).toBeNull();

  // Da tastiera si vedono e si cliccano
  await page.keyboard.press("Tab");
  await expect(reprintButton(page, "relazione.pdf")).toBeFocused();
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(1);
  expect(await buttonAtReprint(page, "relazione.pdf")).toBe("Ristampa così relazione.pdf");

  // E col mouse sopra la scheda, scelta un'altra volta la scansione
  await chooseScan(page, "Bolletta luce.pdf");
  await allDocuments(page).focus();
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(0);
  await recentItems(page).nth(0).hover();
  await expect.poll(() => veilOpacity(page, "relazione.pdf")).toBe(1);
  expect(await buttonAtReprint(page, "relazione.pdf")).toBe("Ristampa così relazione.pdf");
});

test("scrivania-ristampa-non-cancella-altri-messaggi: mentre si rilegge una stampa resta il messaggio di Modifica di una scansione", async ({ page }) => {
  await openDesk(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);
  // Bolletta luce cancellata dal Finder: Modifica dice che non c'è più
  await page.evaluate((id) => window.__e2e.missingFiles.push(id), ARCHIVE_24[1].id);
  await editButton(page, "Bolletta luce.pdf").click();
  const message = recents(page).getByRole("status");
  await expect(message).toHaveText(/non c'è più/, { timeout: 10_000 });

  // Ristampa così di relazione.pdf, che si rilegge piano: il messaggio non è suo e resta
  await page.evaluate(() => (window.__e2e.documentFileDelayMs = 3_000));
  await recentItems(page).nth(0).hover();
  await reprintButton(page, "relazione.pdf").click();
  await expect.poll(async () => (await callsOf(page, "document_file")).length).toBe(1);
  await expect(message).toHaveText(/non c'è più/, { timeout: 1_000 });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible({ timeout: 10_000 });
});

test("scrivania-ristampa-errore-poi-riuscita: l'errore di Ristampa così se ne va al clic successivo", async ({ page }) => {
  await openDesk(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);
  await page.evaluate((id) => window.__e2e.brokenDocumentFiles.push(id), RELAZIONE.id);
  await recentItems(page).nth(0).hover();
  await reprintButton(page, "relazione.pdf").click();
  const message = recents(page).getByRole("status");
  await expect(message).toContainText(REOPEN_ERROR, { timeout: 10_000 });

  // La copia torna leggibile, piano: il nuovo tentativo toglie il suo errore subito
  await page.evaluate(() => {
    window.__e2e.brokenDocumentFiles.length = 0;
    window.__e2e.documentFileDelayMs = 3_000;
  });
  await reprintButton(page, "relazione.pdf").click();
  await expect(message).toHaveCount(0, { timeout: 1_000 });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible({ timeout: 10_000 });
});

test("scrivania-ristampa-errore-se-ne-va-con-la-pagina: lasciata la Scrivania, al ritorno l'errore di Ristampa così non c'è più", async ({ page }) => {
  await openDesk(page);
  await storePrint(page, RELAZIONE.id, record({}), PDF);
  await page.evaluate((id) => window.__e2e.brokenDocumentFiles.push(id), RELAZIONE.id);
  await recentItems(page).nth(0).hover();
  await reprintButton(page, "relazione.pdf").click();
  await expect(recents(page).getByRole("status")).toContainText(REOPEN_ERROR, { timeout: 10_000 });

  // Stampante non rilegge l'archivio: la riga la toglie la Scrivania andandosene
  await navItem(page, "Stampante").click();
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  await navItem(page, "Scrivania").click();
  await expect(recentItems(page)).toHaveCount(5);
  await expect(main(page).getByText(REOPEN_ERROR)).toHaveCount(0);
});
