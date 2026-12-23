// Quello che si vede sul foglio composto è quello che si stampa: gli angoli si leggono dai pixel del JPEG arrivato a
// print_page e si confrontano, in millimetri, con il modello. Il disegno si chiama direttamente (composeSheet.ts).
import type { Page } from "@playwright/test";
import type { PrintOptions } from "../src/api";
import { corners, turned, type Corner, type Placed } from "../src/lib/composition";
import type { Rect } from "../src/lib/crop";
import { expect, expectBackendHealthy, makePdf, openApp, sentPages, test, zoneWord } from "./fixtures";

/** La carta è un A4 in verticale; i quattro margini sono tutti diversi, così due lati scambiati si vedono */
const PAPER = { width: 210, height: 297 };
const MARGINS = { top: 3, right: 3.4, bottom: 12.5, left: 4.2 };
/** Quello che della carta si stampa */
const ON_PAPER: Rect = {
  x: MARGINS.left,
  y: MARGINS.top,
  width: PAPER.width - MARGINS.left - MARGINS.right,
  height: PAPER.height - MARGINS.top - MARGINS.bottom,
};
/** Lo stesso, sul foglio in orizzontale: il suo alto è il lato destro della carta */
const ON_LANDSCAPE: Rect = { x: MARGINS.top, y: MARGINS.right, width: ON_PAPER.height, height: ON_PAPER.width };
const TOLERANCE_MM = 0.2;

const CORNERS = ["nw", "ne", "se", "sw"] as const;
/** Il colore letto vicino a un angolo: la sorgente è blu, con il quarto in alto a sinistra rosso */
type Color = "rosso" | "blu" | "altro";
type Read = Record<Corner, { x: number; y: number; color: Color }>;
interface Sheet {
  width: number;
  height: number;
  bytes: number;
  read: Read[];
  /** I colori dei `probes`: rosso, verde, blu */
  probed: number[][];
}

const element = (source: string, cx: number, cy: number, width: number, height: number, angle: number): Placed => ({
  id: `${source}-${cx}-${cy}`,
  kind: "page",
  source,
  page: 1,
  cx,
  cy,
  width,
  height,
  angle,
});

/** Foto e PDF a 0°, 90° e 12°, lontani fra loro; il secondo PDF ha le proporzioni cambiate */
const PORTRAIT: Placed[] = [
  element("foto", 45, 40, 60, 40, 0),
  element("foto", 150, 45, 60, 40, 90),
  element("foto", 50, 110, 60, 40, 12),
  element("pdf", 150, 120, 40, 60, 0),
  element("pdf", 50, 180, 40, 50, 90),
  element("pdf", 150, 210, 40, 60, 12),
];
const LANDSCAPE: Placed[] = [
  element("foto", 50, 50, 60, 40, 0),
  element("foto", 140, 50, 60, 40, 90),
  element("pdf", 230, 60, 40, 60, 12),
  element("foto", 60, 150, 60, 40, 12),
  element("pdf", 150, 150, 40, 60, 90),
];

/**
 * Ritagliate da tutti e quattro i lati, con la misura della parte che resta. Il confine fra rosso e blu, a metà della
 * pagina, cade a un quarto della parte che si vede: lì si controlla anche il contenuto, non solo il bordo.
 */
const CROP: Rect = { x: 0.4, y: 0.35, width: 0.4, height: 0.6 };
const CROPPED: Placed[] = PORTRAIT.map((e) => ({ ...e, crop: CROP }));

/** 300 × 200 punti con l'origine spostata, da girare di 90°: si vede 200 × 300. Il rosso, a video, è in alto a sinistra */
const PDF = makePdf(1, {
  mediaBox: "20 30 320 230",
  rotate: 90,
  content: "0 0 0.8 rg 0 0 400 300 re f 0.8 0 0 rg 20 30 150 100 re f",
}).toString("base64");

/** Una pagina senza niente sopra: bianca */
const BLANK_PDF = makePdf(1, { content: "q Q" }).toString("base64");

