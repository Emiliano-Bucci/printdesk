// T9: aggiungere pagine di un PDF e documenti salvati al foglio da comporre.
import {
  addButton,
  addFrom,
  composeInput,
  documentsDialog,
  elementsOf,
  expectDrawn,
  makePng,
  openCompose,
  pagesDialog,
  PHOTO,
  sheetStage,
  sheetThumbs,
  theSheet,
} from "./aiuti/componi";
import type { Page } from "@playwright/test";
import { expect, makePdf, test } from "./fixtures";

const pdf = (name: string, pages: number) => ({ name, mimeType: "application/pdf", buffer: makePdf(pages) });
const pageBox = (page: Page, n: number) => pagesDialog(page).getByRole("checkbox", { name: `Pagina ${n}`, exact: true });
const confirm = (page: Page, name: string | RegExp) => pagesDialog(page).getByRole("button", { name, exact: true }).click();
const undo = (page: Page) => sheetStage(page).getByRole("button", { name: "Annulla", exact: true });

/** Nessun elemento ne copre un altro, e stanno tutti sul foglio */
async function expectApart(page: Page) {
  const sheet = (await theSheet(page).boundingBox())!;
  const boxes = await elementsOf(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  boxes.forEach((a, i) => {
    expect(a.x).toBeGreaterThanOrEqual(sheet.x - 0.5);
    expect(a.y).toBeGreaterThanOrEqual(sheet.y - 0.5);
    expect(a.right).toBeLessThanOrEqual(sheet.x + sheet.width + 0.5);
    expect(a.bottom).toBeLessThanOrEqual(sheet.y + sheet.height + 0.5);
    for (const b of boxes.slice(0, i)) {
      const apart = a.right <= b.x + 0.5 || b.right <= a.x + 0.5 || a.bottom <= b.y + 0.5 || b.bottom <= a.y + 0.5;
      expect(apart).toBe(true);
    }
  });
}

test.describe("componi: pagine di un PDF", () => {
  test("le pagine scelte vanno insieme sul foglio, senza coprirsi, e si annullano in un passo", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(pdf("ricette.pdf", 6));
    await expect(pagesDialog(page)).toContainText("ricette.pdf, 6 pagine");
    await expect(pagesDialog(page).getByRole("button", { name: "Metti sul foglio" })).toBeDisabled();
    await expect(elementsOf(page)).toHaveCount(0);
    await pageBox(page, 2).click();
    await pageBox(page, 5).click();
    await expect(pageBox(page, 5)).toBeChecked();
    await expect(pagesDialog(page)).toContainText("2 pagine scelte su 6");
    await confirm(page, "Metti 2 pagine");
    await expect(pagesDialog(page)).toHaveCount(0);
    await expectDrawn(page, 2);
    await expect(elementsOf(page).nth(0)).toHaveAccessibleName("ricette.pdf, pagina 2");
    await expect(elementsOf(page).nth(1)).toHaveAccessibleName("ricette.pdf, pagina 5");
    await expectApart(page);
    await expect(sheetThumbs(page)).toHaveCount(1);
    await expect(theSheet(page)).toBeFocused();
    await undo(page).click();
    await expect(elementsOf(page)).toHaveCount(0);
  });

  test("una per foglio: la prima su quello vuoto, le altre su fogli nuovi", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(pdf("ricette.pdf", 4));
    await pageBox(page, 1).click();
    // Con Maiuscole si sceglie tutto quello che sta in mezzo
    await pageBox(page, 3).click({ modifiers: ["Shift"] });
    await expect(pageBox(page, 2)).toBeChecked();
    await pagesDialog(page).getByRole("button", { name: "Una per foglio" }).click();
    await confirm(page, "Metti 3 pagine");
    await expect(sheetThumbs(page)).toHaveCount(3);
    for (const n of [1, 2, 3]) {
      await sheetThumbs(page).nth(n - 1).click();
      await expect(elementsOf(page)).toHaveCount(1);
      await expect(elementsOf(page)).toHaveAccessibleName(`ricette.pdf, pagina ${n}`);
    }
    await undo(page).click();
    await expect(sheetThumbs(page)).toHaveCount(1);

    // Da un foglio già pieno vanno su quelli dopo, e si guarda il primo
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await composeInput(page).setInputFiles(pdf("libro.pdf", 100));
    await expect(pagesDialog(page)).toBeFocused();
    await page.keyboard.press("Meta+a");
    await pagesDialog(page).getByRole("button", { name: "Una per foglio" }).click();
    await expect(pagesDialog(page)).toContainText("Una per foglio ce ne stanno ancora 99");
    await expect(pagesDialog(page).getByRole("button", { name: "Metti 100 pagine" })).toBeDisabled();
    await pageBox(page, 1).click();
    await pageBox(page, 98).click({ modifiers: ["Shift"] });
    await confirm(page, "Metti 2 pagine");
    await expect(sheetThumbs(page)).toHaveCount(3);
    await expect(sheetStage(page).getByText("Foglio 2 di 3")).toBeVisible();
  });

  test("un file di una pagina entra senza domande, accanto a quello che c'è", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(pdf("lettera.pdf", 1));
    await expectDrawn(page, 1);
    await expect(pagesDialog(page)).toHaveCount(0);
    await undo(page).click();
    await composeInput(page).setInputFiles([PHOTO, { ...PHOTO, name: "monte.png" }]);
    await expectDrawn(page, 2);
    await expectApart(page);
    await composeInput(page).setInputFiles({ ...PHOTO, name: "lago.png", buffer: makePng(400, 100) });
    await expectDrawn(page, 3);
    await expectApart(page);
  });

  test("da più file si sceglie insieme: quelli di una pagina sono già scelti", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles([PHOTO, pdf("ricette.pdf", 3)]);
    await expect(pagesDialog(page)).toContainText("2 file, 4 pagine");
    await expect(pagesDialog(page).getByRole("checkbox", { name: "Pagina 1, mare.png" })).toBeChecked();
    await expect(pagesDialog(page).getByRole("checkbox", { checked: true })).toHaveCount(1);
    await page.keyboard.press("Meta+a");
    await confirm(page, "Metti 4 pagine");
    await expectDrawn(page, 4);
    await expectApart(page);
  });

  test("Annulla ed Esc lasciano il foglio com'era; il fuoco resta nella finestra e torna ad Aggiungi", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(pdf("ricette.pdf", 2));
    await expect(pagesDialog(page)).toBeFocused();
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press("Tab");
      expect(await pagesDialog(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(pagesDialog(page)).toHaveCount(0);
    await expect(addButton(page)).toBeFocused();
    await expect(elementsOf(page)).toHaveCount(0);
    await expect(undo(page)).toBeDisabled();
    // Si può ricominciare
    await composeInput(page).setInputFiles(pdf("ricette.pdf", 2));
    await pagesDialog(page).getByRole("button", { name: "Annulla" }).click();
    await expect(addButton(page)).toBeEnabled();
  });
});

