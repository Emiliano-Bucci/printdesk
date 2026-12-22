// Stampa completa nell'editor: intervallo di pagine, fronte/retro guidato
// con il foglio di prova, senza bordi (le righe del pannello Stampa).
import type { Locator, Page } from "@playwright/test";
import { leggiColore, rapporto } from "../src/lib/contrasto";
import {
  chooseFiles,
  choosePages,
  editorTitle,
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  holdJobs,
  makePdf,
  makePng,
  openApp,
  openMoreOptions,
  openPrint,
  openSection,
  optionSwitch,
  pillDetail,
  printButton,
  printTile,
  restartLayoutWatch,
  sentPages,
  sheetsBox,
  test,
  zoneWord,
} from "./fixtures";

const choosePdf = async (page: Page, pages: number) => {
  await chooseFiles(page, { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(pages) });
  await expect(page.getByRole("main").getByText(`${pages} pagine, A4, dal Mac`)).toBeVisible({ timeout: 10_000 });
  // Come openPrint: dalla Scrivania all'editor cambia tutto (voluto, dopo un clic), da qui niente si muove
  await restartLayoutWatch(page);
};

const rangeField = (page: Page) => page.getByRole("textbox", { name: "Quali pagine" });
const group = (page: Page, name: string) => page.getByRole("group", { name });
const twoSided = async (page: Page) => {
  await openMoreOptions(page);
  await optionSwitch(page, "Fronte e retro").click();
  await expect(optionSwitch(page, "Fronte e retro")).toHaveAttribute("aria-checked", "true");
};
/** I nomi dei lavori senza il riferimento della stampa e il nome del file */
const sentNames = async (page: Page) => (await sentPages(page)).map((p) => p.jobName.replace(/^relazione\.pdf · | · #[0-9a-f]{4}$/g, ""));
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

test.describe("intervallo di pagine", () => {
  test("scenario pronta: solo le pagine scritte, nell'ordine scritto", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 5);
    await choosePages(page, "");
    await expect(rangeField(page)).toHaveAttribute("placeholder", "Tutte (1-5)");
    await rangeField(page).fill("4, 1-2");
    await expect(sheetsBox(page)).toHaveText("3 pagine, solo fronte, a colori: 3 fogli A4.");
    await expect(printButton(page)).toHaveText("Stampa 3 pagine");
    await printButton(page).click();
    await finished(page);
    expect(await sentNames(page)).toEqual(["pagina 4 di 5", "pagina 1 di 5", "pagina 2 di 5"]);
    await expectNoLayoutShift(page);
    await expectBackendHealthy(page);
  });

  test("scenario pronta: una pagina che non c'è si dice, e Stampa resta spento", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 3);
    await choosePages(page, "2-7");
    await expect(sheetsBox(page)).toHaveText("Il file ha 3 pagine: la pagina 7 non c'è.");
    await expect(rangeField(page)).toHaveAttribute("aria-invalid", "true");
    await expect(printButton(page)).toBeDisabled();
    await rangeField(page).fill("tre");
    await expect(sheetsBox(page)).toHaveText('Non capisco "tre": scrivi le pagine così, 1-3, 5.');
    await rangeField(page).fill("");
    await expect(printButton(page)).toBeEnabled();
    await expectNoLayoutShift(page);
  });
});

