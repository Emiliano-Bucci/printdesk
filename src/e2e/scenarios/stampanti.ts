// Più stampanti (docs/plans/cambio-stampante.md): quella di casa, una Brother e una HP Envy da un'altra persona.
import type { FoundPrinter } from "../../api";
import { DOCUMENTS } from "./archive";
import { BROTHER, CAPABILITIES, FOUND, INKS_OK, ready, status } from "./printer";
import { DETAILS, NO_DETAILS } from "./maintenance";
import type { OtherPrinter, Scenario } from "./scenario";

export const ENVY: FoundPrinter = {
  ...FOUND,
  name: "HP Envy 6000 series [0000AA]",
  model: "HP Envy 6000 series",
  hostname: "HP0000000000AA.local.",
  address: "192.168.1.60",
  uuid: "urn:uuid:00000000-0000-1000-8000-0000000000aa",
  adminUrl: "http://192.168.1.60/",
};
const answers = (f: FoundPrinter): OtherPrinter => ({
  status: status({ name: f.name, model: f.model, uuid: f.uuid, uri: `ipp://${f.address}:631/ipp/print` }),
});

const others = {
  // Solo Letter e carta comune: le scelte fatte per quella di casa non valgono
  [BROTHER.address]: {
    ...answers(BROTHER),
    details: NO_DETAILS,
    capabilities: {
      ...CAPABILITIES,
      media: CAPABILITIES.media.filter((m) => /letter|iso_a4/.test(m.keyword)),
      mediaTypes: ["stationery"],
      qualities: ["normal"],
    },
  },
  // Cartucce di cui non si conosce la resa, con il colore quasi finito
  [ENVY.address]: {
    ...answers(ENVY),
    details: { ...DETAILS, cartridges: { state: "ok", value: [{ kind: "black", number: "305" }, { kind: "color", number: "305" }] } },
  },
} satisfies Scenario["others"];

export const STAMPANTI_SCENARIOS = {
  /** Quella di casa e la Brother rispondono; la Envy non è in rete */
  "stampanti-tre": { ...ready, ...DOCUMENTS, found: [FOUND, BROTHER], others },
  /** Quella di casa non risponde: in rete ci sono la Brother e la Envy */
  "stampanti-fuori": { status: null, ...DOCUMENTS, found: [ENVY, BROTHER], others },
  /** Quella di casa risponde, e in rete c'è solo la Brother, o solo la Envy */
  "stampanti-studio": { ...ready, found: [BROTHER], others },
  "stampanti-envy": { ...ready, found: [ENVY], others },
  /** Gli stati delle tavole design/proposte-ux/stampanti: due nuove in rete, solo la Envy, e la Envy a metà inchiostro */
  "stampanti-nuove": { ...ready, ...DOCUMENTS, found: [ENVY, BROTHER], others },
  "stampanti-fuori-envy": { status: null, ...DOCUMENTS, found: [ENVY], others },
  "stampanti-da-marta": {
    ...ready,
    ...DOCUMENTS,
    found: [ENVY],
    others: { ...others, [ENVY.address]: { ...others[ENVY.address], status: { ...others[ENVY.address].status!, markers: INKS_OK.map((m) => ({ ...m, level: m.kind === "black" ? 45 : 62 })) } } },
  },
} satisfies Record<string, Scenario>;
