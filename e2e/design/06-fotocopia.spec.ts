// Lotto 4, T3/AC6: il foglio Fotocopia contro l'artboard 06-fotocopia
// (design/proposte-ux/b4-fotocopia.html, .win 1120×720).
//
// Il riferimento è il PNG esportato con `design.export` di .claude/flow.json
// (scripts/design-snap.mjs, board b4-fotocopia), salvato qui accanto:
// 06-fotocopia.png. Non si rigenera dall'app, e lo snapshot di confronto si
// ritaglia da lui a ogni giro, così --update-snapshots non lo può adattare
// all'implementazione.
//
// Si confronta solo il foglio (.sheet, largo 640 px e centrato nella
// finestra): il suo contenuto, dalla X di Chiudi in alto a destra al pulsante
// "Fai 2 copie" in basso, con il disegno del vetro a sinistra. Restano fuori
// gli angoli tondi e l'ombra del foglio, e con loro la barra laterale e la
// Scrivania sotto il velo (nell'artboard sono finte e la barra è di 232 px
// invece dei 256 dell'app).
//
// L'app nello stato dell'artboard: la Scrivania con la stampante pronta, il
// foglio aperto dal riquadro Fotocopia, "Dal vetro", 2 copie (un clic su "Una
// copia in più"), "Bianco e nero" e l'interruttore "Fammela vedere prima"
// spento.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, openApp, settle, test, zoneWord } from "../fixtures";

const REFERENCE = fileURLToPath(new URL("./06-fotocopia.png", import.meta.url));
const SNAPSHOT = "06-fotocopia-foglio.png";
/** Tolleranza dell'AC (0,5%) e soglia per pixel di design.threshold */
const MAX_DIFF_PIXEL_RATIO = 0.005;
const THRESHOLD = 0.1;
/**
 * Nell'artboard il foglio è di 640 × 390,4 px, centrato nella finestra
 * (x 240, y 164,8), con 28 px di margine ai lati e 26 sopra. Il contenuto va
 * dalla X di Chiudi (44 px, a 14 px dal bordo destro e da quello in alto:
 * x 822-866, y 178,8) al fondo del pulsante "Fai 2 copie" e del disegno
 * (y 531,2), dal bordo sinistro del disegno (x 268).
 */
const DESIGN_CONTENT = { x: 268, y: 179, width: 598, height: 352 };
/** La X di Chiudi nell'artboard */
const DESIGN_CLOSE = { x: 822, y: 179, width: 44, height: 44 };
/** Il pulsante "Fai 2 copie" nell'artboard: la colonna a destra del disegno (210 px + 26 di spazio) */
const DESIGN_MAKE = { x: 504, y: 483, width: 348, height: 48 };
/** Il titolo h2 "Fotocopia" nell'artboard: in cima alla colonna, alla stessa altezza del disegno */
const DESIGN_TITLE = { x: 504, y: 191 };

const round = (b: { x: number; y: number; width: number; height: number }) => ({
  x: Math.round(b.x),
  y: Math.round(b.y),
  width: Math.round(b.width),
  height: Math.round(b.height),
});

test("06-fotocopia: il foglio Fotocopia con vetro, 2 copie e bianco e nero, dalla X di Chiudi a Fai 2 copie", async ({ page, browser }) => {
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

  // La Scrivania pronta, poi il foglio Fotocopia con 2 copie
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta.");
  await page.getByRole("main").getByRole("button", { name: /^Fotocopia/ }).click();
  const sheet = page.getByRole("dialog", { name: "Fotocopia" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Una copia in più" }).click();
  const make = sheet.getByRole("button", { name: "Fai 2 copie" });
  await expect(make).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Da dove" }).getByRole("button", { name: "Dal vetro" })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByRole("group", { name: "Colore" }).getByRole("button", { name: "Bianco e nero" })).toHaveAttribute("aria-pressed", "true");
  await expect(sheet.getByRole("switch", { name: "Fammela vedere prima" })).not.toBeChecked();
  await page.mouse.move(0, 0);
  await settle(page);

  // La X, il titolo e il pulsante hanno la misura e il posto dell'artboard
  const close = await sheet.getByRole("button", { name: "Chiudi" }).boundingBox();
  const title = await sheet.getByRole("heading", { name: "Fotocopia", level: 2 }).boundingBox();
  const button = await make.boundingBox();
  expect(close).not.toBeNull();
  expect(title).not.toBeNull();
  expect(button).not.toBeNull();
  expect(round(close!)).toEqual(DESIGN_CLOSE);
  expect({ x: Math.round(title!.x), y: Math.round(title!.y) }).toEqual(DESIGN_TITLE);
  expect(round(button!)).toEqual(DESIGN_MAKE);

  const actual = await page.screenshot({ clip: DESIGN_CONTENT, animations: "disabled", caret: "hide" });
  expect(actual).toMatchSnapshot(SNAPSHOT, { maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO, threshold: THRESHOLD });
});
