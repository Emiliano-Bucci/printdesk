// Ritagliare un elemento sul foglio (T18 di docs/plans/ritaglio-foglio.md): la cornice, il pannello, la tastiera, e
// che quello che resta non si muova e non vada perso. In millimetri lo provano elementCrop.test.ts e componi-resa.
import type { Page } from "@playwright/test";
import type { Rect } from "../src/lib/crop";
import { composeInput, composePanel, expectDrawn, openCompose, placeMm, sheetStage, sheetStrip, sheetThumbs, theSheet } from "./aiuti/componi";
import { choosePhoto, cropHandle, cropPhoto, cropTool, turnPhoto } from "./aiuti/componi-schermate";
import { fotoSegnata } from "./aiuti/salva";
import { docCard, docPanel, expect, expectBackendHealthy, goTo, makePdf, test } from "./fixtures";

const NAME = "foto-mare.jpg";
const element = (page: Page) => theSheet(page).getByRole("button", { name: `Scegli ${NAME}` });
const panelButton = (page: Page, name: string) => composePanel(page).getByRole("button", { name, exact: true });
const layer = (page: Page) => theSheet(page).getByRole("group", { name: `Ritaglio di ${NAME}` });
/** La cornice: il gruppo che la contiene non ha una misura sua */
const frameOf = (page: Page) => layer(page).locator("[data-crop-frame]");
const deselect = async (page: Page) => {
  const sheet = (await theSheet(page).boundingBox())!;
  await page.mouse.click(sheet.x + sheet.width + 20, sheet.y + 40);
  await expect(element(page)).toHaveAttribute("aria-pressed", "false");
};
const field = (page: Page, label: string) => composePanel(page).getByLabel(new RegExp(`^${label},`));
const undo = (page: Page) => sheetStage(page).getByRole("button", { name: "Annulla", exact: true });
const perMm = async (page: Page) => (await theSheet(page).boundingBox())!.width / 210;

