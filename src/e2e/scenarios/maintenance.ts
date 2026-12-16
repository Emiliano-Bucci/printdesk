// Dettagli e manutenzione (maintenance.rs): quello che dice la stampante e come
// risponde ai comandi. Valori delle fixture fatte a mano di
// src-tauri/tests/fixtures/ledm/handmade-*.xml, da rifare con quelle vere.
import type { PrinterDetails } from "../../api";
import { ready, status } from "./printer";
import type { Scenario } from "./scenario";

export const DETAILS: PrinterDetails = {
  cartridges: {
    state: "ok",
    value: [
      { kind: "black", number: "302" },
      { kind: "color", number: "302" },
    ],
  },
  pages: { state: "ok", value: 1284 },
  network: { state: "ok", value: { kind: "wifi", ssid: "Wi-Fi di casa" } },
  firmware: { state: "ok", value: { version: "FIRMWARE0001" } },
  power: { state: "ok", value: { sleep: { kind: "after", minutes: 15 }, off: { kind: "after", minutes: 120 } } },
  commands: { state: "ok", value: ["clean", "align", "test-page"] },
};

/** Senza LEDM, o con una stampante che non dice niente di tutto questo */
export const NO_DETAILS: PrinterDetails = {
  cartridges: { state: "unavailable" },
  pages: { state: "unavailable" },
  network: { state: "unavailable" },
  firmware: { state: "unavailable" },
  power: { state: "unavailable" },
  commands: { state: "unavailable" },
};

const details: Scenario = { ...ready, status: status({ powerSave: true }), details: DETAILS };

export const MAINTENANCE_SCENARIOS = {
  "stampante-dettagli": details,
  /** La pulizia parte: la stampante resta occupata per il tempo che dice maintenance.rs */
  "pulizia-in-corso": details,
  /** La stampante risponde 400 al comando */
  "pulizia-rifiutata": {
    ...details,
    maintenanceError: { kind: "refused", message: "la stampante ha rifiutato il comando (400)" },
  },
  /** Sta già lavorando per conto suo (409 o 503) */
  "stampante-occupata": {
    ...details,
    maintenanceError: { kind: "busy", message: "la stampante è occupata: riprova tra poco" },
  },
  /** Il comando è partito ma la risposta no: forse sta pulendo */
  "pulizia-senza-risposta": {
    ...details,
    maintenanceError: {
      kind: "unsure",
      message: "la stampante non ha risposto: il comando potrebbe essere partito lo stesso",
      retryInMs: 150_000,
    },
  },
  /** Solo alcune cose: niente comandi, niente impostazioni, niente rete */
  "dettagli-in-parte": {
    ...details,
    details: { ...DETAILS, network: { state: "unavailable" }, power: { state: "unavailable" }, commands: { state: "ok", value: ["test-page"] } },
  },
  "dettagli-non-disponibili": { ...details, details: NO_DETAILS },
} satisfies Record<string, Scenario>;
