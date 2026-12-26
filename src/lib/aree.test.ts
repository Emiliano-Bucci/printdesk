// I test e gli scenari divisi per area (T4 del piano contro-proposta): gli
// screenshot di regressione in e2e/screens/<area>.spec.ts, il modo scuro in
// e2e/scuro/<area>.spec.ts, gli avvisi in arrivo in due file e gli scenari
// vuoti delle corsie registrati in SCENARIOS. I nomi dei test restano quelli di
// oggi: gli elenchi qui sotto sono i nomi presi dai file prima della divisione.
//
// I file si leggono con import.meta.glob di Vite (testo grezzo): niente API di
// Node nel typecheck di src/.
import { expect, it } from "vitest";
import { SCENARIOS } from "../e2e/scenarios";

type Files = Record<string, string>;

/** Il nome del file dopo l'ultima barra: "../../e2e/screens/ricerca.spec.ts" → "ricerca.spec.ts" */
const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const SCREENS_OLD = import.meta.glob("../../e2e/screens.spec.ts", { query: "?raw", import: "default", eager: true }) as Files;
const SCREENS = import.meta.glob("../../e2e/screens/*.spec.ts", { query: "?raw", import: "default", eager: true }) as Files;
const DARK_OLD = import.meta.glob("../../e2e/dark.spec.ts", { query: "?raw", import: "default", eager: true }) as Files;
const DARK = import.meta.glob("../../e2e/scuro/*.spec.ts", { query: "?raw", import: "default", eager: true }) as Files;
const INCOMING_OLD = import.meta.glob("../../e2e/incoming.spec.ts", { query: "?raw", import: "default", eager: true }) as Files;
const INCOMING = import.meta.glob(["../../e2e/incoming-scrivania.spec.ts", "../../e2e/incoming-editor.spec.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Files;
const SCENARIO_FILES = import.meta.glob("../e2e/scenarios/*.ts", { query: "?raw", import: "default", eager: true }) as Files;
const CP_MODULES = import.meta.glob("../e2e/scenarios/cp-*.ts", { eager: true }) as Record<string, Record<string, unknown>>;

/**
 * I titoli dei test di uno spec: `test("…"`, non `test.describe`, `test.use` o
 * `test.beforeEach`. Di un titolo scritto in un ciclo vale la parte fissa
 */
function testTitles(source: string): string[] {
  const titles: string[] = [];
  for (const m of source.matchAll(/(?<![\w.])test(?:\.only|\.skip|\.fixme)?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    titles.push(m[2].replace(/\\(.)/g, "$1").replace(/, \$\{.*$/, ""));
  }
  return titles;
}

/** I titoli per file (nome del file → titoli) */
function titlesByFile(files: Files): Map<string, string[]> {
  return new Map(Object.entries(files).map(([path, source]) => [base(path), testTitles(source)]));
}

/** Ogni titolo atteso compare una volta sola in tutti i file, e non ce ne sono altri */
function expectSameTitles(byFile: Map<string, string[]>, expected: string[]) {
  const all = [...byFile.values()].flat();
  const repeated = all.filter((t, i) => all.indexOf(t) !== i);
  expect(repeated, "test con lo stesso nome in più file").toEqual([]);
  expect([...all].sort()).toEqual([...expected].sort());
}

/** I titoli che stanno nel file `file` */
function expectIn(byFile: Map<string, string[]>, file: string, titles: string[]) {
  const got = byFile.get(file) ?? [];
  const missing = titles.filter((t) => !got.includes(t));
  expect(missing, `test che mancano in ${file}`).toEqual([]);
}

// --- AC1: screenshot di regressione ---

const MISURA = [
  "vede un banner che spinge giù la pagina",
  "vede un pezzo rimontato in un altro posto",
  "vede il blocco di stato che cambia misura",
  "non vede niente se niente si muove",
];
const SCRIVANIA = [
  "scrivania: pronta, con i recenti",
  "scrivania: carta finita",
  "scrivania: non risponde",
  "scrivania: stampa da riprendere",
  "scrivania: stampa da riprendere, Lascia stare",
  "scrivania: avvisi in cima",
  "scrivania: stampa bloccata",
  "barra stretta: serve carta",
  "scrivania: carta inceppata",
  "scrivania: sportello aperto",
  "scrivania: cartuccia mancante",
  "scrivania: cartuccia vuota",
  "pillola: le parole",
];
const STAMPANTE = [
  "stampante",
  "stampante: pulizia in corso",
  "barra: risparmio energetico",
  "stampante: con un problema",
  "stampante: stampa bloccata",
  "stampante: manutenzione rifiutata",
  "stampante: occupata",
  "stampante: pulizia senza risposta",
  "stampante: dettagli in parte",
  "stampante: stand-by e spegnimento",
  "stampante: collegamento e cambio stampante",
  "stampante: menu PDF del Mac",
];
const RICERCA = ["ricerca", "ricerca: in corso"];
const FOTOCOPIA = [
  "fotocopia",
  "fotocopia: alimentatore con i fogli",
  "fotocopia: alimentatore al lavoro",
  "fotocopia: foglio inceppato",
  "fotocopia: foglio non preso",
  "fotocopia: più fogli presi insieme",
  "fotocopia: sportello aperto",
  "fotocopia: senza alimentatore",
];
const EDITOR_E_STAMPA = [
  "editor: pronto e altre opzioni",
  "editor: in corso e finita",
  "editor: serve carta durante la stampa",
  "editor: gira i fogli e foglio di prova",
];
const SCANSIONE = [
  "scansione: pronta, in corso e con la prima pagina",
  "scansione: più pagine dal vetro",
  "scansione: incompleta",
  "scansione: alimentatore vuoto",
];
const DOCUMENTI = ["documenti", "documenti con una scansione scelta", "documenti vuoti", "documenti: filtro Stampe", "documenti: spazio delle copie"];

const SCREEN_FILES = [
  "misura.spec.ts",
  "ricerca.spec.ts",
  "scrivania.spec.ts",
  "fotocopia.spec.ts",
  "editor.spec.ts",
  "stampa.spec.ts",
  "scansione.spec.ts",
  "documenti.spec.ts",
  "stampante.spec.ts",
];

it("screenshot divisi per area", () => {
  expect(Object.keys(SCREENS_OLD), "e2e/screens.spec.ts va tolto").toEqual([]);
  const byFile = titlesByFile(SCREENS);
  expect([...byFile.keys()].sort()).toEqual([...SCREEN_FILES].sort());
  for (const file of SCREEN_FILES) expect(byFile.get(file)?.length ?? 0, `${file} senza test`).toBeGreaterThan(0);

  expectSameTitles(byFile, [...MISURA, ...RICERCA, ...SCRIVANIA, ...FOTOCOPIA, ...STAMPANTE, ...EDITOR_E_STAMPA, ...SCANSIONE, ...DOCUMENTI]);
  expectIn(byFile, "misura.spec.ts", MISURA);
  expectIn(byFile, "ricerca.spec.ts", RICERCA);
  expectIn(byFile, "scrivania.spec.ts", SCRIVANIA);
  expectIn(byFile, "fotocopia.spec.ts", FOTOCOPIA);
  expectIn(byFile, "stampante.spec.ts", STAMPANTE);
  expectIn(byFile, "scansione.spec.ts", SCANSIONE);
  expectIn(byFile, "documenti.spec.ts", DOCUMENTI);
  // le schermate dell'editor stanno fra editor.spec.ts (opzioni) e stampa.spec.ts (stampa in corso)
  const editorTitles = [...(byFile.get("editor.spec.ts") ?? []), ...(byFile.get("stampa.spec.ts") ?? [])];
  expect([...editorTitles].sort()).toEqual([...EDITOR_E_STAMPA].sort());
});

// --- AC3: scenari vuoti delle corsie ---

const CP_FILES = ["cp-scrivania", "cp-ricerca", "cp-fotocopia", "cp-editor", "cp-stampa", "cp-scansione", "cp-documenti", "cp-stampante"];

it("scenari delle corsie registrati", () => {
  const present = Object.keys(SCENARIO_FILES).map((p) => base(p).replace(/\.ts$/, ""));
  for (const name of CP_FILES) expect(present, `manca src/e2e/scenarios/${name}.ts`).toContain(name);

  const index = SCENARIO_FILES["../e2e/scenarios/index.ts"];
  const block = index.match(/export const SCENARIOS\s*=\s*\{([\s\S]*?)\}\s*satisfies/)?.[1] ?? "";
  expect(block, "SCENARIOS non trovato in index.ts").not.toBe("");
  for (const name of CP_FILES) {
    const imported = index.match(new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*["']\\./${name}["']`))?.[1];
    expect(imported, `index.ts non importa ./${name}`).toBeDefined();
    const names = (imported ?? "")
      .split(",")
      .map((s) => s.trim().split(/\s+as\s+/).pop() ?? "")
      .filter((s) => s !== "" && !s.startsWith("type "));
    const spread = names.filter((n) => new RegExp(`\\.\\.\\.\\s*${n}\\b`).test(block));
    expect(spread, `gli scenari di ./${name} non sono in SCENARIOS`).not.toEqual([]);
  }

  // ogni scenario delle corsie (oggi nessuno) è in SCENARIOS, lo stesso oggetto
  const registered = SCENARIOS as Record<string, unknown>;
  for (const [path, mod] of Object.entries(CP_MODULES)) {
    for (const value of Object.values(mod)) {
      if (typeof value !== "object" || value === null) continue;
      for (const [key, scenario] of Object.entries(value)) {
        expect(registered[key], `${base(path)}: lo scenario ${key} non è in SCENARIOS`).toBe(scenario);
      }
    }
  }
});

// --- AC4: avvisi in arrivo ---

const ARRIVI = [
  "arrivo-apre-l-editor: all'evento document-opened l'app chiama take_opened_documents e apre l'editor con il PDF arrivato",
  "arrivo-e-stampa: Stampa sul documento arrivato manda a print_page le sue 3 pagine",
  "arrivo-prima-dell-avvio: un file già in coda all'avvio si apre nell'editor senza aspettare l'evento",
  "arrivo-durante-la-stampa: durante una stampa il file arrivato aspetta, l'editor resta sulla stampa, e si apre quando la stampa è finita",
  "arrivo-errore-ignorato: se take_opened_documents fallisce l'app resta sulla pagina in cui era, senza avvisi",
];
const ARRIVI_CON_RITAGLIO = [
  "arrivo-con-ritaglio-non-salvato: con un ritaglio non salvato il file arrivato aspetta, il documento e il ritaglio restano, e il pannello lo dice",
  "arrivo-dopo-il-salvataggio: salvato il ritaglio in Documenti, si apre il documento arrivato",
  "arrivo-dopo-il-salvataggio: salvato il ritaglio in una cartella, si apre il documento arrivato",
  "arrivo-dopo-il-salvataggio: chiuso il documento col ritaglio, si apre il documento arrivato",
  "arrivo-dopo-il-salvataggio: «Apri il documento arrivato» chiede, Annulla tiene il ritaglio e la conferma lo apre",
  "arrivo-dopo-il-salvataggio: finché il ritaglio non è salvato il documento arrivato resta da parte",
  "arrivo-dopo-aver-tolto-la-stampante: scartata la stampa a metà, il documento arrivato si apre",
];
const MENU_PDF = [
  "menu-pdf-da-aggiungere: senza il servizio la pagina Stampante ha la scheda «Stampa con PrintDesk» con la riga e «Aggiungi al menu PDF»",
  "menu-pdf-aggiunto: «Aggiungi al menu PDF» chiama install_pdf_service e al posto del pulsante dice che c'è",
  "menu-pdf-gia-presente: con il servizio già installato la riga c'è subito, senza il pulsante",
  "menu-pdf-errore: se install_pdf_service fallisce c'è un avviso che comincia con «Non l'ho aggiunto» e il pulsante resta",
];

it("avvisi in arrivo divisi per area", () => {
  expect(Object.keys(INCOMING_OLD), "e2e/incoming.spec.ts va tolto").toEqual([]);
  const byFile = titlesByFile(INCOMING);
  expect([...byFile.keys()].sort()).toEqual(["incoming-editor.spec.ts", "incoming-scrivania.spec.ts"]);
  for (const file of byFile.keys()) expect(byFile.get(file)?.length ?? 0, `${file} senza test`).toBeGreaterThan(0);

  expectSameTitles(byFile, [...ARRIVI, ...ARRIVI_CON_RITAGLIO, ...MENU_PDF]);
  // gli avvisi della pagina Stampante con quelli della Scrivania, quelli nell'editor col ritaglio nell'editor
  expectIn(byFile, "incoming-scrivania.spec.ts", MENU_PDF);
  expectIn(byFile, "incoming-editor.spec.ts", ARRIVI_CON_RITAGLIO);
});

// --- AC5: modo scuro ---

const DARK_BY_FILE: Record<string, string[]> = {
  "sistema.spec.ts": [
    "scuro-segue-il-sistema: il Mac passa da chiaro a scuro con un documento aperto e i colori cambiano subito, senza ricaricare",
    "il controllo dei colori chiari li trova in modo chiaro, fuori dal foglio",
    "regressione al buio: il Mac passa da chiaro a scuro",
  ],
  "scrivania.spec.ts": [
    "scuro-scrivania: al buio la Scrivania ha body, barra e voci scuri e nessun colore del modo chiaro",
    "regressione al buio: Scrivania",
  ],
  "documenti.spec.ts": [
    "scuro-documenti: al buio Documenti con una scansione scelta non ha colori del modo chiaro",
    "regressione al buio: Documenti con una scansione scelta",
  ],
  "stampante.spec.ts": [
    "scuro-stampante: al buio la pagina Stampante è scura, con la sezione La stampante su card scuro",
    "regressione al buio: Stampante",
  ],
  "salva.spec.ts": [
    "scuro-editor-salva: al buio l'editor sulla scheda Salva è scuro, il pannello su card scuro e il foglio bianco",
    "regressione al buio: editor sulla scheda Salva",
  ],
  "ritaglio.spec.ts": ["scuro-ritaglio: al buio il ritaglio non ha colori del modo chiaro", "regressione al buio: ritaglio"],
};

it("modo scuro diviso per area", () => {
  expect(Object.keys(DARK_OLD), "e2e/dark.spec.ts va tolto").toEqual([]);
  const byFile = titlesByFile(DARK);
  expect([...byFile.keys()].sort()).toEqual(Object.keys(DARK_BY_FILE).sort());
  expectSameTitles(byFile, Object.values(DARK_BY_FILE).flat());
  for (const [file, titles] of Object.entries(DARK_BY_FILE)) expectIn(byFile, file, titles);
});
