// Schermata Stampa: design/Main.dc.html (vista Stampa), Mac-StampaInCorso.dc.html
// e Mac-Errore.dc.html. Il modulo, la stampa in corso e il risultato hanno
// ognuno una struttura fissa: le letture di stato cambiano solo i testi.
import { useEffect, type ReactNode } from "react";
import { MovedCard } from "../components/MovedCard";
import { PrinterZone, type Nav } from "../components/PrinterZone";
import { blockingAlerts, describe, type Alert } from "../lib/describe";
import { isRunning, type RunState } from "../lib/printRun";
import type { SavedPrinter } from "../lib/storage";
import { useDuplexSetup } from "../lib/useDuplexSetup";
import type { CapabilitiesState } from "../lib/useCapabilities";
import type { BorderlessState } from "../lib/useBorderless";
import type { PrintDraft } from "../lib/usePrintDraft";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import type { PrintRun } from "../lib/usePrintRun";
import type { CommandError, PrinterStatus } from "../api";
import { DuplexCheck } from "./print/DuplexCheck";
import { pausedAt, sheetText, waitText } from "./print/parts";
import { PrintForm } from "./print/PrintForm";
import { RunPaused } from "./print/RunPaused";
import { RunProgress } from "./print/RunProgress";
import { RunResult } from "./print/RunResult";
import { RunTurn } from "./print/RunTurn";
import { Layout, sectionMain } from "../ui";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  caps: CapabilitiesState;
  borderless: BorderlessState;
  run: PrintRun;
  draft: PrintDraft;
  nav: Nav;
  /** Assente durante la stampa: la stampante non si cambia a metà */
  onSearch?: () => void;
  /** Perché ora non si stampa: una scansione in corso (stampa e scansione
   *  usano la stessa coda della stampante, e la scansione la tiene a lungo) */
  blocked?: string;
}

const UNREACHABLE: Alert = {
  id: "unreachable",
  title: "La stampante non risponde",
  action: "Controlla che sia accesa e sul Wi‑Fi. Continuo a riprovare da solo.",
  icon: "info",
  stops: true,
  heading: ["Non", "risponde"],
};

const STALLED: Alert = {
  id: "stalled",
  title: "La stampa si è bloccata",
  action: "La stampante è accesa ma non risponde alla stampa. Aspetta qualche minuto: se resta così, spegnila con il suo tasto e riaccendila. Non serve staccare il cavo.",
  icon: "info",
  stops: true,
  heading: ["Stampa", "bloccata"],
};

const JOB_STOPPED: Alert = {
  id: "job-stopped",
  title: "La stampante ha fermato la stampa",
  action: "Guarda il pannello della stampante: di solito chiede carta o di chiudere uno sportello.",
  icon: "info",
  stops: true,
  heading: ["Stampa", "in pausa"],
};

/**
 * Cosa ferma la stampa in corso, se qualcosa la ferma. Con una pagina in
 * stampa la carta finita ferma subito, anche quando la stampante la segnala
 * ancora come avviso leggero (gravità "report"): altrimenti si vedrebbe "In
 * stampa" per 5-10 secondi prima che si fermi.
 */
export function haltFor(rs: RunState, status: PrinterStatus | null, error: CommandError | null): Alert | undefined {
  if (rs.unreachable || (!status && error)) return error?.kind === "stalled" ? STALLED : UNREACHABLE;
  const printing = rs.phase === "waiting";
  const alerts = status ? blockingAlerts(describe(status)) : [];
  const alert = alerts.find((a) => a.stops || (printing && a.id === "paper"));
  if (alert) return alert;
  const job = rs.current?.job;
  if (printing && job && (job.state === "stopped" || job.reasons.includes("printer-stopped"))) return JOB_STOPPED;
  return undefined;
}

export function PrintScreen({ printer, state, caps, borderless, run, draft, nav, onSearch, blocked }: Props) {
  const { ensure } = caps;
  useEffect(() => ensure(), [ensure]);

  const { status, lastGood, error } = state;
  const unreachable = !status && !!error;
  const d = status ? describe(status) : lastGood ? describe(lastGood) : null;
  const rs = run.state;
  const running = isRunning(rs);
  const fileName = run.info?.fileName ?? "";
  const summaryText = run.info?.summary ?? "";
  const [duplex, confirmDuplex] = useDuplexSetup(printer);

  // Solo un avviso che ferma la stampa sospende la vista "In stampa"
  // Mentre si girano i fogli il vassoio è vuoto apposta: niente avvisi della carta
  const halt = running && rs && rs.phase !== "turn" ? haltFor(rs, status, error) : undefined;

  let word: string;
  let detail: string;
  let busy = false;
  let stopped = false;
  if (running && rs && !halt) {
    word = rs.phase === "turn" ? "Gira i fogli." : "In stampa.";
    busy = rs.phase !== "turn";
    detail =
      rs.phase === "turn"
        ? `${fileName} · fronti stampati, aspetto i fogli girati.`
        : rs.phase === "preparing"
        ? `${fileName} · preparo le pagine.`
        : rs.busy
          ? `${waitText(rs.busy)}: riprovo da solo.`
          : `${fileName} · ${sheetText(rs.current, rs)}.`;
  } else if (running && rs && halt) {
    word =
      halt === UNREACHABLE
        ? "Non risponde."
        : halt === STALLED
          ? "Non stampa."
          : halt === JOB_STOPPED
            ? "In pausa."
            : (d?.word ?? "In pausa.");
    stopped = halt !== UNREACHABLE && halt !== STALLED;
    detail = `${fileName} · ${pausedAt(rs)}.`;
  } else if (error?.kind === "stalled") {
    word = "Non stampa.";
    detail = "È accesa, ma la stampa non risponde. Riprovo da solo fra qualche minuto.";
  } else if (unreachable) {
    word = "Non risponde.";
    detail = "Non riesco a leggere lo stato della stampante.";
  } else if (!status) {
    word = "Un attimo.";
    detail = "Leggo lo stato della stampante.";
  } else {
    word = d!.word;
    detail = d!.detail;
    stopped = d!.stopped;
  }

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

  return (
    <Layout animate={false}>
      <PrinterZone
        variant="compact"
        caption={printer.label}
        word={word}
        detail={detail}
        busy={busy}
        stopped={stopped}
        inks={d?.inks}
        stale={unreachable}
        onChangePrinter={onSearch}
        nav={nav}
      />
      <main className={sectionMain}>{content}</main>
    </Layout>
  );
}
