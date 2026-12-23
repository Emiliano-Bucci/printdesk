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
//
// T11 (tavole cp/fotocopia-incorso e cp/fotocopia-finita, catalogo
// docs/design/catalogo/fotocopia.md): durante la copia le scelte lasciano il
// posto ai passi «Scansione» e «Stampa» con il loro avanzamento, «Puoi
// chiudere: la copia continua.» e «Annulla la copia»; Chiudi ed Esc chiudono
// il foglio e la copia continua nella pillola. Alla fine «Sono uscite N
// copie», «Un'altra copia» e «Fatto».
import type { Page } from "@playwright/test";
import { editorClose } from "./aiuti/editor";
import {
  backend,
  copyTile,
  expect,
  holdJobs,
  openApp,
  pillDetail,
  pillWord,
  printButton,
  sentPages,
  setScenario,
  test,
  titleBar,
  zoneWord,
  type ScenarioName,
} from "./fixtures";
import { cancelCopy, COPY_TEXT, copiesOut, holdWhenScanned, sheetClose } from "./aiuti/fotocopia";
import { cropHeading, cropPanel, EDGES } from "./aiuti/ritaglio";

/** Il foglio Fotocopia */
const sheet = (page: Page) => page.getByRole("dialog", { name: "Fotocopia" });
const source = (page: Page, name: "Dal vetro" | "Dall'alimentatore") =>
  sheet(page).getByRole("group", { name: "Da dove" }).getByRole("button", { name, exact: true });
const color = (page: Page, name: "A colori" | "Bianco e nero") =>
  sheet(page).getByRole("group", { name: "Colore" }).getByRole("button", { name, exact: true });
const more = (page: Page) => sheet(page).getByRole("button", { name: "Una copia in più" });
// T11: l'interruttore si chiama «Prima fammela vedere» (tavola cp/fotocopia)
const previewSwitch = (page: Page) => sheet(page).getByRole("switch", { name: "Prima fammela vedere" });
/** Il pulsante in fondo: "Fai 1 copia", "Fai 2 copie" */
const makeButton = (page: Page) => sheet(page).getByRole("button", { name: /^Fai \d+ copi[ae]$/ });

/**
 * La riga di fine copia. T11 (tavola cp/fotocopia-finita): «Sono uscite N
 * copie», contate in copie e non più in fogli
 */
const finishedLine = (page: Page, copies: number) => sheet(page).getByText(copiesOut(copies));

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
  await expect(zoneWord(page)).toHaveText("Pronta");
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
  // Una copia sola, da 3 fogli
  await expect(finishedLine(page, 1)).toBeVisible({ timeout: 20_000 });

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

  // Il ritaglio aperto sulla prima pagina, con il nome del documento sotto il titolo e la riga dei bordi
  await expect(cropHeading(page)).toBeVisible({ timeout: 10_000 });
  await expect(titleBar(page).getByText(/^Fotocopia(\.(jpg|jpeg|pdf))?$/)).toBeVisible();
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
  // La scansione della fotocopia non è in Documenti: Chiudi dice che si perde anche lei
  await editorClose(page).click();
  const question = page.getByRole("alertdialog", { name: "Chiudere senza salvare?" });
  await expect(question).toHaveAccessibleDescription("Il foglio scansionato e il suo ritaglio non sono in Documenti: chiudendo si perdono.");
  await question.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(question).toHaveCount(0);
  await printButton(page).click();
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

  expect(await sentPages(page)).toHaveLength(1);
  // La stampa della copia non finisce in Documenti (archive: false)
  await expectDocumentsUnchanged(page, before);
});

