// Scenari del finto backend: come si presenta la stampante in ogni prova.
// Divisi per area: stampante, stampa, scansione, archivio, manutenzione.
import { ARCHIVE_SCENARIOS } from "./archive";
import { MAINTENANCE_SCENARIOS } from "./maintenance";
import { EDITOR_SCENARIOS } from "./editor";
import { PRINT_SCENARIOS } from "./print";
import { PRINTER_SCENARIOS } from "./printer";
import { SCAN_SCENARIOS } from "./scan";
import type { Scenario } from "./scenario";

export { ARCHIVE, ARCHIVE_24, PRINTS, PRINTS_NOW, SCAN_NOW } from "./archive";
export { MB, SPACE_PRINTS, SPACE_SCAN } from "./archive";
export { DETAILS } from "./maintenance";
export { CAPABILITIES, FOUND, HOST } from "./printer";
export { SCANNER, SCANNER_CAPABILITIES } from "./scan";
export type { Scenario } from "./scenario";

export const SCENARIOS = {
  ...PRINTER_SCENARIOS,
  ...PRINT_SCENARIOS,
  ...SCAN_SCENARIOS,
  ...ARCHIVE_SCENARIOS,
  ...MAINTENANCE_SCENARIOS,
  ...EDITOR_SCENARIOS,
} satisfies Record<string, Scenario>;

export type ScenarioName = keyof typeof SCENARIOS;

export const isScenario = (s: unknown): s is ScenarioName => typeof s === "string" && s in SCENARIOS;
