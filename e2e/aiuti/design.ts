// Aiuti degli spec di design (e2e/design/cp-<slug>.spec.ts): il riferimento
// esportato dalla tavola, le parti della tavola da confrontare e il confronto
// a pixel con la tolleranza dell'AC.
//
// Il riferimento è il PNG della tavola salvato accanto allo spec
// (e2e/design/cp-<slug>.png), come lo esporta `design.export` di
// .claude/flow.json (scripts/design-snap.mjs: Chromium, finestra 1120 × 720,
// densità 1, i font caricati, 150 ms, la `.win` fotografata). Se manca si
// riesporta qui dalla tavola nello stesso modo, mai dall'app. Lo snapshot di
// confronto si ritaglia dal riferimento a ogni giro, così --update-snapshots
// non lo può adattare all'implementazione.
//
// I fogli delle tavole mostrano documenti di esempio, che servono solo alle
// tavole (README di design/proposte-ux/cp): nell'app i fogli decorativi hanno
// righe disegnate. Si nasconde quello che c'è scritto sopra, da tutte e due le
// parti (`.dc` nella tavola, `data-drawn` nell'app); il foglio resta, e di lui
// si confrontano posto, misura, rotazione, fondo e ombra.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test, type Browser, type Page } from "@playwright/test";

/** La finestra dell'app e delle tavole (campo `design:` del piano) */
export const WINDOW = { width: 1120, height: 720 } as const;
/** Tolleranza degli AC di design (0,5%) e soglia per pixel di design.threshold */
export const MAX_DIFF_PIXEL_RATIO = 0.005;
export const THRESHOLD = 0.1;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** La cartella delle tavole della contro-proposta */
const BOARDS = fileURLToPath(new URL("../../design/proposte-ux/", import.meta.url));
/** La cartella degli spec di design, dove stanno i riferimenti */
const DESIGN = fileURLToPath(new URL("../design/", import.meta.url));

/** "cp/scrivania-stato" → design/proposte-ux/cp/scrivania-stato.html */
const boardFile = (board: string) => path.join(BOARDS, `${board}.html`);
/** "cp/scrivania-stato" → e2e/design/cp-scrivania-stato.png */
export const referenceFile = (board: string) => path.join(DESIGN, `${board.replace("/", "-")}.png`);

/** I documenti di esempio nei fogli della tavola: gli stessi che nasconde scripts/design-snap.mjs */
const HIDE_SAMPLES = ".sheet > .dc{visibility:hidden}";
/** Le righe dei fogli disegnati nell'app */
const HIDE_DRAWN = "[data-drawn]{visibility:hidden!important}";

/** Apre la tavola come scripts/design-snap.mjs: font caricati e 150 ms */
async function openBoard(browser: Browser, board: string): Promise<Page> {
  const page = await browser.newPage({ viewport: WINDOW, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(boardFile(board)).href);
  await page.addStyleTag({ content: HIDE_SAMPLES });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  return page;
}

/** La versione scritta nelle tavole */
const BOARD_VERSION = "Versione 0.1.0";
/** Cambia a ogni installazione: nelle immagini di confronto si scrive sempre quella delle tavole */
export const writeBoardVersion = (page: Page) =>
  page.evaluate((version) => {
    for (const el of document.querySelectorAll("[data-version]")) el.textContent = version;
  }, BOARD_VERSION);

/** I semafori della finestra disegnati nella tavola: posizione e colore */
export interface Light extends Box {
  color: string;
}

export interface BoardParts {
  /** Il PNG di riferimento della tavola, 1120 × 720 */
  png: Buffer;
  /** I riquadri degli elementi chiesti, rispetto alla `.win` */
  boxes: Record<string, Box>;
  /** I tre semafori di macOS (`.lights i`) */
  lights: Light[];
}

/**
 * Il riferimento della tavola (esportato qui se manca) e i riquadri degli
 * elementi `selectors` (per esempio `{ side: ".side" }`) letti dalla tavola.
 */
export async function boardParts(browser: Browser, board: string, selectors: Record<string, string>): Promise<BoardParts> {
  const page = await openBoard(browser, board);
  try {
    const file = referenceFile(board);
    if (!existsSync(file)) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, await page.locator(".win").screenshot({ animations: "disabled" }));
    }
    const read = (sel: string) =>
      page.locator(sel).first().evaluate((el) => {
        const win = document.querySelector(".win")!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { x: r.x - win.x, y: r.y - win.y, width: r.width, height: r.height };
      });
    const boxes: Record<string, Box> = {};
    for (const [name, sel] of Object.entries(selectors)) boxes[name] = round(await read(sel));
    const lights = await page.locator(".lights i").evaluateAll((els) =>
      els.map((el) => {
        const win = document.querySelector(".win")!.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { x: r.x - win.x, y: r.y - win.y, width: r.width, height: r.height, color: getComputedStyle(el).backgroundColor };
      }),
    );
    return { png: readFileSync(file), boxes, lights };
  } finally {
    await page.close();
  }
}

