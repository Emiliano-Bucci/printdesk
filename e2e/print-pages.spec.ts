// Stampa completa (tappa 3): intervallo di pagine, fronte/retro
// guidato con il foglio di prova, senza bordi.
import type { Page } from "@playwright/test";
import {
  expect,
  expectBackendHealthy,
  expectNoLayoutShift,
  makePdf,
  makePng,
  openPrint,
  printButton,
  sentPages,
  test,
  zoneWord,
} from "./fixtures";

const choosePdf = (page: Page, pages: number) =>
  page.locator('input[type="file"]').setInputFiles({ name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(pages) });

const rangeField = (page: Page) => page.getByRole("textbox", { name: "Pagine" });
const group = (page: Page, name: string) => page.getByRole("group", { name });
const hint = (page: Page, text: string | RegExp) => page.getByRole("main").getByText(text);
/** I nomi dei lavori senza il riferimento della stampa e il nome del file */
const sentNames = async (page: Page) => (await sentPages(page)).map((p) => p.jobName.replace(/^relazione\.pdf · | · #[0-9a-f]{4}$/g, ""));
const finished = (page: Page) => expect(page.getByRole("heading", { name: "Stampa finita" })).toBeVisible({ timeout: 20_000 });

test.describe("intervallo di pagine", () => {
  test("scenario pronta: solo le pagine scritte, nell'ordine scritto", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 5);
    await expect(rangeField(page)).toHaveAttribute("placeholder", "Tutte (1-5)");
    await rangeField(page).fill("4, 1-2");
    await expect(hint(page, "3 pagine · a colori · A4 · carta comune")).toBeVisible();
    await printButton(page).click();
    await finished(page);
    expect(await sentNames(page)).toEqual(["pagina 4 di 5", "pagina 1 di 5", "pagina 2 di 5"]);
    await expectNoLayoutShift(page);
    await expectBackendHealthy(page);
  });

  test("scenario pronta: una pagina che non c'è si dice, e Stampa resta spento", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 3);
    await rangeField(page).fill("2-7");
    await expect(hint(page, "Il file ha 3 pagine: la pagina 7 non c'è.")).toBeVisible();
    await expect(printButton(page)).toBeDisabled();
    await rangeField(page).fill("tre");
    await expect(hint(page, 'Non capisco "tre": scrivi le pagine così, 1-3, 5.')).toBeVisible();
    await rangeField(page).fill("");
    await expect(printButton(page)).toBeEnabled();
    await expectNoLayoutShift(page);
  });
});

test.describe("fronte/retro guidato", () => {
  test("scenario pronta: prima i fronti, poi si girano i fogli, poi i retro con la pagina bianca", async ({ page }) => {
    await openPrint(page);
    await choosePdf(page, 3);
    await group(page, "Lati").getByRole("button", { name: "Fronte e retro" }).click();
    await expect(hint(page, "3 pagine · fronte/retro · a colori · A4 · carta comune")).toBeVisible();
    await expect(page.getByRole("button", { name: "Stampa il foglio di prova" })).toBeVisible();
    await printButton(page).click();

    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(zoneWord(page)).toHaveText("Gira i fogli.");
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
    await group(page, "Lati").getByRole("button", { name: "Fronte e retro" }).click();
    await page.getByRole("button", { name: "Stampa il foglio di prova" }).click();
    await expect(page.getByRole("heading", { name: "Gira i fogli", exact: true })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Ho rimesso i fogli, stampa i retro" }).click();

    await expect(page.getByRole("heading", { name: "Foglio di prova", exact: true })).toBeVisible({ timeout: 15_000 });
    const tests = (await sentPages(page)).map((p) => p.jobName.replace(/ · #[0-9a-f]{4}$/, ""));
    expect(tests).toEqual([1, 3, 2, 4].map((n) => `Foglio di prova fronte-retro · pagina ${n} di 4`));
    await group(page, "Dietro all'1 c'è il numero…").getByRole("button", { name: "4" }).click();
    await group(page, "La sua freccia punta in alto, come quella dell'1?").getByRole("button", { name: "No, è capovolto" }).click();
    await page.getByRole("button", { name: "Salva", exact: true }).click();

    // Di nuovo il modulo, con lo stesso file: la prova resta, per rifarla se i retro escono storti
    await expect(hint(page, "3 pagine · fronte/retro · a colori · A4 · carta comune")).toBeVisible();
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
    await group(page, "Lati").getByRole("button", { name: "Fronte e retro" }).click();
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
    await group(page, "Lati").getByRole("button", { name: "Fronte e retro" }).click();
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
    await rangeField(page).fill("2");
    await expect(group(page, "Lati").getByRole("button", { name: "Fronte e retro" })).toBeDisabled();
  });
});

test.describe("senza bordi", () => {
  test("scenario foto-senza-bordi: sul 10 × 15 si può, e la pagina chiede i margini a zero", async ({ page }) => {
    await openPrint(page, { scenario: "foto-senza-bordi" });
    await page.locator('input[type="file"]').setInputFiles({ name: "mare.png", mimeType: "image/png", buffer: makePng(1500, 1000) });
    const none = group(page, "Bordi").getByRole("button", { name: "Senza bordi" });
    await expect(none).toBeDisabled();
    await page.getByRole("combobox", { name: "Formato" }).selectOption("om_small-photo_100x150mm");
    await page.getByRole("combobox", { name: "Tipo" }).selectOption("photographic-glossy");
    await none.click();
    await expect(hint(page, "1 pagina · a colori · Foto 10 × 15 cm · senza bordi · fotografica lucida")).toBeVisible();
    await printButton(page).click();
    await finished(page);
    const [sent] = await sentPages(page);
    expect(sent.options).toMatchObject({ borderless: true, widthHmm: 10000, heightHmm: 15000 });
    await expectNoLayoutShift(page);
  });

  test("scenario pronta: la stampante non lo dichiara, quindi non si offre", async ({ page }) => {
    await openPrint(page);
    await page.getByRole("combobox", { name: "Formato" }).selectOption("om_small-photo_100x150mm");
    await expect(group(page, "Bordi").getByRole("button", { name: "Senza bordi" })).toBeDisabled();
  });
});
