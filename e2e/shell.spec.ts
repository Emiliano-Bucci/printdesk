// La finestra: barra laterale con Scrivania, Documenti e Stampante, ⌘O e il
// trascinamento di un file da ogni pagina, la barra a icone.
import type { Page } from "@playwright/test";
import {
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
  test,
  zone,
  zoneWord,
  type Place,
} from "./fixtures";

const PLACES: Place[] = ["Scrivania", "Documenti", "Stampante"];

/** Le voci con aria-current="page": sempre al più una */
const current = (page: Page) =>
  page.getByRole("navigation", { name: "Sezioni" }).locator('[aria-current="page"]').allTextContents();

/** Trascina un PDF sulla finestra e lo lascia cadere, come dal Finder */
async function dropPdf(page: Page, name: string, pages: number) {
  const bytes = [...makePdf(pages)];
  await page.evaluate(
    ({ name, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
      const target = document.querySelector("main") ?? document.body;
      for (const type of ["dragenter", "dragover", "drop"]) {
        target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
      }
    },
    { name, bytes },
  );
}

test("la barra laterale: una voce alla volta, segnata con aria-current", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  expect(await current(page)).toEqual(["Scrivania"]);
  await expect(page.getByRole("heading", { name: "Cosa facciamo oggi?" })).toBeVisible();

  for (const place of [...PLACES].reverse()) {
    await goTo(page, place);
    expect(await current(page)).toEqual([expect.stringMatching(new RegExp(`^${place}`))]);
    for (const other of PLACES.filter((p) => p !== place)) {
      await expect(navItem(page, other)).not.toHaveAttribute("aria-current");
    }
  }
  await expect(page.getByRole("heading", { name: "Documenti", level: 2 })).toHaveCount(0);

  // Stampa e Scansione si aprono dalla Scrivania: la sua voce resta accesa, come sezione (non pagina)
  await goTo(page, "Scansione");
  expect(await current(page)).toEqual([]);
  await expect(navItem(page, "Scrivania")).toHaveAttribute("aria-current", "true");
  await expectBackendHealthy(page);
});

/** Conta le finestre di scelta del file aperte da qui in poi */
function countChoosers(page: Page) {
  const seen = { n: 0 };
  page.on("filechooser", () => seen.n++);
  return seen;
}

const PDF3 = { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) };
/** L'editor è aperto: il suo pulsante Chiudi, in alto */
const editorClose = (page: Page) => page.getByRole("main").getByRole("button", { name: "Chiudi", exact: true });

for (const from of ["Documenti", "Stampante"] as const) {
  test(`⌘O da ${from}: prima la scelta dei file, poi l'editor col file`, async ({ page }) => {
    await openApp(page);
    await expect(zoneWord(page)).toHaveText("Pronta.");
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
    await expect(page.getByRole("main").getByText("3 pagine · A4 · dal Mac")).toBeVisible();
    // Con l'editor aperto la barra laterale è a icone
    expect((await page.getByRole("complementary").first().boundingBox())!.width).toBe(84);
    await expectBackendHealthy(page);
  });
}

test("il riquadro Stampa un file apre la scelta del file; annullata, si resta sulla Scrivania", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("main").getByRole("button", { name: /^Stampa un file/ }).click();
  const picker = await chooser;
  await picker.setFiles([]);
  await expect(page.getByRole("heading", { name: "Cosa facciamo oggi?" })).toBeVisible();
  await expect(editorClose(page)).toHaveCount(0);
});

test("durante una stampa ⌘O e il trascinamento non fanno niente; il riquadro riporta all'editor", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(zoneWord(page)).toHaveText("In stampa.");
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

test("la pagina in stampa non ha risposta, lo stato sì: Cosa fare porta all'editor, senza Ultimo contatto", async ({ page }) => {
  await openPrint(page);
  await holdJobs(page, true);
  await printButton(page).click();
  await expect(zoneWord(page)).toHaveText("In stampa.");
  await goTo(page, "Scrivania");

  // Senza risposta per un minuto (6 secondi in e2e) la stampa si arrende:
  // qui aspetta di più, perché tutto quello che segue stia dentro quel tempo
  await page.evaluate(() => {
    window.__e2e.slowGiveUp = true;
    window.__e2e.jobStatusDown = true;
  });
  const card = page.getByRole("region", { name: "La stampante non risponde" });
  await expect(card).toBeVisible({ timeout: 3_000 });
  await expect(card).toContainText("Controlla che sia accesa e sul Wi‑Fi.");
  await expect(card.getByText(/Ultimo contatto/)).toHaveCount(0);
  await card.getByRole("button", { name: "Cosa fare" }).click();
  // La stampa in pausa nell'editor, con il suo avviso: il titolo dell'avviso prende il focus
  await expect(page.getByRole("main").getByRole("heading", { name: "Non risponde", level: 2 })).toBeFocused();
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();

  await page.evaluate(() => (window.__e2e.jobStatusDown = false));
  await holdJobs(page, false);
  await expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });
});

