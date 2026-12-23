// T13: il pannello Stampa dell'editor come le tavole cp/editor,
// cp/editor-foto e cp/editor-pagine: i preset Documento e Foto, le righe
// uguali (Copie, Pagine, Colore, Carta, Margini, Qualità, Fronte e retro)
// senza la riga che apriva le altre opzioni, e lo scontrino in fondo con i
// fogli, l'inchiostro prima e dopo e il pulsante che dice cosa stampa.
//
// Gli elementi si cercano per ruolo e testo, come li disegnano le tavole:
// - i preset sono pulsanti con aria-pressed ("Documento · A4 comune", "Foto ·
//   10×15 lucida"), come i segmenti;
// - Pagine, Colore, Margini e Qualità sono gruppi di segmenti (Segmented),
//   Fronte e retro un interruttore;
// - Carta è un menu: un campo a tendina o un pulsante che si chiama «Carta» e
//   mostra la carta scelta ("A4, carta comune", "10×15, fotografica lucida");
// - quello che dice la riga Margini è la sua descrizione accessibile.
import type { Locator, Page } from "@playwright/test";
import { choosePages, expect, makePdf, makePng, openMoreOptions, openPrint, sentPages, test, titleBar } from "./fixtures";

const pdf = (pages: number) => ({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(pages) });
const photo = () => ({ name: "foto-mare.png", mimeType: "image/png", buffer: makePng(1600, 1200) });

/** Il pannello a destra dell'editor */
const panel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
/** Un preset in cima al pannello: "Documento", "Foto" */
const preset = (page: Page, name: "Documento" | "Foto") => panel(page).getByRole("button", { name: new RegExp(`^${name}\\b`) });
/** Un gruppo di segmenti del pannello: "Pagine", "Colore", "Margini", "Qualità" */
const segments = (page: Page, name: string) => panel(page).getByRole("group", { name, exact: true });
const segment = (page: Page, group: string, name: string) => segments(page, group).getByRole("button", { name, exact: true });
const duplexSwitch = (page: Page) => panel(page).getByRole("switch", { name: "Fronte e retro" });
/** Il menu della carta: un campo a tendina o un pulsante che si chiama «Carta» */
const paper = (page: Page) =>
  panel(page)
    .getByRole("combobox", { name: "Carta", exact: true })
    .or(panel(page).getByRole("button", { name: /^Carta\b/ }));
/** Il pulsante che stampa, con il testo che dice cosa stampa */
const printWith = (page: Page, name: string) => panel(page).getByRole("button", { name, exact: true });
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

/** La carta che il menu mostra: l'opzione scelta di un campo a tendina, o il testo del pulsante */
async function expectPaper(page: Page, text: RegExp) {
  await expect
    .poll(() =>
      paper(page).evaluate((el) =>
        (el instanceof HTMLSelectElement ? (el.selectedOptions[0]?.textContent ?? "") : (el.textContent ?? "")).replace(/\s+/g, " ").trim(),
      ),
    )
    .toMatch(text);
}

const expectPressed = (l: Locator, on = true) => expect(l).toHaveAttribute("aria-pressed", String(on));

/** La prima etichetta visibile con quel testo nel pannello */
const rowLabel = (page: Page, text: string) => panel(page).getByText(text, { exact: true }).filter({ visible: true }).first();