test.describe("fronte/retro guidato", () => {
  test("scenario pronta: prima i fronti, poi si girano i fogli, poi i retro con la pagina bianca", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 3);
    await twoSided(page);
    await expect(sheetsBox(page)).toHaveText("3 pagine, fronte e retro, a colori: 2 fogli A4.");
    await expect(page.getByRole("button", { name: "Stampa il foglio di prova" })).toBeVisible();
    await expect(printButton(page)).toHaveText("Stampa i fronti (1° giro)");
    await printButton(page).click();

    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(zoneWord(page)).toHaveText("Gira i fogli");
    expect(await sentNames(page)).toEqual(["pagina 1 di 3", "pagina 3 di 3"]);
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await finished(page);
    await expect(page.getByText("Sono usciti tutti i 2 fogli, fronte e retro.")).toBeVisible();
    expect(await sentNames(page)).toEqual(["pagina 1 di 3", "pagina 3 di 3", "pagina 2 di 3", "pagina bianca"]);
    await expectNoLayoutShift(page);
    await expectBackendHealthy(page);
  });

  test("scenario pronta: il foglio di prova corregge ordine e verso, e resta salvato", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 3);
    await twoSided(page);
    await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();

    await expect(page.getByRole("heading", { name: "Foglio di prova", exact: true })).toBeVisible({ timeout: 15_000 });
    const tests = (await sentPages(page)).map((p) => p.jobName.replace(/ · #[0-9a-f]{4}$/, ""));
    expect(tests).toEqual([1, 3, 2, 4].map((n) => `Foglio di prova fronte-retro · pagina ${n} di 4`));
    await group(page, "Dietro all'1 c'è il numero…").getByRole("button", { name: "4" }).click();
    await group(page, "La sua freccia punta in alto, come quella dell'1?").getByRole("button", { name: "No, è capovolto" }).click();
    await page.getByRole("button", { name: "Salva", exact: true }).click();

    // Di nuovo il pannello, con lo stesso file: la prova resta, per rifarla se i retro escono storti
    await expect(sheetsBox(page)).toHaveText("3 pagine, fronte e retro, a colori: 2 fogli A4.");
    await openMoreOptions(page);
    await expect(page.getByRole("button", { name: "Stampa il foglio di prova" })).toHaveCount(0);
    await expect(page.getByText("I retro escono storti?")).toBeVisible();
    await expect(page.getByRole("button", { name: "Rifai il foglio di prova" })).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("printdesk.duplex") ?? "{}"));
    expect(Object.values(saved)).toEqual([{ reverse: true, upsideDown: true, checked: true }]);

    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await finished(page);
    // I retro in ordine inverso: la stampante riprende per primo l'ultimo foglio
    expect((await sentNames(page)).slice(4)).toEqual(["pagina 1 di 3", "pagina 3 di 3", "pagina bianca", "pagina 2 di 3"]);
  });

  test("scenario pronta: col retro stampato sopra il fronte non si salva niente e la prova si ristampa", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 3);
    await twoSided(page);
    await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();
    await expect(page.getByRole("heading", { name: "Foglio di prova", exact: true })).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Non c'è un numero dietro: è stampato sopra il fronte" }).click();
    await expect(page.getByText(/al passo 3: «Rimettili nel vassoio della carta con il lato bianco in alto/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Salva", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Ristampa la prova" }).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    // I 4 della prima prova, poi i 2 fronti della seconda, con gli stessi retro di prima
    const tests = (await sentNames(page)).map((n) => n.replace("Foglio di prova fronte-retro · ", ""));
    expect(tests).toEqual([1, 3, 2, 4, 1, 3].map((n) => `pagina ${n} di 4`));
    expect(await page.evaluate(() => localStorage.getItem("printdesk.duplex"))).toBeNull();
  });

  test("scenario pronta: ai fogli da girare si può lasciar perdere i retro", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 4);
    await twoSided(page);
    await printButton(page).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Non stampare i retro" }).click();
    await expect(page.getByRole("heading", { name: "Stampa annullata" })).toBeVisible();
    await expect(page.getByText("Sono uscite 2 facciate su 4.")).toBeVisible();
    expect(await sentNames(page)).toEqual(["pagina 1 di 4", "pagina 3 di 4"]);
    await expectBackendHealthy(page);
  });

  test("scenario pronta: con una pagina sola il fronte/retro non si sceglie", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 3);
    await choosePages(page, "2");
    await expect(optionSwitch(page, "Fronte e retro")).toBeDisabled();
    await expect(page.getByText("C'è una pagina sola: non c'è un retro.")).toBeVisible();
  });
});

