// La fotocopia scansiona e stampa (lotto 4, T4).
//
// "Fai N copie" nel foglio Fotocopia fa una scansione temporanea (start_scan
// con keep "temp", fuori dall'archivio), legge le sue pagine con read_document
// (id `temp-…`) e le manda alla stampa con archive: false: Documenti resta
// com'era. Con "Fammela vedere prima" il foglio si chiude e la scansione si
// apre nell'editor con il nome "Fotocopia", dal vetro con il ritaglio aperto.
// Gli errori della scansione restano nel foglio, nella riga sotto le scelte.
//
// Il finto backend (src/e2e/mockBackend.ts) tiene le scansioni temporanee in
// `__e2e.tempScans` (mai in `__e2e.archive`) e segna in ogni `__e2e.calls`
// quando il comando ha finito (`doneAt`), per l'ordine start_scan,
// read_document, print_page.
import type { Page } from "@playwright/test";
import { backend, editorTitle, expect, openApp, printButton, sentPages, setScenario, test, zoneWord, type ScenarioName } from "./fixtures";

/** Il riquadro Fotocopia della Scrivania */
const copyTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Fotocopia/ });
/** Il foglio Fotocopia */
const sheet = (page: Page) => page.getByRole("dialog", { name: "Fotocopia" });
const source = (page: Page, name: "Dal vetro" | "Dall'alimentatore") =>
  sheet(page).getByRole("group", { name: "Da dove" }).getByRole("button", { name, exact: true });
const color = (page: Page, name: "A colori" | "Bianco e nero") =>
  sheet(page).getByRole("group", { name: "Colore" }).getByRole("button", { name, exact: true });
const more = (page: Page) => sheet(page).getByRole("button", { name: "Una copia in più" });
const previewSwitch = (page: Page) => sheet(page).getByRole("switch", { name: "Fammela vedere prima" });
/** Il pulsante in fondo: "Fai 1 copia", "Fai 2 copie" */
const makeButton = (page: Page) => sheet(page).getByRole("button", { name: /^Fai \d+ copi[ae]$/ });

/** La riga di fine copia (note di T4): "Copia finita: N fogli stampati." o "1 foglio stampato." */
const finishedLine = (page: Page, sheets: number) =>
  sheet(page).getByText(sheets === 1 ? "Copia finita: 1 foglio stampato." : `Copia finita: ${sheets} fogli stampati.`, {
    exact: true,
  });

/** La riga dei bordi del ritaglio, trovati o no */
const EDGES = /^(Bordi del foglio trovati|Bordi non trovati)/;
const cropHeading = (page: Page) => page.getByRole("heading", { name: "Ritaglia e raddrizza" });
const cropPanel = (page: Page) => page.getByRole("complementary").filter({ has: cropHeading(page) });

/** I comandi arrivati al finto backend, nell'ordine, con gli argomenti che servono qui */
interface SeenCall {
  cmd: string;
  at: number;
  doneAt: number | null;
  request: { settings?: { source?: unknown; color?: unknown }; keep?: unknown } | null;
  id: unknown;
}
const seenCalls = (page: Page): Promise<SeenCall[]> =>
  page.evaluate(() =>
    window.__e2e.calls
      .filter((c) => ["start_scan", "read_document", "print_page", "archive_print", "save_pages"].includes(c.cmd))
      .map((c) => {
        const args = (c.args ?? {}) as { request?: unknown; id?: unknown };
        return {
          cmd: c.cmd,
          at: c.at,
          doneAt: c.doneAt ?? null,
          // Solo la richiesta: il Channel di onEvent non passa da evaluate
          request: c.cmd === "start_scan" ? (JSON.parse(JSON.stringify(args.request ?? null)) as SeenCall["request"]) : null,
          id: c.cmd === "read_document" ? args.id : null,
        };
      }),
  );
const countOf = async (page: Page, cmd: string) => (await seenCalls(page)).filter((c) => c.cmd === cmd).length;