interface Job {
  elements: Placed[];
  view: { area: Rect; turns?: number; dpi?: number };
  /** Come lo disegna la stampa (openSheets): il verso del foglio, e se è un retro capovolto. `area` allora è la sua */
  asPrinted?: { landscape: boolean; upsideDown: boolean };
  /** Dove si aspettano gli angoli sull'immagine, in millimetri: serve solo a sapere in che zona guardare */
  expected: Record<Corner, { x: number; y: number }>[];
  /** Millimetri dell'immagine */
  size: { width: number; height: number };
  /** Punti dell'immagine, in millimetri, di cui leggere il colore */
  probes?: { x: number; y: number }[];
  /** Le opzioni con cui mandarla alla stampante; senza, resta un'anteprima */
  print?: PrintOptions;
}

/** Disegna il foglio nella pagina, lo manda alla stampante se serve, e ne legge gli angoli */
const compose = (page: Page, job: Job): Promise<Sheet> =>
  page.evaluate(
    async ({ job, pdf, blank }) => {
      const at = (path: string) => import(path);
      const { openDocument } = (await at("/src/lib/pages.ts")) as typeof import("../src/lib/pages");
      const { composeSheet, openSheets } = (await at("/src/lib/composeSheet.ts")) as typeof import("../src/lib/composeSheet");
      const { FramedPage, printPage } = (await at("/src/api/index.ts")) as typeof import("../src/api");

      const photo = new OffscreenCanvas(900, 600);
      const paint = photo.getContext("2d")!;
      paint.fillStyle = "rgb(0 0 204)";
      paint.fillRect(0, 0, 900, 600);
      paint.fillStyle = "rgb(204 0 0)";
      paint.fillRect(0, 0, 450, 300);
      const pdfFile = (body: string, name: string) =>
        new File([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], name, { type: "application/pdf" });
      const files = {
        foto: new File([await photo.convertToBlob({ type: "image/png" })], "foto.png", { type: "image/png" }),
        pdf: pdfFile(pdf, "pagina.pdf"),
        bianca: pdfFile(blank, "bianca.pdf"),
      };
      const sources = new Map([
        ["foto", await openDocument(files.foto)],
        ["pdf", await openDocument(files.pdf)],
        ["bianca", await openDocument(files.bianca)],
      ]);
      const sheet = { id: "f1", elements: job.elements };
      const printed = async ({ landscape, upsideDown }: { landscape: boolean; upsideDown: boolean }) => {
        const doc = await openSheets(
          { paper: { media: "iso_a4_210x297mm", width: 210, height: 297 }, landscape, sheets: [sheet] },
          new Map(Object.entries(files)),
          (flipped) => (flipped === upsideDown ? job.view.area : { x: 0, y: 0, width: 1, height: 1 }),
        );
        const page = await doc.render(1, { widthHmm: 21000, heightHmm: 29700 }, { upsideDown });
        doc.release();
        return page;
      };
      const jpeg = job.asPrinted ? await printed(job.asPrinted) : await composeSheet(sheet, sources, job.view);
      for (const doc of sources.values()) doc.release();
      if (job.print) {
        const target = JSON.parse(localStorage.getItem("printdesk.printer")!);
        await printPage(target, job.print, await FramedPage.from(jpeg));
      }

      const bitmap = await createImageBitmap(jpeg);
      const { width, height } = bitmap;
      const ctx = new OffscreenCanvas(width, height).getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, width, height);
      // Colore pieno contro bianco: a metà strada passa il bordo
      const inked = (x: number, y: number) => {
        const i = (y * width + x) * 4;
        return data[i] + data[i + 1] + data[i + 2] < (3 * 255 + 204) / 2;
      };
      const [kx, ky] = [width / job.size.width, height / job.size.height];
      const read = job.expected.map((c) => {
        const xs = Object.values(c).map((p) => p.x);
        const ys = Object.values(c).map((p) => p.y);
        const [cx, cy] = [(c.nw.x + c.se.x) / 2, (c.nw.y + c.se.y) / 2];
        const [x0, x1] = [Math.max(0, Math.floor((Math.min(...xs) - 4) * kx)), Math.min(width, Math.ceil((Math.max(...xs) + 4) * kx))];
        const [y0, y1] = [Math.max(0, Math.floor((Math.min(...ys) - 4) * ky)), Math.min(height, Math.ceil((Math.max(...ys) + 4) * ky))];
        // La direzione a metà fra i due lati: il punto più lontano da quella parte è l'angolo
        const unit = (a: { x: number; y: number }, b: { x: number; y: number }) => {
          const l = Math.hypot(a.x - b.x, a.y - b.y);
          return { x: (a.x - b.x) / l, y: (a.y - b.y) / l };
        };
        const corner = (at: "nw" | "ne" | "se" | "sw", beside: "nw" | "ne" | "se" | "sw", below: "nw" | "ne" | "se" | "sw") => {
          const [u, v] = [unit(c[at], c[beside]), unit(c[at], c[below])];
          const d = { x: u.x + v.x, y: u.y + v.y };
          let best = -Infinity;
          let found = { x: NaN, y: NaN };
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              if (!inked(x, y)) continue;
              // Il vertice del pixel, non il suo centro
              const [px, py] = [x + (d.x > 0 ? 1 : 0), y + (d.y > 0 ? 1 : 0)];
              const far = px * d.x + py * d.y;
              if (far > best) [best, found] = [far, { x: px / kx, y: py / ky }];
            }
          }
          // Il colore a metà fra il centro e l'angolo
          const i = (Math.round(((c[at].y + cy) / 2) * ky) * width + Math.round(((c[at].x + cx) / 2) * kx)) * 4;
          const color = data[i] > 150 && data[i + 2] < 80 ? "rosso" : data[i + 2] > 150 && data[i] < 80 ? "blu" : "altro";
          return { ...found, color: color as "rosso" | "blu" | "altro" };
        };
        return { nw: corner("nw", "ne", "sw"), ne: corner("ne", "nw", "se"), se: corner("se", "sw", "ne"), sw: corner("sw", "se", "nw") };
      });
      const probed = (job.probes ?? []).map((p) => {
        const i = (Math.round(p.y * ky) * width + Math.round(p.x * kx)) * 4;
        return [...data.slice(i, i + 3)];
      });
      return { width, height, bytes: jpeg.size, read, probed };
    },
    { job, pdf: PDF, blank: BLANK_PDF },
  );

