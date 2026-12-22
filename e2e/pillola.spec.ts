// La pillola di stato al centro della barra del titolo e il riquadro che apre
// (T5, tavole cp/scrivania-stato.html, cp/scrivania-instampa.html e
// cp/sistema.html). Le parti della pillola: fixtures.ts, `pill`.
import type { Locator, Page } from "@playwright/test";
import { backend, copyTile, editorTitle, expect, goTo, holdJobs, navItem, openApp, openMoreOptions, openPrint, optionSwitch, pill, PILL_DOT, pillDetail, pillDotColor, pillPanel, pillPart, pillWord, printButton, runSteps, scanButton, setScenario, sidebar, test, zoneWord } from "./fixtures";
import { printHeldAtSheet } from "./aiuti/scrivania";

/** Il pallino della pillola ha il colore della tavola Sistema */
async function expectDot(page: Page, color: string) {
  await expect.poll(() => pillDotColor(page)).toBe(color);
}

/** «Apri» nel riquadro: pulsante o link, come lo disegna l'app */
const panelLink = (page: Page, name: string) =>
  pillPanel(page).getByRole("button", { name, exact: true }).or(pillPanel(page).getByRole("link", { name, exact: true }));

test("pillola: pronta", async ({ page }) => {
  await openApp(page);
  await expect(pill(page)).toBeVisible();
  await expect(pillWord(page)).toHaveText("Pronta");
  await expect(pillDetail(page)).toHaveText("A4 nel vassoio");
  await expectDot(page, PILL_DOT.ok);
  await expect(pillPart(page, "cartridge")).toHaveCount(2);
  await expect(pillPart(page, "arrow")).toBeVisible();
  // Nessuna stampa in corso: niente barra di avanzamento
  await expect(pillPart(page, "progress")).toHaveCount(0);

  // Al centro della barra del titolo: in alto, centrata sullo spazio accanto alla barra laterale
  const box = (await pill(page).boundingBox())!;
  const side = (await sidebar(page).first().boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, "la pillola sta nella barra del titolo").toBeLessThanOrEqual(56);
  const center = side.x + side.width + (width - side.x - side.width) / 2;
  expect(Math.abs(box.x + box.width / 2 - center), "la pillola è centrata").toBeLessThanOrEqual(8);
  // Un pulsante vero, che apre un riquadro (chiuso all'avvio)
  await expect(pill(page)).toHaveAttribute("aria-expanded", "false");
});

test("pillola: riquadro dell'inchiostro", async ({ page }) => {
  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  await expect(pillPanel(page)).toHaveCount(0);

  await pill(page).click();
  const panel = pillPanel(page);
  await expect(panel).toBeVisible();
  await expect(pill(page)).toHaveAttribute("aria-expanded", "true");
  // Nero 80% e Colore 70% (INKS_OK) con le pagine stimate sulla resa delle HP 302
  await expect(panel.getByText("Nero", { exact: true })).toBeVisible();
  await expect(panel.getByText("Colore", { exact: true })).toBeVisible();
  await expect(panel.getByText("80%", { exact: true })).toBeVisible();
  await expect(panel.getByText("70%", { exact: true })).toBeVisible();
  await expect(panel.getByText("≈ 150 pagine", { exact: true })).toBeVisible();
  await expect(panel.getByText("≈ 115 pagine", { exact: true })).toBeVisible();
  await expect(panel).toContainText("Le pagine sono una stima sulla resa dichiarata delle cartucce HP 302.");
  await expect(panel).toContainText("La linea tratteggiata è il 20%: lì ti avvisiamo.");

  // Esc chiude, e il fuoco torna alla pillola
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(pill(page)).toBeFocused();
  await expect(pill(page)).toHaveAttribute("aria-expanded", "false");

  // Un clic fuori (sulla barra del titolo, lontano dalla pillola) chiude, e il fuoco torna alla pillola
  await pill(page).click();
  await expect(panel).toBeVisible();
  await page.mouse.click(page.viewportSize()!.width - 20, 14);
  await expect(panel).toHaveCount(0);
  await expect(pill(page)).toBeFocused();
});

