// Strumenti comuni delle prove e2e: avvio dell'app con uno scenario, file di
// prova generati al volo e misura degli spostamenti del layout.
import { deflateSync } from "node:zlib";
import { test as base, expect, type Page } from "@playwright/test";
import type { E2EControl, SentPage } from "../src/e2e/mockBackend";
import type { Scenario, ScenarioName } from "../src/e2e/scenarios";
import { FOUND, SCAN_NOW, SCENARIOS } from "../src/e2e/scenarios";
import { editorTitle } from "./aiuti/editor";
import { scanPanelTitle } from "./aiuti/scansione";
import { goTo, printTile, scanTile } from "./aiuti/scrivania";

/** Un file per la finestra di scelta: nome, tipo e contenuto */
type FilePayload = { name: string; mimeType: string; buffer: Buffer };

export type { ScenarioName };
export { expect, SCAN_NOW };

// Gli aiuti che cercano gli elementi di un'area stanno in aiuti/<area>.ts:
// qui si riesportano con lo stesso nome, così gli spec importano tutto da qui
export { copyTile, desk, goTo, printTile, scanTile, TILE_NAMES } from "./aiuti/scrivania";
export { scanButton, scanPanel, scanPanelTitle, statusLine } from "./aiuti/scansione";
export { choosePages, editorClose, editorTitle, openMoreOptions, optionSwitch, printButton, sheetsBox } from "./aiuti/editor";
export { cancelRun, resumeRun, runPanel, runSteps } from "./aiuti/stampa";
export { docCard, docCards, docPanel } from "./aiuti/documenti";

/**
 * Il `test` di Playwright con un controllo in più alla fine di ogni prova:
 * il finto backend non ha visto comandi sconosciuti né pagine sovrapposte.
 */
export const test = base.extend<{ healthyBackend: void }>({
  healthyBackend: [
    async ({ page }, use) => {
      await use();
      const installed = await page.evaluate(() => "__e2e" in window).catch(() => false);
      if (installed) await expectBackendHealthy(page);
    },
    { auto: true },
  ],
});

interface OpenOptions {
  scenario?: ScenarioName;
  /** Con false parte dalla ricerca, come al primo avvio */
  savedPrinter?: boolean;
  /**
   * L'ultimo stato letto, salvato dall'avvio precedente: di solito è lo stesso
   * dello scenario (true, il caso normale); false = nessuno, come appena scelta.
   */
  savedStatus?: boolean | ScenarioName;
  /**
   * L'indirizzo da aprire. "/?barra-stretta" era la barra a icone: da T6
   * non c'è più, e l'app mostra la Scrivania normale.
   * "/?modalita-scansione" (il parametro di prova di T5, tolto da T6) porta
   * all'editor in modalità scansione: se l'app non lo conosce più, mostra la
   * Scrivania e da lì si preme il riquadro Scansiona, come l'utente
   * (openScanModeShim). Per vedere l'app con il parametro così com'è, senza
   * riquadro, si apre l'app e poi `page.goto` con il parametro.
   */
  path?: string;
}

/** La stampante come la salva l'app dopo averla scelta (lib/storage.ts) */
const SAVED_PRINTER = {
  target: { host: FOUND.address, port: FOUND.port, path: FOUND.path },
  label: "OfficeJet 3830",
  uuid: FOUND.uuid,
};

/** Apre l'app con il finto backend nello scenario scelto e avvia la misura del layout. */
export async function openApp(page: Page, opts: OpenOptions = {}) {
  const { scenario = "pronta", savedPrinter = true, savedStatus = savedPrinter, path = "/" } = opts;
  const last = savedStatus === false ? null : SCENARIOS[savedStatus === true ? scenario : savedStatus].status;
  await page.addInitScript(
    ({ scenario, printer, last }) => {
      window.__E2E_SCENARIO__ = scenario;
      if (printer) localStorage.setItem("printdesk.printer", JSON.stringify(printer));
      if (last) localStorage.setItem("printdesk.lastStatus", JSON.stringify({ ...last, checkedAt: Date.now() - 60_000 }));
    },
    { scenario, printer: savedPrinter ? SAVED_PRINTER : null, last },
  );
  await page.addInitScript(watchLayout);
  await page.goto(path);
  if (new URL(path, "http://localhost").searchParams.has("modalita-scansione")) await openScanModeShim(page);
}