const mapCorners = (e: Placed, f: (p: { x: number; y: number }) => { x: number; y: number }) => {
  const c = corners(e);
  return { nw: f(c.nw), ne: f(c.ne), se: f(c.se), sw: f(c.sw) };
};

const options = (jobName: string): PrintOptions => ({
  widthHmm: PAPER.width * 100,
  heightHmm: PAPER.height * 100,
  mediaType: "stationery",
  quality: "normal",
  color: true,
  jobName,
  borderless: false,
});

/** Nel ritaglio verso nw il punto cade proprio sul confine: lì il colore si legge con i `probes` */
const CROPPED_COLORS = { ne: "blu", se: "blu", sw: "blu" } as const;

/** Ogni angolo al suo posto, e la sorgente dal verso giusto */
function expectCorners(sheet: Sheet, expected: Job["expected"], tolerance: number, colors: Partial<Record<Corner, Color>> = { nw: "rosso", ne: "blu", se: "blu", sw: "blu" }) {
  sheet.read.forEach((read, i) => {
    for (const c of CORNERS) {
      const off = Math.hypot(read[c].x - expected[i][c].x, read[c].y - expected[i][c].y);
      expect(off, `elemento ${i + 1}, angolo ${c}: ${off.toFixed(3)} mm`).toBeLessThanOrEqual(tolerance);
      if (colors[c]) expect(read[c].color, `elemento ${i + 1}, colore verso ${c}`).toBe(colors[c]);
    }
  });
}

/** La pagina arrivata alla stampante è quella misurata */
async function expectSent(page: Page, sheet: Sheet, jobName: string) {
  const sent = (await sentPages(page)).at(-1)!;
  expect(sent).toMatchObject({ jobName, width: sheet.width, height: sheet.height, bytes: sheet.bytes, options: options(jobName) });
}

// Fogli interi a 300 dpi letti pixel per pixel: su un Mac carico i 30 secondi soliti sono stretti
test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await expect(zoneWord(page)).toHaveText("Pronta");
});

