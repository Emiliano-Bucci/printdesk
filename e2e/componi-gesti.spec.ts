// Gli elementi sul foglio (T8 di docs/plans/composizione-foglio.md): i gesti del mouse, la tastiera, il pannello
// Elemento e l'avviso di quello che esce dall'area stampabile.
import type { Page } from "@playwright/test";
import { barButton, composeInput, composePanel, elementAction, elementDots, elementsOf, expectDrawn, holdCapabilities, menuAction, openCompose, PHOTO, placeMm, sheetStage, sheetStrip, theSheet } from "./aiuti/componi";
import { expect, makePdf, test } from "./fixtures";

const elementButton = (page: Page, name = "mare.png") => theSheet(page).getByRole("button", { name: `Scegli ${name}` });
const fieldOf = (page: Page, label: string) => composePanel(page).getByLabel(new RegExp(`^${label},`));
const handle = (page: Page, name: string) => page.locator(`[data-handle="${name}"]`);
const badge = (page: Page) => page.locator("[data-badge]");
/** Pixel a video per un millimetro del foglio */
const perMm = async (page: Page, width = 210) => (await theSheet(page).boundingBox())!.width / width;

const number = async (page: Page, label: string) => Number((await fieldOf(page, label).inputValue()).replace(",", "."));

/** Larghezza, altezza, da sinistra, dall'alto e rotazione, dal pannello */
async function measures(page: Page) {
  return Promise.all(["Larghezza", "Altezza", "Da sinistra", "Dall'alto", "Rotazione"].map((label) => number(page, label)));
}