/**
 * Dopo `?modalita-scansione`: l'editor in modalità scansione, già aperto dal
 * parametro (T5) o dal riquadro Scansiona della Scrivania (da T6 il
 * parametro non c'è più). Lo spec di design di T5 lo apre ancora così.
 */
async function openScanModeShim(page: Page) {
  await expect(scanPanelTitle(page).or(scanTile(page))).toBeVisible({ timeout: 10_000 });
  if (await scanTile(page).isVisible()) await scanTile(page).click();
  await expect(scanPanelTitle(page)).toBeVisible();
}

/**
 * La barra laterale: solo le voci (T6, il blocco di stato non c'è più). La
 * prima `complementary` della pagina: nell'editor è nascosta, e la
 * `complementary` che resta è il pannello dell'editor
 */
export const sidebar = (page: Page) => page.getByRole("complementary");
/**
 * Lo stato della stampante: la pillola al centro della barra del titolo (T6,
 * prima era il blocco di stato in fondo alla barra laterale). Lo stesso
 * elemento di `pill`, con il nome di prima per gli spec che lo usano
 */
export const zone = (page: Page) => pill(page);
/** La parola della pillola ("Pronta", "In scansione", "Stampa relazione.pdf"): `pillWord` */
export const zoneWord = (page: Page) => pillWord(page);

/**
 * La barra del titolo, alta 52 px in cima alla finestra (`data-titlebar`, T6):
 * nell'editor, a finestra intera, ha a sinistra `Chiudi`, il nome del file e
 * il dettaglio ("3 pagine · A4 · dal Mac"), come la `.bar` delle tavole. Sta
 * dentro il `main` dell'editor (nelle tavole `.main > .bar`): gli spec
 * cercano il dettaglio e `Chiudi` anche da lì.
 */
export const titleBar = (page: Page) => page.locator("[data-titlebar]");

/**
 * La pillola di stato al centro della barra del titolo (T5): un pulsante con
 * il nome che comincia per "Stato della stampante" (per esempio "Stato della
 * stampante: Pronta, A4 nel vassoio"), che apre il riquadro dello stato. Le
 * sue parti si riconoscono da `data-part`: `dot` (il pallino colorato),
 * `word` (la parola in grassetto), `detail` (il dettaglio), `cartridge` (le
 * due cartucce piccole), `arrow` (la freccia), `progress` (la barra di
 * avanzamento della stampa in corso).
 */
export const pill = (page: Page) => page.getByRole("button", { name: /^Stato della stampante\b/ });
/** La parola della pillola ("Pronta", "Serve carta", "Stampa relazione.pdf") */
export const pillWord = (page: Page) => pillPart(page, "word");
/** Il dettaglio della pillola ("A4 nel vassoio", "foglio 1 di 3") */
export const pillDetail = (page: Page) => pillPart(page, "detail");
export type PillPart = "dot" | "word" | "detail" | "cartridge" | "arrow" | "progress";
export const pillPart = (page: Page, part: PillPart) => pill(page).locator(`[data-part="${part}"]`);
/** Il riquadro che la pillola apre: inchiostro, stampa in corso, collegamenti */
export const pillPanel = (page: Page) => page.getByRole("dialog", { name: "Stato della stampante" });

/**
 * La pagina Stampante dal riquadro della pillola: il collegamento «Stampante
 * e manutenzione» (T6, prima «Dettagli e manutenzione» del blocco di stato)
 */