test("componi resa: millimetri", async ({ page }) => {
  // Dal foglio all'immagine: l'area stampabile comincia ai margini
  const expected = PORTRAIT.map((e) => mapCorners(e, (p) => ({ x: p.x - ON_PAPER.x, y: p.y - ON_PAPER.y })));
  const sheet = await compose(page, { elements: PORTRAIT, view: { area: ON_PAPER }, expected, size: ON_PAPER, print: options("Foglio 1") });
  // Un pixel ogni 1/300 di pollice: la stampante non deve cambiare la scala
  expect(Math.abs(sheet.width - (ON_PAPER.width / 25.4) * 300)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(sheet.height - (ON_PAPER.height / 25.4) * 300)).toBeLessThanOrEqual(0.5);
  expectCorners(sheet, expected, TOLERANCE_MM);
  await expectSent(page, sheet, "Foglio 1");
  await expectBackendHealthy(page);
});

test("componi resa: anteprima uguale alla stampa", async ({ page }) => {
  const whole: Rect = { x: 0, y: 0, ...PAPER };
  const onSheet = PORTRAIT.map((e) => mapCorners(e, (p) => p));
  const inArea = PORTRAIT.map((e) => mapCorners(e, (p) => ({ x: p.x - ON_PAPER.x, y: p.y - ON_PAPER.y })));
  const print = await compose(page, { elements: PORTRAIT, view: { area: ON_PAPER }, expected: inArea, size: ON_PAPER });
  // Contro la stampa vera, non contro il modello
  const printed = print.read.map((r) => {
    const back = (c: Corner) => ({ x: r[c].x + ON_PAPER.x, y: r[c].y + ON_PAPER.y });
    return { nw: back("nw"), ne: back("ne"), se: back("se"), sw: back("sw") };
  });
  // A 110 dpi le foto vengono dalla copia per le miniature, a 200 da quella per l'anteprima
  for (const dpi of [110, 200]) {
    const preview = await compose(page, { elements: PORTRAIT, view: { area: whole, dpi }, expected: onSheet, size: whole });
    expectCorners(preview, printed, 25.4 / dpi);
  }
});

test("componi resa: ritaglio in millimetri", async ({ page }) => {
  const toImage = (p: { x: number; y: number }) => ({ x: p.x - ON_PAPER.x, y: p.y - ON_PAPER.y });
  const expected = CROPPED.map((e) => mapCorners(e, toImage));
  // Ai lati dei due confini, entro la tolleranza più un pixel sfumato: rosso di qua, blu di là; e fuori dal ritaglio bianco
  const gap = TOLERANCE_MM + 0.1;
  const at = (e: Placed, u: number, v: number, dx: number, dy: number) => {
    const p = turned((u - 0.5) * e.width + dx, (v - 0.5) * e.height + dy, e.angle);
    return toImage({ x: e.cx + p.x, y: e.cy + p.y });
  };
  const points = CROPPED.flatMap((e) => [
    { p: at(e, 0.25, 0.1, -gap, 0), color: "rosso" },
    { p: at(e, 0.25, 0.1, gap, 0), color: "blu" },
    { p: at(e, 0.1, 0.25, 0, -gap), color: "rosso" },
    { p: at(e, 0.1, 0.25, 0, gap), color: "blu" },
    ...[at(e, 0, 0.5, -1, 0), at(e, 1, 0.5, 1, 0), at(e, 0.5, 0, 0, -1), at(e, 0.5, 1, 0, 1)].map((p) => ({ p, color: "bianco" })),
  ]);
  const sheet = await compose(page, {
    elements: CROPPED,
    view: { area: ON_PAPER },
    expected,
    size: ON_PAPER,
    probes: points.map(({ p }) => p),
    print: options("Foglio ritagliato"),
  });
  expectCorners(sheet, expected, TOLERANCE_MM, CROPPED_COLORS);
  sheet.probed.forEach(([r, g, b], i) => {
    const seen = r > 245 && g > 245 && b > 245 ? "bianco" : r > 150 && b < 80 ? "rosso" : b > 150 && r < 80 ? "blu" : `${r} ${g} ${b}`;
    expect(seen, `elemento ${Math.floor(i / 8) + 1}, punto ${(i % 8) + 1}`).toBe(points[i].color);
  });
  await expectSent(page, sheet, "Foglio ritagliato");
  await expectBackendHealthy(page);
});