test("fotocopia-alimentatore-vuoto: con l'alimentatore vuoto Fai 1 copia è spento, la copia non parte e non stampa", async ({ page }) => {
  await openSheet(page, "alimentatore-vuoto");
  const before = await documents(page);
  await chooseFeeder(page, "L'alimentatore è vuoto: metti i fogli a faccia in su.");
  await expect(makeButton(page)).toHaveText("Fai 1 copia");

  // T11 (tavola cp/fotocopia-alimentatore): spento finché l'alimentatore è vuoto
  await expect(makeButton(page)).toBeDisabled();
  // Le scelte restano
  await expect(source(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
  expect(await countOf(page, "start_scan")).toBe(0);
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
  const done = sheet(page).getByRole("button", { name: "Ho messo la carta" });
  await expect(done).toBeVisible();

  // Nello stesso istante: appena la stampante torna pronta una lettura dello stato può togliere il pulsante
  await done.evaluate((button: HTMLElement) => {
    window.__e2e.setScenario("pronta");
    button.click();
  });
  await page.evaluate(() => window.__e2e.hold(false));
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

/** Il foglio con 2 copie dal vetro, la copia partita e ferma alla stampa della copia 1 */
async function startHeldCopy(page: Page) {
  await openSheet(page);
  await more(page).click();
  await expect(makeButton(page)).toHaveText("Fai 2 copie");
  await holdWhenScanned(page);
  await makeButton(page).click();
}

// T11/AC3
test("fotocopia: in corso — i passi Scansione e Stampa con il loro avanzamento, Puoi chiudere: la copia continua. e Annulla la copia", async ({
  page,
}) => {
  await startHeldCopy(page);
  const dialog = sheet(page);

  // I due passi, ognuno con il suo avanzamento: la scansione fatta, la stampa alla copia 1 di 2
  const scanStep = dialog.getByText("Scansione", { exact: true });
  const scanProgress = dialog.getByText("Pagina 1 di 1", { exact: true });
  const printStep = dialog.getByText("Stampa", { exact: true });
  const printProgress = dialog.getByText("Copia 1 di 2", { exact: true });
  await expect(printProgress).toBeVisible({ timeout: 15_000 });
  await expect(scanStep).toBeVisible();
  await expect(scanProgress).toBeVisible();
  await expect(printStep).toBeVisible();
  // Prima la scansione, poi la stampa; l'avanzamento sotto il suo passo
  const [scanBox, scanProgressBox, printBox, printProgressBox] = await Promise.all(
    [scanStep, scanProgress, printStep, printProgress].map((l) => l.boundingBox()),
  );
  expect(scanBox && scanProgressBox && printBox && printProgressBox, "i passi hanno un riquadro").toBeTruthy();
  expect(scanBox!.y).toBeLessThan(scanProgressBox!.y);
  expect(scanProgressBox!.y).toBeLessThan(printBox!.y);
  expect(printBox!.y).toBeLessThan(printProgressBox!.y);

  // In fondo la riga che dice che si può chiudere, e l'unico modo di fermarla
  await expect(dialog.getByText(COPY_TEXT.canClose, { exact: true })).toBeVisible();
  await expect(cancelCopy(page)).toBeEnabled();
  // Chiudi si può usare: la copia continua
  await expect(sheetClose(page)).toBeEnabled();

  // Le scelte hanno lasciato il posto ai passi; via i testi di oggi
  await expect(dialog.getByRole("group", { name: "Da dove" })).toHaveCount(0);
  await expect(makeButton(page)).toHaveCount(0);
  await expect(dialog.getByText("Preparo la copia…")).toHaveCount(0);

  await holdJobs(page, false);
  await expect(finishedLine(page, 2)).toBeVisible({ timeout: 20_000 });
  expect(await sentPages(page)).toHaveLength(2);
});

// T11/AC4
test("fotocopia: finita — Sono uscite 2 copie con Un'altra copia e Fatto; Un'altra copia torna alle scelte con gli stessi valori, Fatto chiude", async ({
  page,
}) => {
  await openSheet(page);
  await more(page).click();
  await color(page, "A colori").click();
  await expect(makeButton(page)).toHaveText("Fai 2 copie");
  await makeButton(page).click();

  const dialog = sheet(page);
  await expect(dialog.getByText("Sono uscite 2 copie", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByText(COPY_TEXT.originalOnGlass, { exact: true })).toBeVisible();
  const another = dialog.getByRole("button", { name: "Un'altra copia", exact: true });
  const done = dialog.getByRole("button", { name: "Fatto", exact: true });
  await expect(another).toBeEnabled();
  await expect(done).toBeEnabled();
  expect(await sentPages(page)).toHaveLength(2);
  // Il messaggio al posto delle scelte; via la riga di oggi
  await expect(dialog.getByRole("group", { name: "Da dove" })).toHaveCount(0);
  await expect(dialog.getByText(/^Copia finita:/)).toHaveCount(0);

  // «Un'altra copia» torna alle scelte con gli stessi valori
  await another.click();
  await expect(dialog.getByText("Sono uscite 2 copie", { exact: true })).toHaveCount(0);
  await expect(makeButton(page)).toHaveText("Fai 2 copie");
  await expect(makeButton(page)).toBeEnabled();
  await expect(source(page, "Dal vetro")).toHaveAttribute("aria-pressed", "true");
  await expect(color(page, "A colori")).toHaveAttribute("aria-pressed", "true");

  // Un'altra copia uguale, poi «Fatto» chiude il foglio e riporta il focus sul riquadro
  await makeButton(page).click();
  await expect(done).toBeVisible({ timeout: 20_000 });
  expect(await sentPages(page)).toHaveLength(4);
  await done.click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(copyTile(page)).toBeFocused();
});

// T11/AC5
test("fotocopia: chiusa mentre copia — chiuso il foglio, la copia continua e resta nella pillola fino alla fine", async ({ page }) => {
  await startHeldCopy(page);
  await expect(pillWord(page)).toHaveText("Fotocopia", { timeout: 15_000 });
  await expect(pillDetail(page)).toHaveText(/^copia [12] di 2$/);

  // Chiudi si può usare durante la copia, e chiude il foglio
  await expect(sheetClose(page)).toBeEnabled();
  await sheetClose(page).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(copyTile(page)).toBeFocused();

  // La copia non si è fermata: è nella pillola
  await expect(pillWord(page)).toHaveText("Fotocopia");
  await expect(pillDetail(page)).toHaveText(/^copia [12] di 2$/);

  // Liberati i lavori, la copia arriva in fondo: tutte e due le copie, senza riaprire il foglio
  await holdJobs(page, false);
  await expect.poll(() => sentPages(page).then((p) => p.length), { timeout: 20_000 }).toBe(2);
  await expect(pillWord(page)).toHaveText("Pronta", { timeout: 20_000 });
  expect(await countOf(page, "print_page")).toBe(2);
  expect(await countOf(page, "start_scan")).toBe(1);
  await expect(sheet(page)).toHaveCount(0);
});

// T11/AC5, con Esc: come Chiudi, il foglio si chiude e la copia continua
test("fotocopia-esc-mentre-copia: Esc durante la copia chiude il foglio e la copia arriva in fondo", async ({ page }) => {
  await startHeldCopy(page);
  await expect(pillWord(page)).toHaveText("Fotocopia", { timeout: 15_000 });
  // La pillola dice «Fotocopia» già mentre legge l'originale: si preme Esc quando
  // la stampa è partita e i lavori sono trattenuti, se no holdJobs(false) arriva prima
  await expect(pillDetail(page)).toHaveText(/^copia [12] di 2$/, { timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(pillWord(page)).toHaveText("Fotocopia");

  await holdJobs(page, false);
  await expect.poll(() => sentPages(page).then((p) => p.length), { timeout: 20_000 }).toBe(2);
  await expect(pillWord(page)).toHaveText("Pronta", { timeout: 20_000 });
});
