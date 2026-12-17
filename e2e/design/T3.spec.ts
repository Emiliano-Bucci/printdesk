// T3/AC7: il pannello del ritaglio contro l'artboard 05-ritaglio
// (design/proposte-ux/b3-editor-ritaglio.html, .win 1120×720).
//
// Il riferimento è il PNG esportato con `design.export` di .claude/flow.json
// (scripts/design-snap.mjs, board b3-editor-ritaglio), salvato qui accanto:
// 05-ritaglio.png. Non si rigenera dall'app, e lo snapshot di confronto si
// ritaglia da lui a ogni giro, così --update-snapshots non lo può adattare
// all'implementazione.
//
// Si confronta il pannello a destra "Ritaglia e raddrizza", largo 340 px come
// nell'artboard, dal titolo alla riga di Ripristina e Applica. Con il
// documento aperto la barra laterale è quella stretta da 84 px, come
// nell'artboard: il pannello sta al bordo destro della finestra. Il resto
// (il foglio, la riga dei bordi, la colonna delle pagine) resta fuori.
//
// L'app nello stato dell'artboard: l'editor con e2e/crop/foglio-storto.jpg (un
// foglio di 208 × 295 mm ruotato di 2,2°, a 300 dpi) e il ritaglio aperto, con
// i bordi trovati.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, openPrint, settle, test } from "../fixtures";

const REFERENCE = fileURLToPath(new URL("./05-ritaglio.png", import.meta.url));
const SNAPSHOT = "05-ritaglio-pannello.png";
/** Tolleranza dell'AC (0,5%) e soglia per pixel di design.threshold */
const MAX_DIFF_PIXEL_RATIO = 0.005;
const THRESHOLD = 0.1;
/** Il pannello .panel nell'artboard: 340 px al bordo destro, sotto l'intestazione di 60 px */
const DESIGN_PANEL = { x: 780, y: 60, width: 340, height: 660 };
/**
 * Nell'artboard: il contenuto del pannello (780 + 1 di bordo + 20 di margine,
 * 299 px di larghezza) dal titolo h3 (y 78) alla fine della riga .acts di
 * Ripristina e Applica (656 + 44)
 */
const DESIGN_CONTENT = { x: 801, y: 78, width: 299, height: 622 };

test("05-ritaglio: pannello Ritaglia e raddrizza, dal titolo a Ripristina e Applica", async ({ page, browser }) => {
  // Il ritaglio del riferimento: il PNG mostrato 1:1 e fotografato nella stessa area
  const ref = await browser.newPage({ viewport: { width: 1120, height: 720 }, deviceScaleFactor: 1 });
  const png = readFileSync(REFERENCE).toString("base64");
  await ref.setContent(`<style>html,body{margin:0}img{display:block}</style><img src="data:image/png;base64,${png}">`);
  await ref.locator("img").evaluate((img: HTMLImageElement) => img.decode());
  const expected = await ref.screenshot({ clip: DESIGN_CONTENT, animations: "disabled" });
  await ref.close();
  const snapshot = test.info().snapshotPath(SNAPSHOT);
  mkdirSync(path.dirname(snapshot), { recursive: true });
  writeFileSync(snapshot, expected);

  // L'editor con la scansione storta, poi Ritaglia: i bordi trovati
  const file = { name: "foglio.jpg", mimeType: "image/jpeg", buffer: readFileSync(new URL("../crop/foglio-storto.jpg", import.meta.url)) };
  await openPrint(page, { file });
  const crop = page.getByRole("toolbar", { name: "Pagina sul foglio" }).getByRole("button", { name: "Ritaglia" });
  await expect(crop).toBeEnabled();
  await crop.click();
  const heading = page.getByRole("heading", { name: "Ritaglia e raddrizza" });
  await expect(heading).toBeVisible();
  await expect(page.getByText(/^Bordi del foglio trovati e raddrizzati di \d+,\d°: controlla e applica$/)).toBeVisible({ timeout: 10_000 });
  const panel = page.getByRole("complementary").filter({ has: heading });
  await page.mouse.move(0, 0);
  await settle(page);

  // Il pannello ha la misura e il posto dell'artboard
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  const round = (b: { x: number; y: number; width: number; height: number }) => ({
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height),
  });
  expect(round(box!)).toEqual(DESIGN_PANEL);
  // Dal titolo ad Applica: stessa altezza di partenza e di arrivo
  const title = await heading.boundingBox();
  const apply = await panel.getByRole("button", { name: "Applica" }).boundingBox();
  expect(title).not.toBeNull();
  expect(apply).not.toBeNull();
  expect({ x: Math.round(title!.x), y: Math.round(title!.y), bottom: Math.round(apply!.y + apply!.height) }).toEqual({
    x: DESIGN_CONTENT.x,
    y: DESIGN_CONTENT.y,
    bottom: DESIGN_CONTENT.y + DESIGN_CONTENT.height,
  });

  const actual = await page.screenshot({ clip: DESIGN_CONTENT, animations: "disabled", caret: "hide" });
  expect(actual).toMatchSnapshot(SNAPSHOT, { maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO, threshold: THRESHOLD });
});
