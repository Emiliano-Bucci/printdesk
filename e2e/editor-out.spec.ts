// Le schede dell'editor e Salva in Documenti (lotto 6, T4). Il pannello a
// destra ha una sola riga di schede, il `tablist` "Cosa fare col documento"
// con "Stampa", "Salva" e "Condividi": con la scheda scelta cambia solo il
// `tabpanel`, etichettato dalla sua scheda. La scheda Salva ha il gruppo
// "Formato" (PDF, JPEG), la riga sulle pagine e "Salva in Documenti", che
// chiama save_pages e crea un documento nuovo in cima a Documenti. Per una
// scansione di Documenti con una pagina ritagliata c'è anche il gruppo "Con
// il ritaglio": "Salva come nuovo" ("<nome> ritagliato") o "Sostituisci
// l'originale" (replace_pages, la voce resta al suo posto). Il pulsante
// "Salva in Documenti" dell'intestazione (lotto 3) non c'è più: i suoi casi,
// che stavano in e2e/editor-save.spec.ts, sono qui con la scheda.
//
// Le buste di save_pages e replace_pages sono quelle di archive/pages.rs: 4
// byte con la lunghezza dell'intestazione (u32 little endian), l'intestazione
// JSON (`{ name, dpi, format, pages }` o `{ id, dpi, pages }`), poi i byte
// delle pagine JPEG. Il finto backend le legge come Rust e tiene in
// `__e2e.savedPages` e `__e2e.replacedPages` quello che ha ricevuto, con le
// misure di ogni pagina; `savedPages[n].format` è il formato così com'è
// arrivato (assente se l'interfaccia non l'ha mandato). Con
// `__e2e.savePagesError` o `__e2e.replacePagesError` il comando fallisce.
//
// Scenario "archivio" (src/e2e/scenarios/archive.ts): Bolletta luce (PDF, 2
// pagine), Ricetta nonna (2 JPG) e Contratto affitto (PDF, 6 pagine, 600 dpi).
// Le scansioni PDF del finto backend sono PDF A4: a 300 dpi ogni pagina non
// ritagliata è di 2480 × 3508 px.
import type { Page } from "@playwright/test";
import type { ArchiveEntry, CommandError } from "../src/api";
import type { ReplacedPages, SavedPages } from "../src/e2e/mockBackend";
import { ARCHIVE, PRINTS } from "../src/e2e/scenarios";
import type { PrintRecord } from "../src/lib/printRecord";
import {
  A4_300DPI,
  backend,
  docCard,
  docCards,
  docPanel,
  editorTitle,
  expect,
  goTo,
  makePdf,
  openApp,
  openPrint,
  openSection,
  printButton,
  scanButton,
  scanPanel,
  sheetsBox,
  test,
  zoneWord,
} from "./fixtures";

const [bolletta, , contratto] = ARCHIVE;
/** relazione.pdf, la stampa archiviata dello scenario "documenti-stampe" */
const RELAZIONE_PRINT = PRINTS[0].entry;

const SAVE = "Salva in Documenti";
const REPLACE = "Sostituisci in Documenti";
const ALL_PAGES = "Si salvano tutte le pagine, nell'ordine del documento.";
const NO_UNDO = "L'originale in Documenti diventa questo documento. Non si torna indietro.";
const SAVE_ERROR = /^Non ho salvato in Documenti/;
/** I pixel per millimetro delle pagine salvate (300 dpi) */
const PX_PER_MM = 300 / 25.4;
/** Gli errori dell'archivio: il motivo che l'editor deve mostrare dopo l'inizio della riga */
const DISK_FULL: CommandError = { kind: "archive", message: "non c'è più spazio sul disco" };

const relazione = () => ({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });

// ——— Pagine di misure diverse, per vedere l'ordine ———

/** Le misure in punti PDF: A4 verticale, A5 verticale, A4 orizzontale */
const MIXED_PAGES: [number, number][] = [
  [595, 842],
  [420, 595],
  [842, 595],
];
/** Le stesse pagine rese a 300 dpi */
const MIXED_PX = MIXED_PAGES.map(([w, h]) => ({ width: Math.round((w / 72) * 300), height: Math.round((h / 72) * 300) }));

