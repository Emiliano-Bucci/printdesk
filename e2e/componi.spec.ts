// Il foglio da comporre (T7 di docs/plans/composizione-foglio.md): il primo elemento sul foglio vuoto, la colonna dei
// fogli, la carta e il verso.
import {
  composeInput,
  composePanel,
  elementsOf,
  expectDrawn,
  holdCapabilities,
  openCompose,
  paperButton,
  PHOTO,
  placeMm,
  sheetStage,
  sheetStrip,
  sheetThumbs,
  theSheet,
} from "./aiuti/componi";
import { dropPdf, expect, makePdf, test } from "./fixtures";

const PDF = { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(1) };
const undo = "Annulla";
const redo = "Ripeti";

test.describe("componi: primo elemento", () => {
  test("scelto dal riquadro del foglio vuoto, il file compare in mezzo, alla sua misura vera", async ({ page }) => {
    await openCompose(page);
    await expect(composePanel(page).getByText("Metti qualcosa sul foglio per stamparlo.")).toBeVisible();
    await expect(composePanel(page).getByRole("button", { name: "Stampa", exact: true })).toBeDisabled();

    const chooser = page.waitForEvent("filechooser");
    await theSheet(page).getByRole("button", { name: /^Un file/ }).click();
    await (await chooser).setFiles(PHOTO);
    await expectDrawn(page, 1);
    await expect(page.getByText("Il foglio è vuoto")).toHaveCount(0);

    // 400 × 200 pixel a 100 dpi: 101,6 × 50,8 mm, al centro di un A4
    const at = await placeMm(page, "mare.png", 210);
    expect(at.width).toBeCloseTo(101.6, 0);
    expect(at.height).toBeCloseTo(50.8, 0);
    expect(at.x + at.width / 2).toBeCloseTo(105, 0);
    expect(at.y + at.height / 2).toBeCloseTo(148.5, 0);
    // È proprio la foto: rossa in mezzo
    const red = await elementsOf(page)
      .first()
      .evaluate((el) => {
        const c = el as HTMLCanvasElement;
        return [...c.getContext("2d")!.getImageData(c.width / 2, c.height / 2, 1, 1).data];
      });
    expect(red[0]).toBeGreaterThan(180);
    expect(red[1]).toBeLessThan(60);
    // E c'è anche nella miniatura del foglio
    await expect(sheetThumbs(page).first().locator("img")).toBeVisible();
    await expect(sheetStage(page).getByText("Foglio 1 di 1, 1 elemento")).toBeVisible();
    await expect(composePanel(page).getByRole("button", { name: "Stampa il foglio" })).toBeEnabled();
  });

  test("trascinato, un PDF più grande dell'area stampabile entra intero", async ({ page }) => {
    await openCompose(page);
    await dropPdf(page, "relazione.pdf", 1);
    await expectDrawn(page, 1);
    const at = await placeMm(page, "relazione.pdf", 210);
    expect(at.x).toBeGreaterThanOrEqual(2.9);
    expect(at.y).toBeGreaterThanOrEqual(2.9);
    expect(at.x + at.width).toBeLessThanOrEqual(207.1);
    expect(at.y + at.height).toBeLessThanOrEqual(294.1);
    await expect(page.locator("[data-band]")).toHaveCount(0);
  });

  test("Annulla toglie l'elemento, Ripeti lo rimette", async ({ page }) => {
    await openCompose(page);
    const tools = sheetStage(page).getByRole("toolbar");
    await expect(tools.getByRole("button", { name: undo })).toBeDisabled();
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await tools.getByRole("button", { name: undo }).click();
    await expect(page.getByText("Il foglio è vuoto")).toBeVisible();
    await tools.getByRole("button", { name: redo }).click();
    await expectDrawn(page, 1);
    await expect(tools.getByRole("button", { name: redo })).toBeDisabled();
  });

  test("un file che non si apre dice perché, e il foglio resta com'era", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await composeInput(page).setInputFiles({ name: "rotto.pdf", mimeType: "application/pdf", buffer: Buffer.from("non è un pdf") });
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Non riesco ad aprire questo PDF");
    await expect(elementsOf(page)).toHaveCount(1);
    await alert.getByRole("button", { name: "Ho capito" }).click();
    await expect(alert).toHaveCount(0);
  });
});

