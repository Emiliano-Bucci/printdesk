// Gli scenari della corsia Scansione (contro-proposta).
import { ready } from "./printer";
import type { Scenario } from "./scenario";

export const CP_SCANSIONE_SCENARIOS = {
  /** La stampante risponde, lo scanner eSCL no */
  "scanner-assente": { ...ready, scannerError: { kind: "unreachable", message: "lo scanner non risponde (operation timed out)" } },
} satisfies Record<string, Scenario>;
