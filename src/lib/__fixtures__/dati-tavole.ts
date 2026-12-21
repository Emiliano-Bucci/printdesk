// I dati delle tavole della contro-proposta contro il catalogo (T2 del piano
// docs/plans/contro-proposta.md): i nomi mostrati elencati in `Dati:` si devono
// leggere anche nella tavola e nella tavola scura della voce. Lo usa
// src/lib/tavole.test.ts nel caso «catalogo: dati delle tavole uguali agli scenari».
//
// I file si leggono con import.meta.glob di Vite (testo grezzo): niente API di
// Node nel typecheck di src/.

type Files = Record<string, string>;

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const CATALOG = import.meta.glob("../../../docs/design/catalogo/*.md", { query: "?raw", import: "default", eager: true }) as Files;
export const BOARDS = Object.fromEntries(
  Object.entries(import.meta.glob("../../../design/proposte-ux/cp/*.html", { query: "?raw", import: "default", eager: true }) as Files).map(([p, html]) => [base(p), html]),
);
const SOURCES = Object.values(
  import.meta.glob(["../../e2e/scenarios/*.ts", "../../../e2e/fixtures.ts"], { query: "?raw", import: "default", eager: true }) as Files,
).join("\n");

interface Entry {
  where: string;
  fields: Map<string, string>;
}

const bare = (value: string) => value.replace(/^`(.*)`$/, "$1").trim();

/** Le voci `### <stato>` con le righe `- Etichetta: testo` (lo stesso formato di catalogo.test.ts) */
function entries(): Entry[] {
  const out: Entry[] = [];
  for (const path of Object.keys(CATALOG).sort()) {
    let current: Entry | null = null;
    for (const line of CATALOG[path].split("\n")) {
      const heading = /^### (.+)$/.exec(line);
      if (heading) {
        current = { where: `${base(path)} › ${heading[1].trim()}`, fields: new Map() };
        out.push(current);
        continue;
      }
      if (/^#{1,2} /.test(line)) {
        current = null;
        continue;
      }
      const field = /^- ([^:`]+): (.*)$/.exec(line);
      if (field && current && !current.fields.has(field[1].trim())) current.fields.set(field[1].trim(), field[2].trim());
    }
  }
  return out;
}

/** Gli scenari: le chiavi degli oggetti `…SCENARIOS = { … } satisfies` */
function scenarioNames(): Set<string> {
  const names = new Set<string>();
  for (const block of SOURCES.matchAll(/export const \w*SCENARIOS\w* = \{([\s\S]*?)\n\} satisfies/g)) {
    for (const key of block[1].matchAll(/^ {2}(?:"([a-z0-9-]+)"|([A-Za-z0-9_]+)):/gm)) names.add(key[1] ?? key[2]);
  }
  return names;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * I nomi mostrati di una riga `Dati:`: i valori fra apici inversi che negli
 * scenari sono una stringa intera (`"relazione"`, `"Wi-Fi di casa"`), anche con
 * l'estensione del file (`"relazione.pdf"`). Restano fuori le chiavi (`archive`),
 * i campi (`copies: 2`), date e numeri, i pezzi di un messaggio più lungo e i
 * codici IPP di `reason(...)` (`media-empty`, `report`), che l'app non mostra.
 */
function shownNames(dati: string): string[] {
  return [...dati.matchAll(/`([^`]+)`/g)]
    .map((m) => m[1].trim())
    .filter((v) => !/^\d{4}-\d{2}-\d{2}/.test(v) && !/^[\d\s.,:%]+$/.test(v) && !v.includes(":"))
    .filter((v) => {
      const e = escape(v);
      if (new RegExp(`reason\\(\\s*"${e}"|reason\\(\\s*"[^"]*",\\s*"${e}"`).test(SOURCES)) return false;
      return new RegExp(`(["'\`])${e}(?:\\.[a-z0-9]+)?\\1`).test(SOURCES);
    });
}

/** Il testo che la tavola mostra: senza stili, tag e entità, con gli spazi ridotti */
function boardText(html: string): string {
  return html
    .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/** Le voci con uno scenario esistente i cui nomi mostrati non si leggono nelle loro tavole */
export function problemiDatiTavole(): { scenari: number; voci: number; controllati: number; problemi: string[] } {
  const scenarios = scenarioNames();
  const all = entries();
  const problems: string[] = [];
  let checked = 0;
  for (const e of all) {
    const scenario = bare(e.fields.get("Scenario") ?? "");
    const dati = e.fields.get("Dati");
    if (!dati || !scenarios.has(scenario)) continue;
    const boards = ["Tavola", "Tavola scura"]
      .map((label) => /^cp\/([a-z0-9-]+\.html)$/.exec(bare(e.fields.get(label) ?? ""))?.[1])
      .filter((f): f is string => !!f && f in BOARDS);
    for (const name of shownNames(dati)) {
      for (const board of boards) {
        checked++;
        if (!boardText(BOARDS[board]).includes(name.toLowerCase())) problems.push(`${e.where}: "${name}" non si legge in cp/${board}`);
      }
    }
  }
  return { scenari: scenarios.size, voci: all.length, controllati: checked, problemi: problems };
}
