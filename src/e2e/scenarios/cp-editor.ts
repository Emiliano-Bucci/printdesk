// Gli scenari della corsia Editor (contro-proposta): il senza bordi che non si può avere.
import { CAPABILITIES, ready } from "./printer";
import type { Scenario } from "./scenario";

const zeroMargins = { ...ready, capabilities: { ...CAPABILITIES, zeroMargins: true } };

export const CP_EDITOR_SCENARIOS = {
  /** Dichiara i margini a zero, ma nessuna carta senza bordi */
  "senza-bordi-nessuna-carta": { ...zeroMargins, borderless: [] },
  /** Dichiara i margini a zero, ma la domanda sulle carte senza bordi fallisce */
  "senza-bordi-senza-risposta": {
    ...zeroMargins,
    borderlessError: { kind: "not-connected", message: "la stampante non ha risposto in tempo" },
  },
  /** Una stampante senza il 10×15 e senza la qualità alta: una stampa di foto-mare si riapre cambiata */
  "senza-10x15": {
    ...ready,
    capabilities: {
      ...CAPABILITIES,
      media: CAPABILITIES.media.filter((m) => m.keyword !== "om_small-photo_100x150mm"),
      qualities: ["draft", "normal"],
    },
  },
} satisfies Record<string, Scenario>;
