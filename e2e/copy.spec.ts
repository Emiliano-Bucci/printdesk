// Il foglio Fotocopia sopra la Scrivania (lotto 4, T3; artboard 06-fotocopia,
// design/proposte-ux/b4-fotocopia.html).
//
// Il riquadro Fotocopia della Scrivania apre il dialog "Fotocopia" sopra la
// Scrivania, che resta sotto il velo. Ogni volta si parte da "Dal vetro",
// 1 copia, "Bianco e nero"; si ricorda solo l'interruttore "Fammela vedere
// prima" (lib/storage.ts), spento se non c'è niente di salvato. Chiudi ed Esc
// chiudono il foglio e riportano il focus sul riquadro; finché il foglio è
// aperto il focus resta dentro di lui. Con l'alimentatore, sotto il disegno,
// la riga dello stato dell'alimentatore di oggi (feederHint di lib/scan.ts).
//
// In T3 "Fai N copie" non fa ancora niente: la copia vera è di T4.
//
// T11 (tavole cp/fotocopia e cp/fotocopia-alimentatore, catalogo
// docs/design/catalogo/fotocopia.md): il disegno con il suo testo a sinistra,
// le scelte a destra, «Annulla» e «Fai N copie» in fondo; con l'alimentatore,
// sopra i pulsanti, la riga dello stato dell'alimentatore con il suo tono e
// «Fai N copie» spento finché l'alimentatore non ha i fogli pronti.
import type { Locator, Page } from "@playwright/test";
import { backend, copyTile, desk, expect, openApp, sections, test, zoneWord, type ScenarioName } from "./fixtures";
import { COPY_TEXT, copySheet, copySource, makeCopies, openCopySheet, sheetCancel } from "./aiuti/fotocopia";

/** Il foglio Fotocopia */
const sheet = (page: Page) => page.getByRole("dialog", { name: "Fotocopia" });
const source = (page: Page, name: "Dal vetro" | "Dall'alimentatore") =>
  sheet(page).getByRole("group", { name: "Da dove" }).getByRole("button", { name, exact: true });
const color = (page: Page, name: "A colori" | "Bianco e nero") =>
  sheet(page).getByRole("group", { name: "Colore" }).getByRole("button", { name, exact: true });
const fewer = (page: Page) => sheet(page).getByRole("button", { name: "Una copia in meno" });
const more = (page: Page) => sheet(page).getByRole("button", { name: "Una copia in più" });
// T11: l'interruttore si chiama «Prima fammela vedere» (tavola cp/fotocopia)
const preview = (page: Page) => sheet(page).getByRole("switch", { name: "Prima fammela vedere" });
/** Il pulsante in fondo: "Fai 1 copia", "Fai 2 copie" */
const makeButton = (page: Page) => sheet(page).getByRole("button", { name: /^Fai \d+ copi[ae]$/ });

// T11: i testi della tavola cp/fotocopia (docs/design/catalogo/fotocopia.md)
const GLASS_HINT = COPY_TEXT.glass;
const PREVIEW_LINE = COPY_TEXT.previewLine;

/** Il focus è dentro il foglio */
const focusInSheet = (page: Page) =>
  sheet(page).evaluate((el) => el.contains(document.activeElement) && document.activeElement !== document.body);

/** L'app sulla Scrivania, pronta */
async function openDesk(page: Page, scenario: ScenarioName = "pronta") {
  await openApp(page, { scenario });
  await expect(zoneWord(page)).toHaveText("Pronta");
}

/** Preme il riquadro Fotocopia e aspetta il foglio */
async function openSheet(page: Page) {
  await copyTile(page).click();
  await expect(sheet(page)).toBeVisible();
}