export const round = (b: Box): Box => {
  const x = Math.round(b.x);
  const y = Math.round(b.y);
  return { x, y, width: Math.round(b.x + b.width) - x, height: Math.round(b.y + b.height) - y };
};

/** L'intersezione di due riquadri (vuota: larghezza o altezza 0) */
export function intersect(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) };
}

/**
 * I semafori della finestra: nell'app li disegna macOS sopra la finestra
 * (titleBarStyle Overlay, tauri.conf.json), nel browser delle prove no. Si
 * disegnano sopra la pagina dove li mette la tavola, così il confronto
 * guarda l'app com'è nella sua finestra, non il buco dei pulsanti. E la
 * versione, che cambia a ogni installazione, si scrive come nella tavola.
 */
export async function drawWindowButtons(page: Page, lights: Light[]) {
  await writeBoardVersion(page);
  await page.evaluate((list) => {
    for (const l of list) {
      const dot = document.createElement("i");
      dot.setAttribute("aria-hidden", "true");
      Object.assign(dot.style, {
        position: "fixed",
        left: `${l.x}px`,
        top: `${l.y}px`,
        width: `${l.width}px`,
        height: `${l.height}px`,
        borderRadius: "50%",
        background: l.color,
        zIndex: "2147483647",
        pointerEvents: "none",
        display: "block",
      });
      document.body.append(dot);
    }
  }, lights);
}

/**
 * Confronta una parte della finestra dell'app con la stessa parte della
 * tavola: il ritaglio del PNG di riferimento diventa lo snapshot atteso
 * (`<snapshot>.png`), riscritto a ogni giro.
 */
export async function expectPartMatches(page: Page, browser: Browser, png: Buffer, clip: Box, snapshot: string) {
  expect(clip.width * clip.height, `la parte ${snapshot} è vuota`).toBeGreaterThan(0);
  const ref = await browser.newPage({ viewport: WINDOW, deviceScaleFactor: 1 });
  try {
    await ref.setContent(
      `<style>html,body{margin:0}img{display:block}</style><img src="data:image/png;base64,${png.toString("base64")}">`,
    );
    await ref.locator("img").evaluate((img: HTMLImageElement) => img.decode());
    const expected = await ref.screenshot({ clip, animations: "disabled" });
    const file = test.info().snapshotPath(`${snapshot}.png`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, expected);
  } finally {
    await ref.close();
  }
  const actual = await page.screenshot({ clip, animations: "disabled", caret: "hide", style: HIDE_DRAWN });
  // Soft: ogni parte dice la sua differenza, anche se un'altra è già diversa
  expect.soft(actual).toMatchSnapshot(`${snapshot}.png`, { maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO, threshold: THRESHOLD });
}

/**
 * La Scrivania contro una tavola di `cp/`, dove manca «Componi un foglio»: la regione senza la colonna delle azioni
 * (`actions`, il riquadro di DESK_ACTIONS), e senza le ultime due righe, dove ora comincia il bordo delle schede dei
 * Recenti. Le tre azioni si confrontano con componi/scrivania, le schede con recenti/b
 */
export async function expectAroundActions(page: Page, browser: Browser, board: BoardParts, whole: Box, snapshot: string) {
  const region = { ...whole, height: whole.height - 2 };
  const { actions } = board.boxes;
  const right = { x: actions.x, width: region.x + region.width - actions.x };
  const below = actions.y + actions.height;
  await expectPartMatches(page, browser, board.png, { ...region, width: actions.x - region.x }, `${snapshot}-sinistra`);
  await expectPartMatches(page, browser, board.png, { ...right, y: region.y, height: actions.y - region.y }, `${snapshot}-sopra-le-azioni`);
  await expectPartMatches(page, browser, board.png, { ...right, y: below, height: region.y + region.height - below }, `${snapshot}-sotto-le-azioni`);
}
/** Il selettore, nelle tavole della Scrivania, della colonna con Fotocopia e Scansiona */
export const DESK_ACTIONS = { actions: ".hero + div" };