export async function openPrinterFromPill(page: Page) {
  await pill(page).click();
  const name = "Stampante e manutenzione";
  const panel = pillPanel(page);
  await panel.getByRole("button", { name, exact: true }).or(panel.getByRole("link", { name, exact: true })).click();
}

/** I colori del pallino della pillola, dalla tavola Sistema (tema chiaro) */
export const PILL_DOT = {
  /** Verde: pronta */
  ok: "rgb(47, 158, 107)",
  /** Mirtillo: un lavoro in corso (stampa, scansione, fotocopia, manutenzione) */
  busy: "rgb(60, 93, 222)",
  /** Ambra: da fare o da guardare (gira i fogli, inchiostro basso) */
  warn: "rgb(214, 158, 46)",
  /** Rosso: un blocco (serve carta) */
  block: "rgb(194, 65, 12)",
  /** Grigio: a riposo o senza risposta */
  idle: "rgb(150, 152, 159)",
} as const;

/** Il colore di sfondo del pallino della pillola, come lo disegna il browser */
export const pillDotColor = (page: Page) =>
  pillPart(page, "dot").evaluate((el) => getComputedStyle(el).backgroundColor);

/** Il campo file principale (il secondo, "Aggiungi un file", aggiunge al documento aperto) */
export const fileInput = (page: Page) => page.locator('input[type="file"]:not([aria-label])');
/** Sceglie i file come dal campo principale: si apre l'editor con questi */
export const chooseFiles = (page: Page, files: FilePayload | FilePayload[]) => fileInput(page).setInputFiles(files);

/** Trascina un PDF sulla finestra e lo lascia cadere, come dal Finder */
export async function dropPdf(page: Page, name: string, pages: number) {
  const bytes = [...makePdf(pages)];
  await page.evaluate(
    ({ name, bytes }) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
      const target = document.querySelector("main") ?? document.body;
      for (const type of ["dragenter", "dragover", "drop"]) {
        target.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
      }
    },
    { name, bytes },
  );
}

/** Conta le finestre di scelta del file aperte da qui in poi */
export function countChoosers(page: Page) {
  const seen = { n: 0 };
  page.on("filechooser", () => seen.n++);
  return seen;
}

/** La spiegazione sotto l'interruttore Senza bordi spento */
export const BORDERLESS_NO = "Solo su carta fotografica. Con buste e Legal non si può.";

/**
 * Apre l'app all'ora fissa SCAN_NOW, o a quella dello scenario (nomi e date
 * delle scansioni sempre uguali, anche negli screenshot) e va a Documenti, o
 * con "Scansione" all'editor in modalità scansione (il riquadro Scansiona).
 * Il cambio di pagina (voluto, dopo un clic) sposta quello che c'è: la misura
 * degli spostamenti riparte da lì, così vale per tutto quello che la pagina fa
 * da sola.
 */
export async function openSection(page: Page, section: "Scansione" | "Documenti", opts: OpenOptions = {}) {
  const scenario: Scenario | undefined = opts.scenario && SCENARIOS[opts.scenario];
  await page.clock.setFixedTime(scenario?.now ?? SCAN_NOW);
  await openApp(page, opts);
  await expect(zoneWord(page)).toHaveText("Pronta");
  await goTo(page, section);
  await restartLayoutWatch(page);
}

export type Place = "Scrivania" | "Documenti" | "Stampante";
/** Le voci della barra laterale ("Documenti 3" quando ci sono documenti) */
/**
 * Le voci della barra laterale, il blocco "Sezioni" (la barra è del tronco,
 * T6: le sue voci si cercano solo da qui). Con includeHidden anche quando è
 * nascosta dietro un foglio.
 */
export const sections = (page: Page, opts: { includeHidden?: boolean } = {}) =>
  page.getByRole("navigation", { name: "Sezioni", ...opts });
export const navItem = (page: Page, place: Place) =>
  sections(page).getByRole("button", { name: new RegExp(`^${place}\\b`) });