test("componi resa: ritaglio uguale alla stampa", async ({ page }) => {
  const whole: Rect = { x: 0, y: 0, ...PAPER };
  const inArea = CROPPED.map((e) => mapCorners(e, (p) => ({ x: p.x - ON_PAPER.x, y: p.y - ON_PAPER.y })));
  const print = await compose(page, { elements: CROPPED, view: { area: ON_PAPER }, expected: inArea, size: ON_PAPER });
  const printed = print.read.map((r) => {
    const back = (c: Corner) => ({ x: r[c].x + ON_PAPER.x, y: r[c].y + ON_PAPER.y });
    return { nw: back("nw"), ne: back("ne"), se: back("se"), sw: back("sw") };
  });
  for (const dpi of [110, 200]) {
    const onSheet = CROPPED.map((e) => mapCorners(e, (p) => p));
    const preview = await compose(page, { elements: CROPPED, view: { area: whole, dpi }, expected: onSheet, size: whole });
    expectCorners(preview, printed, 25.4 / dpi, CROPPED_COLORS);
  }
});

test("componi resa: chi sta sopra copre chi sta sotto", async ({ page }) => {
  const photo = element("foto", 105, 100, 100, 80, 0);
  const blank = element("bianca", 125, 120, 60, 60, 12);
  const whole: Rect = { x: 0, y: 0, ...PAPER };
  // Un punto coperto da tutti e due, e uno solo della foto
  const probes = [{ x: 135, y: 120 }, { x: 70, y: 130 }];
  const draw = (elements: Placed[]) => compose(page, { elements, view: { area: whole }, expected: [], size: whole, probes });
  const above = await draw([photo, blank]);
  const below = await draw([blank, photo]);
  // La pagina di un PDF è un foglio bianco, non un lucido
  for (const c of above.probed[0]) expect(c).toBeGreaterThan(245);
  for (const [r, , b] of [above.probed[1], below.probed[0], below.probed[1]]) {
    expect(r).toBeLessThan(40);
    expect(b).toBeGreaterThan(170);
  }
});

test("componi resa: verso e margini", async ({ page }) => {
  // Il foglio in orizzontale gira di un quarto in senso orario sulla carta in verticale: calcolato dalla carta,
  // senza passare dall'area del foglio
  const expected = LANDSCAPE.map((e) => mapCorners(e, (p) => ({ x: PAPER.width - p.y - ON_PAPER.x, y: p.x - ON_PAPER.y })));
  const sheet = await compose(page, {
    elements: LANDSCAPE,
    view: { area: ON_LANDSCAPE, turns: 1 },
    expected,
    size: ON_PAPER,
    print: options("Foglio orizzontale"),
  });
  expect(sheet.height).toBeGreaterThan(sheet.width);
  expectCorners(sheet, expected, TOLERANCE_MM);
  await expectSent(page, sheet, "Foglio orizzontale");
  await expectBackendHealthy(page);
});

test("componi resa: retro capovolto", async ({ page }) => {
  // Il foglio gira di mezzo giro sulla carta: quello che sul foglio è in alto a sinistra finisce in basso a destra
  const onPaper = (p: { x: number; y: number }) => ({ x: PAPER.width - p.x - ON_PAPER.x, y: PAPER.height - p.y - ON_PAPER.y });
  const upright = PORTRAIT.map((e) => mapCorners(e, onPaper));
  const portrait = await compose(page, {
    elements: PORTRAIT,
    view: { area: { ...ON_PAPER, x: MARGINS.right, y: MARGINS.bottom } },
    asPrinted: { landscape: false, upsideDown: true },
    expected: upright,
    size: ON_PAPER,
  });
  expectCorners(portrait, upright, TOLERANCE_MM);
  // In orizzontale il quarto di giro resta, e si aggiunge il mezzo giro
  const across = LANDSCAPE.map((e) => mapCorners(e, (p) => onPaper({ x: PAPER.width - p.y, y: p.x })));
  const landscape = await compose(page, {
    elements: LANDSCAPE,
    view: { area: { ...ON_LANDSCAPE, x: MARGINS.bottom, y: MARGINS.left } },
    asPrinted: { landscape: true, upsideDown: true },
    expected: across,
    size: ON_PAPER,
  });
  expect(landscape.height).toBeGreaterThan(landscape.width);
  expectCorners(landscape, across, TOLERANCE_MM);
});

