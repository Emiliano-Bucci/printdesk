// Zona stretta (340 px) delle sezioni Scansione e Archivio: lo stato della
// stampante in breve, come nella variante "Rail" di design/Main.dc.html.
import type { ReactNode } from "react";
import { css } from "../../styled-system/css";
import { describe, formatContact } from "../lib/describe";
import { progressText, type ScanPhase } from "../lib/scan";
import type { SavedPrinter } from "../lib/storage";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { Layout, sectionMainRaw } from "../ui";
import { PrinterZone, type Nav } from "./PrinterZone";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  /** Durante una scansione la zona ne mostra l'avanzamento */
  phase: ScanPhase | null;
  nav: Nav;
  /** Assente durante una stampa o una scansione: la stampante non si cambia a metà */
  onChangePrinter?: () => void;
}

/** Zona stretta a sinistra e contenuto a destra, come Stato e Stampa. */
export function SectionLayout({ children, ...zone }: Props & { children: ReactNode }) {
  return (
    <Layout>
      <SectionZone {...zone} />
      <main className={sectionMainTight}>{children}</main>
    </Layout>
  );
}

// Un po' meno spazio in fondo: la colonna delle impostazioni di Scansione sta nella finestra
const sectionMainTight = css(sectionMainRaw, { pb: "30px" });

function SectionZone({ printer, state, phase, nav, onChangePrinter }: Props) {
  const shown = state.status ?? state.lastGood;
  const d = shown ? describe(shown) : null;
  const silent = !state.status && !!state.error;

  let w: string = d?.word ?? "Un attimo.";
  let text = d?.detail ?? "Leggo lo stato della stampante.";
  if (silent) {
    w = "Non risponde.";
    text = state.lastGood ? `Ultimo contatto ${formatContact(state.lastGood.checkedAt)}.` : "Non riesco a leggere lo stato.";
  }

  return (
    <PrinterZone
      variant="compact"
      caption={printer.label}
      word={phase ? "In scansione." : w}
      detail={phase ? progressText(phase) : text}
      busy={!!phase}
      stopped={!phase && !silent && !!d?.stopped}
      inks={d?.inks}
      stale={silent}
      onChangePrinter={onChangePrinter}
      nav={nav}
    />
  );
}