test.describe("componi: documenti ed errori", () => {
  test("il menu Aggiungi si usa da tastiera e apre la scelta del file", async ({ page }) => {
    await openCompose(page);
    await addButton(page).focus();
    await page.keyboard.press("ArrowDown");
    const items = page.getByRole("menuitem");
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(items.nth(2)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(items).toHaveCount(0);
    await expect(addButton(page)).toBeFocused();
    // ⌘O chiude il menu e apre la scelta del file
    await addButton(page).click();
    const byKeys = page.waitForEvent("filechooser");
    await page.keyboard.press("Meta+o");
    await byKeys;
    await expect(items).toHaveCount(0);
    await addButton(page).click();
    await page.mouse.click(300, 600);
    await expect(items).toHaveCount(0);
    const chooser = page.waitForEvent("filechooser");
    await addFrom(page, "Un file");
    await (await chooser).setFiles(PHOTO);
    await expectDrawn(page, 1);
  });

  test("un documento si cerca per nome e va sul foglio, scansione o stampa", async ({ page }) => {
    await openCompose(page, { scenario: "documenti-stampe" });
    // Nello scenario le copie delle stampe sono vuote
    await page.evaluate((bytes) => {
      for (const print of Object.values(window.__e2e.prints)) if (print.fileName.endsWith(".pdf")) print.file = new Uint8Array(bytes);
    }, [...makePdf(1)]);
    await addFrom(page, "Un documento");
    const dialog = documentsDialog(page);
    await dialog.getByLabel("Cerca per nome").fill("certificato");
    await expect(dialog.getByRole("group", { name: "Documenti" }).getByRole("button")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expectDrawn(page, 1);
    await expect(elementsOf(page)).toHaveAccessibleName("Certificato medico.pdf");

    await addFrom(page, "Un documento");
    await dialog.getByLabel("Cerca per nome").fill("modulo-firmato");
    await dialog.getByRole("button", { name: /^modulo-firmato/ }).dblclick();
    await expectDrawn(page, 2);

    // Nessun risultato
    await addFrom(page, "Un documento");
    await dialog.getByLabel("Cerca per nome").fill("zzz");
    await expect(dialog.getByRole("status")).toHaveText("Nessun documento con «zzz» nel nome.");
    await expect(dialog.getByRole("button", { name: "Metti sul foglio" })).toBeDisabled();
  });

  test("di un documento con più pagine si sceglie quali, anche se sono foto separate", async ({ page }) => {
    await openCompose(page, { scenario: "documenti" });
    await theSheet(page).getByRole("button", { name: /^Un documento/ }).click();
    await documentsDialog(page).getByRole("button", { name: /^Ricetta nonna/ }).dblclick();
    await expect(pagesDialog(page)).toContainText("Ricetta nonna, 2 pagine");
    // Ogni foto è un file di una pagina: i numeri vanno avanti lo stesso
    await expect(pagesDialog(page).getByRole("checkbox")).toHaveText(["1", "2"]);
    await expect(pagesDialog(page)).toBeFocused();
    await page.keyboard.press("Meta+a");
    await confirm(page, "Metti 2 pagine");
    await expectDrawn(page, 2);
  });

  test("un documento che non c'è più, un PDF rotto o con troppe pagine: si dice perché e il foglio resta com'era", async ({ page }) => {
    await openCompose(page, { scenario: "documenti" });
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    const said = page.getByRole("alert");
    const same = async () => {
      await expect(elementsOf(page)).toHaveCount(1);
      await said.getByRole("button", { name: "Ho capito" }).click();
      await expect(said).toHaveCount(0);
    };
    await page.evaluate(() => window.__e2e.missingFiles.push(...window.__e2e.archive.map((e) => e.id)));
    await addFrom(page, "Un documento");
    await documentsDialog(page).getByRole("button", { name: /^Certificato medico/ }).dblclick();
    await expect(said).toContainText("Il file non c'è più");
    await same();
    await composeInput(page).setInputFiles({ name: "rotto.pdf", mimeType: "application/pdf", buffer: Buffer.from("non sono un pdf") });
    await expect(said).toContainText("Non riesco ad aprire questo PDF");
    await same();
    // Protetto: con la password vuota non si apre
    const locked = makePdf(1).toString("latin1").replace("/Root", `/Encrypt << /Filter /Standard /V 1 /R 2 /O <${"11".repeat(32)}> /U <${"22".repeat(32)}> /P -4 >> /ID [<${"33".repeat(16)}> <${"33".repeat(16)}>] /Root`);
    await composeInput(page).setInputFiles({ name: "segreto.pdf", mimeType: "application/pdf", buffer: Buffer.from(locked, "latin1") });
    await expect(said).toContainText("Questo PDF è protetto da password");
    await same();
    await composeInput(page).setInputFiles(pdf("libro.pdf", 101));
    await expect(said).toContainText("101 pagine");
    await same();
    // E si può ancora aggiungere
    await composeInput(page).setInputFiles({ ...PHOTO, name: "monte.png" });
    await expectDrawn(page, 2);
  });
});
