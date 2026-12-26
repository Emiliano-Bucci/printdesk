// Gli aiuti dei test per area (T38 del piano contro-proposta): ogni aiuto che
// cerca gli elementi di una schermata sta in e2e/aiuti/<area>.ts, e
// e2e/fixtures.ts lo riesporta con lo stesso nome; i testi di un'area si
// cercano solo dai suoi aiuti e dai suoi spec; i test della Ricerca stanno in
// e2e/ricerca.spec.ts.
//
// I file si leggono con import.meta.glob di Vite (testo grezzo): niente API di
// Node nel typecheck di src/.
import { expect, it } from "vitest";

type Files = Record<string, string>;

const E2E = import.meta.glob("../../e2e/**/*.ts", { query: "?raw", import: "default", eager: true }) as Files;

/** Il percorso dalla radice del progetto: "../../e2e/aiuti/editor.ts" → "e2e/aiuti/editor.ts" */
const rel = (path: string) => path.replace(/^(\.\.\/)+/, "");
const FILES: Files = Object.fromEntries(Object.entries(E2E).map(([path, source]) => [rel(path), source]));

/** I titoli dei test di uno spec: `test("…"`, non `test.describe`, `test.use` o `test.beforeEach` */
function testTitles(source: string): string[] {
  const titles: string[] = [];
  for (const m of source.matchAll(/(?<![\w.])test(?:\.only|\.skip|\.fixme)?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    titles.push(m[2].replace(/\\(.)/g, "$1"));
  }
  return titles;
}

/**
 * Il codice di un file senza commenti e senza i titoli dei test e dei gruppi:
 * un testo che compare lì non è una ricerca (i nomi dei test non cambiano).
 */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ""))
    .replace(/(^|\s)\/\/.*$/gm, "$1")
    .replace(
      /((?<![\w.])test(?:\.describe)?(?:\.only|\.skip|\.fixme|\.serial)?\(\s*)(["'`])(?:\\.|(?!\2)[^\\])*\2/g,
      "$1''",
    );
}

// --- AC1: gli aiuti divisi per area ---

const AIUTI: Record<string, string[]> = {
  scrivania: ["scanTile", "goTo"],
  scansione: ["scanPanel", "scanPanelTitle", "scanButton", "statusLine"],
  editor: ["printButton", "editorTitle", "openMoreOptions", "optionSwitch", "choosePages", "sheetsBox"],
  stampa: ["runPanel", "runSteps", "cancelRun", "resumeRun"],
  documenti: ["docCards", "docCard", "docPanel"],
};

/** I nomi esportati da un modulo: `export const x`, `export function x`, `export async function x` */
function declaredExports(source: string): string[] {
  return [...source.matchAll(/^export\s+(?:const|let|async\s+function|function)\s+(\w+)/gm)].map((m) => m[1]);
}

/** I nomi che fixtures.ts dichiara da sé, esportati o no */
function declaredHere(source: string): string[] {
  return [...source.matchAll(/^(?:export\s+)?(?:const|let|async\s+function|function)\s+(\w+)/gm)].map((m) => m[1]);
}

/**
 * Quello che fixtures.ts riesporta da e2e/aiuti/<area>: i nomi di
 * `export { a, b } from "./aiuti/<area>"` (con "as" il nome cambia: non vale),
 * oppure "*" per `export * from "./aiuti/<area>"`.
 */
function reexports(source: string, area: string): string[] {
  const from = `["']\\./aiuti/${area}(?:\\.ts)?["']`;
  const names: string[] = [];
  for (const m of source.matchAll(new RegExp(`export\\s*\\{([^}]*)\\}\\s*from\\s*${from}`, "g"))) {
    for (const part of m[1].split(",")) {
      const item = part.trim();
      if (/^\w+$/.test(item)) names.push(item);
    }
  }
  if (new RegExp(`export\\s*\\*\\s*from\\s*${from}`).test(source)) names.push("*");
  return names;
}

it("aiuti divisi per area", () => {
  const fixtures = FILES["e2e/fixtures.ts"];
  expect(fixtures, "e2e/fixtures.ts").toBeDefined();
  const problems: string[] = [];
  for (const [area, names] of Object.entries(AIUTI)) {
    const file = `e2e/aiuti/${area}.ts`;
    const source = FILES[file];
    if (source === undefined) {
      problems.push(`manca ${file}`);
      continue;
    }
    const exported = declaredExports(source);
    const again = reexports(fixtures, area);
    for (const name of names) {
      if (!exported.includes(name)) problems.push(`${file} non esporta ${name}`);
      if (!again.includes(name) && !again.includes("*")) problems.push(`e2e/fixtures.ts non riesporta ${name} da ${file}`);
    }
  }
  const own = declaredHere(fixtures);
  for (const name of Object.values(AIUTI).flat()) {
    if (own.includes(name)) problems.push(`e2e/fixtures.ts dichiara ancora ${name} da sé`);
  }
  expect(problems).toEqual([]);
});

// --- AC2: i testi di un'area si cercano solo dai suoi aiuti e dai suoi spec ---

interface AreaText {
  /** Il testo come lo cerca l'utente */
  text: string;
  area: string;
  /** Come compare in una ricerca, nel codice senza commenti e senza titoli */
  search: RegExp;
  /** I file dove la ricerca può stare: l'aiuto dell'area e gli spec della sua area */
  files: string[];
  /** Gli spec dell'area che arriveranno con le corsie (prefissi) */
  prefixes?: string[];
}

const SCRIVANIA_FILES = [
  "e2e/aiuti/scrivania.ts",
  "e2e/scrivania.spec.ts",
  "e2e/desk-prints.spec.ts",
  "e2e/incoming-scrivania.spec.ts",
  "e2e/screens/scrivania.spec.ts",
  "e2e/screens/misura.spec.ts",
  "e2e/scuro/scrivania.spec.ts",
];
const SCANSIONE_FILES = [
  "e2e/aiuti/scansione.ts",
  "e2e/scan.spec.ts",
  "e2e/scan-multi.spec.ts",
  "e2e/editor-scan.spec.ts",
  "e2e/screens/scansione.spec.ts",
];
const EDITOR_FILES = [
  "e2e/aiuti/editor.ts",
  "e2e/editor-print.spec.ts",
  "e2e/editor-out.spec.ts",
  "e2e/editor-save.spec.ts",
  "e2e/editor-crop.spec.ts",
  "e2e/print-pages.spec.ts",
  "e2e/incoming-editor.spec.ts",
  "e2e/screens/editor.spec.ts",
  "e2e/scuro/salva.spec.ts",
  "e2e/scuro/ritaglio.spec.ts",
];
/** La barra laterale è del tronco (T6): la cerca navItem in fixtures.ts */
const BARRA_FILES = ["e2e/fixtures.ts", "e2e/shell.spec.ts", "e2e/barra.spec.ts"];

const AREA_TEXTS: AreaText[] = [
  {
    text: "Stampa un file",
    area: "scrivania",
    search: /Stampa un file/,
    files: SCRIVANIA_FILES,
    prefixes: ["e2e/design/cp-scrivania"],
  },
  {
    text: "Fotocopia",
    area: "scrivania",
    search: /getByRole\(\s*["']button["']\s*,\s*\{\s*name:\s*(?:\/\^?|["'])Fotocopia\b/,
    files: SCRIVANIA_FILES,
    prefixes: ["e2e/design/cp-scrivania"],
  },
  {
    text: "Scansiona",
    area: "scrivania",
    search: /Scansiona In PDF/,
    files: SCRIVANIA_FILES,
    prefixes: ["e2e/design/cp-scrivania"],
  },
  {
    text: "Scansiona più pagine",
    area: "scansione",
    search: /Scansiona più pagine/,
    files: SCANSIONE_FILES,
    prefixes: ["e2e/design/cp-scansione"],
  },
  {
    text: "Altre opzioni",
    area: "editor",
    search: /Altre opzioni/,
    files: EDITOR_FILES,
    prefixes: ["e2e/design/cp-editor"],
  },
  {
    text: "le voci della barra laterale",
    area: "barra",
    search: /name:\s*["']Sezioni["']/,
    files: BARRA_FILES,
    prefixes: ["e2e/design/cp-barra"],
  },
];

it("ricerche di area solo negli aiuti", () => {
  const outside: string[] = [];
  for (const entry of AREA_TEXTS) {
    for (const [file, source] of Object.entries(FILES)) {
      if (entry.files.includes(file) || entry.prefixes?.some((p) => file.startsWith(p))) continue;
      const lines = code(source).split("\n");
      lines.forEach((line, i) => {
        if (entry.search.test(line)) outside.push(`${file}:${i + 1} cerca «${entry.text}» (${entry.area}): ${line.trim()}`);
      });
    }
  }
  expect(outside, "ricerche di un'area fuori dai suoi aiuti e dai suoi spec").toEqual([]);
});

// --- AC3: i test della Ricerca nel loro file ---

/** I nomi dei test della Ricerca, presi da status.spec.ts e shell.spec.ts prima dello spostamento */
const RICERCA = [
  "primo avvio: ricerca, scelta della stampante, stato",
  "salvata con un fe80:: da una versione vecchia: si dimentica e si riparte dalla ricerca",
  "nessuna stampante in rete: lo dice a parole e propone l'indirizzo",
  "con «Aggiungi stampante» aperta ⌘O e il trascinamento non fanno niente",
];

it("test della ricerca nel loro file", () => {
  const ricerca = FILES["e2e/ricerca.spec.ts"];
  expect(ricerca, "e2e/ricerca.spec.ts").toBeDefined();
  const moved = testTitles(ricerca ?? "");
  expect(
    RICERCA.filter((t) => !moved.includes(t)),
    "test della Ricerca che mancano in e2e/ricerca.spec.ts",
  ).toEqual([]);

  for (const file of ["e2e/status.spec.ts", "e2e/shell.spec.ts"]) {
    const source = FILES[file] ?? "";
    const left = testTitles(source).filter((t) => RICERCA.includes(t));
    expect(left, `test della Ricerca rimasti in ${file}`).toEqual([]);
    // Le stampanti trovate (Usa questa) e l'indirizzo a mano si provano solo in ricerca.spec.ts
    const body = code(source);
    expect(body, `${file} sceglie ancora una stampante trovata`).not.toMatch(/["']Usa questa["']/);
    expect(body, `${file} cerca ancora l'indirizzo a mano`).not.toMatch(/Indirizzo IP/);
  }

  // Ogni test della Ricerca una volta sola in tutti gli spec
  const all = Object.entries(FILES)
    .filter(([file]) => file.endsWith(".spec.ts"))
    .flatMap(([, source]) => testTitles(source));
  for (const title of RICERCA) {
    expect(all.filter((t) => t === title).length, `«${title}» in più spec`).toBeLessThanOrEqual(1);
  }
});