test.describe("pannello Stampa: preset, righe e scontrino", () => {
  test("stampa: le righe", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await expect(preset(page, "Documento")).toBeVisible();
    await expect(preset(page, "Documento")).toContainText("A4 comune");
    await expect(preset(page, "Foto")).toBeVisible();
    await expect(preset(page, "Foto")).toContainText(/10\s?×\s?15 lucida/);
    // Un PDF parte dal preset Documento: A4, carta comune
    await expectPressed(preset(page, "Documento"));
    await expectPressed(preset(page, "Foto"), false);

    // Le righe, tutte visibili e in quest'ordine, sotto i preset
    const presetBox = (await preset(page, "Documento").boundingBox())!;
    const rows: Locator[] = [
      rowLabel(page, "Copie"),
      segments(page, "Pagine"),
      segments(page, "Colore"),
      paper(page),
      segments(page, "Margini"),
      segments(page, "Qualità"),
      duplexSwitch(page),
    ];
    let above = presetBox.y + presetBox.height - 1;
    for (const row of rows) {
      await expect(row).toBeVisible();
      const box = (await row.boundingBox())!;
      expect(box.y).toBeGreaterThan(above);
      above = box.y;
    }
    await expect(rowLabel(page, "Carta")).toBeVisible();
    await expect(rowLabel(page, "Margini")).toBeVisible();
    await expect(rowLabel(page, "Qualità")).toBeVisible();
    await expectPaper(page, /^A4, carta comune$/);
    await expectPressed(segment(page, "Margini", "Normali"));
    await expect(segment(page, "Margini", "Senza bordi")).toBeVisible();
    for (const q of ["Bozza", "Normale", "Alta"]) await expect(segment(page, "Qualità", q)).toBeVisible();
    await expectPressed(segment(page, "Qualità", "Normale"));
    await expect(duplexSwitch(page)).toHaveAttribute("aria-checked", "false");

    // Niente riga che apre le altre opzioni: le scelte sono già tutte qui
    await expect(panel(page).getByRole("button", { name: /opzioni/i })).toHaveCount(0);
    await expect(panel(page).getByText(/opzioni/i)).toHaveCount(0);
  });

  test("stampa: preset foto", async ({ page }) => {
    await openPrint(page, { scenario: "foto-senza-bordi", file: photo() });
    await preset(page, "Foto").click();
    await expectPressed(preset(page, "Foto"));
    await expectPressed(preset(page, "Documento"), false);
    await expectPaper(page, /^10\s?×\s?15, fotografica lucida$/);
    await expectPressed(segment(page, "Margini", "Senza bordi"));
    await expectPressed(segment(page, "Qualità", "Alta"));
    await expect(panel(page).getByText(/^La foto riempie il foglio: i bordi si tagliano un poco\.?$/)).toBeVisible();

    const print = printWith(page, "Stampa la foto");
    await expect(print).toBeEnabled({ timeout: 10_000 });
    await print.click();
    await finished(page);
    const [sent] = await sentPages(page);
    expect(sent.options).toMatchObject({
      widthHmm: 10000,
      heightHmm: 15000,
      mediaType: "photographic-glossy",
      quality: "high",
      borderless: true,
    });
  });

  test("stampa: senza bordi cambia la carta", async ({ page }) => {
    // Il senza bordi c'è solo sul 10 × 15 fotografico lucido; si parte da A4 comune
    await openPrint(page, { scenario: "foto-senza-bordi", file: photo() });
    await preset(page, "Documento").click();
    await expectPaper(page, /^A4, carta comune$/);
    await segment(page, "Margini", "Senza bordi").click();

    await expectPressed(segment(page, "Margini", "Senza bordi"));
    await expectPaper(page, /^10\s?×\s?15, fotografica lucida$/);
    // La riga Margini dice che la carta è cambiata, e quale
    await expect(segments(page, "Margini")).toHaveAccessibleDescription(/10\s?×\s?15/);

    const print = printWith(page, "Stampa la foto");
    await expect(print).toBeEnabled({ timeout: 10_000 });
    await print.click();
    await finished(page);
    const [sent] = await sentPages(page);
    expect(sent.options).toMatchObject({ widthHmm: 10000, heightHmm: 15000, mediaType: "photographic-glossy", borderless: true });
  });

  test("stampa: la linea e il velo sui margini ci sono solo con i bordi", async ({ page }) => {
    await openPrint(page, { scenario: "foto-senza-bordi", file: photo() });
    await preset(page, "Documento").click();
    const margin = page.getByTitle("Fin qui arriva la stampante");
    await expect(margin).toBeVisible();
    await expect(margin).toHaveCSS("border-top-style", "dashed");
    await expect(margin).toHaveCSS("box-shadow", /^rgba\(255, 255, 255, 0\.75\)/);
    // Il velo copre tutto il margine, dal tratteggio al bordo del foglio (che taglia il pixel in più)
    const { inset, spread } = await margin.evaluate((el) => {
      const style = getComputedStyle(el);
      return { inset: parseFloat(style.left), spread: parseFloat(style.boxShadow.split(" ").at(-1)!) };
    });
    expect(inset).toBeGreaterThan(0);
    expect(spread).toBeCloseTo(inset + 1, 1);

    await segment(page, "Margini", "Senza bordi").click();
    await expect(margin).toHaveCount(0);
  });

  test("stampa: una foto sola", async ({ page }) => {
    await openPrint(page, { file: photo() });
    await expect(panel(page).getByText("Una foto sola: niente scelta di pagine né fronte e retro.", { exact: true })).toBeVisible();
    await expect(segments(page, "Pagine")).toHaveCount(0);
    await expect(duplexSwitch(page)).toHaveCount(0);
    // Le altre righe restano
    await expect(segments(page, "Colore")).toBeVisible();
    await expect(paper(page)).toBeVisible();
    await expect(segments(page, "Margini")).toBeVisible();
    await expect(segments(page, "Qualità")).toBeVisible();
    await expect(printWith(page, "Stampa la foto")).toBeEnabled({ timeout: 10_000 });
  });

  test("stampa: scegli le pagine", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await segment(page, "Pagine", "Scegli").click();
    const field = panel(page).getByRole("textbox", { name: "Quali pagine" });
    await expect(field).toBeVisible();
    await expect(panel(page).getByText("Per esempio 1-3, 5. Oppure togli le pagine dalla colonna a sinistra.", { exact: true })).toBeVisible();
    await field.fill("1-2");
    await expect(printWith(page, "Stampa 2 pagine")).toBeEnabled();

    await duplexSwitch(page).click();
    await expect(duplexSwitch(page)).toHaveAttribute("aria-checked", "true");
    // Nella riga Fronte e retro: «In due giri. Prima volta? Stampa il foglio di prova»
    await expect(duplexSwitch(page)).toHaveAccessibleDescription(/Prima volta\?/);
    const testSheet = panel(page)
      .getByRole("button", { name: "Stampa il foglio di prova", exact: true })
      .or(panel(page).getByRole("link", { name: "Stampa il foglio di prova", exact: true }));
    await expect(testSheet).toBeVisible();
    await expect(testSheet).toBeEnabled();
    await expect(printWith(page, "Stampa i fronti (1° giro)")).toBeEnabled();
  });

  test("stampa: scontrino", async ({ page }) => {
    // Come la tavola cp/editor: 3 pagine con la terza esclusa, inchiostro di INKS_OK (nero 80, colore 70)
    await openPrint(page, { file: pdf(3) });
    await page.getByRole("main").getByRole("region", { name: "Pagine" }).getByRole("checkbox", { name: "Stampa la pagina 3" }).uncheck();
    await expect(panel(page).getByText("2 fogli A4", { exact: true })).toBeVisible();
    await expect(panel(page).getByText("a colori, solo fronte", { exact: true })).toBeVisible();
    await expect(panel(page).getByText("Nero", { exact: true })).toBeVisible();
    await expect(panel(page).getByText(/^80\s?→\s?79\s?%$/)).toBeVisible();
    await expect(panel(page).getByText("Colore", { exact: true }).last()).toBeVisible();
    await expect(panel(page).getByText(/^70\s?→\s?67\s?%$/)).toBeVisible();
    // Lo scontrino sta in fondo, sotto le righe, col pulsante
    const print = printWith(page, "Stampa 2 pagine");
    await expect(print).toBeEnabled();
    const receipt = (await panel(page).getByText("2 fogli A4", { exact: true }).boundingBox())!;
    const lastRow = (await duplexSwitch(page).boundingBox())!;
    const button = (await print.boundingBox())!;
    expect(receipt.y).toBeGreaterThan(lastRow.y + lastRow.height);
    expect(button.y).toBeGreaterThan(receipt.y);

    // Fronte e retro: un foglio, e il pulsante dice il primo giro
    await duplexSwitch(page).click();
    await expect(panel(page).getByText("1 foglio A4", { exact: true })).toBeVisible();
    await expect(printWith(page, "Stampa i fronti (1° giro)")).toBeEnabled();

    // Una foto: il pulsante dice che stampa la foto
    await openPrint(page, { file: photo() });
    await expect(panel(page).getByText(/^1 foglio /)).toBeVisible();
    await expect(panel(page).getByText(/^80\s?→\s?\d+\s?%$/)).toBeVisible();
    await expect(panel(page).getByText(/^70\s?→\s?\d+\s?%$/)).toBeVisible();
    await expect(printWith(page, "Stampa la foto")).toBeEnabled({ timeout: 10_000 });
  });
});