test.describe("senza bordi", () => {
  // T13: il senza bordi è una scelta della riga Margini, non più un
  // interruttore spento: con una carta che non lo permette si sceglie lo
  // stesso, e la carta cambia da sola (editor-print-pannello.spec.ts)
  const margins = (page: Page) => page.getByRole("group", { name: "Margini", exact: true });
  const marginsChoice = (page: Page, name: "Normali" | "Senza bordi") => margins(page).getByRole("button", { name, exact: true });

  test("scenario foto-senza-bordi: sul 10 × 15 si può, e la pagina chiede i margini a zero", async ({ page }) => {
    await openPrint(page, { scenario: "foto-senza-bordi", file: { name: "mare.png", mimeType: "image/png", buffer: makePng(1500, 1000) } });
    await openMoreOptions(page);
    // Sull'A4 comune si parte con i margini
    const none = marginsChoice(page, "Senza bordi");
    await expect(marginsChoice(page, "Normali")).toHaveAttribute("aria-pressed", "true");
    await expect(none).toHaveAttribute("aria-pressed", "false");
    await page.getByRole("combobox", { name: "Formato" }).selectOption("om_small-photo_100x150mm");
    await page.getByRole("combobox", { name: "Tipo" }).selectOption("photographic-glossy");
    await none.click();
    await expect(none).toHaveAttribute("aria-pressed", "true");
    // La carta va già bene: resta quella scelta, e la riga dice che i bordi si tagliano
    await expect(page.getByRole("combobox", { name: "Formato" })).toHaveValue("om_small-photo_100x150mm");
    await expect(page.getByRole("combobox", { name: "Tipo" })).toHaveValue("photographic-glossy");
    await expect(margins(page)).toHaveAccessibleDescription("La foto riempie il foglio: i bordi si tagliano un poco");
    await expect(sheetsBox(page)).toHaveText("1 pagina, solo fronte, a colori: 1 foglio Foto 10 × 15 cm senza bordi.");
    await printButton(page).click();
    await finished(page);
    const [sent] = await sentPages(page);
    expect(sent.options).toMatchObject({ borderless: true, widthHmm: 10000, heightHmm: 15000 });
    await expectNoLayoutShift(page);
  });

  test("scenario pronta: la stampante non lo dichiara, quindi non si offre", async ({ page }) => {
    await openPrint(page);
    await openMoreOptions(page);
    await page.getByRole("combobox", { name: "Formato" }).selectOption("om_small-photo_100x150mm");
    await marginsChoice(page, "Senza bordi").click();
    // La stampante non lo dichiara: si torna ai margini, e la riga lo dice
    await expect(margins(page)).toHaveAccessibleDescription("Questa stampante non stampa senza bordi.");
    await expect(page.locator("#margins-help")).toHaveText("Questa stampante non stampa senza bordi.");
    await expect(marginsChoice(page, "Normali")).toHaveAttribute("aria-pressed", "true");
    await expect(marginsChoice(page, "Senza bordi")).toHaveAttribute("aria-pressed", "false");
    await expect(sheetsBox(page)).toHaveText(/ 10 × 15 cm\.$/);
    // E la stampa parte con i margini
    await printButton(page).click();
    await finished(page);
    const [sent] = await sentPages(page);
    expect(sent.options).toMatchObject({ borderless: false, widthHmm: 10000, heightHmm: 15000 });
  });
});

// ——— T12: la cornice dell'editor (tavola cp/editor.html, catalogo editor.md) ———
//
// La colonna delle pagine a sinistra («Pagine», le miniature con la casella e
// il numero sotto, «Aggiungi» in fondo), la barra sopra l'anteprima (Ritaglia,
// le due rotazioni, «Adatta · Reale · Riempi») e la riga sotto («Foglio N di
// M» e lo zoom). Il file si apre dal riquadro Stampa della Scrivania e si
// aspetta Stampa acceso, senza dipendere dalla riga di dettaglio della barra
// del titolo (la tavola la scrive «3 pagine, A4, dal Mac»).
//
// L'etichetta di una pagina esclusa si legge com'è a schermo (innerText):
// «3 esclusa». Il testo nascosto alla vista non conta, così altri spec che
// leggono il testo intero della riga restano liberi.

/** Il verde del fatto (token `success`, il `--verde` della tavola): la spunta delle pagine uscite */
const GREEN = "rgb(42, 120, 80)";