/** Lo stato del finto backend: archivio, scansioni partite, file aperti… */
export const backend = <K extends keyof E2EControl>(page: Page, key: K) =>
  page.evaluate((k) => window.__e2e[k as keyof E2EControl] as unknown, key as string) as Promise<E2EControl[K]>;

export async function setScenario(page: Page, name: ScenarioName) {
  await page.evaluate((n) => window.__e2e.setScenario(n), name);
}

/**
 * L'app con la stampante pronta, poi l'editor con un file: il riquadro apre
 * la scelta del file e l'editor arriva col file scelto (di partenza un PDF di
 * 3 pagine; la prova può sceglierne un altro dopo).
 */
export async function openPrint(page: Page, opts: OpenOptions & { file?: FilePayload } = {}) {
  await openApp(page, opts);
  // La prima lettura dello stato è arrivata (lo scenario può non essere "pronta")
  await expect(zoneWord(page)).not.toHaveText("Un attimo");
  const chooser = page.waitForEvent("filechooser");
  await printTile(page).click();
  const file = opts.file ?? { name: "relazione.pdf", mimeType: "application/pdf", buffer: makePdf(3) };
  await (await chooser).setFiles(file);
  await expect(editorTitle(page, file.name)).toBeVisible();
  // Il file contato (o il motivo per cui non si apre): da qui il documento non cambia
  await expect(page.getByRole("main").getByText(/^(\d+ pagin[ae] · |Non si può stampare$)/)).toBeVisible({ timeout: 10_000 });
  // Dalla Scrivania all'editor la barra laterale se ne va (voluto, dopo un clic): da qui in poi niente si muove
  await restartLayoutWatch(page);
}

/**
 * Riparte da zero con la misura degli spostamenti. Serve dopo un cambio di
 * disposizione voluto (la stampante passa da pronta a un avviso): non è uno
 * spostamento, è un'altra schermata.
 */
