// Aiuti del foglio da comporre: come si apre, il foglio, i suoi elementi, la colonna dei fogli e dove sta un elemento
// in millimetri.
import { expect, type Page } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { openApp, pillWord, restartLayoutWatch } from "../fixtures";

export const composeTile = (page: Page) => page.getByRole("main", { name: "Scrivania" }).getByRole("button", { name: /^Componi un foglio/ });

/** Apre un foglio nuovo dalla Scrivania */
export async function openCompose(page: Page, { waiting = false, ...opts }: Parameters<typeof openApp>[1] & { waiting?: boolean } = {}) {
  await openApp(page, opts);
  await composeTile(page).click();
  await expect(page.getByRole("main", { name: "Componi un foglio" })).toBeVisible();
  // La barra laterale se ne va (voluto, dopo un clic): da qui in poi niente si muove
  await restartLayoutWatch(page);
  await expect(pillWord(page)).toHaveText("Pronta");
  // Con le capacità trattenute (holdCapabilities) la carta non si può ancora scegliere
  if (waiting) return expect(paperButton(page)).toBeDisabled();
  // Le capacità della stampante sono arrivate: la carta si può scegliere
  await expect(paperButton(page)).toBeEnabled();
}

/** Il finto backend non risponde a questo comando finché non si chiama la funzione restituita. Prima di aprire l'app */
export async function holdCommand(page: Page, held: string): Promise<() => Promise<void>> {
  await page.addInitScript((held) => {
    type Invoke = (cmd: string, ...rest: unknown[]) => Promise<unknown>;
    const w = window as unknown as { __TAURI_INTERNALS__?: object; letGo?: () => void };
    const gate = new Promise<void>((resolve) => (w.letGo = resolve));
    let current: Invoke | undefined;
    // Il finto backend lo assegna due volte, la seconda avvolgendo la prima
    const hold =
      (f: Invoke): Invoke =>
      async (cmd, ...rest) => {
        if (cmd === held) await gate;
        return f(cmd, ...rest);
      };
    w.__TAURI_INTERNALS__ = Object.defineProperty({}, "invoke", { configurable: true, get: () => current, set: (f: Invoke) => (current = hold(f)) });
  }, held);
  return () => page.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
}

/** La stampante non dice cosa sa fare finché non si chiama la funzione restituita */
export const holdCapabilities = (page: Page) => holdCommand(page, "printer_capabilities");

export const composeInput = (page: Page) => page.getByLabel("Aggiungi un file al foglio");
export const sheetStage = (page: Page) => page.getByRole("region", { name: "Foglio", exact: true });
/** La barra dei comandi sotto quella del titolo */
export const sheetBar = (page: Page) => page.getByRole("toolbar", { name: "Il foglio" });
export const barButton = (page: Page, name: string) => sheetBar(page).getByRole("button", { name, exact: true });
/** I tre puntini dell'elemento scelto, e una voce del menu aperto */
export const elementDots = (page: Page) => theSheet(page).getByRole("button", { name: /^Azioni per / });
export const menuAction = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });
export async function elementAction(page: Page, name: string) {
  await elementDots(page).click();
  await menuAction(page, name).click();
}
export const sheetDots = (page: Page, n: number) => sheetStrip(page).getByRole("button", { name: `Azioni per il foglio ${n}`, exact: true });
export const theSheet = (page: Page) => page.locator("[data-sheet]");
export const elementsOf = (page: Page) => theSheet(page).getByRole("img");
export const sheetStrip = (page: Page) => page.getByRole("region", { name: "Fogli", exact: true });
export const sheetThumbs = (page: Page) => sheetStrip(page).getByRole("button", { name: /^Mostra il foglio/ });
export const composePanel = (page: Page) => page.getByRole("complementary", { name: "Pannello" });
export const paperButton = (page: Page) => composePanel(page).getByRole("button", { name: /^Carta/ });

/** Aspetta che gli elementi siano `n`, tutti disegnati (un canvas ancora vuoto è largo zero) */
export const expectDrawn = (page: Page, n: number) =>
  expect
    .poll(() => elementsOf(page).evaluateAll((els) => els.filter((el) => (el as HTMLCanvasElement).width > 0).length), { timeout: 10_000 })
    .toBe(n);

/** Il rettangolo di un elemento sul foglio, in millimetri; `width` è la larghezza del foglio */
export async function placeMm(page: Page, name: string | RegExp, width: number) {
  const box = await theSheet(page).getByRole("img", { name }).first().boundingBox();
  const sheet = await theSheet(page).boundingBox();
  if (!box || !sheet) throw new Error(`${name} non è sul foglio`);
  const mm = width / sheet.width;
  return { x: (box.x - sheet.x) * mm, y: (box.y - sheet.y) * mm, width: box.width * mm, height: box.height * mm };
}