const strip = (page: Page) => page.getByRole("main").getByRole("region", { name: "Pagine" });
const stripRows = (page: Page) => strip(page).getByRole("listitem");
const pageBox = (page: Page, n: number) => strip(page).getByRole("checkbox", { name: `Stampa la pagina ${n}` });
/** Il foglio dell'anteprima: la pagina disegnata sul foglio */
const previewSheet = (page: Page) => page.getByRole("main").getByRole("img", { name: /^La pagina \d+ sul foglio/ });

/** Dalla Scrivania, Stampa → relazione.pdf di 3 pagine, finché Stampa si accende */
async function openRelazione(page: Page) {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  await (await chooser).setFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) });
  await expect(editorTitle(page, "relazione.pdf")).toBeVisible();
  await expect(printButton(page)).toBeEnabled({ timeout: 10_000 });
}

/** Le tre miniature della colonna disegnate */
async function thumbsDrawn(page: Page) {
  await expect
    .poll(
      () =>
        strip(page)
          .locator("img")
          .evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0).length),
      { timeout: 10_000 },
    )
    .toBe(3);
}

/** L'opacità con cui si vede l'elemento: la sua per quella di chi lo contiene */
const seenOpacity = (el: Locator) =>
  el.evaluate((node) => {
    let o = 1;
    for (let e: Element | null = node; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  });

/** Il contrasto del numero sotto la miniatura sul fondo della colonna, contando l'opacità */
async function numberContrast(row: Locator): Promise<number> {
  const number = row.locator(":scope > span").last();
  const [text, back] = await number.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el.closest("section")!).backgroundColor]);
  const { r, g, b, a } = leggiColore(text)!;
  return rapporto(`rgba(${r}, ${g}, ${b}, ${a * (await seenOpacity(number))})`, [back]);
}

/** Nella riga c'è un segno visibile col fondo verde del fatto */
const hasGreenMark = (row: Locator) =>
  row.evaluate(
    (el, green) =>
      [el, ...Array.from(el.querySelectorAll("*"))].some((e) => {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.backgroundColor === green;
      }),
    GREEN,
  );

test("editor: colonna delle pagine", async ({ page }) => {
  await openRelazione(page);
  await expect(strip(page)).toBeVisible();
  await expect(strip(page).getByText("Pagine", { exact: true })).toBeVisible();
  await thumbsDrawn(page);

  // Una riga per pagina: la miniatura disegnata, la casella spuntata, il numero sotto
  const rows = stripRows(page);
  await expect(rows).toHaveCount(3);
  for (const n of [1, 2, 3]) {
    const row = rows.nth(n - 1);
    const thumb = row.locator("img");
    await expect(thumb).toBeVisible();
    await expect(pageBox(page, n)).toBeChecked();
    await expect(row).toHaveText(String(n), { useInnerText: true });
    const thumbBox = (await thumb.boundingBox())!;
    const numberBox = (await row.getByText(String(n), { exact: true }).boundingBox())!;
    expect(numberBox.y, `il numero ${n} sta sotto la sua miniatura`).toBeGreaterThanOrEqual(thumbBox.y + thumbBox.height - 1);
  }

  // «Aggiungi» in fondo alla colonna, dopo l'ultima pagina
  const add = strip(page).getByRole("button", { name: "Aggiungi", exact: true });
  await expect(add).toBeVisible();
  const lastRow = (await rows.nth(2).boundingBox())!;
  expect((await add.boundingBox())!.y).toBeGreaterThanOrEqual(lastRow.y + lastRow.height);

  // Tolta la pagina 3: resta nella colonna, a metà opacità, con «3 esclusa»
  await pageBox(page, 3).uncheck();
  await expect(pageBox(page, 3)).not.toBeChecked();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toHaveText("3 esclusa", { useInnerText: true });
  await expect.poll(() => seenOpacity(rows.nth(2).locator("img"))).toBeGreaterThanOrEqual(0.4);
  await expect.poll(() => seenOpacity(rows.nth(2).locator("img"))).toBeLessThanOrEqual(0.6);
  // Sbiadite sono solo la miniatura e la casella: «3 esclusa» si legge
  expect(await seenOpacity(pageBox(page, 3))).toBeLessThanOrEqual(0.6);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect.poll(() => numberContrast(rows.nth(2)), { message: `«3 esclusa», ${colorScheme}` }).toBeGreaterThanOrEqual(4.5);
  }
  // Le altre restano piene
  expect(await seenOpacity(rows.nth(0).locator("img"))).toBe(1);
});