export async function restartLayoutWatch(page: Page) {
  await settle(page);
  // Due fotogrammi: il primo registra le posizioni da cui partire
  await page.evaluate(() => {
    window.__layout.reset();
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

/**
 * Al massimo tanto `settle` aspetta la fine della ricerca dello scanner: una
 * che non finisce (ferma dietro una stampa trattenuta con holdJobs) non la blocca
 */
const SCANNER_SEARCH_WAIT_MS = 3_000;

/**
 * Aspetta che la ricerca dello scanner del finto backend sia finita (finita
 * lei, "Fai N copie" del foglio Fotocopia si accende), poi che animazioni e
 * transizioni finite siano concluse (gli spinner, che girano per sempre, non
 * contano), poi due fotogrammi.
 */
export async function settle(page: Page) {
  await page
    .waitForFunction(() => (window.__e2e?.scannerSearches ?? 0) === 0, undefined, { timeout: SCANNER_SEARCH_WAIT_MS })
    .catch(() => {});
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity).length,
      ),
    )
    .toBe(0);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Aspetta che l'app mandi altre `n` richieste `cmd` da adesso (giri di aggiornamento, letture del lavoro). */
export async function waitForCalls(page: Page, cmd: string, n: number) {
  const count = () => page.evaluate((c) => window.__e2e.calls.filter((call) => call.cmd === c).length, cmd);
  const start = await count();
  await expect.poll(async () => (await count()) - start, { timeout: 10_000 }).toBeGreaterThanOrEqual(n);
}

export async function holdJobs(page: Page, on: boolean) {
  await page.evaluate((v) => window.__e2e.hold(v), on);
}

export const sentPages = (page: Page): Promise<SentPage[]> => page.evaluate(() => window.__e2e.pages);

/** Una pagina alla volta (la successiva solo a lavoro finito) e nessun comando sconosciuto. */
export async function expectBackendHealthy(page: Page) {
  const { overlaps, unknown } = await page.evaluate(() => ({
    overlaps: window.__e2e.overlaps,
    unknown: window.__e2e.unknown,
  }));
  expect(unknown, "comandi che il finto backend non conosce").toEqual([]);
  expect(overlaps, "pagine inviate con il lavoro precedente ancora aperto").toEqual([]);
}

// ——— Spostamenti del layout ———

interface Shift {
  at: number;
  what: string;
  from: string;
  to: string;
}

declare global {
  interface Window {
    __layout: {
      shifts: Shift[];
      cls: number;
      sources: string[];
      zone: string[];
      reset: () => void;
      /** Legge subito i layout-shift che l'observer non ha ancora consegnato */
      flush: () => void;
    };
  }
}

/**
 * Gira nella pagina prima dell'app. Due misure:
 * - `cls`: la somma dei layout-shift del browser (Layout Instability API,
 *   c'è solo in Chromium);
 * - `shifts`: a ogni fotogramma confronta la posizione di layout (senza
 *   trasformazioni, come fa il browser) degli elementi già presenti. Funziona
 *   anche in WebKit. Come il browser, ignora i 500 ms dopo un clic o un tasto.
 *   Se React rimonta un pezzo di pagina gli elementi sono nuovi: titoli,
 *   pulsanti, campi e sezioni con un nome si riconoscono anche dal testo, così
 *   un salto si vede pure lì. Le posizioni sono in pixel interi
 *   (offsetTop/offsetLeft): sotto il mezzo pixel la misura non vede.
 * Registra anche le misure della pillola di stato (`zone`, prima il blocco di
 * stato), che non devono cambiare da sole.
 */
function watchLayout() {
  const shifts: Shift[] = [];
  const sources: string[] = [];
  const zone: string[] = [];
  let cls = 0;
  let lastInput = -Infinity;

  let observer: PerformanceObserver | null = null;
  const record = (entries: PerformanceEntryList) => {
    for (const entry of entries as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
      if (entry.hadRecentInput) continue;
      cls += entry.value;
      type Source = { node?: Node; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly };
      const rect = (r: DOMRectReadOnly) => `${r.x},${r.y} ${r.width}×${r.height}`;
      for (const src of (entry as unknown as { sources?: Source[] }).sources ?? []) {
        const el = src.node instanceof HTMLElement ? src.node : src.node?.parentElement;
        sources.push(
          `${Math.round(entry.startTime)} ms ${el ? describe(el) : "?"}: ${rect(src.previousRect)} → ${rect(src.currentRect)} (${entry.value.toPrecision(2)})`,
        );
      }
    }
  };
  try {
    observer = new PerformanceObserver((list) => record(list.getEntries()));
    observer.observe({ type: "layout-shift", buffered: true });
  } catch {
    // WebKit: niente Layout Instability API, resta la misura per fotogrammi
  }

  for (const type of ["pointerdown", "keydown"]) {
    addEventListener(type, () => (lastInput = performance.now()), true);
  }

  // Solo la posizione, come il CLS: un elemento che cresce verso il basso non sposta niente
  const box = (el: HTMLElement) => {
    let x = 0;
    let y = 0;
    for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) {
      x += n.offsetLeft;
      y += n.offsetTop;
    }
    return `${x},${y}`;
  };
  const describe = (el: HTMLElement) => {
    const label = el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 40) ?? "";
    return `<${el.tagName.toLowerCase()}> ${label}`;
  };

  /** Un nome che resta uguale se React rimonta l'elemento: ruolo e testo */
  const LANDMARKS = "h1, h2, h3, button, input, select, label, [aria-label]";
  const landmarkKey = (el: HTMLElement) =>
    el.matches(LANDMARKS) ? `${el.tagName}|${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 60)}` : null;

  let previous = new Map<HTMLElement, string>();
  let previousByKey = new Map<string, string>();
  const frame = () => {
    const now = performance.now();
    const current = new Map<HTMLElement, string>();
    const currentByKey = new Map<string, string>();
    const fresh: [HTMLElement, string, string][] = [];
    const root = document.getElementById("root");
    if (root) {
      const seen = new Set<string>();
      for (const el of root.querySelectorAll<HTMLElement>("*")) {
        // Solo elementi visibili e disposti dal layout
        if (!el.offsetParent && getComputedStyle(el).position !== "fixed") continue;
        const b = box(el);
        current.set(el, b);
        let key = landmarkKey(el);
        if (key) {
          // Testi uguali (due "Stampa"): si distinguono dall'ordine
          for (let n = 2; seen.has(key); n++) key = `${key.replace(/#\d+$/, "")}#${n}`;
          seen.add(key);
          currentByKey.set(key, b);
          if (!previous.has(el)) fresh.push([el, key, b]);
        }
      }
      // Lo stato della stampante: la pillola (T6), un pulsante "Stato della stampante: …"
      const zoneEl = root.querySelector<HTMLElement>('button[aria-label^="Stato della stampante"]');
      if (zoneEl) {
        const size = `${zoneEl.offsetWidth}×${zoneEl.offsetHeight}`;
        if (zone[zone.length - 1] !== size) zone.push(size);
      }
    }
    if (now - lastInput > 500) {
      // Prima i rimontati: sono pochi e il messaggio mostra solo le prime voci
      for (const [el, key, b] of fresh) {
        const before = previousByKey.get(key);
        if (before && before !== b) shifts.push({ at: Math.round(now), what: `${describe(el)} (rimontato)`, from: before, to: b });
      }
      for (const [el, b] of current) {
        const before = previous.get(el);
        if (before && before !== b) shifts.push({ at: Math.round(now), what: describe(el), from: before, to: b });
      }
    }
    previous = current;
    previousByKey = currentByKey;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  window.__layout = {
    shifts,
    get cls() {
      return cls;
    },
    zone,
    sources,
    reset: () => {
      shifts.length = 0;
      sources.length = 0;
      zone.length = 0;
      cls = 0;
      previous = new Map();
      previousByKey = new Map();
    },
    flush: () => {
      if (observer) record(observer.takeRecords());
    },
  };
}