/** Un PDF con una pagina per misura, ognuna con un riquadro e il suo numero (come makePdf) */
function makeMixedPdf(sizes: [number, number][]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) && objects.length;
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // Pages, scritto dopo
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  sizes.forEach(([w, h], i) => {
    const stream = `0.85 0.9 1 rg 30 30 ${w - 60} ${h - 60} re f 0 0 0 rg BT /F1 48 Tf 60 ${Math.round(h / 2)} Td (Pagina ${i + 1}) Tj ET`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${content} 0 R ` +
          `/Resources << /Font << /F1 ${font} 0 R >> >> >>`,
      ),
    );
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${sizes.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

// ——— Il pannello e le sue schede ———

const panel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
const tablist = (page: Page) => panel(page).getByRole("tablist", { name: "Cosa fare col documento" });
const tab = (page: Page, name: "Stampa" | "Salva") => tablist(page).getByRole("tab", { name, exact: true });
/** Il contenuto di una scheda, etichettato dalla scheda */
const tabPanel = (page: Page, name: "Stampa" | "Salva") => panel(page).getByRole("tabpanel", { name, exact: true });
const saveTab = (page: Page) => tabPanel(page, "Salva");
const group = (page: Page, name: "Formato" | "Con il ritaglio") => saveTab(page).getByRole("group", { name, exact: true });
const option = (page: Page, groupName: "Formato" | "Con il ritaglio", name: string) =>
  group(page, groupName).getByRole("button", { name, exact: true });
const saveButton = (page: Page) => saveTab(page).getByRole("button", { name: SAVE, exact: true });
const replaceButton = (page: Page) => saveTab(page).getByRole("button", { name: REPLACE, exact: true });
/** L'avviso dell'errore del salvataggio, dovunque nell'editor */
const saveAlert = (page: Page) => page.getByRole("main").getByRole("alert").filter({ hasText: SAVE_ERROR });

/** Sceglie una scheda: si accende e mostra il suo contenuto */
async function chooseTab(page: Page, name: "Stampa" | "Salva") {
  const t = tab(page, name);
  await expect(t).toBeVisible();
  // Oggi Salva è aria-disabled ("Arriva più avanti"): la scheda deve potersi scegliere
  await expect(t, `la scheda ${name} si può scegliere`).not.toHaveAttribute("aria-disabled", "true");
  await t.click();
  await expect(t).toHaveAttribute("aria-selected", "true");
  await expect(tabPanel(page, name)).toBeVisible();
}

// ——— L'intestazione dell'editor ———

/** L'intestazione dell'editor: il nome del documento, cosa contiene, Chiudi */
const docHead = (page: Page) =>
  page.getByRole("main").locator("header").filter({ has: page.getByRole("heading", { level: 2 }) });

// ——— Il ritaglio ———

const toolbar = (page: Page) => page.getByRole("toolbar", { name: "Pagina sul foglio" });
const cropButton = (page: Page) => toolbar(page).getByRole("button", { name: "Ritaglia" });
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
const cropPanel = (page: Page) => page.getByRole("complementary").filter({ has: cropHeading(page) });
/** La riga che dice com'è andata la ricerca dei bordi */
const EDGES = /^(Bordi del foglio trovati|Bordi non trovati)/;

/** Il numero di un campo delle misure del ritaglio, in mm */
async function mm(page: Page, label: RegExp): Promise<number> {
  const field = cropPanel(page).getByLabel(label);
  const raw = await field.evaluate((el) => ("value" in el && typeof el.value === "string" ? el.value : (el.textContent ?? "")));
  const n = Number.parseInt(raw.replace(/[^\d]/g, ""), 10);
  expect(Number.isFinite(n), `misura non leggibile: "${raw}"`).toBe(true);
  return n;
}
const measures = async (page: Page) => ({ width: await mm(page, /larg/i), height: await mm(page, /alt/i) });

/** Apre il ritaglio sulla pagina mostrata e aspetta la ricerca dei bordi */
async function openCrop(page: Page) {
  await expect(cropButton(page)).toBeEnabled();
  await cropButton(page).click();
  await expect(cropHeading(page)).toBeVisible();
  await expect(page.getByText(EDGES)).toBeVisible({ timeout: 10_000 });
}

/**
 * Ritaglia in un quadrato (proporzione 1:1) la pagina già nel ritaglio, o
 * quella mostrata, e applica. Restituisce le misure applicate, in mm.
 */
async function cropSquare(page: Page) {
  if (!(await cropHeading(page).count())) await openCrop(page);
  else await expect(page.getByText(EDGES)).toBeVisible({ timeout: 10_000 });
  await cropPanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await expect
    .poll(async () => {
      const s = await measures(page);
      return Math.abs(s.width - s.height);
    })
    .toBeLessThanOrEqual(1);
  const size = await measures(page);
  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(cropButton(page)).toBeVisible();
  return size;
}

/** Va alla pagina n di un documento di `total` pagine */
async function showPage(page: Page, n: number, total: number) {
  // Dalla colonna delle pagine: l'anteprima non ha più le frecce (tavola cp/editor.html)
  await page.getByRole("region", { name: "Pagine" }).getByRole("button", { name: `Mostra la pagina ${n}`, exact: true }).click();
  await expect(page.getByText(`Foglio ${n} di ${total}`, { exact: true })).toBeVisible();
}

// ——— Aprire i documenti ———

/** L'editor con relazione.pdf (3 pagine A4), aspettando che sia contato */
async function openRelazione(page: Page, scenario?: "archivio") {
  await openPrint(page, { file: relazione(), ...(scenario && { scenario }) });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
}

/** In Documenti (scenario "archivio") apre una scansione nell'editor con Apri */
async function openFromDocuments(page: Page, entry: ArchiveEntry) {
  await openSection(page, "Documenti", { scenario: "archivio" });
  await docCard(page, entry.name).click();
  await expect(docPanel(page).getByRole("heading", { name: entry.name })).toBeVisible();
  await docPanel(page).getByRole("button", { name: "Apri", exact: true }).click();
  await expect(editorTitle(page, new RegExp(`^${entry.name}(\\.pdf)?$`))).toBeVisible();
  await expect(printButton(page)).toHaveText(`Stampa ${entry.pages} pagine`, { timeout: 10_000 });
}

// ——— Il finto backend ———

const savedPages = (page: Page) => backend(page, "savedPages") as Promise<SavedPages[]>;
const replacedPages = (page: Page) => backend(page, "replacedPages") as Promise<ReplacedPages[]>;
const archive = (page: Page) => backend(page, "archive") as Promise<ArchiveEntry[]>;
const callsOf = (page: Page, cmd: string) => page.evaluate((c) => window.__e2e.calls.filter((x) => x.cmd === c).length, cmd);

/** Aspetta il primo documento salvato da save_pages */
async function firstSaved(page: Page): Promise<SavedPages> {
  await expect.poll(async () => (await savedPages(page)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  return (await savedPages(page))[0];
}

/** Aspetta la prima sostituzione di replace_pages */
async function firstReplaced(page: Page): Promise<ReplacedPages> {
  await expect.poll(async () => (await replacedPages(page)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  return (await replacedPages(page))[0];
}

/** Una pagina salvata è grande così, a 300 dpi (6 px di tolleranza) */
function expectSize(got: { width: number; height: number }, want: { width: number; height: number }, note: string) {
  const text = `${note}: ${got.width} × ${got.height} px, attesi ${want.width} × ${want.height}`;
  expect(Math.abs(got.width - want.width), text).toBeLessThanOrEqual(6);
  expect(Math.abs(got.height - want.height), text).toBeLessThanOrEqual(6);
}
const expectA4 = (got: { width: number; height: number }, note: string) => expectSize(got, A4_300DPI, note);

/** Una pagina salvata è grande quanto il rettangolo applicato, a 300 dpi */
function expectCropped(got: { width: number; height: number }, size: { width: number; height: number }, note: string) {
  expectSize(got, { width: Math.round(size.width * PX_PER_MM), height: Math.round(size.height * PX_PER_MM) }, `${note}, ritagliata a ${size.width} × ${size.height} mm`);
}

/** La riga che dice com'è andato il salvataggio */
const savedLine = (page: Page, text: string) => page.getByRole("main").getByText(text, { exact: true });

// ——— AC1 ———

// T4/AC1
test("scheda-salva-pronta: scelta la scheda Salva, è segnata scelta e mostra Formato con PDF premuto, la riga sulle pagine e Salva in Documenti", async ({
  page,
}) => {
  await openRelazione(page);
  await expect(tablist(page)).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(1);
  await expect(tab(page, "Stampa")).toHaveAttribute("aria-selected", "true");

  await chooseTab(page, "Salva");
  await expect(tab(page, "Stampa")).toHaveAttribute("aria-selected", "false");
  // La riga delle schede resta una sola
  await expect(page.getByRole("tablist")).toHaveCount(1);
  await expect(tabPanel(page, "Stampa")).toHaveCount(0);

  await expect(group(page, "Formato")).toBeVisible();
  await expect(option(page, "Formato", "PDF")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Formato", "JPEG")).toHaveAttribute("aria-pressed", "false");
  await expect(saveTab(page).getByText(ALL_PAGES, { exact: true })).toBeVisible();
  await expect(saveButton(page)).toBeVisible();
  await expect(saveButton(page)).toBeEnabled();
  // Scegliere la scheda non salva niente
  expect(await callsOf(page, "save_pages")).toBe(0);
});

// ——— AC2 ———

// T4/AC2
test("scheda-salva-torna-a-stampa: cambiate le copie, passando a Salva e tornando a Stampa le opzioni sono com'erano", async ({ page }) => {
  await openRelazione(page);
  const stampa = tabPanel(page, "Stampa");
  await expect(stampa).toBeVisible();
  const more = stampa.getByRole("button", { name: "Una copia in più" });
  await expect(more).toBeEnabled({ timeout: 10_000 });
  await more.click();
  await stampa.getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero" }).click();
  await expect(printButton(page)).toHaveText("Stampa 3 pagine × 2");
  await expect(stampa.getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero" })).toHaveAttribute("aria-pressed", "true");
  await expect(sheetsBox(page)).toContainText("2 copie");
  const sheets = (await sheetsBox(page).textContent())?.trim() ?? "";

  await chooseTab(page, "Salva");
  await expect(tabPanel(page, "Stampa")).toHaveCount(0);
  await expect(saveButton(page)).toBeVisible();

  await chooseTab(page, "Stampa");
  await expect(tab(page, "Salva")).toHaveAttribute("aria-selected", "false");
  await expect(tabPanel(page, "Salva")).toHaveCount(0);
  // Le copie cambiate e il colore scelto sono rimasti
  await expect(stampa.getByRole("button", { name: "Una copia in meno" })).toBeEnabled();
  await expect(stampa.getByText("2", { exact: true })).toBeVisible();
  await expect(stampa.getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero" })).toHaveAttribute("aria-pressed", "true");
  await expect(printButton(page)).toHaveText("Stampa 3 pagine × 2");
  await expect(sheetsBox(page)).toHaveText(sheets);
});

// ——— AC3 ———

// T4/AC3
test("salva-documenti-pdf: save_pages riceve il nome senza estensione, 300 dpi, format pdf e tutte le pagine in ordine, anche quelle tolte dalla stampa; il documento nuovo è in cima a Documenti", async ({
  page,
}) => {
  await openPrint(page, { scenario: "archivio", file: { name: "misure.pdf", mimeType: "application/pdf", buffer: makeMixedPdf(MIXED_PAGES) } });
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
  // La pagina 2 tolta dalla stampa: si salva lo stesso, al suo posto
  await page.getByRole("main").getByRole("region", { name: "Pagine" }).getByRole("checkbox", { name: "Stampa la pagina 2" }).uncheck();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine");
  const before = await archive(page);

  await chooseTab(page, "Salva");
  await expect(option(page, "Formato", "PDF")).toHaveAttribute("aria-pressed", "true");
  await saveButton(page).click();

  const saved = await firstSaved(page);
  expect(saved.name, "il nome del documento, senza estensione").toBe("misure");
  expect(saved.dpi, "la risoluzione delle pagine").toBe(300);
  expect(saved.format, "il formato chiesto").toBe("pdf");
  expect(saved.pages, "tutte le pagine del documento").toHaveLength(3);
  MIXED_PX.forEach((want, i) => expectSize(saved.pages[i], want, `pagina ${i + 1}`));

  await expect(savedLine(page, "Salvato in Documenti: misure")).toBeVisible({ timeout: 10_000 });
  const after = await archive(page);
  expect(after, "una voce in più nell'archivio").toHaveLength(before.length + 1);
  expect(after[0]).toMatchObject({ name: "misure", format: "pdf", pages: 3, kind: "scan" });
  expect(after.slice(1), "gli altri documenti restano com'erano").toEqual(before);
  // Il documento aperto resta quello di prima
  await expect(editorTitle(page, "misure.pdf")).toBeVisible();
  expect(await callsOf(page, "save_pages")).toBe(1);

  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(before.length + 1);
  await expect(docCards(page).first()).toContainText("misure");
  for (const [k, old] of before.entries()) await expect(docCards(page).nth(k + 1)).toContainText(old.name);
});

// ——— AC4 ———

// T4/AC4
test("salva-documenti-jpeg: con il formato JPEG save_pages riceve format jpeg e la voce nuova di Documenti è in JPEG", async ({ page }) => {
  await openRelazione(page, "archivio");
  const before = await archive(page);
  await chooseTab(page, "Salva");
  await option(page, "Formato", "JPEG").click();
  await expect(option(page, "Formato", "JPEG")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Formato", "PDF")).toHaveAttribute("aria-pressed", "false");
  await saveButton(page).click();

  const saved = await firstSaved(page);
  expect(saved.format, "il formato chiesto").toBe("jpeg");
  expect(saved.name).toBe("relazione");
  expect(saved.dpi).toBe(300);
  expect(saved.pages).toHaveLength(3);
  for (const [i, p] of saved.pages.entries()) expectA4(p, `pagina ${i + 1}`);

  await expect(savedLine(page, "Salvato in Documenti: relazione")).toBeVisible({ timeout: 10_000 });
  const after = await archive(page);
  expect(after).toHaveLength(before.length + 1);
  expect(after[0]).toMatchObject({ name: "relazione", format: "jpeg", pages: 3, kind: "scan" });
  expect(after[0].files).toEqual(["relazione – 1.jpg", "relazione – 2.jpg", "relazione – 3.jpg"]);

  await goTo(page, "Documenti");
  await expect(docCards(page).first()).toContainText("relazione");
});

// ——— AC5 ———

// T4/AC5
test("salva-ritaglio-come-nuovo: una scansione aperta da Documenti con una pagina ritagliata ha Con il ritaglio, e Salva come nuovo salva «<nome> ritagliato»", async ({
  page,
}) => {
  await openFromDocuments(page, bolletta);
  const before = await archive(page);
  // La pagina 2: così si vede anche l'ordine
  await showPage(page, 2, 2);
  const size = await cropSquare(page);

  await chooseTab(page, "Salva");
  await expect(group(page, "Con il ritaglio")).toBeVisible();
  await expect(option(page, "Con il ritaglio", "Salva come nuovo")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Con il ritaglio", "Sostituisci l'originale")).toHaveAttribute("aria-pressed", "false");
  await expect(saveButton(page)).toBeVisible();
  await expect(replaceButton(page)).toHaveCount(0);
  await saveButton(page).click();

  const saved = await firstSaved(page);
  expect(saved.name).toBe("Bolletta luce ritagliato");
  expect(saved.dpi).toBe(300);
  expect(saved.format).toBe("pdf");
  expect(saved.pages).toHaveLength(2);
  expectA4(saved.pages[0], "pagina 1");
  expectCropped(saved.pages[1], size, "pagina 2");

  await expect(savedLine(page, "Salvato in Documenti: Bolletta luce ritagliato")).toBeVisible({ timeout: 10_000 });
  const after = await archive(page);
  expect(after).toHaveLength(before.length + 1);
  expect(after[0]).toMatchObject({ name: "Bolletta luce ritagliato", pages: 2 });
  // L'originale non cambia
  expect(after.slice(1)).toEqual(before);
  expect(await callsOf(page, "replace_pages")).toBe(0);

  await goTo(page, "Documenti");
  await expect(docCards(page).first()).toContainText("Bolletta luce ritagliato");
});

// T4/AC5
test("salva-ritaglio-come-nuovo: una scansione aperta dalla Scrivania (Modifica) con una pagina ritagliata ha Con il ritaglio e salva «<nome> ritagliato»", async ({
  page,
}) => {
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await page.getByRole("region", { name: "Recenti" }).getByRole("button", { name: /^Modifica Bolletta luce/ }).click();
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  await expect(printButton(page)).toHaveText("Stampa 2 pagine", { timeout: 10_000 });
  await cropSquare(page);

  await chooseTab(page, "Salva");
  await expect(option(page, "Con il ritaglio", "Salva come nuovo")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Con il ritaglio", "Sostituisci l'originale")).toHaveAttribute("aria-pressed", "false");
  await saveButton(page).click();
  const saved = await firstSaved(page);
  expect(saved.name).toBe("Bolletta luce ritagliato");
  expect(saved.pages).toHaveLength(2);
  await expect(savedLine(page, "Salvato in Documenti: Bolletta luce ritagliato")).toBeVisible({ timeout: 10_000 });
});

// T4/AC5
test("salva-ritaglio-come-nuovo: una scansione appena fatta (Scansiona, poi Fatto), ritagliata, ha Con il ritaglio e salva «<nome> ritagliato»", async ({
  page,
}) => {
  // Dal riquadro Scansiona: l'editor in modalità scansione (lotto 4)
  await openSection(page, "Scansione");
  await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
  await scanButton(page).click();
  // "Fatto" salva la pagina scansionata in Documenti (un PDF) e l'editor passa alla stampa
  const done = scanPanel(page).getByRole("button", { name: "Fatto: 1 pagina in un PDF", exact: true });
  await expect(done).toBeEnabled({ timeout: 10_000 });
  await done.click();
  await expect.poll(async () => (await archive(page)).length, { timeout: 20_000 }).toBe(1);
  const [entry] = await archive(page);
  await expect(editorTitle(page, new RegExp(`^${entry.name}(\\.pdf)?$`))).toBeVisible({ timeout: 10_000 });
  await expect(printButton(page)).toHaveText("Stampa 1 pagina", { timeout: 10_000 });
  expect(await savedPages(page), "il salvataggio di Fatto").toHaveLength(1);
  await cropSquare(page);

  await chooseTab(page, "Salva");
  await expect(group(page, "Con il ritaglio")).toBeVisible();
  await expect(option(page, "Con il ritaglio", "Salva come nuovo")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Con il ritaglio", "Sostituisci l'originale")).toHaveAttribute("aria-pressed", "false");
  await saveButton(page).click();
  // Il secondo save_pages: quello del ritaglio, dopo quello di Fatto
  await expect.poll(async () => (await savedPages(page)).length, { timeout: 30_000 }).toBe(2);
  const saved = (await savedPages(page))[1];
  expect(saved.name).toBe(`${entry.name} ritagliato`);
  expect(saved.dpi).toBe(300);
  expect(saved.pages).toHaveLength(1);
  await expect(savedLine(page, `Salvato in Documenti: ${entry.name} ritagliato`)).toBeVisible({ timeout: 10_000 });
  const after = await archive(page);
  expect(after).toHaveLength(2);
  expect(after[0]).toMatchObject({ name: `${entry.name} ritagliato`, pages: 1 });
  expect(after[1], "la scansione di partenza non cambia").toEqual(entry);
});

// ——— AC6 ———

// T4/AC6
test("salva-ritaglio-sostituisce: Sostituisci l'originale chiama replace_pages con l'id, 300 dpi e tutte le pagine; la voce di Documenti resta una sola, al suo posto, con le pagine nuove", async ({
  page,
}) => {
  test.slow();
  await openFromDocuments(page, contratto);
  const before = await archive(page);
  const at = before.findIndex((e) => e.id === contratto.id);
  expect(at, "Contratto affitto non è il primo della lista").toBeGreaterThan(0);
  const size = await cropSquare(page);

  await chooseTab(page, "Salva");
  await option(page, "Con il ritaglio", "Sostituisci l'originale").click();
  await expect(option(page, "Con il ritaglio", "Sostituisci l'originale")).toHaveAttribute("aria-pressed", "true");
  await expect(option(page, "Con il ritaglio", "Salva come nuovo")).toHaveAttribute("aria-pressed", "false");
  await expect(saveTab(page).getByText(NO_UNDO, { exact: true })).toBeVisible();
  // Il pulsante cambia nome con la sostituzione
  await expect(saveButton(page)).toHaveCount(0);
  await expect(replaceButton(page)).toBeEnabled();
  await replaceButton(page).click();

  const replaced = await firstReplaced(page);
  expect(replaced.id, "l'id della scansione").toBe(contratto.id);
  expect(replaced.dpi).toBe(300);
  expect(replaced.pages, "tutte le pagine del documento").toHaveLength(contratto.pages);
  expectCropped(replaced.pages[0], size, "pagina 1");
  for (let i = 1; i < contratto.pages; i++) expectA4(replaced.pages[i], `pagina ${i + 1}`);

  await expect(savedLine(page, "Originale sostituito: Contratto affitto")).toBeVisible({ timeout: 10_000 });
  expect(await callsOf(page, "save_pages"), "niente documento nuovo").toBe(0);
  const after = await archive(page);
  expect(after, "nessuna voce in più").toHaveLength(before.length);
  expect(after.filter((e) => e.name.startsWith("Contratto affitto"))).toHaveLength(1);
  expect(after[at]).toMatchObject({
    id: contratto.id,
    name: contratto.name,
    createdAt: contratto.createdAt,
    format: contratto.format,
    pages: replaced.pages.length,
    resolution: 300,
  });
  // Gli altri documenti restano com'erano
  expect(after.filter((e) => e.id !== contratto.id)).toEqual(before.filter((e) => e.id !== contratto.id));

  await goTo(page, "Documenti");
  await expect(docCards(page)).toHaveCount(before.length);
  await expect(docCards(page).nth(at)).toContainText("Contratto affitto");
  await expect(docCards(page).filter({ hasText: "Contratto affitto" })).toHaveCount(1);
});

// ——— AC7 ———

// T4/AC7
test("salva-sostituisci-solo-scansioni: un file scelto dal Mac, ritagliato, non ha Con il ritaglio", async ({ page }) => {
  await openRelazione(page);
  await cropSquare(page);
  await chooseTab(page, "Salva");
  await expect(saveButton(page)).toBeVisible();
  await expect(group(page, "Formato")).toBeVisible();
  await expect(group(page, "Con il ritaglio")).toHaveCount(0);
  await expect(saveTab(page).getByRole("button", { name: "Sostituisci l'originale", exact: true })).toHaveCount(0);
  await expect(replaceButton(page)).toHaveCount(0);
});

// T4/AC7
test("salva-sostituisci-solo-scansioni: una scansione di Documenti senza pagine ritagliate non ha Con il ritaglio; ritagliata sì", async ({ page }) => {
  await openFromDocuments(page, bolletta);
  await chooseTab(page, "Salva");
  await expect(saveButton(page)).toBeVisible();
  await expect(group(page, "Con il ritaglio")).toHaveCount(0);

  // La prova che il gruppo si trova: con il ritaglio compare
  await chooseTab(page, "Stampa");
  await cropSquare(page);
  await chooseTab(page, "Salva");
  await expect(group(page, "Con il ritaglio")).toBeVisible();
});

// T4/AC7
test("salva-sostituisci-solo-scansioni: una stampa archiviata riaperta (Cambia e stampa), ritagliata, non ha Con il ritaglio", async ({ page }) => {
  await openApp(page, { scenario: "documenti-stampe" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  const record: PrintRecord = {
    version: 1,
    settings: { media: "iso_a4_210x297mm", mediaType: "stationery", quality: "normal", color: true, copies: 1, borderless: false, duplex: false },
    pages: 3,
    order: [1, 2, 3],
    fit: "fit",
    turns: {},
    duplex: null,
  };
  // La copia del file e l'impostazioni.json della stampa, che il finto backend tiene vuoti
  await page.evaluate(
    ([id, text, bytes]) => {
      const print = window.__e2e.prints[id];
      print.settings = text;
      print.file = new Uint8Array(bytes);
    },
    [RELAZIONE_PRINT.id, JSON.stringify(record, null, 2), [...makePdf(3)]] as const,
  );
  await goTo(page, "Documenti");
  await docCard(page, "relazione.pdf").click();
  await expect(docPanel(page).getByRole("heading", { name: "relazione.pdf", level: 3 })).toBeVisible();
  const change = docPanel(page).getByRole("button", { name: "Cambia e stampa", exact: true });
  await expect(change).toBeEnabled();
  await change.click();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(page.getByRole("main").getByText(/^3 pagine, .*dal Mac$/)).toBeVisible({ timeout: 10_000 });

  await cropSquare(page);
  await chooseTab(page, "Salva");
  await expect(saveButton(page)).toBeVisible();
  await expect(group(page, "Con il ritaglio")).toHaveCount(0);
  await expect(replaceButton(page)).toHaveCount(0);
});

// ——— AC8 ———

// T4/AC8
test("salva-documenti-errore: se save_pages fallisce c'è un avviso che comincia con «Non ho salvato in Documenti» e il documento resta aperto com'è", async ({
  page,
}) => {
  await openRelazione(page, "archivio");
  const before = await archive(page);
  const size = await cropSquare(page);
  await page.evaluate((error) => {
    window.__e2e.savePagesError = error;
  }, DISK_FULL);

  await chooseTab(page, "Salva");
  await saveButton(page).click();
  await expect(saveAlert(page)).toBeVisible({ timeout: 30_000 });
  await expect(saveAlert(page)).toHaveText(SAVE_ERROR);
  await expect(saveAlert(page)).toContainText(DISK_FULL.message);
  expect(await callsOf(page, "save_pages"), "save_pages chiamato").toBeGreaterThanOrEqual(1);
  await expect(page.getByText(/^Salvato in Documenti/)).toHaveCount(0);
  expect(await archive(page), "l'archivio non cambia").toEqual(before);

  // Il documento resta aperto com'era: lo stesso nome, le stesse pagine, il ritaglio
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(page.getByRole("main").getByText("3 pagine, A4, dal Mac")).toBeVisible();
  await expect(saveButton(page)).toBeEnabled();

  // Tolto il guasto si salva lo stesso documento: tre pagine, la prima ritagliata
  await page.evaluate(() => {
    window.__e2e.savePagesError = null;
  });
  await saveButton(page).click();
  const saved = await firstSaved(page);
  expect(saved.pages).toHaveLength(3);
  expectCropped(saved.pages[0], size, "pagina 1");
  expectA4(saved.pages[1], "pagina 2");
  expectA4(saved.pages[2], "pagina 3");
  await chooseTab(page, "Stampa");
  await expect(printButton(page)).toHaveText("Stampa 3 pagine");
});

// T4/AC8
test("salva-documenti-errore: se replace_pages fallisce c'è un avviso che comincia con «Non ho salvato in Documenti» e l'originale resta com'era", async ({
  page,
}) => {
  await openFromDocuments(page, bolletta);
  const before = await archive(page);
  await cropSquare(page);
  await page.evaluate((error) => {
    window.__e2e.replacePagesError = error;
  }, DISK_FULL);

  await chooseTab(page, "Salva");
  await option(page, "Con il ritaglio", "Sostituisci l'originale").click();
  await replaceButton(page).click();
  await expect(saveAlert(page)).toBeVisible({ timeout: 30_000 });
  await expect(saveAlert(page)).toHaveText(SAVE_ERROR);
  await expect(saveAlert(page)).toContainText(DISK_FULL.message);
  expect(await callsOf(page, "replace_pages"), "replace_pages chiamato").toBeGreaterThanOrEqual(1);
  await expect(page.getByText(/^Originale sostituito/)).toHaveCount(0);
  expect(await archive(page), "l'archivio non cambia").toEqual(before);
  await expect(editorTitle(page, /^Bolletta luce(\.pdf)?$/)).toBeVisible();
  await expect(replaceButton(page)).toBeEnabled();
});

// ——— AC9 ———

// T4/AC9
test("salva-documenti-un-clic: due clic di fila sul pulsante del salvataggio fanno una sola chiamata a save_pages", async ({ page }) => {
  await openRelazione(page, "archivio");
  const before = await archive(page);
  await chooseTab(page, "Salva");
  await expect(saveButton(page)).toBeEnabled();
  // Due clic nello stesso giro, prima che React ridisegni il pulsante
  await saveButton(page).evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await expect(savedLine(page, "Salvato in Documenti: relazione")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1_000);
  expect(await callsOf(page, "save_pages"), "save_pages chiamato più di una volta").toBe(1);
  expect(await savedPages(page)).toHaveLength(1);
  expect(await archive(page)).toHaveLength(before.length + 1);
});

// ——— AC10 ———

// T4/AC10
test("intestazione-senza-salva: con una pagina ritagliata l'intestazione dell'editor non ha «Salva in Documenti»", async ({ page }) => {
  await openRelazione(page);
  await expect(docHead(page)).toBeVisible();
  await cropSquare(page);
  await expect(docHead(page)).toBeVisible();
  await expect(docHead(page).getByRole("button", { name: SAVE, exact: true })).toHaveCount(0);

  // Il salvataggio sta nella scheda Salva: un solo pulsante, lì
  await chooseTab(page, "Salva");
  await expect(docHead(page).getByRole("button", { name: SAVE, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: SAVE, exact: true })).toHaveCount(1);
  await expect(saveButton(page)).toBeVisible();
});

// ——— T5: Salva in una cartella e Condividi ———
//
// Nella scheda Salva il gruppo "Dove" ha "In Documenti" (premuto: la scheda
// di T4) e "In una cartella", con il pulsante "Scegli dove salvare" che
// chiama export_document. La scheda Condividi ha il gruppo "Formato", la riga
// sul pannello del Mac e "Condividi", che chiama share_document con il
// rettangolo del pulsante (`anchor`). In Documenti, Condividi di una stampa
// chiama share_archived. Cosa si manda: il file di partenza se il documento è
// un solo PDF senza ritagli e il formato è PDF, altrimenti tutte le pagine
// JPEG a 300 dpi.
//
// Il finto backend: `__e2e.saveDialog` è la finestra Salva di sistema finta
// (il percorso scelto, o null se si chiude senza scegliere) e `exported` le
// buste ricevute da export_document; `shared` le condivisioni chieste.
// `exportError` e `shareError` fanno fallire i comandi. Nessuna condivisione
// vera.

type OutTab = "Stampa" | "Salva" | "Condividi";
const outTab = (page: Page, name: OutTab) => tablist(page).getByRole("tab", { name, exact: true });
const outPanel = (page: Page, name: OutTab) => panel(page).getByRole("tabpanel", { name, exact: true });

/** Sceglie una scheda, anche Condividi: si accende e mostra il suo contenuto */
async function chooseOutTab(page: Page, name: OutTab) {
  const t = outTab(page, name);
  await expect(t).toBeVisible();
  // Oggi Condividi è aria-disabled ("Arriva più avanti"): la scheda deve potersi scegliere
  await expect(t, `la scheda ${name} si può scegliere`).not.toHaveAttribute("aria-disabled", "true");
  await t.click();
  await expect(t).toHaveAttribute("aria-selected", "true");
  await expect(outPanel(page, name)).toBeVisible();
}

const FOLDER = "Scegli dove salvare";
const SHARE = "Condividi";
const SHARE_LINE = "Si apre il pannello di condivisione del Mac: AirDrop, Mail, Messaggi e le altre app.";
const FOLDER_ERROR = /^Non ho salvato/;
const SHARE_ERROR = /^Non ho condiviso/;
/** Le righe che dicono com'è andato un salvataggio */
const SAVE_MESSAGES = /^(Salvato|Salvati|Non ho salvato)/;

const where = (page: Page) => saveTab(page).getByRole("group", { name: "Dove", exact: true });
const whereOption = (page: Page, name: "In Documenti" | "In una cartella") => where(page).getByRole("button", { name, exact: true });
const folderButton = (page: Page) => saveTab(page).getByRole("button", { name: FOLDER, exact: true });
const shareTab = (page: Page) => outPanel(page, "Condividi");
const shareButton = (page: Page) => shareTab(page).getByRole("button", { name: SHARE, exact: true });
const shareFormat = (page: Page, name: "PDF" | "JPEG") =>
  shareTab(page).getByRole("group", { name: "Formato", exact: true }).getByRole("button", { name, exact: true });
/** Un avviso dell'editor che comincia così */
const mainAlert = (page: Page, start: RegExp) => page.getByRole("main").getByRole("alert").filter({ hasText: start });

const exported = (page: Page) => backend(page, "exported");
const shared = (page: Page) => backend(page, "shared");

/** La finestra Salva di sistema finta: il percorso che sceglie, o null se si chiude */
async function saveDialogChooses(page: Page, path: string | null) {
  await page.evaluate((p) => {
    window.__e2e.saveDialog = p;
  }, path);
}

/** Nella scheda Salva sceglie "In una cartella": compare "Scegli dove salvare" */
async function chooseFolder(page: Page) {
  await chooseOutTab(page, "Salva");
  await expect(where(page)).toBeVisible();
  await expect(whereOption(page, "In Documenti")).toHaveAttribute("aria-pressed", "true");
  await expect(whereOption(page, "In una cartella")).toHaveAttribute("aria-pressed", "false");
  await whereOption(page, "In una cartella").click();
  await expect(whereOption(page, "In una cartella")).toHaveAttribute("aria-pressed", "true");
  await expect(whereOption(page, "In Documenti")).toHaveAttribute("aria-pressed", "false");
  await expect(folderButton(page)).toBeEnabled();
  await expect(saveButton(page)).toHaveCount(0);
}

/** Aspetta la prima busta di export_document */
async function firstExported(page: Page) {
  await expect.poll(async () => (await exported(page)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  return (await exported(page))[0];
}

/** Aspetta la prima condivisione chiesta */
async function firstShared(page: Page) {
  await expect.poll(async () => (await shared(page)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  return (await shared(page))[0];
}

/** Aspetta che la prima chiamata a un comando abbia finito (risposto o fallito) */
async function firstCallDone(page: Page, cmd: string) {
  await expect
    .poll(() => page.evaluate((c) => window.__e2e.calls.some((x) => x.cmd === c && x.doneAt !== undefined), cmd), { timeout: 30_000 })
    .toBe(true);
}

/** Il rettangolo di un elemento nella finestra, in pixel CSS */
const rectOf = (locator: ReturnType<Page["getByRole"]>) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });

/** L'`anchor` mandato è il rettangolo del pulsante (1 px di tolleranza per gli arrotondamenti) */
function expectAnchor(got: { x: number; y: number; width: number; height: number }, want: { x: number; y: number; width: number; height: number }) {
  for (const k of ["x", "y", "width", "height"] as const) {
    expect(Math.abs(got[k] - want[k]), `anchor.${k}: ${got[k]}, il pulsante ${want[k]}`).toBeLessThanOrEqual(1);
  }
}

/** Le parti sono tutte pagine JPEG */
function expectJpegPages(pages: { kind: string }[], count: number) {
  expect(pages, "tutte le pagine del documento").toHaveLength(count);
  for (const [i, p] of pages.entries()) expect(p.kind, `la parte ${i + 1} è una pagina JPEG`).toBe("jpeg");
}

/** L'errore di share_document fuori dal Mac (share::ShareError::Unsupported) */
const SHARE_UNSUPPORTED: CommandError = { kind: "unsupported", message: "la condivisione non è disponibile qui" };

/** I byte di relazione.pdf, il file scelto dal Mac */
const RELAZIONE_BYTES = makePdf(3).toString("base64");

// ——— T5/AC1 ———

// T5/AC1
test("cartella-salva-pdf-dalle-pagine: In una cartella chiama export_document con nome, PDF, 300 dpi e tutte le pagine JPEG in ordine, e dice «Salvato: <file>» senza voci nuove in Documenti", async ({
  page,
}) => {
  await openFromDocuments(page, bolletta);
  const before = await archive(page);
  // La pagina 2: così si vede anche l'ordine
  await showPage(page, 2, 2);
  const size = await cropSquare(page);

  await chooseOutTab(page, "Salva");
  // In Documenti una scansione ritagliata ha Con il ritaglio; in una cartella no
  await expect(group(page, "Con il ritaglio")).toBeVisible();
  await chooseFolder(page);
  await expect(group(page, "Con il ritaglio")).toHaveCount(0);
  await expect(option(page, "Formato", "PDF")).toHaveAttribute("aria-pressed", "true");

  await saveDialogChooses(page, "/Users/prova/Scrivania/Ricevuta è pronta.pdf");
  await folderButton(page).click();

  const sent = await firstExported(page);
  expect(sent.name, "il nome del documento").toBe("Bolletta luce");
  expect(sent.format, "il formato scelto").toBe("pdf");
  expect(sent.dpi, "la risoluzione delle pagine").toBe(300);
  expectJpegPages(sent.pages, 2);
  expectA4({ width: sent.pages[0].width ?? 0, height: sent.pages[0].height ?? 0 }, "pagina 1");
  expectCropped({ width: sent.pages[1].width ?? 0, height: sent.pages[1].height ?? 0 }, size, "pagina 2");

  await expect(savedLine(page, "Salvato: Ricevuta è pronta.pdf")).toBeVisible({ timeout: 10_000 });
  expect(await callsOf(page, "export_document")).toBe(1);
  expect(await callsOf(page, "save_pages"), "niente documento nuovo in Documenti").toBe(0);
  expect(await callsOf(page, "replace_pages"), "l'originale non si tocca").toBe(0);
  expect(await archive(page), "Documenti non cambia").toEqual(before);
  await expect(group(page, "Con il ritaglio")).toHaveCount(0);
});

// ——— T5/AC2 ———

// T5/AC2
test("cartella-pdf-originale: un solo PDF senza ritagli, in PDF, va a export_document come una sola parte con i byte del file di partenza", async ({
  page,
}) => {
  await openRelazione(page);
  await chooseFolder(page);
  await expect(option(page, "Formato", "PDF")).toHaveAttribute("aria-pressed", "true");
  await saveDialogChooses(page, "/Users/prova/Scrivania/relazione.pdf");
  await folderButton(page).click();

  const sent = await firstExported(page);
  expect(sent.format).toBe("pdf");
  expect(sent.pages, "una sola parte").toHaveLength(1);
  expect(sent.pages[0].kind, "la parte è il PDF").toBe("pdf");
  expect(sent.pages[0].data, "i byte del PDF di partenza").toBe(RELAZIONE_BYTES);
  await expect(savedLine(page, "Salvato: relazione.pdf")).toBeVisible({ timeout: 10_000 });
});

// ——— T5/AC3 ———

// T5/AC3
test("cartella-jpeg-piu-pagine: in JPEG un documento di 3 pagine diventa 3 file nella cartella scelta, e il pannello dice «Salvati 3 file in Scrivania»", async ({
  page,
}) => {
  await openRelazione(page);
  await chooseFolder(page);
  await option(page, "Formato", "JPEG").click();
  await expect(option(page, "Formato", "JPEG")).toHaveAttribute("aria-pressed", "true");
  await saveDialogChooses(page, "/Users/prova/Scrivania/relazione.jpg");
  await folderButton(page).click();

  const sent = await firstExported(page);
  expect(sent.format, "il formato scelto").toBe("jpeg");
  expect(sent.dpi).toBe(300);
  expectJpegPages(sent.pages, 3);
  for (const [i, p] of sent.pages.entries()) expectA4({ width: p.width ?? 0, height: p.height ?? 0 }, `pagina ${i + 1}`);

  await expect(savedLine(page, "Salvati 3 file in Scrivania")).toBeVisible({ timeout: 10_000 });
});

// ——— T5/AC4 ———

// T5/AC4
test("cartella-annullata: chiusa la finestra senza scegliere (export_document risponde null) non c'è nessun messaggio e il pulsante resta acceso", async ({
  page,
}) => {
  await openRelazione(page, "archivio");
  const before = await archive(page);
  await chooseFolder(page);
  await saveDialogChooses(page, null);
  await folderButton(page).click();

  await firstExported(page);
  await firstCallDone(page, "export_document");
  // Il tempo di mostrare un messaggio, se ce ne fosse uno
  await page.waitForTimeout(500);
  await expect(page.getByRole("main").getByText(SAVE_MESSAGES)).toHaveCount(0);
  await expect(mainAlert(page, /^Non ho/)).toHaveCount(0);
  await expect(folderButton(page)).toBeEnabled();
  expect(await archive(page)).toEqual(before);
});

// ——— T5/AC5 ———

// T5/AC5
test("cartella-errore: se export_document fallisce c'è un avviso che comincia con «Non ho salvato»", async ({ page }) => {
  await openRelazione(page);
  await page.evaluate((error) => {
    window.__e2e.exportError = error;
  }, DISK_FULL);
  await chooseFolder(page);
  await saveDialogChooses(page, "/Users/prova/Scrivania/relazione.pdf");
  await folderButton(page).click();

  await expect(mainAlert(page, FOLDER_ERROR)).toBeVisible({ timeout: 30_000 });
  await expect(mainAlert(page, FOLDER_ERROR)).toHaveText(FOLDER_ERROR);
  expect(await callsOf(page, "export_document"), "export_document chiamato").toBeGreaterThanOrEqual(1);
  await expect(page.getByRole("main").getByText(/^Salvat[oi]/)).toHaveCount(0);
});

// ——— T5/AC6 ———

// T5/AC6
test("condividi-pagine-ritagliate: Condividi chiama share_document con nome, PDF, 300 dpi, tutte le pagine JPEG in ordine e il rettangolo del pulsante", async ({
  page,
}) => {
  await openRelazione(page);
  const size = await cropSquare(page);

  await chooseOutTab(page, "Condividi");
  await expect(outTab(page, "Stampa")).toHaveAttribute("aria-selected", "false");
  await expect(shareFormat(page, "PDF")).toHaveAttribute("aria-pressed", "true");
  await expect(shareFormat(page, "JPEG")).toHaveAttribute("aria-pressed", "false");
  await expect(shareTab(page).getByText(SHARE_LINE, { exact: true })).toBeVisible();
  await expect(shareButton(page)).toBeEnabled();
  // Scegliere la scheda non condivide niente
  expect(await callsOf(page, "share_document")).toBe(0);

  const rect = await rectOf(shareButton(page));
  await shareButton(page).click();

  const sent = await firstShared(page);
  expect(sent.cmd).toBe("share_document");
  if (sent.cmd !== "share_document") return;
  expect(sent.name, "il nome del documento").toBe("relazione");
  expect(sent.format).toBe("pdf");
  expect(sent.dpi).toBe(300);
  expectJpegPages(sent.pages, 3);
  expectCropped({ width: sent.pages[0].width ?? 0, height: sent.pages[0].height ?? 0 }, size, "pagina 1");
  expectA4({ width: sent.pages[1].width ?? 0, height: sent.pages[1].height ?? 0 }, "pagina 2");
  expectA4({ width: sent.pages[2].width ?? 0, height: sent.pages[2].height ?? 0 }, "pagina 3");
  expectAnchor(sent.anchor, rect);
  expect(await callsOf(page, "share_document")).toBe(1);
});

// ——— T5/AC7 ———

// T5/AC7
test("condividi-pdf-originale: un solo PDF senza ritagli va a share_document come una sola parte con i byte del file di partenza", async ({
  page,
}) => {
  await openRelazione(page);
  await chooseOutTab(page, "Condividi");
  await expect(shareButton(page)).toBeEnabled();
  await shareButton(page).click();

  const sent = await firstShared(page);
  expect(sent.cmd).toBe("share_document");
  if (sent.cmd !== "share_document") return;
  expect(sent.format).toBe("pdf");
  expect(sent.pages, "una sola parte").toHaveLength(1);
  expect(sent.pages[0].kind, "la parte è il PDF").toBe("pdf");
  expect(sent.pages[0].data, "i byte del PDF di partenza").toBe(RELAZIONE_BYTES);
});

// ——— T5/AC8 ———

// T5/AC8
test("condividi-errore: se share_document fallisce c'è un avviso che comincia con «Non ho condiviso»", async ({ page }) => {
  await openRelazione(page);
  await page.evaluate((error) => {
    window.__e2e.shareError = error;
  }, SHARE_UNSUPPORTED);
  await chooseOutTab(page, "Condividi");
  await shareButton(page).click();

  await expect(mainAlert(page, SHARE_ERROR)).toBeVisible({ timeout: 30_000 });
  await expect(mainAlert(page, SHARE_ERROR)).toHaveText(SHARE_ERROR);
  expect(await callsOf(page, "share_document"), "share_document chiamato").toBeGreaterThanOrEqual(1);
});

// ——— T5/AC9 ———

// T5/AC9
test("documenti-condividi-stampa: in Documenti Condividi di una stampa è acceso, senza title, e chiama share_archived con l'id e il rettangolo del pulsante", async ({
  page,
}) => {
  await openSection(page, "Documenti", { scenario: "documenti-stampe" });
  await docCard(page, "relazione.pdf").click();
  await expect(docPanel(page).getByRole("heading", { name: "relazione.pdf", level: 3 })).toBeVisible();
  const share = docPanel(page).getByRole("button", { name: SHARE, exact: true });
  await expect(share).toBeEnabled();
  await expect(share).not.toHaveAttribute("title");

  const rect = await rectOf(share);
  await share.click();
  const sent = await firstShared(page);
  expect(sent.cmd).toBe("share_archived");
  if (sent.cmd !== "share_archived") return;
  expect(sent.id, "l'id della stampa").toBe(RELAZIONE_PRINT.id);
  expectAnchor(sent.anchor, rect);
  expect(await callsOf(page, "share_archived")).toBe(1);
});