test("editor: barra dell'anteprima", async ({ page }) => {
  await openRelazione(page);
  const main = page.getByRole("main");
  await expect(previewSheet(page)).toBeVisible({ timeout: 10_000 });
  const sheet = (await previewSheet(page).boundingBox())!;

  // Sopra il foglio: Ritaglia, le due rotazioni, Adatta · Reale · Riempi (Adatta scelto)
  const tools = [
    main.getByRole("button", { name: "Ritaglia", exact: true }),
    main.getByRole("button", { name: "Ruota a sinistra", exact: true }),
    main.getByRole("button", { name: "Ruota a destra", exact: true }),
    main.getByRole("button", { name: "Adatta", exact: true }),
    main.getByRole("button", { name: "Reale", exact: true }),
    main.getByRole("button", { name: "Riempi", exact: true }),
  ];
  for (const tool of tools) {
    await expect(tool).toBeVisible();
    const box = (await tool.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(sheet.y);
  }
  await expect(main.getByRole("button", { name: "Adatta", exact: true })).toHaveAttribute("aria-pressed", "true");

  // Sotto il foglio: «Foglio 1 di 3» e lo zoom con − e +
  const counter = main.getByText(/^Foglio 1 di 3$/);
  await expect(counter).toBeVisible();
  expect((await counter.boundingBox())!.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
  const zoom = main.getByText(/^\d+%$/);
  await expect(zoom).toBeVisible();
  expect((await zoom.boundingBox())!.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
  await expect(main.getByRole("button", { name: "Rimpicciolisci" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Ingrandisci" })).toBeVisible();
});

test("editor: pagine escluse", async ({ page }) => {
  await openRelazione(page);
  await expect(previewSheet(page)).toBeVisible({ timeout: 10_000 });
  await pageBox(page, 3).uncheck();
  const counter = page.getByRole("main").getByText("Foglio 1 di 2, la pagina 3 è esclusa", { exact: true });
  await expect(counter).toBeVisible();
  const sheet = (await previewSheet(page).boundingBox())!;
  expect((await counter.boundingBox())!.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
});

test("editor: colonna durante stampa e scansione (stampa in corso)", async ({ page }) => {
  await openRelazione(page);
  await thumbsDrawn(page);
  // Trattiene i lavori nel fotogramma in cui la pillola arriva al foglio 2:
  // la pagina 1 è uscita, la 2 è in stampa, la 3 aspetta
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const detail = document.querySelector('button[aria-label^="Stato della stampante"] [data-part="detail"]');
      if (detail?.textContent !== "foglio 2 di 3") return;
      window.__e2e.hold(true);
      observer.disconnect();
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await printButton(page).click();
  await expect(pillDetail(page)).toHaveText("foglio 2 di 3", { timeout: 15_000 });

  const rows = stripRows(page);
  await expect(rows).toHaveCount(3);
  // Niente caselle durante la stampa
  await expect(strip(page).getByRole("checkbox")).toHaveCount(0);
  // La pagina uscita ha la spunta verde (e lo dice), le altre no
  await expect(rows.nth(0)).toContainText("stampata");
  await expect.poll(() => hasGreenMark(rows.nth(0))).toBe(true);
  expect(await hasGreenMark(rows.nth(1))).toBe(false);
  expect(await hasGreenMark(rows.nth(2))).toBe(false);
  // La pagina in corso è segnata
  await expect(rows.nth(1)).toContainText("in stampa");

  await holdJobs(page, false);
});

test("editor: colonna durante stampa e scansione (scansione, colonna vuota)", async ({ page }) => {
  await openSection(page, "Scansione");
  await expect(strip(page)).toBeVisible();
  await expect(stripRows(page)).toHaveCount(0);
  await expect(strip(page).getByText("Ogni pagina scansionata arriva qui. Le salvi tutte in un PDF.", { exact: true })).toBeVisible();
});