/** Il foglio con i valori di partenza: vetro, 1 copia, bianco e nero, "Fai 1 copia" */
async function expectStartValues(page: Page) {
  await expect(source(page, "Dal vetro")).toHaveAttribute("aria-pressed", "true");
  await expect(source(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "false");
  await expect(color(page, "Bianco e nero")).toHaveAttribute("aria-pressed", "true");
  await expect(color(page, "A colori")).toHaveAttribute("aria-pressed", "false");
  await expect(sheet(page).getByText("1", { exact: true })).toBeVisible();
  await expect(makeButton(page)).toHaveText("Fai 1 copia");
  await expect(fewer(page)).toBeDisabled();
}

test("fotocopia-foglio-si-apre: il riquadro Fotocopia apre sopra la Scrivania il foglio con vetro, 1 copia, bianco e nero, l'interruttore spento e Fai 1 copia", async ({
  page,
}) => {
  await openDesk(page);
  const scannerCalls = () => backend(page, "calls").then((calls) => calls.filter((c) => c.cmd === "scanner_capabilities").length);
  // Sulla Scrivania lo scanner non si cerca ancora
  expect(await scannerCalls()).toBe(0);

  await openSheet(page);
  const dialog = sheet(page);
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await expect(dialog.getByRole("heading", { name: "Fotocopia", level: 2 })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Chiudi" })).toBeVisible();
  await expectStartValues(page);
  await expect(dialog.getByText("Copie", { exact: true })).toBeVisible();
  await expect(preview(page)).not.toBeChecked();
  await expect(dialog.getByText(PREVIEW_LINE, { exact: true })).toBeVisible();
  await expect(makeButton(page)).toBeEnabled();
  // Con il vetro, sotto il disegno, dove mettere il foglio
  await expect(dialog.getByText(GLASS_HINT)).toBeVisible();

  // Sopra la Scrivania: la Scrivania resta sotto, con la sua voce accesa
  await expect(desk(page, { includeHidden: true })).toBeVisible();
  // (anche se il foglio nasconde il resto ai lettori di schermo, come vuole aria-modal)
  await expect(
    sections(page, { includeHidden: true }).getByRole("button", { name: /^Scrivania\b/, includeHidden: true }),
  ).toHaveAttribute("aria-current", "page");

  // All'apertura il foglio cerca lo scanner (scanner.ensureLoaded())
  await expect.poll(scannerCalls).toBeGreaterThan(0);

  // Il focus resta dentro il foglio, avanti e indietro con Tab
  await expect.poll(() => focusInSheet(page)).toBe(true);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await focusInSheet(page), `dopo ${i + 1} Tab`).toBe(true);
  }
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await focusInSheet(page), `dopo ${i + 1} Maiusc+Tab`).toBe(true);
  }
});

