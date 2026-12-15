// Cosa ferma una stampa in corso: lo usano la schermata Stampa (la vista in
// pausa) e il blocco di stato (la parola).
import type { CommandError, PrinterStatus } from "../api";
import { blockingAlerts, describe, type Alert } from "./describe";
import type { RunState } from "./printRun";

export const UNREACHABLE: Alert = {
  id: "unreachable",
  title: "La stampante non risponde",
  action: "Controlla che sia accesa e sul Wi‑Fi. Continuo a riprovare da solo.",
  icon: "info",
  stops: true,
  heading: ["Non", "risponde"],
};

export const STALLED: Alert = {
  id: "stalled",
  title: "La stampante non stampa",
  action: "La stampante è accesa ma non risponde alla stampa. Aspetta qualche minuto: se resta così, spegnila con il suo tasto e riaccendila. Non serve staccare il cavo.",
  icon: "info",
  stops: true,
  heading: ["Non", "stampa"],
};

export const JOB_STOPPED: Alert = {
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