/** Documenti com'è adesso: le voci dell'archivio del finto backend */
const documents = (page: Page) => backend(page, "archive");

/** Documenti com'era: niente voci nuove, niente archive_print né save_pages */
async function expectDocumentsUnchanged(page: Page, before: Awaited<ReturnType<typeof documents>>) {
  expect(await documents(page), "Documenti non deve cambiare").toEqual(before);
  expect(await countOf(page, "archive_print"), "la copia non va in Documenti (archive_print)").toBe(0);
  expect(await countOf(page, "save_pages"), "la copia non va in Documenti (save_pages)").toBe(0);
}

/** L'app sulla Scrivania, pronta, con il foglio Fotocopia aperto */
async function openSheet(page: Page, scenario: ScenarioName = "pronta") {
  await openApp(page, { scenario });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await copyTile(page).click();
  await expect(sheet(page)).toBeVisible();
}

/** Sceglie l'alimentatore e aspetta che il foglio ne sappia lo stato */
async function chooseFeeder(page: Page, hint: string) {
  await source(page, "Dall'alimentatore").click();
  await expect(source(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
  await expect(sheet(page).getByText(hint, { exact: true })).toBeVisible({ timeout: 10_000 });
}

test("fotocopia-vetro: 2 copie in bianco e nero dal vetro fanno start_scan temporanea, read_document dell'id temp- e due print_page senza colore, dopo la fine della scansione", async ({
  page,
}) => {
  await openSheet(page);
  const before = await documents(page);
  await more(page).click();
  await expect(source(page, "Dal vetro")).toHaveAttribute("aria-pressed", "true");
  await expect(color(page, "Bianco e nero")).toHaveAttribute("aria-pressed", "true");
  await expect(makeButton(page)).toHaveText("Fai 2 copie");
  await expect(makeButton(page)).toBeEnabled();

  await makeButton(page).click();
  await expect.poll(() => sentPages(page).then((p) => p.length), { timeout: 20_000 }).toBe(2);
  await expect(finishedLine(page, 2)).toBeVisible({ timeout: 20_000 });

  const calls = await seenCalls(page);
  const scans = calls.filter((c) => c.cmd === "start_scan");
  expect(scans, "start_scan una volta sola").toHaveLength(1);
  expect(scans[0].request?.settings).toMatchObject({ source: "platen", color: "gray" });
  expect(scans[0].request?.keep).toBe("temp");

  const reads = calls.filter((c) => c.cmd === "read_document");
  expect(reads, "read_document una volta sola").toHaveLength(1);
  expect(String(reads[0].id)).toMatch(/^temp-[\d-]+$/);

  const prints = calls.filter((c) => c.cmd === "print_page");
  expect(prints, "print_page due volte").toHaveLength(2);
  // L'ordine: start_scan, poi read_document, poi print_page
  const scanAt = calls.indexOf(scans[0]);
  const readAt = calls.indexOf(reads[0]);
  expect(scanAt).toBeLessThan(readAt);
  expect(readAt).toBeLessThan(calls.indexOf(prints[0]));
  // Il primo print_page parte dopo la fine di start_scan
  expect(scans[0].doneAt, "start_scan finito").not.toBeNull();
  expect(prints[0].at).toBeGreaterThanOrEqual(scans[0].doneAt ?? Number.POSITIVE_INFINITY);
  expect(reads[0].at).toBeGreaterThanOrEqual(scans[0].doneAt ?? Number.POSITIVE_INFINITY);

  // In bianco e nero, come scelto nel foglio
  const sent = await sentPages(page);
  expect(sent.map((p) => p.options.color)).toEqual([false, false]);

  // Letta la scansione temporanea, non resta niente da parte; Documenti com'era
  expect(await backend(page, "tempScans")).toEqual({});
  await expectDocumentsUnchanged(page, before);
});

test("fotocopia-alimentatore-tre-fogli: 3 fogli dall'alimentatore e 1 copia mandano a print_page le pagine 1, 2 e 3 in quest'ordine", async ({
  page,
}) => {
  await openSheet(page);
  const before = await documents(page);
  await chooseFeeder(page, "Fogli pronti nell'alimentatore.");
  await expect(makeButton(page)).toHaveText("Fai 1 copia");

  await makeButton(page).click();
  await expect.poll(() => sentPages(page).then((p) => p.length), { timeout: 20_000 }).toBe(3);
  await expect(finishedLine(page, 3)).toBeVisible({ timeout: 20_000 });

  const scans = (await seenCalls(page)).filter((c) => c.cmd === "start_scan");
  expect(scans).toHaveLength(1);
  expect(scans[0].request?.settings).toMatchObject({ source: "feeder" });
  expect(scans[0].request?.keep).toBe("temp");

  const sent = await sentPages(page);
  expect(sent).toHaveLength(3);
  sent.forEach((p, i) => expect(p.jobName, `invio ${i + 1}`).toMatch(new RegExp(` · pagina ${i + 1} di 3\\b`)));
  await expectDocumentsUnchanged(page, before);
});

test("fotocopia-vedere-prima: con Fammela vedere prima il foglio si chiude e l'editor Fotocopia si apre con il ritaglio; Applica e Stampa mandano la pagina a print_page", async ({
  page,
}) => {
  await openSheet(page);
  const before = await documents(page);
  await previewSwitch(page).click();
  await expect(previewSwitch(page)).toBeChecked();
  await expect(makeButton(page)).toHaveText("Fai 1 copia");

  await makeButton(page).click();
  // Il foglio si chiude e l'editor si apre con la scansione temporanea, chiamata "Fotocopia"
  await expect(sheet(page)).toHaveCount(0, { timeout: 10_000 });
  await expect(editorTitle(page, /^Fotocopia(\.(jpg|jpeg|pdf))?$/)).toBeVisible({ timeout: 10_000 });

  // Il ritaglio aperto sulla prima pagina, con la riga dei bordi
  await expect(cropHeading(page)).toBeVisible();
  await expect(cropPanel(page)).toBeVisible();
  const edges = page.getByRole("main").getByText(EDGES);
  await expect(edges).toBeVisible({ timeout: 10_000 });
  await expect(edges).toHaveText(EDGES);

  const calls = await seenCalls(page);
  const scans = calls.filter((c) => c.cmd === "start_scan");
  expect(scans).toHaveLength(1);
  expect(scans[0].request?.keep).toBe("temp");
  const reads = calls.filter((c) => c.cmd === "read_document");
  expect(reads).toHaveLength(1);
  expect(String(reads[0].id)).toMatch(/^temp-[\d-]+$/);
  // Aperta nell'editor, la copia non è ancora partita
  expect(await sentPages(page)).toHaveLength(0);

  await cropPanel(page).getByRole("button", { name: "Applica" }).click();
  await expect(cropHeading(page)).toHaveCount(0);
  await expect(printButton(page)).toHaveText("Stampa 1 pagina", { timeout: 10_000 });
  await expect(printButton(page)).toBeEnabled();
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

  expect(await sentPages(page)).toHaveLength(1);
  // La stampa della copia non finisce in Documenti (archive: false)
  await expectDocumentsUnchanged(page, before);
});

test("fotocopia-alimentatore-vuoto: con l'alimentatore vuoto Fai 1 copia mostra nel foglio l'errore e non stampa", async ({ page }) => {
  await openSheet(page, "alimentatore-vuoto");
  const before = await documents(page);
  await chooseFeeder(page, "L'alimentatore è vuoto: metti i fogli a faccia in su.");
  await expect(makeButton(page)).toHaveText("Fai 1 copia");

  await makeButton(page).click();
  await expect(sheet(page).getByText("Non ci sono fogli nell'alimentatore. Mettili a faccia in su e riprova.", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
  // Le scelte restano, e si può riprovare
  await expect(source(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
  await expect(makeButton(page)).toBeEnabled();
  expect(await countOf(page, "print_page")).toBe(0);
  expect(await sentPages(page)).toHaveLength(0);
  await expectDocumentsUnchanged(page, before);
});

test("fotocopia-alimentatore-inceppato: la scansione ferma dopo 2 fogli mostra nel foglio Scansione incompleta e non stampa", async ({ page }) => {
  await openSheet(page, "alimentatore-inceppato");
  const before = await documents(page);
  await chooseFeeder(page, "Fogli pronti nell'alimentatore.");

  await makeButton(page).click();
  await expect(sheet(page).getByText(/^Scansione incompleta: un foglio si è inceppato nell'alimentatore/)).toBeVisible({ timeout: 15_000 });
  // La scansione è arrivata fino in fondo (2 fogli) prima di fermarsi
  expect(await countOf(page, "start_scan")).toBe(1);
  await expect.poll(() => seenCalls(page).then((c) => c.find((x) => x.cmd === "start_scan")?.doneAt ?? null)).not.toBeNull();
  const received = (await backend(page, "scanEvents")).filter((e) => e.event === "pageReceived");
  expect(received).toHaveLength(2);
  // Le scelte restano
  await expect(makeButton(page)).toBeEnabled();
  expect(await countOf(page, "print_page")).toBe(0);
  expect(await sentPages(page)).toHaveLength(0);
  await expectDocumentsUnchanged(page, before);
});

test("fotocopia-carta-finita-in-stampa: la carta finita durante la copia mostra nel foglio Carica la carta e Fatto, controlla; poi la copia finisce con tutti i print_page", async ({
  page,
}) => {
  await openSheet(page);
  const before = await documents(page);
  await more(page).click();
  await expect(makeButton(page)).toHaveText("Fai 2 copie");

  // Finita la scansione (non prima: hold ferma anche le pagine dello scanner),
  // i lavori di stampa restano fermi dove sono
  await page.evaluate(() => {
    const timer = setInterval(() => {
      if (window.__e2e.calls.some((c) => c.cmd === "start_scan" && c.doneAt !== undefined)) {
        window.__e2e.hold(true);
        clearInterval(timer);
      }
    }, 5);
  });
  await makeButton(page).click();
  await expect.poll(() => countOf(page, "print_page"), { timeout: 15_000 }).toBeGreaterThanOrEqual(1);

  await setScenario(page, "carta-finita-in-stampa");
  await expect(sheet(page).getByRole("heading", { name: "Carica la carta" })).toBeVisible({ timeout: 5_000 });
  const done = sheet(page).getByRole("button", { name: "Fatto, controlla" });
  await expect(done).toBeVisible();

  await setScenario(page, "pronta");
  await page.evaluate(() => window.__e2e.hold(false));
  await done.click();
  await expect(finishedLine(page, 2)).toBeVisible({ timeout: 20_000 });
  expect(await sentPages(page)).toHaveLength(2);
  expect(await countOf(page, "start_scan")).toBe(1);
  await expectDocumentsUnchanged(page, before);
});

test("fotocopia-doppio-clic: premere due volte di fila Fai 2 copie fa partire start_scan una volta sola", async ({ page }) => {
  await openSheet(page);
  await more(page).click();
  await expect(makeButton(page)).toHaveText("Fai 2 copie");
  await expect(makeButton(page)).toBeEnabled();

  // Due clic nello stesso giro, prima che React aggiorni il pulsante
  await makeButton(page).evaluate((button: HTMLElement) => {
    button.click();
    button.click();
  });
  await expect.poll(() => countOf(page, "start_scan"), { timeout: 5_000 }).toBeGreaterThanOrEqual(1);
  await expect(finishedLine(page, 2)).toBeVisible({ timeout: 20_000 });
  expect(await countOf(page, "start_scan"), "start_scan una volta sola").toBe(1);
  // Una copia sola da 2 fogli, non due copie
  expect(await sentPages(page)).toHaveLength(2);
});
