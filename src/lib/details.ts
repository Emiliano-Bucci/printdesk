// Le parole dei dettagli della stampante e della manutenzione (maintenance.rs).
import type { MaintenanceRun } from "./usePrinterDetails";
import type { CommandError, MaintenanceCommand, Network, PowerSettings, PrinterDetails, Reading, Timer } from "../api";
import { capitalize } from "./words";

/** Il valore di una lettura riuscita, se c'è */
export const readValue = <T>(r: Reading<T> | undefined): T | undefined => (r?.state === "ok" ? r.value : undefined);

/**
 * 1284 → "1.284". A mano: per l'italiano Intl non separa le migliaia sotto
 * le cinque cifre ("1284")
 */
export const thousandsText = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ".");

/** 15 → "15 minuti", 60 → "1 ora", 90 → "1 ora e 30 minuti", 120 → "2 ore" */
export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const m = (n: number) => (n === 1 ? "1 minuto" : `${n} minuti`);
  if (hours === 0) return m(rest);
  const h = hours === 1 ? "1 ora" : `${hours} ore`;
  return rest === 0 ? h : `${h} e ${m(rest)}`;
}

const after = (t: Timer) => (t.kind === "after" ? durationText(t.minutes) : null);

/** "Va a riposo dopo 15 minuti, si spegne dopo 2 ore" (tavola cp/stampante); null se la stampante non dice niente */
export function powerText(p: PowerSettings): string | null {
  const parts: string[] = [];
  if (p.sleep) parts.push(p.sleep.kind === "never" ? "non va mai a riposo" : `va a riposo dopo ${after(p.sleep)}`);
  if (p.off) parts.push(p.off.kind === "never" ? "non si spegne da sola" : `si spegne dopo ${after(p.off)}`);
  return parts.length ? capitalize(parts.join(", ")) : null;
}

/** Il nome della rete Wi-Fi, o com'è collegata */
export function networkText(n: Network): string | null {
  if (n.ssid) return n.ssid;
  if (n.kind === "wifi") return "Wi-Fi";
  if (n.kind === "ethernet") return "Cavo di rete";
  return null;
}

/** Il numero da comprare, per tipo di cartuccia; null se la stampante non lo dice */
export function cartridgeNumber(details: PrinterDetails | null, kind: "black" | "color"): string | null {
  return readValue(details?.cartridges)?.find((c) => c.kind === kind)?.number ?? null;
}

/**
 * Se il comando si può chiedere: no solo quando la stampante dice chiaro che
 * non lo fa. Con la lettura non riuscita o non ancora arrivata si prova, e
 * decide maintenance.rs, che rilegge cosa fa prima di mandarlo.
 */
export function commandOffered(details: PrinterDetails | null, command: MaintenanceCommand): boolean {
  const r = details?.commands;
  if (!r || r.state === "failed") return true;
  return r.state === "ok" && r.value.includes(command);
}

/** Il comando nelle frasi: "la pulizia delle testine", femminile */
export interface Doing {
  noun: string;
  feminine: boolean;
}

/** La stampante sta facendo altro, o non si sa: si aspetta o si guarda */
const WAIT_OR_LOOK = new Set<CommandError["kind"]>(["busy", "finishing", "printing", "scanning", "maintenance", "unsure"]);

/**
 * Il colore dell'esito sotto la riga del comando: ambra quando basta aspettare
 * o guardare (stampante occupata, comando senza risposta), rosso per gli errori
 */
export function maintenanceTone(run: { phase: MaintenanceRun["phase"]; error?: CommandError | null }): "neutral" | "amber" | "red" {
  if (!run.error) return "neutral";
  return WAIT_OR_LOOK.has(run.error.kind) ? "amber" : "red";
}

/** Perché il comando non è partito, o non si sa se è partito */
export function maintenanceErrorText(what: Doing, err: CommandError): string {
  const started = what.feminine ? "partita" : "partito";
  switch (err.kind) {
    case "unavailable":
      return `La stampante non permette ${what.noun} da qui: c'è nel pannello web.`;
    case "refused":
      return `La stampante ha rifiutato ${what.noun}: puoi provare dal pannello web.`;
    case "busy":
      return "La stampante è occupata: riprova tra poco.";
    case "unsure":
      return `La stampante non ha risposto: ${what.noun} potrebbe essere ${started} lo stesso. Aspetta qualche minuto prima di riprovare.`;
    case "unreachable":
    case "not-connected":
      return `La stampante non risponde: ${what.noun} non è ${started}.`;
    // Le parole di activity.rs parlano dell'altro lavoro ("la scansione può
    // partire"): qui servono le proprie
    case "printing":
      return `C'è una stampa in corso: ${what.noun} si può fare quando è finita.`;
    case "finishing":
      return "La stampante sta ancora finendo l'ultima pagina: riprova tra poco.";
    case "scanning":
      return `C'è una scansione in corso: ${what.noun} si può fare quando è finita.`;
    case "maintenance":
      return "La stampante sta già facendo la manutenzione: riprova quando ha finito.";
    default:
      return `${capitalize(what.noun)} non è ${started}: ${err.message}`;
  }
}