/** Un PNG a tinta unita (rosso), con la sua densità: a 100 dpi 400 × 200 pixel sono 101,6 × 50,8 mm */
export function makePng(width: number, height: number, dpi = 100): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    let crc = 0xffffffff;
    for (const b of body) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
    const out = Buffer.alloc(8 + body.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 4 + body.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const phys = Buffer.alloc(9);
  phys.writeUInt32BE(Math.round(dpi / 0.0254), 0);
  phys.writeUInt32BE(Math.round(dpi / 0.0254), 4);
  phys[8] = 1;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([200, 30, 30]))]);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("pHYs", phys),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

export const PHOTO = { name: "mare.png", mimeType: "image/png", buffer: makePng(400, 200) };

/** Una foto da 150 × 100 mm, scelta, alla posizione data: quella delle tavole elemento e fuori-area */
export async function placePhoto(page: Page, at: { left: string; top: string }) {
  await composeInput(page).setInputFiles({ name: "foto-mare.jpg", mimeType: "image/png", buffer: makePng(1500, 1000, 254) });
  await expectDrawn(page, 1);
  await theSheet(page).getByRole("button", { name: "Scegli foto-mare.jpg" }).click();
  for (const [label, value] of [["Da sinistra", at.left], ["Dall'alto", at.top]]) {
    const input = composePanel(page).getByLabel(new RegExp(`^${label},`));
    await input.fill(value);
    await input.press("Enter");
  }
  await expect(composePanel(page).getByLabel(/^Larghezza,/)).toHaveValue("150");
}

export const addButton = (page: Page) => sheetBar(page).getByRole("button", { name: "Aggiungi", exact: true });
export const pagesDialog = (page: Page) => page.getByRole("dialog", { name: "Quali pagine?" });
export const documentsDialog = (page: Page) => page.getByRole("dialog", { name: "Quale documento?" });

/** Una voce del menu «Aggiungi» */
export async function addFrom(page: Page, what: "Un file" | "Una scansione" | "Un documento") {
  await addButton(page).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${what}`) }).click();
}

export const scanDialog = (page: Page) => page.getByRole("dialog", { name: "Aggiungi una scansione" });
export const scanNow = (page: Page) => scanDialog(page).getByRole("button", { name: "Scansiona", exact: true });
export const scanSwitch = (page: Page, name: "Ritaglia ai bordi" | "Tieni in Documenti") => scanDialog(page).getByRole("switch", { name });
export const placeScan = (page: Page) => scanDialog(page).getByRole("button", { name: "Metti sul foglio" });

/** Apre «Aggiungi una scansione» e aspetta che lo scanner si trovi */
export async function openScan(page: Page) {
  await addFrom(page, "Una scansione");
  await expect(scanDialog(page)).toBeFocused();
  await expect(scanNow(page)).toBeEnabled();
}

/** Un foglio su un vetro grigio di 210 × 290 mm a 150 dpi: misure e posto del centro in millimetri, gradi in senso orario */
export interface OnGlass {
  width: number;
  height: number;
  cx: number;
  cy: number;
  angle?: number;
}

/** La prossima scansione dà queste pagine; `null` è un vetro senza foglio */
export async function putOnGlass(page: Page, sheets: (OnGlass | null)[]) {
  await page.evaluate(async (all) => {
    const px = 150 / 25.4;
    for (const s of all) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(210 * px);
      canvas.height = Math.round(290 * px);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#8f8f8f";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (s) {
        ctx.translate(s.cx * px, s.cy * px);
        ctx.rotate(((s.angle ?? 0) * Math.PI) / 180);
        ctx.fillStyle = "#fffdf5";
        ctx.fillRect((-s.width / 2) * px, (-s.height / 2) * px, s.width * px, s.height * px);
        ctx.fillStyle = "#c83c28";
        ctx.fillRect((-s.width / 2 + 10) * px, (-s.height / 2 + 10) * px, (s.width - 20) * px, 20 * px);
      }
      const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/jpeg", 0.92));
      const jpeg = new Uint8Array(await blob.arrayBuffer());
      // La densità nell'intestazione JFIF: 150 punti per pollice
      jpeg.set([1, 0, 150, 0, 150], 13);
      window.__e2e.tempScanImages.push(jpeg);
    }
  }, sheets);
}