test("con la ricerca aperta ⌘O e il trascinamento non fanno niente", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await zone(page).getByRole("button", { name: "Cambia stampante" }).click();
  await expect(page.getByRole("navigation", { name: "Sezioni" })).toHaveCount(0);

  const choosers = countChoosers(page);
  await page.keyboard.press("Meta+O");
  await dropPdf(page, "bolletta.pdf", 2);
  await page.waitForTimeout(300);
  expect(choosers.n).toBe(0);
  await expect(editorClose(page)).toHaveCount(0);
  await expect(page.getByText("bolletta.pdf")).toHaveCount(0);
});

test("un pulsante che cambia pagina porta il focus sul titolo della nuova", async ({ page }) => {
  await openApp(page, { scenario: "archivio" });
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await page.getByRole("button", { name: "Tutti i documenti" }).click();
  await expect(navItem(page, "Documenti")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Documenti", level: 2 })).toBeFocused();

  await goTo(page, "Scrivania");
  await zone(page).getByRole("button", { name: "Dettagli" }).click();
  await expect(navItem(page, "Stampante")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("main").getByRole("heading", { level: 2 }).first()).toBeFocused();
});

test("il riquadro Fotocopia apre il foglio Fotocopia sopra la Scrivania", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  // I testi dei riquadri: la fotocopia vera e la scansione di più pagine in PDF
  const main = page.getByRole("main");
  await expect(main.getByRole("button", { name: "Fotocopia Copie dal vetro o dall'alimentatore" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Scansiona In PDF, anche più pagine" })).toBeVisible();

  await main.getByRole("button", { name: /^Fotocopia/ }).click();
  await expect(page.getByRole("dialog", { name: "Fotocopia" })).toBeVisible();
  // Si resta sulla Scrivania: niente schermata Scansione, la voce resta quella della pagina
  await expect(page.getByRole("heading", { name: "Scansione", exact: true, level: 2 })).toHaveCount(0);
  await expect(page.getByText(/^Cosa facciamo oggi\?$/)).toBeVisible();
  await expect(
    page
      .getByRole("navigation", { name: "Sezioni", includeHidden: true })
      .getByRole("button", { name: /^Scrivania\b/, includeHidden: true }),
  ).toHaveAttribute("aria-current", "page");
});

test("un PDF trascinato su un'altra pagina apre l'editor, pronto", async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await goTo(page, "Stampante");
  await dropPdf(page, "bolletta.pdf", 2);
  await expect(editorTitle(page, "bolletta.pdf")).toBeVisible();
  await expect(page.getByRole("main").getByText("2 pagine · A4 · dal Mac")).toBeVisible();
  await expectBackendHealthy(page);
});

test("la barra a icone: le stesse voci e lo stato in breve", async ({ page }) => {
  await openApp(page, { scenario: "carta-finita", path: "/?barra-stretta" });
  await expect(zoneWord(page)).toHaveText("Serve carta.");
  const bar = page.getByRole("complementary");
  expect((await bar.boundingBox())!.width).toBe(84);
  for (const place of PLACES) await expect(navItem(page, place)).toBeVisible();
  // Il nome della stampante resta per chi usa un lettore di schermo; i livelli in breve
  await expect(zone(page).getByRole("img", { name: /^Nero/ })).toBeVisible();
  await expect(zone(page).getByRole("button", { name: "Cambia stampante" })).toHaveCount(0);

  await goTo(page, "Documenti");
  expect(await current(page)).toEqual([expect.stringMatching(/^Documenti/)]);
});
