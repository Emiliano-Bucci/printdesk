// Più stampanti (docs/plans/cambio-stampante.md): quella di casa, una Brother e una HP Envy da un'altra persona.
import type { FoundPrinter } from "../../api";
import { DOCUMENTS } from "./archive";
import { BROTHER, CAPABILITIES, FOUND, ready, status } from "./printer";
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
    capabilities: {
      ...CAPABILITIES,
      media: CAPABILITIES.media.filter((m) => /letter|iso_a4/.test(m.keyword)),
      mediaTypes: ["stationery"],
      qualities: ["normal"],
    },
  },
  [ENVY.address]: answers(ENVY),
} satisfies Scenario["others"];

export const STAMPANTI_SCENARIOS = {
  /** Quella di casa e la Brother rispondono; la Envy non è in rete */
  "stampanti-tre": { ...ready, ...DOCUMENTS, found: [FOUND, BROTHER], others },
  /** Quella di casa non risponde: in rete ci sono la Brother e la Envy */
  "stampanti-fuori": { status: null, ...DOCUMENTS, found: [ENVY, BROTHER], others },
  /** Quella di casa risponde, e in rete c'è solo la Brother, o solo la Envy */
  "stampanti-studio": { ...ready, found: [BROTHER], others },
  "stampanti-envy": { ...ready, found: [ENVY], others },
} satisfies Record<string, Scenario>;