test("componi resa: foto e ritagli grandi", async ({ page }) => {
  const result = await page.evaluate(async (area) => {
    const at = (path: string) => import(path);
    const { openDocument, MAX_SHEET_PIXELS, PRINTER_MAX_JPEG_BYTES } = (await at("/src/lib/pages.ts")) as typeof import("../src/lib/pages");
    const { composeSheet } = (await at("/src/lib/composeSheet.ts")) as typeof import("../src/lib/composeSheet");

    // 48 megapixel di rumore: il JPEG del foglio non si comprime bene
    const tile = new OffscreenCanvas(500, 500);
    const t = tile.getContext("2d")!;
    const noise = t.createImageData(500, 500);
    for (let i = 0; i < noise.data.length; i += 4) {
      for (let c = 0; c < 3; c++) noise.data[i + c] = Math.random() * 255;
      noise.data[i + 3] = 255;
    }
    t.putImageData(noise, 0, 0);
    const big = new OffscreenCanvas(8000, 6000);
    const b = big.getContext("2d")!;
    b.fillStyle = b.createPattern(tile, "repeat")!;
    b.fillRect(0, 0, 8000, 6000);
    const jpeg = await big.convertToBlob({ type: "image/jpeg", quality: 0.5 });
    big.width = 0;

    // Quante foto intere sono aperte insieme
    let open = 0;
    let most = 0;
    let decoded = 0;
    const decode = window.createImageBitmap.bind(window) as (...args: unknown[]) => Promise<ImageBitmap>;
    window.createImageBitmap = (async (...args: unknown[]) => {
      const bitmap = await decode(...args);
      if (bitmap.width * bitmap.height > 40_000_000) {
        decoded += 1;
        most = Math.max(most, ++open);
        const close = bitmap.close.bind(bitmap);
        bitmap.close = () => {
          open -= 1;
          close();
        };
      }
      return bitmap;
    }) as typeof createImageBitmap;

    const names = ["a", "b", "c", "d"];
    const sources = new Map<string, Awaited<ReturnType<typeof openDocument>>>();
    for (const n of names) sources.set(n, await openDocument(new File([jpeg], `${n}.jpg`, { type: "image/jpeg" })));
    const opened = decoded;
    const elements = names.map((source, i) => ({
      id: source, kind: "page" as const, source, page: 1, cx: i % 2 ? 155 : 55, cy: i < 2 ? 75 : 220, width: 130, height: 97.5, angle: 90,
    }));
    const sheet = await composeSheet({ id: "f1", elements }, sources, { area });
    // Ritagliate molto: la pagina intera sarebbe larga più di due metri, ma se ne disegna solo la parte che si vede
    const zoomed = elements.map((e) => ({ ...e, crop: { x: 0.45, y: 0.45, width: 0.05, height: 0.05 } }));
    const cropped = await composeSheet({ id: "f1", elements: zoomed }, sources, { area });
    // Un peso massimo più basso si rispetta, abbassando la qualità
    const light = await composeSheet({ id: "f1", elements }, sources, { area, maxBytes: Math.round(sheet.size * 0.7) });
    // Un formato enorme si disegna a meno dpi, non con un canvas che il webview non regge
    const huge = await composeSheet({ id: "f2", elements: [] }, sources, { area: { x: 0, y: 0, width: 600, height: 600 } });
    for (const doc of sources.values()) doc.release();
    const pixels = async (blob: Blob) => {
      const bitmap = await decode(blob);
      const n = bitmap.width * bitmap.height;
      bitmap.close();
      return n;
    };
    return {
      drawn: decoded - opened, most, open, bytes: sheet.size, lightBytes: light.size, croppedBytes: cropped.size, croppedPixels: await pixels(cropped), pixels: await pixels(sheet), hugePixels: await pixels(huge),
      maxBytes: PRINTER_MAX_JPEG_BYTES, maxPixels: MAX_SHEET_PIXELS,
    };
  }, ON_PAPER);
  // Quattro foto per ognuno dei tre fogli
  expect(result).toMatchObject({ drawn: 12, most: 1, open: 0 });
  expect(result.bytes).toBeLessThanOrEqual(result.maxBytes);
  expect(result.croppedBytes).toBeLessThanOrEqual(result.maxBytes);
  expect(result.croppedPixels).toBeLessThanOrEqual(result.maxPixels);
  expect(result.lightBytes).toBeLessThanOrEqual(result.bytes * 0.7 + 1);
  expect(result.pixels).toBeLessThanOrEqual(result.maxPixels);
  expect(result.hugePixels).toBeLessThanOrEqual(result.maxPixels);
});