test("fotocopia-copie-e-pulsante: Una copia in più porta a 2 copie e a Fai 2 copie; con 1 copia Una copia in meno è spento", async ({
  page,
}) => {
  await openDesk(page);
  await openSheet(page);
  await expect(makeButton(page)).toHaveText("Fai 1 copia");
  await expect(fewer(page)).toBeDisabled();
  await expect(more(page)).toBeEnabled();

  await more(page).click();
  await expect(sheet(page).getByText("2", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("1", { exact: true })).toHaveCount(0);
  await expect(makeButton(page)).toHaveText("Fai 2 copie");
  await expect(fewer(page)).toBeEnabled();

  await more(page).click();
  await expect(makeButton(page)).toHaveText("Fai 3 copie");

  // Si torna a 1: di nuovo "Fai 1 copia" e il meno spento
  await fewer(page).click();
  await fewer(page).click();
  await expect(sheet(page).getByText("1", { exact: true })).toBeVisible();
  await expect(makeButton(page)).toHaveText("Fai 1 copia");
  await expect(fewer(page)).toBeDisabled();
});

test("fotocopia-chiudi-ed-esc: Chiudi ed Esc chiudono il foglio e riportano il focus sul riquadro Fotocopia; riaperto, riparte dai valori di sempre", async ({
  page,
}) => {
  await openDesk(page);

  // Chiudi (la X)
  await openSheet(page);
  // Cambiati copie, sorgente e colore: alla prossima apertura ripartono da capo
  await more(page).click();
  await source(page, "Dall'alimentatore").click();
  await color(page, "A colori").click();
  await expect(makeButton(page)).toHaveText("Fai 2 copie");
  await sheet(page).getByRole("button", { name: "Chiudi" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(copyTile(page)).toBeFocused();

  // Esc, con il foglio aperto dalla tastiera
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
  await expectStartValues(page);
  await expect.poll(() => focusInSheet(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(copyTile(page)).toBeFocused();
  // La Scrivania della tavola non ha più il titolo «Cosa facciamo…»: si riconosce dal suo main (T7)
  await expect(desk(page)).toBeVisible();
});

test("fotocopia-ricorda-fammela-vedere-prima: acceso l'interruttore, chiuso il foglio e ricaricata l'app, il foglio si riapre con l'interruttore acceso", async ({
  page,
}) => {
  await openDesk(page);
  await openSheet(page);
  await expect(preview(page)).not.toBeChecked();
  await preview(page).click();
  await expect(preview(page)).toBeChecked();
  await sheet(page).getByRole("button", { name: "Chiudi" }).click();
  await expect(sheet(page)).toHaveCount(0);

  await page.reload();
  await expect(zoneWord(page)).toHaveText("Pronta");
  await openSheet(page);
  await expect(preview(page)).toBeChecked();
  // Si ricorda solo l'interruttore: il resto riparte dai valori di sempre
  await expectStartValues(page);

  // Spento, resta spento anche dopo un'altra ricarica
  await preview(page).click();
  await expect(preview(page)).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await page.reload();
  await expect(zoneWord(page)).toHaveText("Pronta");
  await openSheet(page);
  await expect(preview(page)).not.toBeChecked();
});

const FEEDER_CASES: { label: string; scenario: ScenarioName; text: string }[] = [
  { label: "fogli pronti", scenario: "pronta", text: "Fogli pronti nell'alimentatore." },
  { label: "alimentatore vuoto", scenario: "alimentatore-vuoto", text: "L'alimentatore è vuoto: metti i fogli a faccia in su." },
];

for (const { label, scenario, text } of FEEDER_CASES) {
  test(`fotocopia-alimentatore-stato: con "Dall'alimentatore" sotto il disegno la riga dello stato dell'alimentatore (${label})`, async ({
    page,
  }) => {
    await openDesk(page, scenario);
    await openSheet(page);
    await expect(sheet(page).getByText(GLASS_HINT)).toBeVisible();

    await source(page, "Dall'alimentatore").click();
    await expect(source(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");
    await expect(source(page, "Dal vetro")).toHaveAttribute("aria-pressed", "false");
    await expect(sheet(page).getByText(text, { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(sheet(page).getByText(GLASS_HINT)).toHaveCount(0);

    // Di nuovo il vetro: torna la riga del vetro
    await source(page, "Dal vetro").click();
    await expect(sheet(page).getByText(GLASS_HINT)).toBeVisible();
    await expect(sheet(page).getByText(text, { exact: true })).toHaveCount(0);
  });
}

/** Il riquadro di un elemento visibile */
async function boxOf(locator: Locator) {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, "l'elemento ha un riquadro").not.toBeNull();
  return box!;
}

// T11/AC1
test("fotocopia: le scelte — il foglio con il disegno del vetro e il suo testo a sinistra; a destra Da dove, Copie, Colore, Prima fammela vedere, Annulla e Fai 1 copia", async ({
  page,
}) => {
  await openCopySheet(page);
  const dialog = copySheet(page);

  // A sinistra, sotto il disegno del vetro, il suo testo
  const glassText = dialog.getByText(COPY_TEXT.glass, { exact: true });
  await expect(glassText).toBeVisible();

  // A destra le righe delle scelte, ognuna con la sua etichetta visibile
  const whereLabel = dialog.getByText("Da dove", { exact: true });
  const copiesLabel = dialog.getByText("Copie", { exact: true });
  const colorLabel = dialog.getByText("Colore", { exact: true });
  await expect(whereLabel).toBeVisible();
  await expect(copySource(page, "Dal vetro")).toHaveAttribute("aria-pressed", "true");
  await expect(copySource(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "false");
  await expect(copiesLabel).toBeVisible();
  await expect(dialog.getByText("1", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Una copia in meno" })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Una copia in più" })).toBeEnabled();
  await expect(colorLabel).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByRole("group", { name: "Colore" }).getByRole("button", { name: "A colori", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const previewToggle = dialog.getByRole("switch", { name: "Prima fammela vedere" });
  await expect(previewToggle).not.toBeChecked();
  await expect(dialog.getByText(COPY_TEXT.previewLine, { exact: true })).toBeVisible();

  // In fondo «Annulla» e «Fai 1 copia»
  await expect(sheetCancel(page)).toBeEnabled();
  await expect(makeCopies(page)).toHaveText("Fai 1 copia");
  await expect(makeCopies(page)).toBeEnabled();

  // I testi di oggi non ci sono più
  await expect(dialog.getByText("Fammela vedere prima", { exact: true })).toHaveCount(0);
  await expect(dialog.getByText("Se la accendi, la copia si apre nell'editor: ritagli e poi stampi.")).toHaveCount(0);

  // Il testo del vetro a sinistra, tutte le scelte e i pulsanti alla sua destra
  const left = await boxOf(glassText);
  const right = [whereLabel, copiesLabel, colorLabel, previewToggle, sheetCancel(page), makeCopies(page)];
  for (const item of right) {
    const box = await boxOf(item);
    expect(box.x, `${String(item)} sta a destra del testo del vetro`).toBeGreaterThanOrEqual(left.x + left.width);
  }
  // Le scelte in fila dall'alto: Da dove, Copie, Colore, Prima fammela vedere, poi i pulsanti
  const where = await boxOf(whereLabel);
  const copies = await boxOf(copiesLabel);
  const colour = await boxOf(colorLabel);
  const toggle = await boxOf(previewToggle);
  const cancel = await boxOf(sheetCancel(page));
  const make = await boxOf(makeCopies(page));
  expect(where.y).toBeLessThan(copies.y);
  expect(copies.y).toBeLessThan(colour.y);
  expect(colour.y).toBeLessThan(toggle.y);
  expect(toggle.y + toggle.height).toBeLessThanOrEqual(cancel.y);
  // «Annulla» a sinistra di «Fai 1 copia», sulla stessa riga
  expect(cancel.x + cancel.width).toBeLessThanOrEqual(make.x);
  expect(Math.abs(cancel.y + cancel.height / 2 - (make.y + make.height / 2))).toBeLessThan(4);

  // «Annulla» chiude il foglio e riporta il focus sul riquadro Fotocopia
  await sheetCancel(page).click();
  await expect(copySheet(page)).toHaveCount(0);
  await expect(copyTile(page)).toBeFocused();
});

/** Gli stati dell'alimentatore: la riga sopra i pulsanti e il suo tono (catalogo, fotocopia.md) */
const FEEDER_STATES: { label: string; scenario: ScenarioName; text: string; tone: "ambra" | "rosso" | null }[] = [
  { label: "vuoto", scenario: "alimentatore-vuoto", text: "L'alimentatore è vuoto: metti i fogli a faccia in su.", tone: "ambra" },
  { label: "con i fogli", scenario: "pronta", text: "Fogli pronti nell'alimentatore.", tone: null },
  { label: "al lavoro", scenario: "alimentatore-al-lavoro", text: "L'alimentatore sta già lavorando: aspetta che finisca.", tone: "ambra" },
  {
    label: "con il foglio inceppato",
    scenario: "alimentatore-foglio-inceppato",
    text: "Foglio inceppato nell'alimentatore: toglilo e riprova.",
    tone: "rosso",
  },
  {
    label: "con il foglio non preso",
    scenario: "alimentatore-foglio-non-preso",
    text: "Il foglio non è stato preso: rimettilo e riprova.",
    tone: "ambra",
  },
  {
    label: "con più fogli presi insieme",
    scenario: "alimentatore-piu-fogli",
    text: "Ha preso più fogli insieme: sistemali e riprova.",
    tone: "ambra",
  },
  {
    label: "con lo sportello aperto",
    scenario: "alimentatore-sportello-aperto",
    text: "Lo sportello dell'alimentatore è aperto: chiudilo.",
    tone: "rosso",
  },
];

// T11/AC2
for (const { label, scenario, text, tone } of FEEDER_STATES) {
  const what = tone ? `la fascia ${tone === "rosso" ? "rossa" : tone} «${text}» sopra i pulsanti e Fai 1 copia spento` : `la riga neutra «${text}» e Fai 1 copia usabile`;
  test(`fotocopia: alimentatore ${label} — ${what}`, async ({ page }) => {
    await openCopySheet(page, scenario);
    const dialog = copySheet(page);
    await copySource(page, "Dall'alimentatore").click();
    await expect(copySource(page, "Dall'alimentatore")).toHaveAttribute("aria-pressed", "true");

    // La riga dello stato dell'alimentatore con il suo tono
    const line = dialog.getByText(text, { exact: true });
    await expect(line).toBeVisible({ timeout: 10_000 });
    if (tone) await expect(dialog.locator(`[data-tone="${tone}"]`).filter({ hasText: text })).toBeVisible();
    else await expect(dialog.locator('[data-tone="ambra"], [data-tone="rosso"]')).toHaveCount(0);
    // Il pulsante: spento finché l'alimentatore non ha i fogli pronti
    await expect(makeCopies(page)).toHaveText("Fai 1 copia");
    if (tone) await expect(makeCopies(page)).toBeDisabled();
    else await expect(makeCopies(page)).toBeEnabled();

    // Il disegno a sinistra mostra l'alimentatore, con il suo testo
    await expect(dialog.getByText(COPY_TEXT.feeder, { exact: true })).toBeVisible();
    await expect(dialog.getByText(COPY_TEXT.glass, { exact: true })).toHaveCount(0);

    // La riga sta sopra i pulsanti, nella colonna delle scelte
    const row = await boxOf(line);
    const cancel = await boxOf(sheetCancel(page));
    const drawingText = await boxOf(dialog.getByText(COPY_TEXT.feeder, { exact: true }));
    expect(row.y + row.height, "la riga sta sopra i pulsanti").toBeLessThanOrEqual(cancel.y);
    expect(row.x, "la riga sta nella colonna delle scelte").toBeGreaterThanOrEqual(drawingText.x + drawingText.width);

    // Di nuovo il vetro: la riga sparisce e «Fai 1 copia» si può usare
    await copySource(page, "Dal vetro").click();
    await expect(dialog.getByText(text, { exact: true })).toHaveCount(0);
    await expect(dialog.getByText(COPY_TEXT.glass, { exact: true })).toBeVisible();
    await expect(makeCopies(page)).toBeEnabled();
  });
}