/** Il testo sta sotto la riga Carta e sopra la riga Qualità */
async function expectNoOverlap(page: Page, text: string) {
  const box = (await panel(page).locator("#margins-help", { hasText: text }).boundingBox())!;
  const above = (await panel(page).getByRole("button", { name: /^Carta\b/ }).boundingBox())!;
  const below = (await segments(page, "Qualità").boundingBox())!;
  expect(box.y).toBeGreaterThan(above.y + above.height);
  expect(box.y + box.height).toBeLessThan(below.y);
}

/** Le impostazioni ricordate dall'app (lib/storage.ts) */
const remembered = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.printSettings") ?? "null"));
const strip = (page: Page) => page.getByRole("main").getByRole("region", { name: "Pagine" });
const rangeField = (page: Page) => panel(page).getByRole("textbox", { name: "Quali pagine" });
/** Il riassunto di colore, carta e margini, con il campo delle pagine aperto */
const summary = (page: Page) => panel(page).getByRole("button", { name: /^Colore, carta, margini/ });

test.describe("pannello Stampa: il senza bordi che non si può avere", () => {
  for (const { scenario, why, title } of [
    { scenario: "senza-bordi-nessuna-carta", why: "Questa stampante non stampa senza bordi.", title: "nessuna carta lo permette" },
    {
      scenario: "senza-bordi-senza-risposta",
      why: "La stampante non ha risposto: non so se stampa senza bordi.",
      title: "la stampante non risponde alla domanda",
    },
  ] as const) {
    test(`stampa: senza bordi, ${title}: il documento resta sulla sua carta`, async ({ page }) => {
      await openPrint(page, { scenario, file: pdf(2) });
      await expect(printWith(page, "Stampa 2 pagine")).toBeEnabled({ timeout: 10_000 });
      // Una scelta di prima, così c'è qualcosa di ricordato
      await segment(page, "Qualità", "Alta").click();
      await segment(page, "Margini", "Senza bordi").click();

      await expect(segments(page, "Margini")).toHaveAccessibleDescription(why);
      await expectPressed(segment(page, "Margini", "Normali"));
      await expectPaper(page, /^A4, carta comune$/);
      await expect(panel(page).locator("#margins-news")).toHaveText(why);
      // La spiegazione alza la riga e non finisce sopra le altre
      await expectNoOverlap(page, why);
      // Anche la prossima volta
      expect(await remembered(page)).toMatchObject({ media: "iso_a4_210x297mm", mediaType: "stationery", quality: "high", borderless: false });

      await printWith(page, "Stampa 2 pagine").click();
      await finished(page);
      const sent = await sentPages(page);
      expect(sent).toHaveLength(2);
      for (const p of sent) {
        expect(p.options).toMatchObject({ widthHmm: 21000, heightHmm: 29700, mediaType: "stationery", borderless: false });
      }
    });
  }

  test("stampa: con una busta la riga Margini dice perché il senza bordi non c'è, anche se non era scelto", async ({ page }) => {
    await openPrint(page, { scenario: "foto-senza-bordi", file: pdf(1) });
    await openMoreOptions(page);
    await expect(segment(page, "Margini", "Senza bordi")).toBeVisible();
    await expectPressed(segment(page, "Margini", "Normali"));
    await panel(page).getByRole("combobox", { name: "Formato" }).selectOption("iso_dl_110x220mm");
    await expect(segment(page, "Margini", "Senza bordi")).toHaveCount(0);
    await expect(segments(page, "Margini")).toHaveAccessibleDescription("Con le buste non si stampa senza bordi.");
  });

  test("stampa: il preset Foto risulta scelto anche se la stampante non stampa senza bordi", async ({ page }) => {
    await openPrint(page, { file: photo() });
    await preset(page, "Foto").click();
    await expectPaper(page, /^10\s?×\s?15, fotografica lucida$/);
    await expectPressed(preset(page, "Foto"));
    await expectPressed(segment(page, "Margini", "Normali"));
    await expect(segments(page, "Margini")).toHaveAccessibleDescription("Questa stampante non stampa senza bordi.");
  });

  test("stampa: una foto dice nel titolo quanto è grande", async ({ page }) => {
    await openPrint(page, { file: photo() });
    await expect(titleBar(page).getByText("1 foto, 1600 × 1200", { exact: true })).toBeVisible();
  });

  test("stampa: la carta cambiata da sola si annuncia", async ({ page }) => {
    await openPrint(page, { scenario: "foto-senza-bordi", file: pdf(1) });
    // La regione c'è già prima di avere qualcosa da dire
    const news = panel(page).locator("#margins-news");
    await expect(news).toHaveAttribute("aria-live", "polite");
    await expect(news).toHaveText("");
    await segment(page, "Margini", "Senza bordi").click();
    await expect(news).toHaveText("Carta cambiata: 10×15, fotografica lucida.");
  });
});

