// Gli scenari della corsia Scansione (contro-proposta): lo scanner che non si
// trova (docs/design/catalogo/scansione.md, «Scanner non trovato»). Gli altri
// stati usano gli scenari di scan.ts.
import { ready } from "./printer";
import type { Scenario } from "./scenario";

export const CP_SCANSIONE_SCENARIOS = {
  /** La stampante risponde, lo scanner eSCL no */
  "scanner-assente": { ...ready, scannerError: { kind: "unreachable", message: "lo scanner non risponde (tempo scaduto)" } },
} satisfies Record<string, Scenario>;
