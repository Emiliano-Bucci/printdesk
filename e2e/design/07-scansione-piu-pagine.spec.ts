// Lotto 4, T5/AC5: il pannello "Scansiona più pagine" contro l'artboard
// 07-scansione-piu-pagine (design/proposte-ux/b5-scansione-multipagina.html,
// .win 1120×720).
//
// Il riferimento è il PNG esportato con `design.export` di .claude/flow.json
// (scripts/design-snap.mjs, board b5-scansione-multipagina), salvato qui
// accanto: 07-scansione-piu-pagine.png. Non si rigenera dall'app, e lo
// snapshot di confronto si ritaglia da lui a ogni giro, così
// --update-snapshots non lo può adattare all'implementazione.
//
// Si confronta il pannello a destra, largo 340 px come nell'artboard, dal
// titolo "Scansiona più pagine" a "Ferma la scansione". Con il documento
// aperto la barra laterale è quella stretta da 84 px, come nell'artboard: il
// pannello sta al bordo destro della finestra. Il resto (la colonna, il foglio
// con la riga di luce, la pastiglia) resta fuori dal confronto.
//
// L'app nello stato dell'artboard, sempre uguale: lo scenario
// `scansione-pagine-lente` (ogni pagina 19 000 ms dal suo avanzamento
// `scanning`), l'orologio della prova installato prima di aprire l'app, le
// pagine 1 e 2 dal vetro arrivate dopo 19 000 ms esatti, poi la terza
// ("Un'altra pagina") ferma a 11 100 ms dal suo avvio. Con media 19 000 e
// trascorso 11 100 il pannello dice "Pagina 3" e "58%", la pastiglia sopra il
// foglio "Pagina 3" con 8 secondi. Il momento in cui parte ogni pagina è
// quello che il finto backend segna in `scanEventsAt`.
import type { Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { editorTitle, expect, openApp, SCAN_NOW, test } from "../fixtures";

const REFERENCE = fileURLToPath(new URL("./07-scansione-piu-pagine.png", import.meta.url));
const SNAPSHOT = "07-scansione-piu-pagine-pannello.png";
/** Tolleranza dell'AC (0,5%) e soglia per pixel di design.threshold */
const MAX_DIFF_PIXEL_RATIO = 0.005;
const THRESHOLD = 0.1;
/** Il pannello .panel nell'artboard: 340 px al bordo destro, sotto l'intestazione di 60 px */
const DESIGN_PANEL = { x: 780, y: 60, width: 340, height: 660 };
/**
 * Nell'artboard: il contenuto del pannello (780 + 1 di bordo + 20 di margine,
 * 299 px di larghezza) dal titolo h3 (y 78) alla fine di "Ferma la scansione"
 * (656 + 44)
 */
const DESIGN_CONTENT = { x: 801, y: 78, width: 299, height: 622 };
/** Quanto dura ogni pagina in `scansione-pagine-lente`, e da quanto è partita la terza */
const PAGE_MS = 19_000;
const THIRD_ELAPSED_MS = 11_100;

const round = (b: { x: number; y: number; width: number; height: number }) => ({
  x: Math.round(b.x),
  y: Math.round(b.y),
  width: Math.round(b.width),
  height: Math.round(b.height),
});

/** Quando è partita (avanzamento `scanning`) la pagina `n` della prova, con l'ora dell'orologio della prova */
async function pageStartedAt(page: Page, n: number): Promise<number> {
  const started = () =>
    page.evaluate(() => window.__e2e.scanEventsAt.filter((_, i) => window.__e2e.scanEvents[i]?.event === "scanning"));
  await expect.poll(async () => (await started()).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(n);
  return (await started())[n - 1];
}

test("07-scansione-piu-pagine: pannello Scansiona più pagine con la terza pagina al 58%, dal titolo a Ferma la scansione", async ({
  page,
  browser,
}) => {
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

  // L'orologio della prova prima dell'app, poi l'editor in modalità scansione
  await page.clock.install({ time: SCAN_NOW });
  await openApp(page, { scenario: "scansione-pagine-lente", path: "/?modalita-scansione" });
  await expect(editorTitle(page, "Nuova scansione")).toBeVisible();
  const heading = page.getByRole("heading", { name: "Scansiona più pagine" });
  const panel = page.getByRole("complementary").filter({ has: heading });
  const column = page.getByRole("region", { name: "Pagine" });
  const labels = column.getByText(/^\d+( · in corso)?$/);
  const scan = panel.getByRole("button", { name: "Scansiona", exact: true });
  const another = panel.getByRole("button", { name: "Un'altra pagina", exact: true });
  await expect(scan).toBeEnabled({ timeout: 10_000 });

  // Le pagine 1 e 2: ognuna arriva 19 000 ms esatti dopo la sua partenza
  for (const n of [1, 2]) {
    await (n === 1 ? scan : another).click();
    const at = await pageStartedAt(page, n);
    await page.clock.pauseAt(at + PAGE_MS);
    await page.clock.resume();
    await expect(labels).toHaveText(Array.from({ length: n }, (_, i) => String(i + 1)), { timeout: 10_000 });
    await expect(another).toBeEnabled({ timeout: 10_000 });
  }

  // La terza, ferma a 11 100 ms dalla sua partenza
  await another.click();
  await expect(labels).toHaveText(["1", "2", "3 · in corso"]);
  const third = await pageStartedAt(page, 3);
  await page.clock.pauseAt(third + THIRD_ELAPSED_MS);

  // Media 19 000, trascorso 11 100: 58% nel pannello, 8 secondi nella pastiglia sopra il foglio
  await expect(panel.getByText("Pagina 3", { exact: true })).toBeVisible();
  await expect(panel.getByText("58%", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText(/^Pagina 3\D*\b8\b\D*$/)).toBeVisible();
  await expect(page.getByRole("main").getByText("Nuova scansione", { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText("Dal vetro · 2 pagine pronte, la 3ª in corso", { exact: true })).toBeVisible();
  const stop = panel.getByRole("button", { name: "Ferma la scansione", exact: true });
  await expect(stop).toBeVisible();
  await page.mouse.move(0, 0);

  // Il pannello ha la misura e il posto dell'artboard
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  expect(round(box!)).toEqual(DESIGN_PANEL);
  // Dal titolo a Ferma la scansione: stessa altezza di partenza e di arrivo
  const title = await heading.boundingBox();
  const end = await stop.boundingBox();
  expect(title).not.toBeNull();
  expect(end).not.toBeNull();
  expect({ x: Math.round(title!.x), y: Math.round(title!.y), bottom: Math.round(end!.y + end!.height) }).toEqual({
    x: DESIGN_CONTENT.x,
    y: DESIGN_CONTENT.y,
    bottom: DESIGN_CONTENT.y + DESIGN_CONTENT.height,
  });

  const actual = await page.screenshot({ clip: DESIGN_CONTENT, animations: "disabled", caret: "hide" });
  expect(actual).toMatchSnapshot(SNAPSHOT, { maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO, threshold: THRESHOLD });
});