test.describe("pannello Stampa: la riga Pagine e il riassunto", () => {
  test("stampa: riaperto il riassunto, il fuoco va al primo controllo che si può usare e tornano i preset", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await expect(printWith(page, "Stampa 3 pagine")).toBeEnabled({ timeout: 10_000 });
    await choosePages(page, "1-2");
    await expect(preset(page, "Documento")).toHaveCount(0);
    await summary(page).focus();
    await page.keyboard.press("Enter");
    await expect(summary(page)).toHaveCount(0);
    await expect(segment(page, "Colore", "A colori")).toBeFocused();
    await expect(preset(page, "Documento")).toBeVisible();
    await expect(rangeField(page)).toHaveValue("1-2");
  });

  test("stampa: un clic su «Tutte» già scelto non fa niente", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await expect(printWith(page, "Stampa 3 pagine")).toBeEnabled({ timeout: 10_000 });
    // Con una pagina tolta dalla colonna, in ordine, Pagine resta «Tutte» (cp/editor.html)
    await strip(page).getByRole("checkbox", { name: "Stampa la pagina 3" }).uncheck();
    await expectPressed(segment(page, "Pagine", "Tutte"));
    await segment(page, "Pagine", "Tutte").click();
    await expect(strip(page).getByRole("checkbox", { name: "Stampa la pagina 3" })).not.toBeChecked();
    await expect(printWith(page, "Stampa 2 pagine")).toBeVisible();
  });

  test("stampa: pagine riordinate, Pagine dice «Scegli» con l'ordine nel campo e «Tutte» le rimette in ordine", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await expect(printWith(page, "Stampa 3 pagine")).toBeEnabled({ timeout: 10_000 });
    const rows = strip(page).getByRole("listitem");
    await strip(page).getByRole("checkbox", { name: "Stampa la pagina 3" }).uncheck();
    await rows.nth(1).dragTo(rows.nth(0));
    await expect(strip(page).getByRole("checkbox").first()).toHaveAccessibleName("Stampa la pagina 2");
    await expectPressed(segment(page, "Pagine", "Scegli"));
    await expect(rangeField(page)).toHaveValue("2, 1");

    // Riscrivere il campo carattere per carattere rimette le pagine in ordine, ma il campo resta aperto
    await rangeField(page).press("ControlOrMeta+a");
    await rangeField(page).pressSequentially("1-2", { delay: 60 });
    await expect(rangeField(page)).toBeFocused();
    await expect(rangeField(page)).toHaveValue("1-2");
    await expectPressed(segment(page, "Pagine", "Scegli"));
    await expect(rows.nth(0)).toHaveText("1");

    await segment(page, "Pagine", "Tutte").click();
    await expectPressed(segment(page, "Pagine", "Tutte"));
    await expect(rangeField(page)).toHaveCount(0);
    await expect(rows).toHaveText(["1", "2", "3"]);
    await expect(printWith(page, "Stampa 3 pagine")).toBeVisible();
  });

  test("stampa: dopo una stampa l'intervallo scritto resta in vista", async ({ page }) => {
    await openPrint(page, { file: pdf(3) });
    await expect(printWith(page, "Stampa 3 pagine")).toBeEnabled({ timeout: 10_000 });
    await choosePages(page, "1-2");
    await printWith(page, "Stampa 2 pagine").click();
    await finished(page);
    await page.getByRole("button", { name: "Torna alle opzioni" }).click();
    await expectPressed(segment(page, "Pagine", "Scegli"));
    await expect(rangeField(page)).toHaveValue("1-2");
    await expect(printWith(page, "Stampa 2 pagine")).toBeEnabled();
  });
});