// T39: il riquadro dice l'inchiostro, la stampa in corso e la nota, senza collegamenti
test("pillola: nessun link nel riquadro", async ({ page }) => {
  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  await pill(page).click();
  const panel = pillPanel(page);
  await expect(panel).toContainText("Le pagine sono una stima");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await expect(panel.getByRole("link")).toHaveCount(0);
});

test("pillola: la pagina Stampante dalla barra laterale", async ({ page }) => {
  await openApp(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  await pill(page).click();
  await expect(pillPanel(page)).toBeVisible();
  await navItem(page, "Stampante").click();
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  await expect(pillPanel(page)).toHaveCount(0);
});

test("pillola: stampa in corso", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(pillWord(page)).toHaveText("Stampa relazione.pdf", { timeout: 10_000 });
  await expect(pillDetail(page)).toHaveText("foglio 1 di 3", { timeout: 10_000 });
  await expect(pillPart(page, "progress")).toBeVisible();

  // Da qualsiasi pagina, Apri nel riquadro riporta all'editor sui passi della stampa
  for (const place of ["Documenti", "Stampante", "Scrivania"] as const) {
    await goTo(page, place);
    await expect(navItem(page, place)).toHaveAttribute("aria-current", "page");
    await expect(pillWord(page)).toHaveText("Stampa relazione.pdf");
    await pill(page).click();
    const panel = pillPanel(page);
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("relazione.pdf");
    await panelLink(page, "Apri").click();
    await expect(panel).toHaveCount(0);
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expect(runSteps(page).first()).toBeVisible();
  }

  // A stampa finita la pillola torna Pronta, senza barra
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
  await expect(pillWord(page)).toHaveText("Pronta", { timeout: 10_000 });
  await expect(pillPart(page, "progress")).toHaveCount(0);
});

test.describe("pillola: gli stati", () => {
  test("serve carta", async ({ page }) => {
    await openApp(page, { scenario: "carta-finita" });
    await expect(pillWord(page)).toHaveText("Serve carta");
    await expectDot(page, PILL_DOT.block);
  });

  test("gira i fogli", async ({ page }) => {
    await openPrint(page);
    await openMoreOptions(page);
    await optionSwitch(page, "Fronte e retro").click();
    await expect(optionSwitch(page, "Fronte e retro")).toHaveAttribute("aria-checked", "true");
    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(pillWord(page)).toHaveText("Gira i fogli");
    await expectDot(page, PILL_DOT.warn);
  });

  test("a riposo", async ({ page }) => {
    await openApp(page, { scenario: "risparmio-energetico" });
    await expect(pillWord(page)).toHaveText("A riposo");
    await expectDot(page, PILL_DOT.idle);
  });

  test("non risponde, senza cartucce", async ({ page }) => {
    await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
    await expect(pillWord(page)).toHaveText("Non risponde");
    await expectDot(page, PILL_DOT.idle);
    await expect(pillPart(page, "cartridge")).toHaveCount(0);
  });

  test("in scansione", async ({ page }) => {
    await openApp(page);
    await expect(pillWord(page)).toHaveText("Pronta");
    await goTo(page, "Scansione");
    await expect(scanButton(page)).toBeEnabled({ timeout: 10_000 });
    // La scansione resta sulla pagina che sta leggendo
    await holdJobs(page, true);
    await scanButton(page).click();
    await expect(pillWord(page)).toHaveText("In scansione");
    await expectDot(page, PILL_DOT.busy);
    await holdJobs(page, false);
  });

  test("fotocopia, con la copia", async ({ page }) => {
    await openApp(page);
    await expect(pillWord(page)).toHaveText("Pronta");
    await copyTile(page).click();
    const sheet = page.getByRole("dialog", { name: "Fotocopia" });
    await sheet.getByRole("button", { name: "Una copia in più" }).click();
    await sheet.getByRole("button", { name: "Fai 2 copie" }).click();
    // Finita la scansione si fermano i lavori di stampa: la fotocopia resta in corso
    await expect
      .poll(async () => (await backend(page, "calls")).some((c) => c.cmd === "start_scan" && c.doneAt != null), { timeout: 15_000 })
      .toBe(true);
    await holdJobs(page, true);
    await expect(pillWord(page)).toHaveText("Fotocopia", { timeout: 10_000 });
    await expect(pillDetail(page)).toHaveText(/^copia [12] di 2$/);
    await expectDot(page, PILL_DOT.busy);
    await holdJobs(page, false);
  });

  test("manutenzione in corso", async ({ page }) => {
    // Lo scenario è in risparmio energetico: prima della pulizia la pillola dice «A riposo»
    await openApp(page, { scenario: "pulizia-in-corso" });
    await expect(pillWord(page)).toHaveText("A riposo");
    await goTo(page, "Stampante");
    const maintenance = page.getByRole("main").getByRole("region", { name: "Manutenzione" });
    await maintenance.getByRole("button", { name: /^Pulisci le testine ./ }).click();
    await maintenance
      .getByRole("group", { name: /^Conferma/ })
      .getByRole("button", { name: "Pulisci le testine" })
      .click();
    await expect(maintenance.getByRole("status")).toContainText("Sta pulendo le testine");
    await expect(pillWord(page)).toHaveText("Pulisce le testine");
    await expectDot(page, PILL_DOT.busy);
  });
});

