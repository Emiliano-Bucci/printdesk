// Schermata Stampa: design/Main.dc.html (vista Stampa), Mac-StampaInCorso.dc.html
// e Mac-Errore.dc.html. Il modulo, la stampa in corso e il risultato hanno
// ognuno una struttura fissa: le letture di stato cambiano solo i testi.
import { useEffect, type ReactNode } from "react";
import { MovedCard } from "../components/MovedCard";
import { isRunning } from "../lib/printRun";
import type { SavedPrinter } from "../lib/storage";
import { useDuplexSetup } from "../lib/useDuplexSetup";
import type { CapabilitiesState } from "../lib/useCapabilities";
import type { BorderlessState } from "../lib/useBorderless";
import type { PrintDraft } from "../lib/usePrintDraft";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import type { PrintRun } from "../lib/usePrintRun";
import { DuplexCheck } from "./print/DuplexCheck";
import { haltFor } from "../lib/halt";
import { PrintForm } from "./print/PrintForm";
import { RunPaused } from "./print/RunPaused";
import { RunProgress } from "./print/RunProgress";
import { RunResult } from "./print/RunResult";
import { RunTurn } from "./print/RunTurn";
import { sectionMain } from "../ui";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  caps: CapabilitiesState;
  borderless: BorderlessState;
  run: PrintRun;
  draft: PrintDraft;
  /** Apre la scelta del file (lo stesso campo di ⌘O, nella Shell) */
  onPick: () => void;
  /** Perché ora non si stampa: una scansione in corso (stampa e scansione
   *  usano la stessa coda della stampante, e la scansione la tiene a lungo) */
  blocked?: string;
}

export function PrintScreen({ printer, state, caps, borderless, run, draft, onPick, blocked }: Props) {
  const { ensure } = caps;
  // Durante una scansione la coda della stampante è occupata: le capacità si chiedono dopo
  useEffect(() => {
    if (!blocked) ensure();
  }, [ensure, blocked]);

  const { status, error } = state;
  const unreachable = !status && !!error;
  const rs = run.state;
  const running = isRunning(rs);
  const fileName = run.info?.fileName ?? "";
  const summaryText = run.info?.summary ?? "";
  const [duplex, confirmDuplex] = useDuplexSetup(printer);

  // Solo un avviso che ferma la stampa sospende la vista "In stampa"
  // Mentre si girano i fogli il vassoio è vuoto apposta: niente avvisi della carta
  const halt = running && rs && rs.phase !== "turn" ? haltFor(rs, status, error) : undefined;

  const tried = run.info?.testSheet;
  let content: ReactNode;
  if (rs && tried && rs.phase === "done") {
    content = (
      <DuplexCheck
        tried={tried.duplex}
        onSave={(setup) => {
          confirmDuplex(setup);
          run.dismiss();
        }}
        onRetry={(setup) => {
          if (setup) confirmDuplex(setup);
          run.dismiss();
          // La stessa carta e lo stesso colore della prova appena fatta:
          // non dipende dalle capacità, che potrebbero essere da rileggere
          run.startTestSheet({ ...tried, duplex: setup ?? tried.duplex });
        }}
        onClose={run.dismiss}
        blocked={blocked}
      />
    );
  } else if (rs && !running) {
    content = (
      <RunResult
        run={rs}
        resumeSheet={run.resumeSheet}
        fileName={fileName}
        summaryText={summaryText}
        onAnother={() => {
          run.dismiss();
          draft.clear();
        }}
        onBack={run.dismiss}
        onResume={run.resume}
        blocked={blocked}
      />
    );
  } else if (rs && halt) {
    content = (
      <RunPaused
        run={rs}
        alert={halt}
        fileName={fileName}
        summaryText={summaryText}
        state={state}
        canceling={run.canceling}
        onCancel={run.cancel}
      />
    );
  } else if (rs && rs.phase === "turn") {
    content = (
      <RunTurn
        run={rs}
        fileName={fileName}
        summaryText={summaryText}
        canceling={run.canceling}
        onTurned={run.turned}
        onCancel={run.cancel}
      />
    );
  } else if (rs) {
    content = (
      <RunProgress
        run={rs}
        fileName={fileName}
        summaryText={summaryText}
        canceling={run.canceling}
        onCancel={run.cancel}
      />
    );
  } else {
    content = (
      <PrintForm
        caps={caps}
        borderless={borderless}
        draft={draft}
        onPick={onPick}
        printerDown={unreachable}
        printerBusy={status?.state === "processing"}
        notice={<MovedCard state={state} />}
        blocked={blocked}
        duplex={duplex}
        onPrint={(settings, choices, order) => {
          if (draft.file && draft.pages) {
            run.start({ file: draft.file, pages: draft.pages, order, settings, choices, duplex });
          }
        }}
        onTestSheet={(choices, color) => run.startTestSheet({ choices, color, duplex })}
      />
    );
  }

  return <main className={sectionMain}>{content}</main>;
}