test.describe("pannello Stampa: gli avvisi", () => {
  test("stampa: l'inchiostro basso si dice sopra il pulsante, che resta acceso", async ({ page }) => {
    await openPrint(page, { scenario: "inchiostro-basso", file: pdf(2) });
    const print = printWith(page, "Stampa 2 pagine");
    await expect(print).toBeEnabled({ timeout: 10_000 });
    const notice = panel(page).getByText("Colore quasi finito: circa 20 pagine", { exact: true });
    await expect(notice).toBeVisible();
    const receipt = (await panel(page).getByText("2 fogli A4", { exact: true }).boundingBox())!;
    const box = (await notice.boundingBox())!;
    const button = (await print.boundingBox())!;
    expect(box.y).toBeGreaterThan(receipt.y + receipt.height);
    expect(box.y + box.height).toBeLessThanOrEqual(button.y);
  });

  test("stampa: con la carta finita si dice solo quello, e si può stampare lo stesso", async ({ page }) => {
    await openPrint(page, { scenario: "carta-finita", file: pdf(2) });
    await expect(panel(page).getByText("Carta finita: metti fogli A4 nel vassoio", { exact: true })).toBeVisible();
    await expect(panel(page).getByText(/quasi finito/)).toHaveCount(0);
    await expect(printWith(page, "Stampa 2 pagine")).toBeEnabled({ timeout: 10_000 });
  });
});