/** Nessuno spostamento dall'avvio a qui, e la pillola di stato sempre della stessa misura. */
export async function expectNoLayoutShift(page: Page) {
  // Le ultime modifiche: animazioni finite, due fotogrammi, i layout-shift ancora in coda
  await settle(page);
  const { shifts, cls, sources, zone } = await page.evaluate(() => (window.__layout.flush(), {
    sources: window.__layout.sources,
    shifts: window.__layout.shifts.slice(0, 12).map((s) => `${s.at} ms ${s.what}: ${s.from} → ${s.to}`),
    cls: window.__layout.cls,
    zone: window.__layout.zone,
  }));
  expect(zone.length, `la pillola di stato ha cambiato misura: ${zone.join(" → ")}`).toBeLessThanOrEqual(1);
  expect(shifts, "elementi che si sono spostati").toEqual([]);
  expect(cls, `Cumulative Layout Shift (solo Chromium): ${sources.join("; ")}`).toBe(0);
}

// ——— File di prova ———

/** Un PDF A4 di `pages` pagine, ognuna con un riquadro e il suo numero. */
export function makePdf(pages: number): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) && objects.length;
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // Pages, scritto dopo
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  for (let n = 1; n <= pages; n++) {
    const stream = `0.85 0.9 1 rg 60 60 475 722 re f 0 0 0 rg BT /F1 64 Tf 150 420 Td (Pagina ${n}) Tj ET`;
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R ` +
          `/Resources << /Font << /F1 ${font} 0 R >> >> >>`,
      ),
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${pages} >>`;

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Una "foto" PNG con un gradiente: orizzontale se width > height. */
export function makePng(width: number, height: number): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // nessun filtro
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 3;
      raw[i] = Math.round((x / width) * 255);
      raw[i + 1] = Math.round((y / height) * 255);
      raw[i + 2] = 160;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit per canale
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A4 a 300 dpi (lib/pages.ts, pagePixels) */
export const A4_300DPI = { width: 2480, height: 3508 };
