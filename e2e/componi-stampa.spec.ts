// T11: la stampa dei fogli composti, dall'ordine delle pagine alla pausa, l'annullamento e la ripresa.
import type { Page } from "@playwright/test";
import { barButton, composeInput, composePanel, elementsOf, expectDrawn, openCompose, PHOTO, placePhoto, sheetBar, sheetStage, sheetStrip, sheetThumbs, theSheet } from "./aiuti/componi";
import { desk } from "./aiuti/scrivania";
import {
  cancelRun,
  expectStep,
  firstSheetWaiting,
  rejectSheet,
  resumeRun,
  runPanel,
  runTitle,
  testQuestion,
  testSheetTitle,
  turnTitle,
} from "./aiuti/stampa";
import { expect, expectBackendHealthy, holdJobs, pillWord, sentPages, setScenario, test } from "./fixtures";

const NAME = "Foglio senza titolo";
const print = (page: Page) => composePanel(page).getByRole("button", { name: /^Stampa (il foglio$|\d+ fogli|i fronti)/ });
const twoSided = (page: Page) => composePanel(page).getByRole("switch", { name: "Fronte e retro" });
const close = (page: Page) => page.getByRole("button", { name: "Chiudi", exact: true });
const turned = (page: Page) => page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" });
const finished = (page: Page) => expect(runTitle(page, "Stampa finita")).toBeVisible({ timeout: 15_000 });
/** I nomi dei lavori, senza il riferimento in fondo */
const jobs = async (page: Page) => (await sentPages(page)).map((p) => p.jobName.replace(/ · #[0-9a-f]{4}$/, ""));

/** `n` fogli con una foto ciascuno; si guarda l'ultimo */
async function sheetsWithPhoto(page: Page, n: number, opts?: Parameters<typeof openCompose>[1]) {
  await openCompose(page, opts);
  for (let i = 0; i < n; i++) {
    if (i > 0) await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
    await expect(sheetThumbs(page)).toHaveCount(i + 1);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
  }
}

/** Dove sta la foto rossa su ogni foglio di carta uscito, in millimetri dall'angolo in alto a sinistra della carta */
const printedPhotos = (page: Page) =>
  page.evaluate(async () => {
    const [left, top] = [4.2, 3]; // i margini di «margini-diversi»
    const mm = 25.4 / 300;
    const found = [];
    for (const jpeg of window.__e2e.jpegs) {
      const bitmap = await createImageBitmap(new Blob([jpeg.slice()]));
      const { width, height } = bitmap;
      const ctx = new OffscreenCanvas(width, height).getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, width, height);
      let [x0, y0, x1, y1] = [width, height, 0, 0];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4 + 1] > 140) continue;
          [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + 1), Math.max(y1, y + 1)];
        }
      }
      found.push({ x: x0 * mm + left, y: y0 * mm + top, width: (x1 - x0) * mm, height: (y1 - y0) * mm });
    }
    return found;
  });

function expectPhotos(found: Awaited<ReturnType<typeof printedPhotos>>, expected: { x: number; y: number }[]) {
  expect(found).toHaveLength(expected.length);
  expected.forEach((e, i) => {
    const want = { ...e, width: 150, height: 100 };
    for (const k of ["x", "y", "width", "height"] as const) {
      expect(Math.abs(found[i][k] - want[k]), `foglio uscito ${i + 1}, ${k}: ${found[i][k].toFixed(2)} mm`).toBeLessThanOrEqual(0.2);
    }
  });
}

/** Due fogli, la foto da 150 × 100 mm in un posto diverso su ognuno, e i JPEG da guardare */
async function twoPlaced(page: Page) {
  await openCompose(page, { scenario: "margini-diversi" });
  await placePhoto(page, { left: "20", top: "25" });
  await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
  await placePhoto(page, { left: "40", top: "150" });
  await composePanel(page).getByRole("tab", { name: "Foglio e stampa" }).click();
  await page.evaluate(() => (window.__e2e.keepJpegs = true));
}

