// T1/AC7: la pagina Documenti contro l'artboard 08-documenti
// (design/proposte-ux/b6-documenti.html, .win 1120×720).
//
// Il riferimento è il PNG esportato con `design.export` di .claude/flow.json
// (scripts/design-snap.mjs), salvato qui accanto: 08-documenti.png. Non si
// rigenera dall'app, e lo snapshot di confronto si ritaglia da lui a ogni
// giro, così --update-snapshots non lo può adattare all'implementazione.
//
// Si confronta la barra della lista (titolo e campo di ricerca), dal bordo
// sinistro al bordo destro della lista: barra laterale e semafori restano
// fuori (nel browser i semafori non ci sono e la barra dell'app è di 256 px
// invece di 232), il resto dell'artboard (stampe, Ristampa, spazio occupato)
// arriva con la seconda parte del lotto 5.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ARCHIVE_24 } from "../../src/e2e/scenarios";
import { expect, openSection, settle, test } from "../fixtures";

const REFERENCE = fileURLToPath(new URL("./08-documenti.png", import.meta.url));
const SNAPSHOT = "08-documenti.png";
/** Tolleranza dell'AC (0,5%) e soglia per pixel di design.threshold */
const MAX_DIFF_PIXEL_RATIO = 0.005;
const THRESHOLD = 0.1;
/** La barra della lista nell'artboard: .tb dentro .list (232 + 28 px dal bordo, 50 px dall'alto) */
const DESIGN_BAR = { x: 260, y: 50, width: 538, height: 40 };

test("08-documenti: barra della lista con titolo e ricerca", async ({ page, browser }) => {
  // Il ritaglio del riferimento: il PNG mostrato 1:1 e fotografato nella stessa area
  const ref = await browser.newPage({ viewport: { width: 1120, height: 720 }, deviceScaleFactor: 1 });
  const png = readFileSync(REFERENCE).toString("base64");
  await ref.setContent(`<style>html,body{margin:0}img{display:block}</style><img src="data:image/png;base64,${png}">`);
  await ref.locator("img").evaluate((img: HTMLImageElement) => img.decode());
  const expected = await ref.screenshot({ clip: DESIGN_BAR, animations: "disabled" });
  await ref.close();
  const snapshot = test.info().snapshotPath(SNAPSHOT);
  mkdirSync(path.dirname(snapshot), { recursive: true });
  writeFileSync(snapshot, expected);

  // L'app nello stato dell'artboard: l'archivio di prova e una scansione scelta
  await openSection(page, "Documenti", { scenario: "documenti" });
  const main = page.getByRole("main");
  await expect(main.locator("img")).toHaveCount(ARCHIVE_24.length);
  await main.getByRole("button", { name: /^Bolletta luce/ }).click();
  await expect(page.getByRole("region", { name: "Documento scelto" }).getByRole("heading", { name: "Bolletta luce" })).toBeVisible();
  await page.mouse.move(0, 0);
  await settle(page);

  // La barra della lista ha la larghezza dell'artboard e sta alla stessa altezza
  const bar = await main.getByRole("heading", { name: "Documenti", level: 2 }).locator("..").boundingBox();
  expect(bar).not.toBeNull();
  expect({ width: bar!.width, height: bar!.height, y: bar!.y }).toEqual({ width: DESIGN_BAR.width, height: DESIGN_BAR.height, y: DESIGN_BAR.y });

  const actual = await page.screenshot({ clip: { ...DESIGN_BAR, x: bar!.x }, animations: "disabled", caret: "hide" });
  expect(actual).toMatchSnapshot(SNAPSHOT, { maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO, threshold: THRESHOLD });
});
