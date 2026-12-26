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
/** Le tavole come "cp/editor.html": della contro-proposta, del foglio da comporre e del cambio stampante. Non serve il loro contenuto */
const BOARDS = new Set(
  Object.keys(import.meta.glob(["../../design/proposte-ux/cp/*.html", "../../design/proposte-ux/componi/*.html", "../../design/proposte-ux/recenti/*.html", "../../design/proposte-ux/stampanti/*.html"], { query: "?raw" })).map((p) =>
    p.replace("../../design/proposte-ux/", ""),
  ),
);
const SCENARIO_FILES = import.meta.glob("../e2e/scenarios/*.ts", { query: "?raw", import: "default", eager: true }) as Files;
const FIXTURES = import.meta.glob("../../e2e/fixtures.ts", { query: "?raw", import: "default", eager: true }) as Files;
/** Gli spec degli screenshot di regressione: quelli di oggi e quelli per area dopo T4 */
const SPECS = import.meta.glob(["../../e2e/screens.spec.ts", "../../e2e/screens/*.spec.ts", "../../e2e/dark.spec.ts", "../../e2e/scuro/*.spec.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Files;

/** Gli spec di design, uno per tavola */
const DESIGN_SPECS = import.meta.glob(["../../e2e/design/cp-*.spec.ts", "../../e2e/design/componi-*.spec.ts", "../../e2e/design/recenti-*.spec.ts", "../../e2e/design/stampanti-*.spec.ts"], { query: "?raw", import: "default", eager: true }) as Files;
/** Gli spec di leggibilità che seguono le voci: non quelli di T22 e di T36 */
const LEGIBILITY_SPECS = import.meta.glob(["../../e2e/leggibilita/*.spec.ts", "!../../e2e/leggibilita/tutte.spec.ts", "!../../e2e/leggibilita/tronco.spec.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Files;
/** Solo i nomi degli screenshot di regressione (i riferimenti di design non lo sono) */
const SCREENSHOTS = new Set(Object.keys(import.meta.glob(["../../e2e/__screenshots__/**/*.png", "!../../e2e/__screenshots__/**/design/**"])).map((p) => base(p).replace(/\.png$/, "")));

/** La finestra `.win` delle tavole */
const WIN = { width: 1120, height: 720 };
/** Le tavole di riferimento: non sono schermate, niente regione di confronto */
const REFERENCE_BOARDS = new Set(["cp/sistema.html", "cp/sistema-scuro.html", "cp/stati.html", "cp/stati-scuro.html", "cp/palette.html"]);
/** I task scuri del piano */
const DARK_TASKS = new Set([26, 27, 28, 29, 30, 31, 32, 33, 34, 36, 37]);
/** I task scuri delle corsie, con uno spec di leggibilità voce per voce (non T36, il tronco) */
const LANE_DARK_TASKS = new Set([...DARK_TASKS].filter((t) => t !== 36).map((t) => `T${t}`));
/** Il foglio da comporre ha un piano suo (docs/plans/composizione-foglio.md): i suoi task vanno da T7 a T13, quello scuro è T14. Il ritaglio (ritaglio-foglio.md) è T18, e scuro T19; barra, menu ed Elimina (barra-foglio.md) vanno da T28 a T30, e scuri T31 */
const COMPOSE = "componi.md";
/** Il cambio stampante (docs/plans/cambio-stampante.md): da T20 a T26, quello scuro è T27 */
const PRINTERS = "stampanti.md";
/** Gli spec della Scrivania confrontano una finestra sola, quella della riga Regione */
const DESK = "scrivania.md";
/** La voce ha un controllo di leggibilità con il suo titolo */
const COMPOSE_DARK = new Set(["T14", "T19", "T31"]);
const inLane = (e: Entry) => (e.file === COMPOSE ? COMPOSE_DARK.has(bare(e.fields.get("Task scuro") ?? "")) : LANE_DARK_TASKS.has(bare(e.fields.get("Task scuro") ?? "")));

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

/** `test("nome", …)`: il nome sta nel secondo gruppo */
const TEST_CALL = /\btest\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
/** `voce: "titolo"` nell'elenco passato a `provaLeggibilita` (e2e/aiuti/leggibilita.ts) */
const VOCE_FIELD = /\bvoce:\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
const unescape = (name: string) => name.replace(/\\(.)/g, "$1");

/** Il nome di uno scatto: `snap(page, "x")` o `toHaveScreenshot("x.png")`, il nome nel secondo gruppo */
const SHOT_NAME = /(?:\bsnap\(\s*\w+\s*,|\.toHaveScreenshot\()\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;

/**
 * I test di uno spec che fanno uno screenshot, con il loro testo. Di un titolo
 * scritto in un ciclo (`parole, ${scenario}`) vale la parte fissa
 */
function screenshotBodies(source: string): { name: string; body: string }[] {
  const starts = [...source.matchAll(TEST_CALL)];
  return starts
    .map((m, i) => ({
      name: unescape(m[2]).replace(/, \$\{.*$/, ""),
      body: source.slice(m.index ?? 0, i + 1 < starts.length ? (starts[i + 1].index ?? source.length) : source.length),
    }))
    .filter((t) => /\bsnap\(|\.toHaveScreenshot\(/.test(t.body));
}

const screenshotTests = (source: string) => screenshotBodies(source).map((t) => t.name);

/** I nomi che il test scatta, come espressioni: una `${…}` vale qualunque testo */
function shotNames(body: string): RegExp[] {
  return [...body.matchAll(SHOT_NAME)].map((m) => {
    const parts = m[2].replace(/\.png$/, "").split(/\$\{[^}]*\}/);
    return new RegExp(`^${parts.map((p) => p.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")).join(".+")}$`);
  });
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

/** `stampanti/pillola-scuro` → `expectPrinterBoard(page, browser, "pillola", "-scuro")` */
const printerCall = (board: string) => {
  const [, slug, dark] = /^stampanti\/(.+?)(-scuro)?$/.exec(board) ?? [];
  return `expectPrinterBoard(page, browser, "${slug}"${dark ? `, "${dark}"` : ""})`;
};

/** La finestra che uno spec confronta, se la scrive: `const REGION = { x: 0, … }` → "0,0,1120,410" */
const regionOf = (source: string) => /const REGION(?:: \w+)? = \{ x: (\d+), y: (\d+), width: (\d+), height: (\d+) \}/.exec(source)?.slice(1).join(",");

const hasBoard = (e: Entry) => e.fields.has("Tavola") && bare(e.fields.get("Tavola") ?? "") !== "nessuna";

/** Le voci da confrontare con una tavola: tutte quelle con una tavola che non è di riferimento */
const isScreen = (e: Entry) => hasBoard(e) && !REFERENCE_BOARDS.has(bare(e.fields.get("Tavola") ?? ""));

/**
 * I titoli di voce che uno spec di leggibilità prova: quelli dell'elenco di
 * `provaLeggibilita` e quelli dopo il trattino dei `test(…)` scritti a mano.
 * `light` dice se c'è il test «chiaro e scuro» che il piano chiede; un nome
 * senza trattino resta intero, e risulta un titolo che non è una voce.
 */
function legibilityTitles(source: string): { title: string; light: boolean }[] {
  const listed = /\bprovaLeggibilita\(/.test(source) ? [...source.matchAll(VOCE_FIELD)].map((m) => ({ title: unescape(m[2]), light: true })) : [];
  const written = [...source.matchAll(TEST_CALL)]
    .map((m) => unescape(m[2]))
    .filter((name) => !name.includes("${"))
    .map((name) => {
      const parts = /^(.*?) — (.+)$/.exec(name);
      return { title: parts ? parts[2] : name, light: parts?.[1].endsWith("chiaro e scuro") ?? false };
    });
  return [...listed, ...written];
}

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
    const boards = [...BOARDS].sort();
    for (const area of ["cp/", "componi/", "recenti/", "stampanti/"]) expect(boards.some((b) => b.startsWith(area)), `ci sono le tavole di ${area}`).toBe(true);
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
        const [from, to] = e.file === COMPOSE ? [7, 13] : e.file === PRINTERS ? [20, 26] : [3, 38];
        const laterTask = e.file === COMPOSE && ["T18", "T28", "T29", "T30"].includes(task);
        if (!m || (!laterTask && (Number(m[1]) < from || Number(m[1]) > to))) problems.push(`${where(e)}: Task "${task}" non è un task fra T${from} e T${to}`);
      }
      const darkTask = e.fields.get("Task scuro");
      if (darkTask !== undefined) {
        const m = /^T(\d+)$/.exec(bare(darkTask));
        if (!m || !(e.file === COMPOSE ? COMPOSE_DARK.has(`T${m[1]}`) : DARK_TASKS.has(Number(m[1])))) problems.push(`${where(e)}: Task scuro "${darkTask}" non è un task scuro`);
      }

      if (!hasBoard(e)) continue;
      const board = bare(e.fields.get("Tavola") ?? "");
      const slug = /^((?:cp|componi|recenti|stampanti)\/[a-z0-9-]+)\.html$/.exec(board)?.[1];
      if (!slug || !BOARDS.has(board)) {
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
      } else if (!darkFiles.includes(dark)) {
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

  it("catalogo: ogni tavola ha il suo spec", () => {
    const screens = entries.filter(isScreen);
    expect(screens.length).toBeGreaterThan(0);
    const specs = new Map(Object.entries(DESIGN_SPECS).map(([path, source]) => [fromRoot(path), source]));
    expect(specs.size, "gli spec di design si leggono da e2e/design/").toBeGreaterThan(0);
    const problems: string[] = [];
    for (const e of screens) {
      for (const [label, boardLabel] of [
        ["Spec", "Tavola"],
        ["Spec scuro", "Tavola scura"],
      ]) {
        const board = bare(e.fields.get(boardLabel) ?? "").replace(/\.html$/, "");
        const value = e.fields.get(label);
        if (value === undefined) {
          problems.push(`${where(e)}: manca la riga ${label}: (lo spec di ${board})`);
          continue;
        }
        const source = specs.get(bare(value));
        if (source === undefined) problems.push(`${where(e)}: ${label}: "${bare(value)}" non è uno spec di e2e/design/ che esiste`);
        else if (e.file === DESK && regionOf(source) !== bare(e.fields.get("Regione") ?? "")) problems.push(`${where(e)}: la Regione non è quella di ${bare(value)} (${regionOf(source) ?? "REGION non si legge"})`);
        // Lo spec nomina la sua tavola tra virgolette (`const BOARD = "cp/…"`), o la dà senza la cartella a expectComposeParts o expectPrinterBoard
        else if (!source.includes(`"${board}"`) && !source.includes(`expectComposeParts(page, browser, "${board.replace(/^componi\//, "")}"`) && !source.includes(printerCall(board))) problems.push(`${where(e)}: ${label}: "${bare(value)}" non è lo spec di ${board}`);
      }
      const done = e.fields.get("Fatto");
      if (done === undefined) problems.push(`${where(e)}: manca la riga Fatto: sì`);
      else if (bare(done) !== "sì") problems.push(`${where(e)}: Fatto: è "${bare(done)}", non "sì"`);
    }
    expect(problems).toEqual([]);
  });

  it("catalogo: stati senza tavola coperti da uno screenshot", () => {
    const bareStates = entries.filter((e) => bare(e.fields.get("Tavola") ?? "") === "nessuna");
    expect(bareStates.length).toBeGreaterThan(0);
    expect(SCREENSHOTS.size, "gli screenshot si leggono da e2e/__screenshots__/").toBeGreaterThan(0);
    const problems: string[] = [];
    for (const e of bareStates) {
      if (!e.fields.has("Screenshot")) {
        problems.push(`${where(e)}: manca la riga Screenshot:`);
        continue;
      }
      // Anche le righe in più, come «Screenshot dopo l'attesa»
      for (const [label, shot] of e.fields) {
        if (!label.startsWith("Screenshot") || SCREENSHOTS.has(bare(shot).replace(/\.png$/, ""))) continue;
        problems.push(`${where(e)}: lo screenshot "${bare(shot)}" non esiste in e2e/__screenshots__/`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("catalogo: lo screenshot è quello del test citato", () => {
    const tests = Object.values(SPECS).flatMap(screenshotBodies);
    const problems: string[] = [];
    let checked = 0;
    for (const e of entries) {
      for (const [label, value] of e.fields) {
        if (!label.startsWith("Screenshot")) continue;
        checked += 1;
        const shot = bare(value).replace(/\.png$/, "");
        const test = bare(e.fields.get("Test") ?? "");
        const names = tests.filter((t) => t.name === test).flatMap((t) => shotNames(t.body));
        if (!names.some((n) => n.test(shot))) problems.push(`${where(e)}: "${shot}" non lo scatta il test "${test}"`);
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });

  it("catalogo: nessuno scenario da creare", () => {
    expect(entries.length).toBeGreaterThan(0);
    const pending = entries.filter((e) => bare(e.fields.get("Scenario") ?? "").startsWith("nuovo:")).map((e) => `${where(e)}: Scenario: ${bare(e.fields.get("Scenario") ?? "")}`);
    expect(pending).toEqual([]);
  });

  it("catalogo: ogni voce scura ha il suo controllo di leggibilità", () => {
    const dark = entries.filter(inLane);
    expect(dark.length).toBeGreaterThan(0);
    const specs = Object.keys(LEGIBILITY_SPECS).sort();
    expect(specs, "c'è almeno uno spec di leggibilità").not.toEqual([]);
    const tests = specs.flatMap((s) => legibilityTitles(LEGIBILITY_SPECS[s]).map((t) => ({ spec: fromRoot(s), ...t })));

    const covered = new Set(tests.filter((t) => t.light).map((t) => t.title));
    const problems = dark
      .filter((e) => !covered.has(e.title))
      .map((e) => `${where(e)} (${bare(e.fields.get("Task scuro") ?? "")}): manca il test "… chiaro e scuro — ${e.title}" in e2e/leggibilita/`);

    const titles = new Set(dark.map((e) => e.title));
    for (const t of tests) {
      if (!titles.has(t.title)) problems.push(`${t.spec}: il test "${t.title}" non corrisponde a una voce con Task scuro: T26–T34 o T37 (T14 o T19 in ${COMPOSE})`);
    }
    expect(problems).toEqual([]);
  });
});