/** Prende il centro di `from` e lo porta di `dx`, `dy` pixel, senza lasciare */
async function drag(page: Page, from: ReturnType<typeof handle>, dx: number, dy: number) {
  const box = (await from.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
}

/** La foto da 101,6 × 50,8 mm in mezzo all'A4, scelta */
async function openWithPhoto(page: Page) {
  await openCompose(page);
  await composeInput(page).setInputFiles(PHOTO);
  await expectDrawn(page, 1);
  await elementButton(page).click();
  await expect(fieldOf(page, "Larghezza")).toHaveValue("101,6");
}

test.describe("componi: gesti", () => {
  test("trascinare sposta, il pannello lo dice, e Annulla riporta tutto com'era in un passo", async ({ page }) => {
    await openWithPhoto(page);
    const before = await measures(page);
    const mm = await perMm(page);
    // Con Cmd non si aggancia: si va proprio lì
    await page.keyboard.down("Meta");
    await drag(page, elementButton(page), -20 * mm, 33 * mm);
    await expect(badge(page)).toContainText(/mm da sinistra, .* dall'alto$/);
    // Spostando, le maniglie non coprono le guide
    await expect(handle(page, "nw")).toBeHidden();
    await page.mouse.up();
    await page.keyboard.up("Meta");
    const after = await measures(page);
    // Entro un pixel: WebKit dà le posizioni del mouse intere
    expect(Math.abs(after[2] - (before[2] - 20))).toBeLessThan(1.2 / mm);
    expect(Math.abs(after[3] - (before[3] + 33))).toBeLessThan(1.2 / mm);
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
    // Dove dice il pannello c'è l'immagine
    const at = await placeMm(page, "mare.png", 210);
    expect(at.x).toBeCloseTo(after[2], 0);
    expect(at.y).toBeCloseTo(after[3], 0);
    await expect(badge(page)).toHaveText("101,6 × 50,8 mm");
    await barButton(page, "Annulla").click();
    expect(await measures(page)).toEqual(before);
    await expect(barButton(page, "Ripeti")).toBeEnabled();
  });

  test("un clic non sposta niente; vicino al centro del foglio si aggancia e si vedono le guide", async ({ page }) => {
    await openWithPhoto(page);
    const before = await measures(page);
    await elementButton(page).click();
    expect(await measures(page)).toEqual(before);
    // Quattro pixel di lato: torna al centro da sola, in basso no
    const mm = await perMm(page);
    await drag(page, elementButton(page), 4, 40 * mm);
    await expect(page.locator('[data-guide="x"]')).toHaveCount(1);
    await expect(page.locator('[data-guide="y"]')).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator("[data-guide]")).toHaveCount(0);
    expect((await measures(page))[2]).toBe(before[2]);
  });

  test("da un angolo le proporzioni restano; sbloccate no", async ({ page }) => {
    await openWithPhoto(page);
    const [w, h, x, y] = await measures(page);
    const mm = await perMm(page);
    await page.keyboard.down("Meta");
    await drag(page, handle(page, "se"), 20 * mm, 10 * mm);
    await page.mouse.up();
    const locked = await measures(page);
    expect(locked[0]).toBeCloseTo(w + 20, 0);
    expect(locked[0] / locked[1]).toBeCloseTo(w / h, 1);
    // L'angolo opposto resta fermo
    expect(locked.slice(2, 4)).toEqual([x, y]);
    // Un passo solo, e Annulla riporta le misure
    await page.keyboard.up("Meta");
    await barButton(page, "Annulla").click();
    expect((await measures(page)).slice(0, 4)).toEqual([w, h, x, y]);
    await barButton(page, "Ripeti").click();
    expect(await measures(page)).toEqual(locked);
    await page.keyboard.down("Meta");

    await composePanel(page).getByRole("button", { name: "Blocca le proporzioni" }).click();
    await drag(page, handle(page, "se"), 0, 20 * mm);
    await page.mouse.up();
    await page.keyboard.up("Meta");
    const free = await measures(page);
    expect(free[0]).toBeCloseTo(locked[0], 0);
    expect(free[1]).toBeCloseTo(locked[1] + 20, 0);
  });

  test("girare: 15° alla volta con Maiuscole, un quarto dai pulsanti, e Raddrizza", async ({ page }) => {
    await openWithPhoto(page);
    const box = (await elementButton(page).boundingBox())!;
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.keyboard.down("Shift");
    const grip = (await handle(page, "rotate").boundingBox())!;
    const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const r = center.y - from.y;
    const to = (28 * Math.PI) / 180;
    await page.mouse.move(center.x + r * Math.sin(to), center.y - r * Math.cos(to), { steps: 6 });
    await expect(badge(page)).toHaveText("30°");
    await expect(sheetStage(page).getByText("Tieni premuto Maiuscole per girare di 15° alla volta")).toBeVisible();
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await expect(fieldOf(page, "Rotazione")).toHaveValue("30");
    // La misura è quella prima della rotazione
    await expect(fieldOf(page, "Larghezza")).toHaveValue("101,6");

    await barButton(page, "Annulla").click();
    await expect(fieldOf(page, "Rotazione")).toHaveValue("0");
    await barButton(page, "Ripeti").click();
    await expect(fieldOf(page, "Rotazione")).toHaveValue("30");

    await elementAction(page, "Gira a destra");
    await expect(fieldOf(page, "Rotazione")).toHaveValue("120");
    await composePanel(page).getByRole("button", { name: "Raddrizza" }).click();
    await expect(fieldOf(page, "Rotazione")).toHaveValue("90");
    await expect(composePanel(page).getByRole("button", { name: "Raddrizza" })).toHaveCount(0);
    // Le scorciatoie valgono subito
    await page.keyboard.press("Meta+z");
    await expect(fieldOf(page, "Rotazione")).toHaveValue("120");
    await page.keyboard.press("Shift+Meta+z");
    await expect(fieldOf(page, "Rotazione")).toHaveValue("90");
    await elementAction(page, "Gira a sinistra");
    await expect(fieldOf(page, "Rotazione")).toHaveValue("0");
  });

  test("dal pannello: misure con la virgola, posizione, Centra e Riempi il foglio", async ({ page }) => {
    await openWithPhoto(page);
    await fieldOf(page, "Larghezza").fill("80,5");
    await fieldOf(page, "Larghezza").press("Enter");
    await expect(fieldOf(page, "Altezza")).toHaveValue(/^40,[23]$/);
    await fieldOf(page, "Da sinistra").fill("10");
    // Vale anche uscendo dal campo con un clic sul tavolo, che toglie la scelta
    await page.mouse.click(150, 500);
    await expect(composePanel(page).getByRole("tab")).toHaveCount(0);
    expect((await placeMm(page, "mare.png", 210)).x).toBeCloseTo(10, 0);
    await elementButton(page).click();
    // Un testo che non è una misura non cambia niente
    await fieldOf(page, "Larghezza").fill("tanto");
    await fieldOf(page, "Larghezza").press("Enter");
    await expect(fieldOf(page, "Larghezza")).toHaveValue("80,5");

    await composePanel(page).getByRole("button", { name: "Centra" }).click();
    await expect(fieldOf(page, "Da sinistra")).toHaveValue(/^64,[78]$/);
    await composePanel(page).getByRole("button", { name: "Riempi il foglio" }).click();
    await expect(fieldOf(page, "Larghezza")).toHaveValue("204");
    await expect(fieldOf(page, "Da sinistra")).toHaveValue("3");
    await expect(composePanel(page).getByText("Foto, così grande si stampa sgranata")).toBeVisible();
  });

  test("più elementi: avanti e dietro, e lo spazio fra due allineati", async ({ page }) => {
    await openWithPhoto(page);
    await composeInput(page).setInputFiles({ name: "volantino.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
    await expect(elementsOf(page)).toHaveCount(2);
    const order = () => elementsOf(page).evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    await elementButton(page, "volantino.pdf").click();
    await elementDots(page).click();
    await expect(menuAction(page, "Porta avanti")).toBeDisabled();
    await page.keyboard.press("Escape");
    await elementAction(page, "Porta dietro");
    expect(await order()).toEqual(["volantino.pdf", "mare.png"]);
    await elementDots(page).click();
    await expect(menuAction(page, "Porta dietro")).toBeDisabled();
    await page.keyboard.press("Escape");

    await elementButton(page).click();
    await elementAction(page, "Duplica");
    await expect(elementsOf(page)).toHaveCount(3);
    // La copia, portata sotto l'originale e quasi in colonna, si allinea e dice quanto spazio c'è in mezzo
    const mm = await perMm(page);
    await drag(page, elementButton(page).last(), -5 * mm + 2, 60 * mm);
    await expect(page.locator("[data-gap]")).toHaveText(/^14(,\d)? mm$/);
    await page.mouse.up();
  });
});

test.describe("componi: cambi a metà gesto", () => {
  test("un file che arriva mentre si trascina resta sul foglio", async ({ page }) => {
    await openWithPhoto(page);
    const before = await measures(page);
    await drag(page, elementButton(page), 60, 60);
    await composeInput(page).setInputFiles({ name: "volantino.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
    await expect(elementsOf(page)).toHaveCount(2);
    await page.mouse.move(420, 460, { steps: 3 });
    await expect(elementsOf(page)).toHaveCount(2);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(elementsOf(page)).toHaveCount(2);
    expect(await measures(page)).toEqual(before);
  });

  test("la carta della stampante che arriva mentre si trascina resta quella", async ({ page }) => {
    const last = { media: "om_small-photo_100x150mm", mediaType: "stationery", quality: "normal", color: true, copies: 1, borderless: false, duplex: false };
    await page.addInitScript((v) => localStorage.setItem("printdesk.printSettings", v), JSON.stringify(last));
    const arrive = await holdCapabilities(page);
    await openCompose(page, { waiting: true });
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await drag(page, elementButton(page), 30, 30);
    await arrive();
    // Il pannello mostra l'elemento: la carta si legge nella barra del titolo
    await expect(page.getByText(/^1 foglio, 10\s?×\s?15/)).toBeVisible();
    await page.mouse.move(420, 420, { steps: 3 });
    await page.mouse.up();
    const sheet = (await theSheet(page).boundingBox())!;
    expect(sheet.height / sheet.width).toBeCloseTo(1.5, 1);
  });

  test("premere su un elemento chiude la finestra dello stato", async ({ page }) => {
    await openWithPhoto(page);
    const pill = page.getByRole("button", { name: /^Stato della stampante/ });
    await pill.click();
    await expect(pill).toHaveAttribute("aria-expanded", "true");
    const box = (await elementButton(page).boundingBox())!;
    await page.mouse.click(box.x + 10, box.y + box.height - 10);
    await expect(pill).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("componi: tastiera", () => {
  test("Tab sceglie, frecce, Canc, Cmd+D, Esc, Cmd+Z e Maiusc+Cmd+Z", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    // Dopo la colonna dei fogli il primo Tab porta sull'elemento, che diventa quello scelto
    await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(elementButton(page)).toBeFocused();
    await expect(elementButton(page)).toHaveAttribute("aria-pressed", "true");
    const [, , x, y] = await measures(page);

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    expect((await measures(page)).slice(2, 4)).toEqual([x + 1, y + 10]);
    // Ogni pressione è un passo
    await page.keyboard.press("Meta+z");
    expect((await measures(page)).slice(2, 4)).toEqual([x + 1, y]);
    await page.keyboard.press("Shift+Meta+z");
    expect((await measures(page)).slice(2, 4)).toEqual([x + 1, y + 10]);

    await page.keyboard.press("Meta+d");
    await expect(elementsOf(page)).toHaveCount(2);
    expect((await measures(page)).slice(2, 4)).toEqual([x + 6, y + 15]);
    await page.keyboard.press("Delete");
    await expect(elementsOf(page)).toHaveCount(1);
    // Il fuoco non si perde, e chi non vede lo sa
    await expect(theSheet(page)).toBeFocused();
    await expect(page.getByText("mare.png, 2 di 2 tolto dal foglio.")).toBeAttached();
    await expect(composePanel(page).getByRole("tab")).toHaveCount(0);
    await page.keyboard.press("Meta+z");
    await expect(elementsOf(page)).toHaveCount(2);

    await elementButton(page).last().click();
    await page.keyboard.press("Escape");
    await expect(elementButton(page).last()).toHaveAttribute("aria-pressed", "false");
    await expect(composePanel(page).getByRole("heading", { name: "Foglio e stampa" })).toBeVisible();
  });

  test("tenuta premuta, la freccia è un passo solo", async ({ page }) => {
    await openWithPhoto(page);
    const before = await measures(page);
    for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowLeft");
    await page.keyboard.up("ArrowLeft");
    expect((await measures(page))[2]).toBeCloseTo(before[2] - 5, 5);
    await page.keyboard.press("Meta+z");
    expect(await measures(page)).toEqual(before);
  });

  test("dentro un campo i tasti restano del campo", async ({ page }) => {
    await openWithPhoto(page);
    const width = fieldOf(page, "Larghezza");
    await width.click();
    await page.keyboard.press("Backspace");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("90");
    await expect(elementsOf(page)).toHaveCount(1);
    await expect(width).toHaveValue("90");
    // Esc toglie quello che si è scritto; l'elemento resta scelto, dov'era
    await page.keyboard.press("Escape");
    await expect(width).toHaveValue("101,6");
    await expect(elementButton(page)).toHaveAttribute("aria-pressed", "true");
  });

  test("Esc mentre si trascina lascia tutto com'era", async ({ page }) => {
    await openWithPhoto(page);
    const before = await measures(page);
    await drag(page, elementButton(page), 60, 60);
    await page.keyboard.press("Escape");
    expect(await measures(page)).toEqual(before);
    await page.mouse.move(400, 400);
    await page.mouse.up();
    expect(await measures(page)).toEqual(before);
    // L'unico passo che resta è l'aggiunta della foto
    await barButton(page, "Annulla").click();
    await expect(page.getByText("Il foglio è vuoto")).toBeVisible();
  });
});

test.describe("componi: fuori area", () => {
  test("la fascia dice di quanto esce, Riporta dentro lo sistema, e si può stampare lo stesso", async ({ page }) => {
    await openWithPhoto(page);
    // Il bordo destro a 219 mm: l'area stampabile finisce a 207
    await fieldOf(page, "Da sinistra").fill("117,4");
    await fieldOf(page, "Da sinistra").press("Enter");
    const band = page.getByRole("alert");
    await expect(band).toContainText("Una parte di mare.png non si stampa");
    await expect(band).toContainText("Esce di 12 mm a destra, dove la stampante non arriva.");
    await expect(page.locator("[data-hatch]")).toHaveCount(1);
    await expect(composePanel(page).getByRole("button", { name: "Stampa il foglio" })).toBeEnabled();
    await band.getByRole("button", { name: "Riporta dentro" }).click();
    await expect(band).toHaveCount(0);
    await expect(page.locator("[data-hatch]")).toHaveCount(0);
    await expect(fieldOf(page, "Da sinistra")).toHaveValue("105,4");
    await expect(fieldOf(page, "Larghezza")).toHaveValue("101,6");
  });

  test("da due lati li dice tutti e due; senza scelta si dice quanti sono", async ({ page }) => {
    await openWithPhoto(page);
    await fieldOf(page, "Da sinistra").fill("-2");
    await fieldOf(page, "Da sinistra").press("Enter");
    await fieldOf(page, "Dall'alto").fill("1");
    await fieldOf(page, "Dall'alto").press("Enter");
    const band = page.getByRole("alert");
    await expect(band).toContainText("Esce di 5 mm a sinistra e 2 mm in alto, dove la stampante non arriva.");
    await page.mouse.click(150, 500);
    await expect(band).toContainText("Una parte di un elemento non si stampa");
  });

  test("uscendo in alto la fascia passa in fondo, e l'elemento si gira ancora", async ({ page }) => {
    await openWithPhoto(page);
    await fieldOf(page, "Dall'alto").fill("-5");
    await fieldOf(page, "Dall'alto").press("Enter");
    const band = page.getByRole("alert");
    await expect(band).toContainText("Esce di 8 mm in alto");
    const sheet = (await theSheet(page).boundingBox())!;
    expect((await band.boundingBox())!.y).toBeGreaterThan(sheet.y + sheet.height / 2);
    await page.keyboard.down("Shift");
    await drag(page, handle(page, "rotate"), 60, 60);
    await page.mouse.up();
    await page.keyboard.up("Shift");
    expect(await number(page, "Rotazione")).toBeGreaterThan(0);
  });

  test("Ctrl+clic non toglie la scelta", async ({ page }) => {
    await openWithPhoto(page);
    const box = (await elementButton(page).boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 20);
    await page.keyboard.down("Control");
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.up("Control");
    await expect(elementButton(page)).toHaveAttribute("aria-pressed", "true");
  });

  test("Annulla un cambio su un altro foglio porta a vederlo", async ({ page }) => {
    await openWithPhoto(page);
    const strip = sheetStrip(page);
    await strip.getByRole("button", { name: "Foglio", exact: true }).click();
    await composeInput(page).setInputFiles(PHOTO);
    await expect(sheetStage(page).getByText("Foglio 2 di 2, 1 elemento")).toBeVisible();
    await strip.getByRole("button", { name: "Mostra il foglio 1" }).click();
    await expect(sheetStage(page).getByText("Foglio 1 di 2, 1 elemento")).toBeVisible();
    await page.keyboard.press("Meta+z");
    await expect(sheetStage(page).getByText("Foglio 2 di 2", { exact: true })).toBeVisible();
    await expect(page.getByText("Il foglio è vuoto")).toBeVisible();
  });
});
