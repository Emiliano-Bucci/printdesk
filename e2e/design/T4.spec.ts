// T4/AC7: il pannello di una stampa contro l'artboard 08-documenti
// (design/proposte-ux/b6-documenti.html, .win 1120×720).
//
// Il riferimento è lo stesso PNG di T1 (08-documenti.png, esportato con
// `design.export` di .claude/flow.json): lo snapshot di confronto si ritaglia
// da lui a ogni giro, così --update-snapshots non lo può adattare
// all'implementazione.
//
// Si confronta la parte testuale del pannello a destra, dal nome della stampa
// fino al riquadro "Copia del file salvata. Ristampa funziona anche se sposti
// o cancelli l'originale." compreso. Restano fuori la miniatura (nell'e2e
// l'anteprima è un'immagine finta), le righe delle impostazioni ("già in
// ordine" non è nei dati) e i comandi, che in T4 sono spenti (li prova
// e2e/documents-prints.spec.ts).
//
// La finestra è di 1144 × 720: la barra laterale dell'app è di 256 px invece
// dei 232 dell'artboard, e con 24 px in più la parte a destra della barra è
// quella dell'artboard (888 px), con la lista di 538 e il pannello di 300. A
// 1120 il pannello cede 24 px (276) e il testo del riquadro andrebbe a capo
// in un altro punto.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ARCHIVE_24, PRINTS } from "../../src/e2e/scenarios";
import { docCard, docCards, docPanel, expect, openSection, settle, test } from "../fixtures";

const REFERENCE = fileURLToPath(new URL("./08-documenti.png", import.meta.url));
const SNAPSHOT = "08-documenti-pannello-stampa.png";
/** Tolleranza dell'AC (0,5%) e soglia per pixel di design.threshold */
const MAX_DIFF_PIXEL_RATIO = 0.005;
const THRESHOLD = 0.1;
/** La finestra: 1120 dell'artboard più i 24 px in più della barra laterale */
const VIEWPORT = { width: 1144, height: 720 };
/**
 * Nell'artboard: il contenuto del pannello .det (820 + 1 di bordo + 22 dal
 * bordo, 255 px di larghezza) dal titolo h3 (y 192) alla fine del riquadro
 * .copy (244 + 72,5)
 */
const DESIGN_TEXT = { x: 843, y: 192, width: 255, height: 125 };

test.use({ viewport: VIEWPORT });

test("08-documenti: pannello della stampa scelta, dal nome alla copia salvata", async ({ page, browser }) => {
  // Il ritaglio del riferimento: il PNG mostrato 1:1 e fotografato nella stessa area
  const ref = await browser.newPage({ viewport: { width: 1120, height: 720 }, deviceScaleFactor: 1 });
  const png = readFileSync(REFERENCE).toString("base64");
  await ref.setContent(`<style>html,body{margin:0}img{display:block}</style><img src="data:image/png;base64,${png}">`);
  await ref.locator("img").evaluate((img: HTMLImageElement) => img.decode());
  const expected = await ref.screenshot({ clip: DESIGN_TEXT, animations: "disabled" });
  await ref.close();
  const snapshot = test.info().snapshotPath(SNAPSHOT);
  mkdirSync(path.dirname(snapshot), { recursive: true });
  writeFileSync(snapshot, expected);

  // L'app nello stato dell'artboard: scansioni e stampe, relazione.pdf scelta
  await openSection(page, "Documenti", { scenario: "documenti-stampe" });
  await expect(docCards(page)).toHaveCount(ARCHIVE_24.length + PRINTS.length);
  await docCard(page, "relazione.pdf").click();
  const panel = docPanel(page);
  const heading = panel.getByRole("heading", { name: "relazione.pdf", level: 3 });
  await expect(heading).toBeVisible();
  // Le impostazioni arrivate: da qui il pannello non cambia più
  await expect(panel.locator("dl dd").first()).toHaveText("2");
  await page.mouse.move(0, 0);
  await settle(page);

  // Il testo comincia alla stessa altezza e ha la larghezza dell'artboard
  const block = await heading.locator("..").boundingBox();
  expect(block).not.toBeNull();
  expect({ width: block!.width, y: block!.y }).toEqual({ width: DESIGN_TEXT.width, y: DESIGN_TEXT.y });

  const actual = await page.screenshot({ clip: { ...DESIGN_TEXT, x: block!.x }, animations: "disabled", caret: "hide" });
  expect(actual).toMatchSnapshot(SNAPSHOT, { maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO, threshold: THRESHOLD });
});