// Con un nome lungo si accorcia il nome: il foglio da cui riparte si legge sempre
test("pillola: carta finita, con un nome di file lungo", async ({ page }) => {
  const name = "Bolletta della luce di ottobre 2026, seconda copia.pdf";
  await openApp(page, { scenario: "pronta" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await printHeldAtSheet(page, { name, pages: 3, sheet: 2 });
  await setScenario(page, "carta-finita");
  await goTo(page, "Scrivania");
  await expect(pillWord(page)).toHaveText("Serve carta", { timeout: 5_000 });

  const detail = pillDetail(page);
  await expect(detail).toHaveText(`${name} in pausa al foglio 2`);
  const cut = (el: Element) => el.scrollWidth > el.clientWidth;
  expect(await detail.locator("bdi").evaluate(cut), "il nome è accorciato").toBe(true);
  // La coda resta dentro il dettaglio, tutta intera
  const box = (await detail.boundingBox())!;
  const tail = (await detail.locator("span").boundingBox())!;
  expect(tail.x + tail.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
  expect(await pillWord(page).evaluate(cut), "la parola resta intera").toBe(false);
});

// Nell'editor la pillola è stretta (360 px): con una cartuccia che manca o è
// vuota la parola si legge intera, e a 1120 anche il dettaglio
for (const { scenario, word } of [
  { scenario: "cartuccia-mancante", word: "Manca una cartuccia" },
  { scenario: "cartuccia-vuota", word: "Colore finito" },
] as const) {
  test(`pillola: ${scenario}, nell'editor la parola non è tagliata`, async ({ page }) => {
    // Le misure frazionarie accanto a scrollWidth, che arrotonda al pixel
    const widths = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return { scroll: el.scrollWidth, client: el.clientWidth, text: range.getBoundingClientRect().width, box: el.getBoundingClientRect().width };
    };
    const expectWhole = async (part: Locator, what: string) => {
      const { scroll, client, text, box } = await part.evaluate(widths);
      expect(scroll, what).toBeLessThanOrEqual(client);
      expect(text, what).toBeLessThanOrEqual(box + 0.05);
    };
    await openPrint(page, { scenario });
    for (const size of [{ width: 1120, height: 720 }, { width: 960, height: 640 }]) {
      await page.setViewportSize(size);
      await expect(pillWord(page)).toHaveText(word);
      await expect(pillDetail(page)).toHaveText("la stampa è ferma");
      await expectWhole(pillWord(page), `${size.width}: la parola`);
      if (size.width === 1120) await expectWhole(pillDetail(page), `${size.width}: il dettaglio`);
      // Il nome accessibile dice le parole che si vedono
      await expect(pill(page)).toHaveAccessibleName(`Stato della stampante: ${word}, la stampa è ferma`);
    }
  });
}
