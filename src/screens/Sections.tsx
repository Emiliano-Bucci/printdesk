// Le sezioni della stampante scelta (Stato, Stampa, Scansione, Archivio) e lo
// stato che condividono.
import { useState, type ReactNode } from "react";
import type { Endpoint, PrinterStatus } from "../api";
import type { Nav, Section } from "../components/PrinterZone";
import type { SavedPrinter } from "../lib/storage";
import { useArchive } from "../lib/useArchive";
import { useBorderless } from "../lib/useBorderless";
import { useCapabilities } from "../lib/useCapabilities";
import { usePrintDraft } from "../lib/usePrintDraft";
import { usePrinterStatus } from "../lib/usePrinterStatus";
import { isRunning } from "../lib/printRun";
import { usePrintRun } from "../lib/usePrintRun";
import { useScanner } from "../lib/useScanner";
import { ArchiveScreen } from "./ArchiveScreen";
import { PrintScreen } from "./PrintScreen";
import { ScanScreen } from "./ScanScreen";
import { StatusScreen } from "./StatusScreen";

const AVAILABLE: Section[] = ["stato", "stampa", "scansione", "archivio"];

/**
 * Le sezioni della stampante scelta: stato, stampa e scansione restano vivi
 * cambiando sezione. Resta montato anche mentre si cerca un'altra stampante
 * (`search`): con Annulla si torna alla sezione di prima, con il file scelto.
 */
export function Sections(props: {
  printer: SavedPrinter;
  /** La schermata di ricerca, al posto delle sezioni finché è aperta */
  search: ReactNode;
  onMoved: (p: SavedPrinter) => void;
  onSearch: () => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
}) {
  const run = usePrintRun(props.printer);
  const printing = isRunning(run.state);
  const archive = useArchive();
  const scanner = useScanner(props.printer, archive.add);
  const scanning = scanner.phase !== null;
  // Durante una stampa o una scansione la stampante non si cambia, né a mano
  // né con il nuovo indirizzo ritrovato in rete: il lavoro si ferma, non si sposta
  const locked = printing ? "Non durante una stampa" : scanning ? "Non durante una scansione" : undefined;
  const state = usePrinterStatus(props.printer, props.onMoved, !!locked);
  const caps = useCapabilities(props.printer);
  const borderless = useBorderless(props.printer.target);
  const [section, setSection] = useState<Section>("stato");
  const draft = usePrintDraft({ enabled: !printing && !props.search, onDropped: () => setSection("stampa") });
  const nav: Nav = { current: section, available: AVAILABLE, go: setSection, locked };
  const onSearch = locked ? undefined : props.onSearch;

  if (props.search) return props.search;
  switch (section) {
    case "stampa":
      return (
        <PrintScreen
          printer={props.printer}
          state={state}
          caps={caps}
          borderless={borderless}
          run={run}
          draft={draft}
          nav={nav}
          onSearch={onSearch}
          // Stampa e scansione non vanno insieme: la stampante ne fa una alla volta
          blocked={scanning ? "Non durante una scansione" : undefined}
        />
      );
    case "scansione":
      return (
        <ScanScreen
          printer={props.printer}
          printerState={state}
          scanner={scanner}
          entries={archive.entries}
          nav={nav}
          onSearch={onSearch}
          blocked={printing ? "Non durante una stampa" : undefined}
        />
      );
    case "archivio":
      return (
        <ArchiveScreen
          printer={props.printer}
          printerState={state}
          phase={scanner.phase}
          archive={archive}
          nav={nav}
          onSearch={onSearch}
        />
      );
    default:
      return <StatusScreen printer={props.printer} state={state} onSearch={onSearch} onManual={props.onManual} nav={nav} />;
  }
}
