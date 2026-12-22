// Gli scenari della corsia Fotocopia (contro-proposta): gli stati
// dell'alimentatore senza tavola (docs/design/catalogo/fotocopia.md). Lo
// scanner risponde a scanner_status con `adf`; l'alimentatore vuoto è
// "alimentatore-vuoto" di scan.ts.
import { ready } from "./printer";
import type { Scenario } from "./scenario";

export const CP_FOTOCOPIA_SCENARIOS = {
  /** L'alimentatore sta già lavorando (`processing`) */
  "alimentatore-al-lavoro": { ...ready, adf: "processing" },
  /** Un foglio inceppato nell'alimentatore (`jam`) */
  "alimentatore-foglio-inceppato": { ...ready, adf: "jam" },
  /** Il foglio non è stato preso (`mispick`) */
  "alimentatore-foglio-non-preso": { ...ready, adf: "mispick" },
  /** Ha preso più fogli insieme (`multipick`) */
  "alimentatore-piu-fogli": { ...ready, adf: "multipick" },
  /** Lo sportello dell'alimentatore è aperto (`hatch-open`) */
  "alimentatore-sportello-aperto": { ...ready, adf: "hatch-open" },
} satisfies Record<string, Scenario>;
