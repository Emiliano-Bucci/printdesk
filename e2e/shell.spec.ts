// La finestra: barra laterale con Scrivania, Documenti e Stampante, ⌘O e il
// trascinamento di un file da ogni pagina, l'editor a finestra intera (la
// barra laterale da sola, la barra stretta e l'editor: barra.spec.ts).
import type { Page } from "@playwright/test";
import {
  copyTile,
  countChoosers,
  desk,
  dropPdf,
  editorClose,
  editorTitle,
  expect,
  expectBackendHealthy,
  goTo,
  holdJobs,
  makePdf,
  navItem,
  openApp,
  openPrint,
  printButton,
  printTile,
  scanTile,
  sections,
  test,
  TILE_NAMES,
  zoneWord,
  type Place,
} from "./fixtures";

const PLACES: Place[] = ["Scrivania", "Documenti", "Stampanti"];

/** Le voci con aria-current="page": sempre al più una */
const current = (page: Page) => sections(page).locator('[aria-current="page"]').allTextContents();

test("la barra laterale: una voce alla volta, segnata con aria-current", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  expect(await current(page)).toEqual(["Scrivania"]);
  await expect(desk(page)).toBeVisible();

  for (const place of [...PLACES].reverse()) {
    await goTo(page, place);
    expect(await current(page)).toEqual([expect.stringMatching(new RegExp(`^${place}`))]);
    for (const other of PLACES.filter((p) => p !== place)) {
      await expect(navItem(page, other)).not.toHaveAttribute("aria-current");
    }
  }
  await expect(page.getByRole("heading", { name: "Documenti", level: 2 })).toHaveCount(0);

  // Stampa e Scansione si aprono dalla Scrivania nell'editor, a finestra
  // intera: la barra laterale non c'è (T6), e Chiudi riporta alla Scrivania
  await goTo(page, "Scansione");
  await expect(sections(page)).toBeHidden();
  await editorClose(page).click();
  expect(await current(page)).toEqual(["Scrivania"]);
  await expectBackendHealthy(page);
});

const PDF3 = { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) };

for (const from of ["Documenti", "Stampanti"] as const) {
  test(`⌘O da ${from}: prima la scelta dei file, poi l'editor col file`, async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta");
    await goTo(page, from);

    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Meta+O");
    const picker = await chooser;
    // Più file insieme diventano un documento solo
    expect(picker.isMultiple()).toBe(true);
    // Finché non c'è un file si resta dove si era
    await expect(navItem(page, from)).toHaveAttribute("aria-current", "page");
    await expect(editorClose(page)).toHaveCount(0);
    await picker.setFiles(PDF3);
    await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
    await expect(page.getByRole("main").getByText("3 pagine, A4, dal Mac")).toBeVisible();
    // Con l'editor aperto la barra laterale non c'è: l'editor è a finestra intera (T6)
    await expect(sections(page)).toBeHidden();
    await expectBackendHealthy(page);
  });
}

test("il riquadro Stampa un file apre la scelta del file; annullata, si resta sulla Scrivania", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  const picker = await chooser;
  await picker.setFiles([]);
  await expect(desk(page)).toBeVisible();
  await expect(editorClose(page)).toHaveCount(0);
});

test("durante una stampa ⌘O e il trascinamento non fanno niente; il riquadro riporta all'editor", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  // La pillola nomina il file che stampa (T6: lo stato è nella pillola)
  await expect(zoneWord(page)).toHaveText("Stampa relazione.pdf");
  await goTo(page, "Documenti");

  const choosers = countChoosers(page);
  await page.keyboard.press("Meta+O");
  await dropPdf(page, "bolletta.pdf", 2);
  await page.waitForTimeout(300);
  expect(choosers.n).toBe(0);
  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");

  await goTo(page, "Stampa");
  expect(choosers.n).toBe(0);
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(page.getByRole("main").getByText("bolletta.pdf")).toHaveCount(0);
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
});

test("la pagina in stampa non ha risposta, lo stato sì: Cosa controllare porta all'editor, senza Ultimo contatto", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(zoneWord(page)).toHaveText("Stampa relazione.pdf");
  await goTo(page, "Scrivania");

  // Senza risposta per un minuto (6 secondi in e2e) la stampa si arrende:
  // qui aspetta di più, perché tutto quello che segue stia dentro quel tempo
  await page.evaluate(() => {
    window.__e2e.slowGiveUp = true;
    window.__e2e.jobStatusDown = true;
  });
  const card = page.getByRole("region", { name: "La stampante non risponde" });
  await expect(card).toBeVisible({ timeout: 3_000 });
  await expect(card).toContainText("È spenta, o non è sulla stessa rete Wi‑Fi del Mac.");
  await expect(card.getByText(/Ultimo contatto/)).toHaveCount(0);
  await card.getByRole("button", { name: "Cosa controllare" }).click();
  // La stampa in pausa nell'editor, con il suo avviso: il titolo del pannello prende il focus
  await expect(page.getByRole("main").getByRole("heading", { name: "Stampa in pausa", level: 2 })).toBeFocused();
  await expect(page.getByRole("main").getByRole("alert", { name: "La stampante non risponde" })).toBeVisible();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();

  await page.evaluate(() => (window.__e2e.jobStatusDown = false));
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
});

test("un pulsante che cambia pagina porta il focus sul titolo della nuova", async ({ page }) => {
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta");
  await page.getByRole("button", { name: "Tutti i documenti" }).click();
  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Documenti", level: 2 })).toBeFocused();

  // «Cosa controllare», nella fascia della stampante che non risponde
  await openApp(page, { scenario: "non-risponde", savedStatus: "pronta" });
  await desk(page).getByRole("button", { name: "Cosa controllare" }).click();
  await expect(navItem(page, "Stampanti")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("main").getByRole("heading", { level: 2 }).first()).toBeFocused();
});

test("il riquadro Fotocopia apre il foglio Fotocopia sopra la Scrivania", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  // I testi dei riquadri: la fotocopia vera e la scansione di più pagine in PDF
  await expect(copyTile(page)).toBeVisible();
  await expect(copyTile(page)).toHaveAccessibleName(TILE_NAMES.copy);
  await expect(scanTile(page)).toBeVisible();
  await expect(scanTile(page)).toHaveAccessibleName(TILE_NAMES.scan);

  await copyTile(page).click();
  await expect(page.getByRole("dialog", { name: "Fotocopia" })).toBeVisible();
  // Si resta sulla Scrivania: niente schermata Scansione, la voce resta quella della pagina
  await expect(page.getByRole("heading", { name: "Scansione", exact: true, level: 2 })).toHaveCount(0);
  await expect(desk(page, { includeHidden: true })).toBeVisible();
  await expect(
    sections(page, { includeHidden: true }).getByRole("button", { name: /^Scrivania\b/, includeHidden: true }),
  ).toHaveAttribute("aria-current", "page");
});

test("un PDF trascinato su un'altra pagina apre l'editor, pronto", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, "Stampanti");
  await dropPdf(page, "bolletta.pdf", 2);
  await expect(editorTitle(page, "bolletta.pdf")).toBeVisible();
  await expect(page.getByRole("main").getByText("2 pagine, A4, dal Mac")).toBeVisible();
  await expectBackendHealthy(page);
});
