// T10: aggiungere una scansione al foglio da comporre, dal vetro e dall'alimentatore.
import type { Page } from "@playwright/test";
import {
  addButton,
  addFrom,
  composeInput,
  composePanel,
  elementsOf,
  expectDrawn,
  openCompose,
  openScan,
  PHOTO,
  placeScan,
  putOnGlass,
  scanDialog,
  scanNow,
  scanSwitch,
  sheetStage,
  sheetThumbs,
  theSheet,
} from "./aiuti/componi";
import { backend, expect, test } from "./fixtures";

const said = (page: Page) => scanDialog(page).getByRole("status").filter({ hasText: "Scansione fatta" });
const alert = (page: Page) => scanDialog(page).getByRole("alert");
const undo = (page: Page) => sheetStage(page).getByRole("button", { name: "Annulla", exact: true });
const stop = (page: Page) => scanDialog(page).getByRole("button", { name: "Ferma la scansione" });
const from = (page: Page, name: "Vetro" | "Alimentatore") => scanDialog(page).getByRole("button", { name, exact: true }).click();

/** Le misure dell'elemento nel pannello, in millimetri */
async function sizeOf(page: Page, name: string) {
  await theSheet(page).getByRole("button", { name: `Scegli ${name}` }).click();
  const read = async (label: string) => Number((await composePanel(page).getByLabel(new RegExp(`^${label},`)).inputValue()).replace(",", "."));
  return { width: await read("Larghezza"), height: await read("Altezza") };
}

const near = (size: { width: number; height: number }, width: number, height: number) => {
  expect(Math.abs(size.width - width)).toBeLessThanOrEqual(1);
  expect(Math.abs(size.height - height)).toBeLessThanOrEqual(1);
};

test.describe("componi: scansione", () => {
  test("dal vetro arriva ritagliata, raddrizzata e alla sua misura vera", async ({ page }) => {
    await openCompose(page);
    await openScan(page);
    await expect(scanDialog(page)).toContainText("Finisce sul foglio 1");
    await putOnGlass(page, [{ width: 119, height: 166, cx: 80, cy: 110, angle: 3 }]);
    await scanNow(page).click();
    await expect(said(page)).toContainText("Bordi trovati: va sul foglio alla sua misura vera.");
    const [scan] = await backend(page, "scans");
    expect(scan).toMatchObject({ settings: { source: "platen", resolution: 300, color: "color" }, keep: "temp" });
    // Il foglio non cambia finché non si mette
    await expect(elementsOf(page)).toHaveCount(0);
    await expect(scanSwitch(page, "Ritaglia ai bordi")).toBeChecked();
    await placeScan(page).click();
    await expect(scanDialog(page)).toHaveCount(0);
    await expectDrawn(page, 1);
    await expect(elementsOf(page)).toHaveAccessibleName("Scansione.jpg");
    near(await sizeOf(page, "Scansione.jpg"), 119, 166);
    // Negli angoli c'è il foglio, non il vetro grigio: il raddrizzamento è nel verso giusto
    const corners = await elementsOf(page).evaluate((el) => {
      const c = el as HTMLCanvasElement;
      const ctx = c.getContext("2d")!;
      const at = (x: number, y: number) => ctx.getImageData(Math.floor(x * c.width), Math.floor(y * c.height), 1, 1).data[2];
      return [at(0.02, 0.02), at(0.98, 0.02), at(0.02, 0.98), at(0.98, 0.98)];
    });
    for (const blue of corners) expect(blue).toBeGreaterThan(225);
    // Di suo non finisce in Documenti
    expect(await backend(page, "savedPages")).toHaveLength(0);
    await undo(page).click();
    await expect(elementsOf(page)).toHaveCount(0);
  });

  test("senza bordi trovati arriva intera, e lo dice", async ({ page }) => {
    await openCompose(page);
    await openScan(page);
    await putOnGlass(page, [null]);
    await scanNow(page).click();
    await expect(said(page)).toContainText("Bordi non trovati: va sul foglio tutto il vetro.");
    await expect(scanSwitch(page, "Ritaglia ai bordi")).toBeDisabled();
    await expect(scanDialog(page)).toContainText("210 × 290 mm");
    await placeScan(page).click();
    await expectDrawn(page, 1);
    // 210 × 290 mm nei 204 × 291 che si stampano
    near(await sizeOf(page, "Scansione.jpg"), 204, 281.7);
  });

  test("senza ritaglio va tutto il vetro; con «Tieni in Documenti» si salva anche lì", async ({ page }) => {
    await openCompose(page);
    await openScan(page);
    await putOnGlass(page, [{ width: 119, height: 166, cx: 80, cy: 110 }]);
    await scanNow(page).click();
    await expect(said(page)).toContainText("Bordi trovati");
    await expect(scanDialog(page)).toContainText("119 × 166 mm");
    await scanSwitch(page, "Ritaglia ai bordi").click();
    await expect(said(page)).toContainText("Va sul foglio tutto il vetro.");
    await expect(scanDialog(page)).toContainText("210 × 290 mm");
    await scanSwitch(page, "Tieni in Documenti").click();

    // Se non si salva, lo dice e non mette niente: si può riprovare
    await page.evaluate(() => (window.__e2e.savePagesError = { kind: "archive", message: "il disco è pieno" }));
    await placeScan(page).click();
    await expect(alert(page)).toContainText("Non ho salvato in Documenti: il disco è pieno.");
    await expect(elementsOf(page)).toHaveCount(0);
    await page.evaluate(() => (window.__e2e.savePagesError = null));
    await placeScan(page).click();
    await expect(scanDialog(page)).toHaveCount(0);
    await expectDrawn(page, 1);
    expect(await backend(page, "savedPages")).toHaveLength(1);
  });

  test("con il ritaglio in Documenti va la pagina ritagliata, alla sua misura", async ({ page }) => {
    await openCompose(page);
    await openScan(page);
    await putOnGlass(page, [{ width: 119, height: 166, cx: 80, cy: 110, angle: 2 }]);
    await scanNow(page).click();
    await expect(said(page)).toContainText("Bordi trovati");
    await scanSwitch(page, "Tieni in Documenti").click();
    await placeScan(page).click();
    await expectDrawn(page, 1);
    const [{ dpi, pages }] = await backend(page, "savedPages");
    expect(pages).toHaveLength(1);
    near({ width: (pages[0].width / dpi) * 25.4, height: (pages[0].height / dpi) * 25.4 }, 119, 166);
  });

  test("accanto a una foto resta alla sua misura vera", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(PHOTO);
    await expectDrawn(page, 1);
    await openScan(page);
    await putOnGlass(page, [{ width: 119, height: 166, cx: 80, cy: 110 }]);
    await scanNow(page).click();
    await expect(said(page)).toContainText("Bordi trovati");
    await placeScan(page).click();
    await expectDrawn(page, 2);
    near(await sizeOf(page, "Scansione.jpg"), 119, 166);
  });
});

