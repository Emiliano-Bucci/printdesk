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
import type { Page } from "@playwright/test";
import { backend, expect, openApp, test, zoneWord, type ScenarioName } from "./fixtures";

/** Il riquadro Fotocopia della Scrivania */
const copyTile = (page: Page) => page.getByRole("main").getByRole("button", { name: /^Fotocopia/ });
/** Il foglio Fotocopia */
const sheet = (page: Page) => page.getByRole("dialog", { name: "Fotocopia" });
const source = (page: Page, name: "Dal vetro" | "Dall'alimentatore") =>
  sheet(page).getByRole("group", { name: "Da dove" }).getByRole("button", { name, exact: true });
const color = (page: Page, name: "A colori" | "Bianco e nero") =>
  sheet(page).getByRole("group", { name: "Colore" }).getByRole("button", { name, exact: true });
const fewer = (page: Page) => sheet(page).getByRole("button", { name: "Una copia in meno" });
const more = (page: Page) => sheet(page).getByRole("button", { name: "Una copia in più" });
const preview = (page: Page) => sheet(page).getByRole("switch", { name: "Fammela vedere prima" });
/** Il pulsante in fondo: "Fai 1 copia", "Fai 2 copie" */
const makeButton = (page: Page) => sheet(page).getByRole("button", { name: /^Fai \d+ copi[ae]$/ });

const GLASS_HINT = "Foglio sul vetro, a faccia in giù, nell'angolo con la freccia. Più fogli? Mettili nell'alimentatore.";
const PREVIEW_LINE = "Se la accendi, la copia si apre nell'editor: ritagli e poi stampi.";

/** Il focus è dentro il foglio */
const focusInSheet = (page: Page) =>
  sheet(page).evaluate((el) => el.contains(document.activeElement) && document.activeElement !== document.body);

/** L'app sulla Scrivania, pronta */
async function openDesk(page: Page, scenario: ScenarioName = "pronta") {
  await openApp(page, { scenario });
  await expect(zoneWord(page)).toHaveText("Pronta.");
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
  await expect(page.getByText(/^Cosa facciamo oggi\?$/)).toBeVisible();
  // (anche se il foglio nasconde il resto ai lettori di schermo, come vuole aria-modal)
  await expect(
    page
      .getByRole("navigation", { name: "Sezioni", includeHidden: true })
      .getByRole("button", { name: /^Scrivania\b/, includeHidden: true }),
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
  await expect(page.getByRole("heading", { name: /^Cosa facciamo/, level: 2 })).toBeVisible();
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
  await expect(zoneWord(page)).toHaveText("Pronta.");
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
  await expect(zoneWord(page)).toHaveText("Pronta.");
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
