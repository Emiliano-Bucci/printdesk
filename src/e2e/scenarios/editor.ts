// Gli scenari dell'editor di stampa (lotto 2).
import { CAPABILITIES, ready } from "./printer";
import type { Scenario } from "./scenario";

export const EDITOR_SCENARIOS = {
  /**
   * Il senza bordi c'è sul 10 × 15 con qualunque carta: scelto lì, poi
   * spento da solo sulla busta, con la spiegazione.
   */
  "senza-bordi-busta": {
    ...ready,
    capabilities: { ...CAPABILITIES, zeroMargins: true },
    borderless: [{ keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: null }],
  },
} satisfies Record<string, Scenario>;
