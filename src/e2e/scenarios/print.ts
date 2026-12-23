// Gli scenari della stampa: lavori rifiutati, carte senza bordi.
import { CAPABILITIES, ready } from "./printer";
import type { Scenario } from "./scenario";

export const PRINT_SCENARIOS = {
  "stampa-rifiutata": {
    ...ready,
    rejectPrint: {
      kind: "rejected",
      message: "la stampante non accetta queste opzioni o questo formato (codice IPP 0x040B)",
    },
  },
  /** I quattro margini tutti diversi, come una stampante vera: due lati scambiati si vedono */
  "margini-diversi": {
    ...ready,
    capabilities: { ...CAPABILITIES, margins: { topHmm: 300, rightHmm: 340, bottomHmm: 1250, leftHmm: 420 } },
  },
  /**
   * Una stampante che dichiara il 10 × 15 senza bordi su carta fotografica
   * (media-col-database con margini a zero). Le misure si confrontano con
   * mezzo millimetro di margine: il 4 × 6 pollici (10,16 × 15,24 cm) è un
   * altro formato, e qui non ha il senza bordi.
   */
  "foto-senza-bordi": {
    ...ready,
    capabilities: { ...CAPABILITIES, zeroMargins: true },
    borderless: [{ keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: ["photographic-glossy"] }],
  },
} satisfies Record<string, Scenario>;