test.describe("componi: fogli e formato", () => {
  test("i fogli si aggiungono, si scelgono, si spostano e si eliminano", async ({ page }) => {
    await openCompose(page);
    const strip = sheetStrip(page);
    const add = strip.getByRole("button", { name: "Foglio", exact: true });
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    // Con un foglio solo non c'è niente da spostare né da eliminare
    await expect(strip.getByRole("button", { name: /^(Elimina|Sposta) il foglio/ })).toHaveCount(0);

    // Il foglio nuovo è vuoto, e si guarda quello
    await add.click();
    await expect(sheetThumbs(page)).toHaveCount(2);
    await expect(sheetThumbs(page).nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page.getByText("Il foglio è vuoto")).toBeVisible();
    await composeInput(page).setInputFiles(PDF);
    await expect(elementsOf(page)).toHaveCount(1);
    await add.click();
    await expect(sheetStage(page).getByText("Foglio 3 di 3")).toBeVisible();

    // Scelto il primo, si rivede la foto
    await sheetThumbs(page).first().click();
    await expect(theSheet(page).getByRole("img", { name: "mare.png" })).toBeVisible();

    // Da tastiera, con le frecce sulla maniglia: resta scelto lui, al posto 2
    const grip = strip.getByRole("button", { name: "Sposta il foglio 1" });
    await grip.focus();
    await grip.press("ArrowDown");
    await expect(strip.getByRole("button", { name: "Sposta il foglio 2" })).toBeFocused();
    await expect(sheetStage(page).getByText("Foglio 2 di 3, 1 elemento")).toBeVisible();
    await expect(strip.getByText("Foglio 1 spostato al posto 2 di 3: ora è il foglio 2.")).toBeAttached();
    // Trascinandolo, torna primo
    await sheetThumbs(page).nth(1).dragTo(sheetThumbs(page).first());
    await expect(sheetStage(page).getByText("Foglio 1 di 3, 1 elemento")).toBeVisible();

    // Eliminato, si passa a quello dopo; Annulla lo riporta
    await sheetThumbs(page).first().hover();
    await strip.getByRole("button", { name: "Elimina il foglio 1" }).click();
    await expect(sheetThumbs(page)).toHaveCount(2);
    await expect(theSheet(page).getByRole("img", { name: "relazione.pdf" })).toBeVisible();
    await expect(sheetThumbs(page).first()).toBeFocused();
    await sheetStage(page).getByRole("button", { name: undo }).click();
    await expect(sheetThumbs(page)).toHaveCount(3);
    await expect(sheetStage(page).getByText("Foglio 2 di 3, 1 elemento")).toBeVisible();
  });

  test("Orizzontale e un formato più piccolo tengono gli elementi, e dicono se escono", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    const before = await placeMm(page, "mare.png", 210);

    await composePanel(page).getByRole("button", { name: "Orizzontale" }).click();
    const wide = await theSheet(page).boundingBox();
    expect(wide!.width / wide!.height).toBeCloseTo(297 / 210, 1);
    const turned = await placeMm(page, "mare.png", 297);
    expect(turned.x).toBeCloseTo(before.x, 0);
    expect(turned.y).toBeCloseTo(before.y, 0);
    expect(turned.width).toBeCloseTo(before.width, 0);
    await expect(page.locator("[data-band]")).toHaveCount(0);

    await composePanel(page).getByRole("button", { name: "Verticale" }).click();
    await paperButton(page).click();
    await composePanel(page).getByLabel("Formato").selectOption("om_small-photo_100x150mm");
    // La foto resta dov'era, e una parte va fuori
    const band = page.getByRole("alert");
    await expect(band).toContainText("Una parte di un elemento non si stampa");
    const small = await placeMm(page, "mare.png", 100);
    expect(small.x).toBeCloseTo(before.x, 0);
    expect(small.width).toBeCloseTo(before.width, 0);
    // Uscire dai margini non impedisce di stampare
    await expect(composePanel(page).getByRole("button", { name: "Stampa il foglio" })).toBeEnabled();

    await band.getByRole("button", { name: "Riporta dentro" }).click();
    await expect(band).toHaveCount(0);
    const inside = await placeMm(page, "mare.png", 100);
    expect(inside.x).toBeGreaterThanOrEqual(2.8);
    expect(inside.x + inside.width).toBeLessThanOrEqual(97.2);

    // Annulla due volte: prima la foto, poi la carta, anche nel pannello
    const back = sheetStage(page).getByRole("button", { name: undo });
    await back.click();
    await expect(band).toBeVisible();
    await back.click();
    await expect(band).toHaveCount(0);
    await expect(paperButton(page)).toContainText("A4");
    await expect(page.getByText("1 foglio, A4, salvato", { exact: true })).toBeVisible();
    await sheetStage(page).getByRole("button", { name: redo }).click();
    await expect(paperButton(page)).toContainText("10×15");
  });

  test("la carta che arriva tardi vale da sempre: Annulla non la cambia, né qui né per l'editor", async ({ page }) => {
    // L'ultima volta si è scelta la 10×15
    const last = { media: "om_small-photo_100x150mm", mediaType: "stationery", quality: "normal", color: true, copies: 1, borderless: false, duplex: false };
    await page.addInitScript((v) => localStorage.setItem("printdesk.printSettings", v), JSON.stringify(last));
    const arrive = await holdCapabilities(page);
    await openCompose(page, { waiting: true });
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await arrive();
    await expect(paperButton(page)).toContainText("10×15");
    await sheetStage(page).getByRole("button", { name: undo }).click();
    await expect(page.getByText("Il foglio è vuoto")).toBeVisible();
    await expect(paperButton(page)).toContainText("10×15");
    const sheet = await theSheet(page).boundingBox();
    expect(sheet!.height / sheet!.width).toBeCloseTo(1.5, 1);
  });

  test("Annulla dopo Senza bordi riporta anche i margini e il tipo di carta", async ({ page }) => {
    // Il senza bordi c'è solo sul 10 × 15 fotografico lucido: sceglierlo cambia anche la carta
    await openCompose(page, { scenario: "foto-senza-bordi" });
    await expect(paperButton(page)).toContainText("A4, carta comune");
    const none = composePanel(page).getByRole("button", { name: "Senza bordi" });
    await none.click();
    await expect(paperButton(page)).toContainText(/10\s?×\s?15, fotografica lucida/);
    await expect(none).toHaveAttribute("aria-pressed", "true");
    await sheetStage(page).getByRole("button", { name: undo }).click();
    await expect(paperButton(page)).toContainText("A4, carta comune");
    await expect(none).toHaveAttribute("aria-pressed", "false");
  });

  test("tolto da Annulla il foglio che si guarda, resta scelto quello mostrato, anche spostandolo", async ({ page }) => {
    await openCompose(page);
    const strip = sheetStrip(page);
    const add = strip.getByRole("button", { name: "Foglio", exact: true });
    await add.click();
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await add.click();
    await sheetStage(page).getByRole("button", { name: undo }).click();
    await expect(sheetStage(page).getByText("Foglio 2 di 2, 1 elemento")).toBeVisible();
    await strip.getByRole("button", { name: "Sposta il foglio 2" }).press("ArrowUp");
    await expect(sheetStage(page).getByText("Foglio 1 di 2, 1 elemento")).toBeVisible();
  });

  test("con più fogli si dice su quale esce, e compare Fronte e retro", async ({ page }) => {
    await openCompose(page);
    const duplex = composePanel(page).getByRole("switch", { name: "Fronte e retro" });
    await expect(duplex).toHaveCount(0);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await sheetStrip(page).getByRole("button", { name: "Foglio", exact: true }).click();
    await expect(duplex).toBeVisible();
    await expect(composePanel(page).getByRole("button", { name: "Stampa 2 fogli" })).toBeEnabled();
    await paperButton(page).click();
    await composePanel(page).getByLabel("Formato").selectOption("om_small-photo_100x150mm");
    await expect(page.getByRole("alert")).toContainText("sul foglio 1");
    await duplex.click();
    await expect(composePanel(page).getByRole("button", { name: "Stampa i fronti (1° giro)" })).toBeEnabled();
    await expect(composePanel(page).getByText("1 foglio 10×15")).toBeVisible();
  });
});
