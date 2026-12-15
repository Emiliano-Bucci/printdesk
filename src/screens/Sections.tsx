// Le sezioni della stampante scelta (Stato, Stampa…) e lo stato che condividono.
import { useState } from "react";
import type { PrinterStatus, PrinterTarget } from "../api";
import type { Nav, Section } from "../components/PrinterZone";
import type { SavedPrinter } from "../lib/storage";
import { useCapabilities } from "../lib/useCapabilities";
import { usePrintDraft } from "../lib/usePrintDraft";
import { usePrinterStatus } from "../lib/usePrinterStatus";
import { isRunning, usePrintRun } from "../lib/usePrintRun";
import { PrintScreen } from "./PrintScreen";
import { StatusScreen } from "./StatusScreen";

/** Le sezioni della stampante scelta: lo stato e la stampa restano vivi cambiando sezione. */
export function Sections(props: {
  printer: SavedPrinter;
  onMoved: (p: SavedPrinter) => void;
  onSearch: () => void;
  onManual: (target: PrinterTarget, status: PrinterStatus) => void;
}) {
  const run = usePrintRun(props.printer);
  const printing = isRunning(run.state);
  const state = usePrinterStatus(props.printer, props.onMoved, printing);
  const caps = useCapabilities(props.printer);
  const [section, setSection] = useState<Section>("stato");
  const draft = usePrintDraft({ enabled: !printing, onDropped: () => setSection("stampa") });
  const nav: Nav = { current: section, available: ["stato", "stampa"], go: setSection, locked: printing };
  // Durante la stampa la stampante non si cambia
  const onSearch = printing ? undefined : props.onSearch;

  if (section === "stampa") {
    return <PrintScreen printer={props.printer} state={state} caps={caps} run={run} draft={draft} nav={nav} onSearch={onSearch} />;
  }
  return <StatusScreen printer={props.printer} state={state} onSearch={onSearch} onManual={props.onManual} nav={nav} />;
}
