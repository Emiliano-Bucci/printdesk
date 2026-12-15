// Schermata Stampa: design/Main.dc.html (vista Stampa), Mac-StampaInCorso.dc.html
// e Mac-Errore.dc.html. Il modulo, la stampa in corso e il risultato hanno
// ognuno una struttura fissa: le letture di stato cambiano solo i testi.
import { useEffect, type ReactNode } from "react";
import { MovedCard } from "../components/MovedCard";
import { PrinterZone, type Nav } from "../components/PrinterZone";
import { blockingAlerts, describe, type Alert } from "../lib/describe";
import type { RunState } from "../lib/printRun";
import type { SavedPrinter } from "../lib/storage";
import type { CapabilitiesState } from "../lib/useCapabilities";
import type { PrintDraft } from "../lib/usePrintDraft";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { isRunning, type PrintRun } from "../lib/usePrintRun";
import type { CommandError, PrinterStatus } from "../api";
import { pausedAt, sheetText, waitText } from "./print/parts";
import { PrintForm } from "./print/PrintForm";
import { RunPaused } from "./print/RunPaused";
import { RunProgress } from "./print/RunProgress";
import { RunResult } from "./print/RunResult";
import { Layout, sectionMain } from "../ui";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  caps: CapabilitiesState;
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

export function PrintScreen({ printer, state, caps, run, draft, nav, onSearch, blocked }: Props) {
  const { ensure } = caps;
  useEffect(() => ensure(), [ensure]);

  const { status, lastGood, error } = state;
  const unreachable = !status && !!error;
  const d = status ? describe(status) : lastGood ? describe(lastGood) : null;
  const rs = run.state;
  const running = isRunning(rs);
  const fileName = run.info?.fileName ?? "";

  // Solo un avviso che ferma la stampa sospende la vista "In stampa"
  const halt = running && rs ? haltFor(rs, status, error) : undefined;

  let word: string;
  let detail: string;
  let busy = false;
  let stopped = false;
  if (running && rs && !halt) {
    word = "In stampa.";
    busy = true;
    detail =
      rs.phase === "preparing"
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

  let content: ReactNode;
  if (rs && !running) {
    content = (
      <RunResult
        run={rs}
        fileName={fileName}
        summaryText={run.info?.summary ?? ""}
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
        summaryText={run.info?.summary ?? ""}
        state={state}
        canceling={run.canceling}
        onCancel={run.cancel}
      />
    );
  } else if (rs) {
    content = (
      <RunProgress
        run={rs}
        fileName={fileName}
        summaryText={run.info?.summary ?? ""}
        canceling={run.canceling}
        onCancel={run.cancel}
      />
    );
  } else {
    content = (
      <PrintForm
        caps={caps}
        draft={draft}
        printerDown={unreachable}
        printerBusy={status?.state === "processing"}
        notice={<MovedCard state={state} />}
        blocked={blocked}
        onPrint={(settings, c) => {
          if (draft.file && draft.pages) run.start(draft.file, draft.pages, settings, c);
        }}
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