/** Larghezza, altezza e posizione dal pannello Elemento */
const measures = (page: Page) => Promise.all(["Larghezza", "Altezza", "Da sinistra", "Dall'alto"].map((l) => field(page, l).inputValue()));
/** Quello che resta, dal pannello del ritaglio */
const kept = async (page: Page) => (await Promise.all(["Larghezza", "Altezza"].map((l) => field(page, l).inputValue()))).map((v) => Number(v.replace(",", ".")));
const write = async (page: Page, label: string, value: string) => {
  await field(page, label).fill(value);
  await field(page, label).press("Enter");
};

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 3 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 3 });
  await page.mouse.up();
}
const middle = async (page: Page, at: string) => {
  const b = (await cropHandle(page, at).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** Il ritaglio salvato nell'archivio, dell'unico elemento */
const savedCrop = (page: Page) =>
  page.evaluate(() => {
    const all = Object.values(window.__e2e.compositions);
    return (all[all.length - 1]?.composition.sheets[0].elements[0] as { crop?: Rect } | undefined)?.crop ?? null;
  });
const near = (value: number, mm: number, px: number) => expect(Math.abs(value - mm)).toBeLessThan(1.5 / px + 0.06);

test("ritaglio: con il mouse", async ({ page }) => {
  await openCompose(page);
  await choosePhoto(page);
  const px = await perMm(page);
  await cropTool(page).click();
  await expect(frameOf(page)).toBeVisible();
  await expect(cropTool(page)).toHaveAttribute("aria-pressed", "true");
  for (const name of ["Aggiungi", "Annulla", "Gira a destra di 90°", "Elimina"]) await expect(sheetStage(page).getByRole("button", { name, exact: true })).toBeDisabled();

  // Un lato, poi un angolo
  await drag(page, await middle(page, "1,0"), -40 * px, 0);
  let [w, h] = await kept(page);
  near(w, 110, px);
  expect(h).toBe(100);
  await drag(page, await middle(page, "-1,-1"), 10 * px, 20 * px);
  [w, h] = await kept(page);
  near(w, 100, px);
  near(h, 80, px);
  // Con Maiuscole le proporzioni restano
  await page.keyboard.down("Shift");
  await drag(page, await middle(page, "1,1"), -20 * px, -2 * px);
  await page.keyboard.up("Shift");
  const [sw, sh] = await kept(page);
  expect(sw).toBeLessThan(w - 2);
  expect(Math.abs(sw / sh - w / h)).toBeLessThan(0.01);

  // La pagina scorre dietro la cornice, che non si muove
  const frame = await page.locator("[data-crop-frame]").boundingBox();
  const under = await placeMm(page, NAME, 210);
  const box = frame!;
  await drag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 5 * px, 3 * px);
  expect(await page.locator("[data-crop-frame]").boundingBox()).toEqual(frame);
  const slid = await placeMm(page, NAME, 210);
  near(slid.x - under.x, 5, px);
  near(slid.y - under.y, 3, px);

  // Un clic fuori non chiude; Esc lascia tutto com'era
  const sheet = (await theSheet(page).boundingBox())!;
  await page.mouse.click(sheet.x + 10, sheet.y + sheet.height - 10);
  await expect(frameOf(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(layer(page)).toHaveCount(0);
  expect(await measures(page)).toEqual(["150", "100", "30", "60"]);

  // Doppio clic, e «Applica»
  await element(page).dblclick();
  await expect(frameOf(page)).toBeVisible();
  await drag(page, await middle(page, "-1,0"), 50 * px, 0);
  await panelButton(page, "Applica").click();
  const [aw, ah, x, y] = (await measures(page)).map((v) => Number(v.replace(",", ".")));
  near(aw, 100, px);
  near(x, 80, px);
  expect([ah, y]).toEqual([100, 60]);
  await expect(composePanel(page)).toContainText("Foto ritagliata, si stampa nitida");
  // «Annulla» del pannello lascia com'era
  await panelButton(page, "Modifica il ritaglio").click();
  await drag(page, await middle(page, "1,0"), -30 * px, 0);
  await panelButton(page, "Annulla").click();
  await expect(field(page, "Larghezza")).toHaveValue(String(aw).replace(".", ","));
  await expectBackendHealthy(page);
});

test("ritaglio: quello che resta non si muove nemmeno a video", async ({ page }) => {
  await openCompose(page);
  const photo = await fotoSegnata(page, NAME, 1200, 800);
  await composeInput(page).setInputFiles(photo);
  await expectDrawn(page, 1);
  await element(page).click();
  await write(page, "Rotazione", "12");
  await deselect(page);
  /** Il centro del segno nero, in pixel del foglio */
  const mark = async () => {
    const shot = (await theSheet(page).screenshot()).toString("base64");
    return page.evaluate(async (b64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const { width, height } = bitmap;
      const ctx = new OffscreenCanvas(width, height).getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, width, height);
      const sum = { x: 0, y: 0, n: 0 };
      for (let i = 0; i < data.length; i += 4) {
        if (Math.max(data[i], data[i + 1], data[i + 2]) > 40) continue;
        sum.x += (i / 4) % width;
        sum.y += Math.floor(i / 4 / width);
        sum.n++;
      }
      return { x: sum.x / sum.n, y: sum.y / sum.n, n: sum.n };
    }, shot);
  };
  const before = await mark();
  expect(before.n).toBeGreaterThan(500);
  await element(page).dblclick();
  for (const at of ["1,0", "0,1"]) {
    await cropHandle(page, at).focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press(at === "1,0" ? "Shift+ArrowLeft" : "Shift+ArrowUp");
  }
  // Un pixel e poco più: a densità 1 Chromium dipinge ogni riquadro sul pixel intero, e quello della parte che resta non
  // comincia dove cominciava quello della pagina. Il posto esatto lo provano elementCrop.test.ts e componi-resa.
  const PIXEL = 1.2;
  // Anche mentre si ritaglia, e poi con l'immagine ridisegnata sulla parte che resta
  const still = async () => {
    const now = await mark();
    return Math.hypot(now.x - before.x, now.y - before.y);
  };
  expect(await still()).toBeLessThan(PIXEL);
  await page.keyboard.press("Enter");
  await deselect(page);
  await expect.poll(() => theSheet(page).locator("canvas").evaluate((c) => c.style.width)).not.toBe("100%");
  expect(await still()).toBeLessThan(PIXEL);
  expect(Math.abs((await mark()).n / before.n - 1)).toBeLessThan(0.05);
});

test("ritaglio: da tastiera", async ({ page }) => {
  await openCompose(page);
  await choosePhoto(page);
  await cropTool(page).focus();
  await page.keyboard.press("Enter");
  await expect(cropHandle(page, "-1,-1")).toBeFocused();
  await expect(cropHandle(page, "-1,-1")).toHaveAccessibleName("Angolo in alto a sinistra");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowDown");
  expect(await kept(page)).toEqual([149, 90]);
  // Con Tab si gira intorno alla cornice, e con Maiuscole+Tab si arriva alla pagina
  for (const at of ["0,-1", "1,-1", "1,0", "1,1", "0,1", "-1,1", "-1,0"]) {
    await page.keyboard.press("Tab");
    await expect(cropHandle(page, at)).toBeFocused();
  }
  await page.keyboard.press("ArrowUp"); // un lato va solo dentro e fuori
  expect(await kept(page)).toEqual([149, 90]);
  // La pagina scorre dietro la cornice, che resta dov'è
  const frame = await frameOf(page).boundingBox();
  await page.locator("[data-crop-page]").focus();
  await page.keyboard.press("ArrowDown");
  expect(await frameOf(page).boundingBox()).toEqual(frame);
  // Canc e ⌘Z non toccano il foglio
  await page.keyboard.press("Delete");
  await page.keyboard.press("Meta+z");
  await expect(frameOf(page)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(layer(page)).toHaveCount(0);
  await expect(element(page)).toBeFocused();
  expect(await measures(page)).toEqual(["149", "90", "31", "70"]);
  await expect.poll(async () => (await savedCrop(page))?.y).toBeCloseTo(0.09, 6);
  // ⌘Z non ha tolto niente nemmeno sotto: uscendo con Esc è tutto come prima di aprire
  await cropTool(page).click();
  await page.keyboard.press("Meta+z");
  await page.keyboard.press("Escape");
  await expect(layer(page)).toHaveCount(0);
  expect(await measures(page)).toEqual(["149", "90", "31", "70"]);

  // Girata di un quarto, i nomi sono quelli che si vedono
  await sheetStage(page).getByRole("button", { name: "Gira a destra di 90°" }).click();
  await cropTool(page).click();
  await expect(cropHandle(page, "-1,-1")).toHaveAccessibleName("Angolo in alto a destra");
  await expect(cropHandle(page, "1,0")).toHaveAccessibleName("Lato in basso");
  await cropHandle(page, "1,0").focus();
  await page.keyboard.press("Shift+ArrowUp");
  expect(await kept(page)).toEqual([139, 90]);
});

test("ritaglio: pannello", async ({ page }) => {
  await openCompose(page);
  await turnPhoto(page);
  await cropTool(page).click();
  await expect(panelButton(page, "Torna alla foto intera")).toBeDisabled();
  const ratio = (name: string) => composePanel(page).getByRole("group", { name: "Proporzioni" }).getByRole("button", { name, exact: true });
  await ratio("1:1").click();
  expect(await kept(page)).toEqual([100, 100]);
  // Con le proporzioni scelte, una misura porta con sé l'altra
  await write(page, "Altezza", "60");
  expect(await kept(page)).toEqual([60, 60]);
  await ratio("Libere").click();
  await write(page, "Larghezza", "900");
  expect(await kept(page)).toEqual([150, 60]);
  await write(page, "Altezza", "1");
  expect(await kept(page)).toEqual([150, 5]);
  await write(page, "Altezza", "90");
  await ratio("10×15").click();
  expect(await kept(page)).toEqual([135, 90]);
  await ratio("Originali").click();
  expect(await kept(page)).toEqual([135, 90]);
  await panelButton(page, "Torna alla foto intera").click();
  expect(await kept(page)).toEqual([150, 100]);
  await expect(ratio("Libere")).toHaveAttribute("aria-pressed", "true");
  // Scritta la misura, un altro Invio applica
  await write(page, "Larghezza", "70");
  await expect(frameOf(page)).toBeVisible();
  await field(page, "Larghezza").press("Enter");
  await expect(layer(page)).toHaveCount(0);
  await expect(field(page, "Larghezza")).toHaveValue("70");
  await expect(field(page, "Rotazione")).toHaveValue("12");
});

test("ritaglio: riaprire, togliere, annullare", async ({ page }) => {
  await openCompose(page);
  await cropPhoto(page, true);
  const cut = ["110", "80", "55", "60"];
  expect(await measures(page)).toEqual(cut);
  await undo(page).click();
  expect(await measures(page)).toEqual(["150", "100", "30", "60"]);
  await sheetStage(page).getByRole("button", { name: "Ripeti", exact: true }).click();
  expect(await measures(page)).toEqual(cut);
  // Si riapre dov'era, e si allarga: la pagina è ancora tutta lì
  await panelButton(page, "Modifica il ritaglio").click();
  expect(await kept(page)).toEqual([110, 80]);
  await cropHandle(page, "0,1").focus();
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Enter");
  expect(await measures(page)).toEqual(["110", "90", "55", "60"]);
  await panelButton(page, "Togli il ritaglio").click();
  expect(await measures(page)).toEqual(["150", "100", "30", "60"]);
  await expect(panelButton(page, "Modifica il ritaglio")).toHaveCount(0);
  // Applicare senza aver tagliato niente non è un passo
  await undo(page).click(); // torna il ritaglio
  const redo = sheetStage(page).getByRole("button", { name: "Ripeti", exact: true });
  await cropTool(page).click();
  await panelButton(page, "Applica").click();
  await expect(redo).toBeEnabled();
  // E nemmeno tagliare e tornare alla foto intera
  for (let i = 0; i < 2; i++) await undo(page).click();
  expect(await measures(page)).toEqual(["150", "100", "30", "60"]);
  await cropTool(page).click();
  await composePanel(page).getByRole("button", { name: "1:1", exact: true }).click();
  await panelButton(page, "Torna alla foto intera").click();
  await panelButton(page, "Applica").click();
  await expect(layer(page)).toHaveCount(0);
  await expect(redo).toBeEnabled();
});

test("ritaglio: non si perde", async ({ page }) => {
  await openCompose(page);
  await choosePhoto(page);
  await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
  await sheetThumbs(page).first().click();
  await element(page).click();
  await cropTool(page).click();
  await write(page, "Larghezza", "120");
  // Passando a un altro foglio
  await sheetThumbs(page).nth(1).click();
  await expect(layer(page)).toHaveCount(0);
  await expect.poll(async () => (await savedCrop(page))?.width).toBeCloseTo(0.8, 6);
  // Chiudendo: si applica e si salva
  await sheetThumbs(page).first().click();
  await element(page).click();
  await panelButton(page, "Modifica il ritaglio").click();
  await write(page, "Altezza", "50");
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recenti" })).toBeVisible();
  expect(await savedCrop(page)).toEqual({ x: 0, y: 0, width: expect.closeTo(0.8, 6), height: expect.closeTo(0.5, 6) });
  await expectBackendHealthy(page);
});

test("ritaglio: chiudendo subito dopo aver trascinato non si perde", async ({ page }) => {
  await openCompose(page);
  await choosePhoto(page);
  const px = await perMm(page);
  await cropTool(page).click();
  await drag(page, await middle(page, "1,0"), -50 * px, 0);
  const [width] = await kept(page);
  near(width, 100, px);
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Recenti" })).toBeVisible();
  expect((await savedCrop(page))?.width).toBeCloseTo(width / 150, 3);
});

test("componi: ritaglio salvato", async ({ page }) => {
  await openCompose(page);
  await cropPhoto(page, true);
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
  await goTo(page, "Documenti");
  await docCard(page, "Foglio senza titolo").click();
  await docPanel(page).getByRole("button", { name: "Apri" }).click();
  await expectDrawn(page, 1);
  await element(page).click();
  expect(await measures(page)).toEqual(["110", "80", "55", "60"]);
  await panelButton(page, "Togli il ritaglio").click();
  expect(await measures(page)).toEqual(["150", "100", "30", "60"]);
});

test("ritaglio: nitidezza", async ({ page }) => {
  await openCompose(page);
  // 1500 × 1000 pixel a 150 × 100 mm sono 254 dpi: contano quelli che restano, non quelli del file
  await cropPhoto(page, true);
  await expect(composePanel(page)).toContainText("Foto ritagliata, si stampa nitida");
  await write(page, "Larghezza", "205");
  await expect(composePanel(page)).toContainText("Foto ritagliata, così grande si stampa sgranata");
  // Una pagina di un PDF
  await page.keyboard.press("Escape");
  await composeInput(page).setInputFiles({ name: "uno.pdf", mimeType: "application/pdf", buffer: makePdf(1) });
  await expectDrawn(page, 2);
  await theSheet(page).getByRole("button", { name: "Scegli uno.pdf" }).focus();
  await cropTool(page).click();
  await expect(panelButton(page, "Torna alla pagina intera")).toBeVisible();
  await write(page, "Altezza", "40");
  await panelButton(page, "Applica").click();
  await expect(composePanel(page)).toContainText("PDF, una pagina, ritagliata");
});