test.describe("componi: alimentatore e annulla", () => {
  test("dall'alimentatore ogni pagina diventa un elemento, insieme o una per foglio", async ({ page }) => {
    await openCompose(page);
    await openScan(page);
    await from(page, "Alimentatore");
    await expect(scanDialog(page).getByText("Fogli pronti nell'alimentatore.")).toBeVisible();
    await expect(scanSwitch(page, "Ritaglia ai bordi")).toHaveCount(0);
    await scanNow(page).click();
    await expect(said(page)).toContainText("3 pagine: ognuna diventa un elemento.");
    await placeScan(page).click();
    await expectDrawn(page, 3);
    await expect(elementsOf(page).first()).toHaveAccessibleName("Scansione, pagina 1.jpg");
    await undo(page).click();
    await expect(elementsOf(page)).toHaveCount(0);

    await openScan(page);
    await from(page, "Alimentatore");
    await scanNow(page).click();
    await scanDialog(page).getByRole("button", { name: "Una per foglio" }).click();
    await placeScan(page).click();
    await expect(sheetThumbs(page)).toHaveCount(3);
    await expectDrawn(page, 1);
  });

  test("più di 20 fogli dall'alimentatore entrano tutti", async ({ page }) => {
    await openCompose(page, { scenario: "alimentatore-40-fogli" });
    await openScan(page);
    await from(page, "Alimentatore");
    await scanNow(page).click();
    await expect(said(page)).toContainText("ognuna diventa un elemento", { timeout: 40_000 });
    const pages = Number((await said(page).innerText()).match(/(\d+) pagine/)![1]);
    expect(pages).toBeGreaterThan(20);
    await scanDialog(page).getByRole("button", { name: "Una per foglio" }).click();
    await placeScan(page).click();
    await expect(sheetThumbs(page)).toHaveCount(pages, { timeout: 15_000 });
  });

  test("se i file diventano troppi lo dice prima di chiudere, e la scansione si può tenere", async ({ page }) => {
    await openCompose(page);
    await composeInput(page).setInputFiles(Array.from({ length: 99 }, (_, i) => ({ ...PHOTO, name: `foto ${i}.png` })));
    await expectDrawn(page, 99);
    await openScan(page);
    await from(page, "Alimentatore");
    await scanNow(page).click();
    await expect(said(page)).toBeVisible();
    await placeScan(page).click();
    await expect(scanDialog(page).getByText("Sono 102 file: PrintDesk ne apre al massimo 100 insieme.")).toBeVisible();
    await scanSwitch(page, "Tieni in Documenti").click();
    await placeScan(page).click();
    await expect(scanDialog(page).getByText("La scansione è in Documenti.")).toBeVisible();
    // Riprovando non se ne salva un'altra copia
    await placeScan(page).click();
    await expect(scanDialog(page).getByText("La scansione è in Documenti.")).toBeVisible();
    expect(await backend(page, "savedPages")).toHaveLength(1);
    await expect(elementsOf(page)).toHaveCount(99);
  });

  test("fermare la scansione, un errore o Annulla non cambiano il foglio", async ({ page }) => {
    await openCompose(page);
    await openScan(page);
    await scanNow(page).click();
    await expect(stop(page)).toBeEnabled();
    await page.keyboard.press("Escape");
    // Fermata: si torna alle scelte, senza errori
    await expect(scanNow(page)).toBeEnabled();
    await expect(alert(page)).toHaveCount(0);
    expect(await scanDialog(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);

    await page.evaluate(() => (window.__e2e.scanSaveError = { kind: "unreachable", message: "tempo scaduto" }));
    await scanNow(page).click();
    await expect(alert(page)).toContainText("Lo scanner non risponde.");
    await page.evaluate(() => (window.__e2e.scanSaveError = null));

    // Un errore nel rifarla non butta quella che c'è
    await putOnGlass(page, [{ width: 119, height: 166, cx: 80, cy: 110 }]);
    await scanNow(page).click();
    await expect(said(page)).toContainText("Bordi trovati");
    await scanDialog(page).getByRole("button", { name: "Scansiona di nuovo" }).click();
    await stop(page).click();
    await expect(said(page)).toContainText("Bordi trovati");
    await page.keyboard.press("Escape");
    await expect(scanDialog(page)).toHaveCount(0);
    await expect(addButton(page)).toBeFocused();
    await expect(elementsOf(page)).toHaveCount(0);
    await expect(undo(page)).toBeDisabled();
  });

  test("se lo scanner non si trova lo dice, e si può cercare di nuovo", async ({ page }) => {
    await openCompose(page, { scenario: "scanner-assente" });
    await addFrom(page, "Una scansione");
    await expect(alert(page)).toContainText("Non trovo lo scanner.");
    const searches = async () => (await backend(page, "calls")).filter((c) => c.cmd === "find_scanner").length;
    const before = await searches();
    await scanDialog(page).getByRole("button", { name: "Cerca di nuovo" }).click();
    // Mentre cerca non dice che manca
    await expect(alert(page)).toHaveCount(0);
    await expect(scanNow(page)).toBeDisabled();
    await expect(alert(page)).toContainText("Non trovo lo scanner.");
    expect(await searches()).toBe(before + 1);
  });

  test("con l'alimentatore vuoto non parte; un inceppamento tiene le pagine arrivate e lo dice", async ({ page }) => {
    await openCompose(page, { scenario: "alimentatore-vuoto" });
    await openScan(page);
    await from(page, "Alimentatore");
    await expect(scanDialog(page).getByText("L'alimentatore è vuoto")).toBeVisible();
    await expect(scanNow(page)).toBeDisabled();
    await from(page, "Vetro");
    await expect(scanNow(page)).toBeEnabled();

    await openCompose(page, { scenario: "alimentatore-inceppato" });
    await addFrom(page, "Una scansione");
    await from(page, "Alimentatore");
    await scanNow(page).click();
    await expect(scanDialog(page).getByText(/^Sono arrivate \d+ pagine, poi lo scanner si è fermato:/)).toBeVisible();
    await placeScan(page).click();
    await expect(scanDialog(page)).toHaveCount(0);
    await expect.poll(() => elementsOf(page).count()).toBeGreaterThan(1);
  });
});