test.describe("componi: stampa", () => {
  test("ogni foglio esce con i suoi elementi, dove si vedono", async ({ page }) => {
    await twoPlaced(page);
    await print(page).click();
    await finished(page);
    expectPhotos(await printedPhotos(page), [{ x: 20, y: 25 }, { x: 40, y: 150 }]);
  });

  test("due fogli in due copie, fronte e retro: le pagine nell'ordine di planSheets, grandi quanto l'area stampabile", async ({ page }) => {
    await sheetsWithPhoto(page, 2);
    await composePanel(page).getByRole("button", { name: "Una copia in più" }).click();
    await twoSided(page).click();
    await expect(print(page)).toHaveText("Stampa i fronti (1° giro)");
    await print(page).click();

    await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
    // Nella pagina: printRun.ts legge le variabili di Vite, che qui non ci sono
    const plan = await page.evaluate(async () => {
      const path = "/src/lib/printRun.ts";
      const { planSheets } = (await import(path)) as typeof import("../src/lib/printRun");
      return planSheets([1, 2], 2, { reverse: false, upsideDown: false });
    });
    const names = plan.sheets.map((s) => `${NAME} · pagina ${s.page} di 2 · copia ${s.copy} di 2`);
    expect(await jobs(page)).toEqual(names.slice(0, plan.turnAt!));
    await turned(page).click();
    await finished(page);
    expect(await jobs(page)).toEqual(names);
    await expect(runPanel(page).getByText("Sono usciti tutti e 2 i fogli, fronte e retro", { exact: true })).toBeVisible();

    // La sola area stampabile a 300 dpi, non il foglio intero: la stampante non deve cambiare la scala
    const area = await page.evaluate(async () => {
      const at = (path: string) => import(path);
      const { choicesFor, defaultSettings, printableArea } = (await at("/src/lib/printOptions.ts")) as typeof import("../src/lib/printOptions");
      const { printerCapabilities } = (await at("/src/api/index.ts")) as typeof import("../src/api");
      const choices = choicesFor(await printerCapabilities(JSON.parse(localStorage.getItem("printdesk.printer")!).target));
      return printableArea(defaultSettings(choices), choices, false)!;
    });
    expect(area.width).toBeLessThan(210);
    for (const p of await sentPages(page)) {
      expect(Math.abs(p.width - (area.width / 25.4) * 300)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(p.height - (area.height / 25.4) * 300)).toBeLessThanOrEqual(0.5);
      expect(p.options).toMatchObject({ widthHmm: 21000, heightHmm: 29700, borderless: false });
    }
    await expectBackendHealthy(page);
  });

  test("in corso: il foglio si guarda e basta, e la colonna segna quelli usciti", async ({ page }) => {
    await sheetsWithPhoto(page, 2);
    await theSheet(page).getByRole("button", { name: "Scegli mare.png" }).click();
    await composePanel(page).getByRole("tab", { name: "Foglio e stampa" }).click();
    await holdJobs(page, true);
    await print(page).click();
    await expect(firstSheetWaiting(page, 2)).toBeVisible({ timeout: 10_000 });
    await expect(runTitle(page, "Stampa in corso")).toBeVisible();
    // Si guarda il foglio che si stampa, senza niente di scelto e senza comandi
    await expect(theSheet(page)).toHaveAttribute("aria-label", "Foglio 1");
    await expect(sheetStage(page)).toContainText("Sta stampando il foglio 1");
    await expect(sheetStage(page).getByRole("button", { name: /^(Scegli|Azioni)/ })).toHaveCount(0);
    await expect(sheetBar(page).getByRole("button", { name: /^(Aggiungi|Annulla)/ })).toHaveCount(0);
    await expect(barButton(page, "Elimina")).toBeDisabled();
    await expect(sheetStrip(page).getByRole("button", { name: /^(Foglio|Elimina|Sposta)/ })).toHaveCount(0);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Meta+z");
    await expect(theSheet(page).locator("canvas")).toHaveCount(1);
    await expect(sheetStrip(page).getByRole("listitem")).toHaveText(["1 · in stampa", "2 · da stampare"]);

    await holdJobs(page, false);
    await finished(page);
    await expect(sheetStrip(page).getByRole("listitem")).toHaveText(["1 · stampata", "2 · stampata"]);
    // Tornati al foglio si ricomincia a comporre
    await runPanel(page).getByRole("button", { name: "Torna al foglio", exact: true }).click();
    await expect(theSheet(page)).toBeFocused();
    await expect(print(page)).toHaveText("Stampa 2 fogli");
    await expect(elementsOf(page)).toHaveCount(1);
    await theSheet(page).getByRole("button", { name: "Scegli mare.png" }).click();
    await page.keyboard.press("Delete");
    await expect(elementsOf(page)).toHaveCount(0);
  });

  test("la carta finisce: pausa, poi riparte da sola", async ({ page }) => {
    await sheetsWithPhoto(page, 2);
    await holdJobs(page, true);
    await print(page).click();
    await expect(firstSheetWaiting(page, 2)).toBeVisible({ timeout: 10_000 });
    await setScenario(page, "carta-finita");
    await expect(runTitle(page, "Stampa in pausa")).toBeVisible({ timeout: 5_000 });
    await expect(runPanel(page).getByText("Carta finita").first()).toBeVisible();
    await expect(sheetStage(page)).toContainText("In pausa al foglio 1");
    await setScenario(page, "pronta");
    await holdJobs(page, false);
    await finished(page);
    expect(await jobs(page)).toEqual([1, 2].map((n) => `${NAME} · pagina ${n} di 2`));
  });

  test("annulla: il lavoro in corso si annulla e l'altro foglio non parte", async ({ page }) => {
    await sheetsWithPhoto(page, 2);
    await holdJobs(page, true);
    await print(page).click();
    await expect(firstSheetWaiting(page, 2)).toBeVisible({ timeout: 10_000 });
    await cancelRun(page).click();
    await expect(runTitle(page, "Stampa annullata")).toBeVisible({ timeout: 10_000 });
    expect(await sentPages(page)).toHaveLength(1);
    expect(await page.evaluate(() => window.__e2e.canceled)).toHaveLength(1);
    await runPanel(page).getByRole("button", { name: "Torna al foglio", exact: true }).click();
    await expect(print(page)).toHaveText("Stampa 2 fogli");
    await expect(sheetThumbs(page)).toHaveCount(2);
  });

  test("finita: si resta sul foglio, che si ristampa e si annulla com'era; si esce solo con Chiudi", async ({ page }) => {
    await sheetsWithPhoto(page, 1);
    const before = await elementsOf(page).first().boundingBox();
    await print(page).click();
    await finished(page);
    await expect(runPanel(page).getByRole("button", { name: "Fatto", exact: true })).toHaveCount(0);
    await runPanel(page).getByRole("button", { name: "Torna al foglio", exact: true }).click();
    await expectDrawn(page, 1);
    await expect.poll(() => elementsOf(page).first().boundingBox()).toEqual(before);
    await expect(barButton(page, "Annulla")).toBeEnabled();
    await print(page).click();
    await finished(page);
    expect(await jobs(page)).toEqual([1, 1].map(() => NAME));
    await close(page).click();
    await expect(desk(page)).toBeVisible();
  });

  test("un foglio rifiutato: chiuso e ripreso dalla Scrivania, si torna sui fogli e parte solo quello", async ({ page }) => {
    await sheetsWithPhoto(page, 2);
    await rejectSheet(page, 2);
    await print(page).click();
    await expect(runTitle(page, "Stampa non riuscita")).toBeVisible({ timeout: 15_000 });
    await expectStep(page, "Fogli usciti", "da fare", "1 di 2");
    await expect(runPanel(page).getByRole("button", { name: "Stampa un altro file" })).toHaveCount(0);
    await expect(resumeRun(page, "Riprendi dal foglio 2")).toBeEnabled();
    await close(page).click();
    await expect(desk(page)).toBeVisible();
    await desk(page).getByRole("button", { name: "Riprendi dal foglio 2" }).click();
    await finished(page);
    expect(await jobs(page)).toEqual([1, 2].map((n) => `${NAME} · pagina ${n} di 2`));
    await expectDrawn(page, 1);
    await expect(sheetThumbs(page)).toHaveCount(2);
    await expectBackendHealthy(page);
  });

  test("uscendo la stampa continua, e la pillola riporta ai fogli ancora aperti", async ({ page }) => {
    await sheetsWithPhoto(page, 2);
    await holdJobs(page, true);
    await print(page).click();
    await expect(firstSheetWaiting(page, 2)).toBeVisible({ timeout: 10_000 });
    await close(page).click();
    await expect(desk(page)).toBeVisible();
    await pillWord(page).click();
    await page.getByRole("button", { name: "Apri", exact: true }).click();
    await expect(page.getByRole("main", { name: "Componi un foglio" })).toBeVisible();
    await expect(runTitle(page, "Stampa in corso")).toBeVisible();
    await expectDrawn(page, 1);
    await expect(sheetThumbs(page)).toHaveCount(2);
    await close(page).click();
    await holdJobs(page, false);
    await expect(pillWord(page)).toHaveText("Pronta", { timeout: 15_000 });
    expect(await jobs(page)).toEqual([1, 2].map((n) => `${NAME} · pagina ${n} di 2`));
    await expectBackendHealthy(page);
  });

  test("il foglio di prova del fronte e retro si chiede da qui, e la risposta vale per i retro", async ({ page }) => {
    await twoPlaced(page);
    const reach = theSheet(page).getByTitle("Fin qui arriva la stampante");
    await twoSided(page).click();
    await composePanel(page).getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(turnTitle(page)).toBeVisible({ timeout: 15_000 });
    await turned(page).click();
    await expect(testSheetTitle(page)).toBeVisible({ timeout: 15_000 });
    await expect(sheetStrip(page)).toHaveCount(0);
    await testQuestion(page, "Dietro all'1 c'è il numero…").getByRole("button", { name: "4" }).click();
    await testQuestion(page, /^La freccia del 4/).getByRole("button", { name: "No, è capovolta" }).click();
    await page.getByRole("main").getByRole("button", { name: "Salva", exact: true }).click();
    // Si torna ai fogli, com'erano
    await expect(sheetThumbs(page)).toHaveCount(2);
    await expectDrawn(page, 1);
    await expect(composePanel(page).getByRole("button", { name: "Rifai il foglio di prova" })).toBeEnabled();
    expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("printdesk.duplex")!)))).toEqual([
      { reverse: true, upsideDown: true, checked: true },
    ]);
    // Il foglio 2 ora è un retro capovolto: il margine largo si vede in alto
    await expect(theSheet(page)).toHaveAttribute("aria-label", "Foglio 2");
    const inset = (await reach.evaluate((el) => el.style.inset)).split(" ").map(parseFloat);
    expect(inset[0]).toBeGreaterThan(inset[2]);
    await page.evaluate(() => (window.__e2e.jpegs = []));
    await print(page).click();
    await expect(turnTitle(page).or(page.getByRole("heading", { name: "Il fronte è stampato" }))).toBeVisible({ timeout: 15_000 });
    await turned(page).or(page.getByRole("button", { name: "Ho rimesso il foglio, stampa il retro" })).click();
    await finished(page);
    // Capovolto sulla carta: 210 − 40 − 150 da sinistra, 297 − 150 − 100 dall'alto
    expectPhotos(await printedPhotos(page), [{ x: 20, y: 25 }, { x: 20, y: 47 }]);
  });

  test("senza niente sul foglio, o mentre un file si apre, non si stampa", async ({ page }) => {
    await openCompose(page);
    const button = composePanel(page).getByRole("button", { name: "Stampa", exact: true });
    await expect(button).toBeDisabled();
    await expect(composePanel(page)).toContainText("Metti qualcosa sul foglio per stamparlo.");
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await print(page).click();
    await finished(page);
    // Con un foglio solo il nome del lavoro non conta le pagine
    expect(await jobs(page)).toEqual([NAME]);
  });
});
