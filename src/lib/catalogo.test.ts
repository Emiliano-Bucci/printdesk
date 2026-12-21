// Il catalogo delle schermate (docs/design/catalogo/) contro il repo: ogni
// screenshot di regressione e ogni tavola della contro-proposta hanno la loro
// voce, con i campi del formato e valori che esistono davvero (scenari, tavole,
// task del piano, dati degli scenari). Gli elenchi da coprire si leggono dai
// file, non sono scritti qui.
//
// I file si leggono con import.meta.glob di Vite (testo grezzo): niente API di
// Node nel typecheck di src/.
import { describe, expect, it } from "vitest";

// Vite vuole le opzioni di import.meta.glob scritte lì, come oggetto letterale
type Files = Record<string, string>;

/** Il nome del file dopo l'ultima barra: "../../e2e/dark.spec.ts" → "dark.spec.ts" */
const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** Il percorso dalla radice del repo: "../../e2e/dark.spec.ts" → "e2e/dark.spec.ts" */
const fromRoot = (path: string) => path.replace(/^(\.\.\/)+/, "");

const CATALOG = import.meta.glob("../../docs/design/catalogo/*.md", { query: "?raw", import: "default", eager: true }) as Files;
/** Solo i nomi delle tavole: non serve il loro contenuto */
const BOARDS = new Set(Object.keys(import.meta.glob("../../design/proposte-ux/cp/*.html", { query: "?raw" })).map(base));
const SCENARIO_FILES = import.meta.glob("../e2e/scenarios/*.ts", { query: "?raw", import: "default", eager: true }) as Files;
const FIXTURES = import.meta.glob("../../e2e/fixtures.ts", { query: "?raw", import: "default", eager: true }) as Files;
/** Gli spec degli screenshot di regressione: quelli di oggi e quelli per area dopo T4 */
const SPECS = import.meta.glob(["../../e2e/screens.spec.ts", "../../e2e/screens/*.spec.ts", "../../e2e/dark.spec.ts", "../../e2e/scuro/*.spec.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Files;

/** La finestra `.win` delle tavole */
const WIN = { width: 1120, height: 720 };
/** Le tavole di riferimento: non sono schermate, niente regione di confronto */
const REFERENCE_BOARDS = new Set(["cp/sistema.html", "cp/sistema-scuro.html", "cp/stati.html", "cp/stati-scuro.html", "cp/palette.html"]);
/** I task scuri del piano */
const DARK_TASKS = new Set([26, 27, 28, 29, 30, 31, 32, 33, 34, 36, 37]);

const WITH_BOARD = ["Tavola", "Tavola scura", "Scenario", "Passi", "Regione", "Task", "Task scuro", "Dati", "Testi", "Layout", "Componenti", "Stati"];
const WITHOUT_BOARD = ["Tavola", "Perché", "Scenario", "Task", "Testi", "Layout", "Componenti", "Stati"];

interface Entry {
  file: string;
  title: string;
  fields: Map<string, string>;
  /** Etichette ripetute nella stessa voce */
  repeated: string[];
}

/** Un valore senza gli apici inversi attorno: `cp/x.html` → cp/x.html */
const bare = (value: string) => value.replace(/^`(.*)`$/, "$1").trim();
const where = (e: Entry) => `${e.file} › ${e.title}`;

/** Le voci `### <stato>` di tutti i file, con le righe `- Etichetta: testo` */
function parseCatalog(): { entries: Entry[]; headings: Record<string, string> } {
  const entries: Entry[] = [];
  const headings: Record<string, string> = {};
  for (const path of Object.keys(CATALOG).sort()) {
    const file = base(path);
    const lines = CATALOG[path].split("\n");
    headings[file] = lines.find((l) => l.trim() !== "") ?? "";
    let current: Entry | null = null;
    for (const line of lines) {
      const heading = /^### (.+)$/.exec(line);
      if (heading) {
        current = { file, title: heading[1].trim(), fields: new Map(), repeated: [] };
        entries.push(current);
        continue;
      }
      if (/^#{1,2} /.test(line)) {
        current = null;
        continue;
      }
      const field = /^- ([^:`]+): (.*)$/.exec(line);
      if (field && current) {
        const label = field[1].trim();
        if (current.fields.has(label)) current.repeated.push(label);
        else current.fields.set(label, field[2].trim());
      }
    }
  }
  return { entries, headings };
}

/** I nomi dei test di uno spec che fanno uno screenshot (snap o toHaveScreenshot) */
function screenshotTests(source: string): string[] {
  const starts = [...source.matchAll(/\btest\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)];
  return starts
    .filter((m, i) => {
      const end = i + 1 < starts.length ? (starts[i + 1].index ?? source.length) : source.length;
      return /\bsnap\(|\.toHaveScreenshot\(/.test(source.slice(m.index ?? 0, end));
    })
    .map((m) => m[2].replace(/\\(.)/g, "$1"));
}

/** I nomi degli scenari: le chiavi degli oggetti `…SCENARIOS = { … } satisfies` */
function scenarioNames(): Set<string> {
  const names = new Set<string>();
  for (const source of Object.values(SCENARIO_FILES)) {
    for (const block of source.matchAll(/export const \w*SCENARIOS\w* = \{([\s\S]*?)\n\} satisfies/g)) {
      for (const key of block[1].matchAll(/^ {2}(?:"([a-z0-9-]+)"|([A-Za-z0-9_]+)):/gm)) names.add(key[1] ?? key[2]);
    }
  }
  return names;
}

/** Tutto il testo dove stanno i dati delle prove: scenari e fixtures */
const dataSources = () => [...Object.values(SCENARIO_FILES), ...Object.values(FIXTURES)].join("\n");

/** I valori di `Dati:` da ritrovare: quelli tra apici inversi, i nomi di file e le date */
function dataValues(dati: string): string[] {
  const quoted = [...dati.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  const rest = dati.replace(/`[^`]*`/g, " ");
  const files = [...rest.matchAll(/[\p{L}\p{N}_-]+\.(?:pdf|jpe?g|png|heic|tiff?)\b/giu)].map((m) => m[0]);
  const dates = [...rest.matchAll(/\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?\b/g)].map((m) => m[0]);
  return [...quoted, ...files, ...dates];
}

const hasBoard = (e: Entry) => e.fields.has("Tavola") && bare(e.fields.get("Tavola") ?? "") !== "nessuna";

describe("catalogo delle schermate", () => {
  const { entries, headings } = parseCatalog();

  it("catalogo: ogni screenshot ha la sua voce", () => {
    expect(entries.length, "il catalogo in docs/design/catalogo/ ha delle voci").toBeGreaterThan(0);
    const specs = Object.keys(SPECS).sort();
    expect(specs, "c'è almeno uno spec di screenshot").not.toEqual([]);

    const named = new Set(entries.flatMap((e) => (e.fields.has("Test") ? [bare(e.fields.get("Test") ?? "")] : [])));
    const all = specs.flatMap((s) => screenshotTests(SPECS[s]).map((name) => ({ spec: fromRoot(s), name })));
    expect(all.length, "gli spec hanno test con screenshot").toBeGreaterThan(0);

    const missing = all.filter((t) => !named.has(t.name)).map((t) => `${t.spec}: ${t.name}`);
    expect(missing, "screenshot senza una voce con la riga Test:").toEqual([]);

    // Al contrario: ogni riga Test: nomina uno screenshot che esiste ancora
    const existing = new Set(all.map((t) => t.name));
    const stale = entries.filter((e) => e.fields.has("Test") && !existing.has(bare(e.fields.get("Test") ?? ""))).map(where);
    expect(stale, "righe Test: che non nominano un test con screenshot").toEqual([]);
  });

  it("catalogo: ogni tavola ha la sua voce", () => {
    const boards = [...BOARDS].sort().map((f) => `cp/${f}`);
    expect(boards.length).toBeGreaterThan(0);
    const named = new Set(entries.flatMap((e) => ["Tavola", "Tavola scura"].map((l) => bare(e.fields.get(l) ?? ""))));
    expect(
      boards.filter((b) => !named.has(b)),
      "tavole che nessuna riga Tavola: o Tavola scura: nomina",
    ).toEqual([]);
  });

  it("catalogo: ogni voce ha i suoi campi", () => {
    expect(entries.length).toBeGreaterThan(0);
    const problems: string[] = [];
    for (const [file, first] of Object.entries(headings)) {
      if (!/^# \S/.test(first)) problems.push(`${file}: non si apre con "# <area>"`);
    }
    const seen = new Set<string>();
    for (const e of entries) {
      const key = `${e.file} › ${e.title}`;
      if (seen.has(key)) problems.push(`${key}: titolo ripetuto nello stesso file`);
      seen.add(key);
      if (!e.fields.has("Tavola")) {
        problems.push(`${where(e)}: manca la riga Tavola:`);
        continue;
      }
      for (const label of hasBoard(e) ? WITH_BOARD : WITHOUT_BOARD) {
        const value = e.fields.get(label);
        if (value === undefined) problems.push(`${where(e)}: manca la riga ${label}:`);
        else if (value === "" || /^(todo|tbd|\?+|…|\.\.\.)$/i.test(bare(value))) problems.push(`${where(e)}: ${label}: è vuoto o un segnaposto`);
      }
      for (const label of e.repeated) problems.push(`${where(e)}: la riga ${label}: è ripetuta`);
    }
    expect(problems).toEqual([]);
  });

  it("catalogo: scenari, regioni e task validi", () => {
    expect(entries.length).toBeGreaterThan(0);
    const scenarios = scenarioNames();
    expect(scenarios.size, "gli scenari si leggono da src/e2e/scenarios/").toBeGreaterThan(0);
    const problems: string[] = [];

    for (const e of entries) {
      const scenario = e.fields.get("Scenario");
      if (scenario !== undefined) {
        const s = bare(scenario);
        if (!scenarios.has(s) && !/^nuovo: [a-z0-9][a-z0-9-]*$/.test(s)) problems.push(`${where(e)}: scenario "${s}" che non esiste (né "nuovo: <nome>")`);
      }

      const task = e.fields.get("Task");
      if (task !== undefined) {
        const m = /^T(\d+)$/.exec(bare(task));
        if (!m || Number(m[1]) < 3 || Number(m[1]) > 38) problems.push(`${where(e)}: Task "${task}" non è un task fra T3 e T38`);
      }
      const darkTask = e.fields.get("Task scuro");
      if (darkTask !== undefined) {
        const m = /^T(\d+)$/.exec(bare(darkTask));
        if (!m || !DARK_TASKS.has(Number(m[1]))) problems.push(`${where(e)}: Task scuro "${darkTask}" non è un task scuro`);
      }

      if (!hasBoard(e)) continue;
      const board = bare(e.fields.get("Tavola") ?? "");
      const slug = /^cp\/([a-z0-9-]+)\.html$/.exec(board)?.[1];
      if (!slug || !BOARDS.has(`${slug}.html`)) {
        problems.push(`${where(e)}: la tavola "${board}" non esiste`);
        continue;
      }

      const region = bare(e.fields.get("Regione") ?? "");
      if (region === "nessuna") {
        if (!REFERENCE_BOARDS.has(board)) problems.push(`${where(e)}: Regione: nessuna solo per le tavole di riferimento`);
      } else {
        const r = /^(\d+),(\d+),(\d+),(\d+)$/.exec(region);
        if (!r) problems.push(`${where(e)}: Regione "${region}" non è x,y,larghezza,altezza`);
        else {
          const [x, y, w, h] = r.slice(1).map(Number);
          if (w <= 0 || h <= 0 || x + w > WIN.width || y + h > WIN.height) problems.push(`${where(e)}: Regione "${region}" esce dalla finestra ${WIN.width} × ${WIN.height}`);
        }
      }

      const dark = bare(e.fields.get("Tavola scura") ?? "");
      const darkFiles = [`${slug}-scuro.html`, `${slug}-scura.html`].filter((f) => BOARDS.has(f));
      if (dark === "nessuna") {
        if (darkFiles.length > 0) problems.push(`${where(e)}: Tavola scura: nessuna, ma c'è ${darkFiles.join(", ")}`);
      } else if (!darkFiles.map((f) => `cp/${f}`).includes(dark)) {
        problems.push(`${where(e)}: Tavola scura "${dark}" non è la tavola scura di ${board}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("catalogo: dati presenti negli scenari", () => {
    expect(entries.length).toBeGreaterThan(0);
    const scenarios = scenarioNames();
    const sources = dataSources();
    const problems: string[] = [];
    for (const e of entries) {
      const scenario = bare(e.fields.get("Scenario") ?? "");
      const dati = e.fields.get("Dati");
      // Le voci con uno scenario nuovo aspettano T23
      if (!dati || !scenarios.has(scenario)) continue;
      for (const value of dataValues(dati)) {
        if (!sources.includes(value)) problems.push(`${where(e)}: "${value}" non è negli scenari né in e2e/fixtures.ts`);
      }
    }
    expect(problems).toEqual([]);
  });
});
