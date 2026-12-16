// Le parole dei dettagli della stampante e della manutenzione (maintenance.rs).
import type { CommandError, MaintenanceCommand, Network, PowerSettings, PrinterDetails, Reading, Timer } from "../api";
import { capitalize } from "./words";

/** Il valore di una lettura riuscita, se c'è */
export const readValue = <T>(r: Reading<T> | undefined): T | undefined => (r?.state === "ok" ? r.value : undefined);

/**
 * Una riga dei dettagli: il valore, «non disponibile» se la stampante non lo
 * dice, null se la lettura non c'è ancora o non è riuscita.
 */
export function readText<T>(r: Reading<T> | undefined, text: (value: T) => string | null): string | null {
  if (!r) return null;
  if (r.state === "unavailable") return "non disponibile";
  return r.state === "ok" ? text(r.value) : null;
}

/**
 * 1284 → "1.284 in tutto". A mano: per l'italiano Intl non separa le
 * migliaia sotto le cinque cifre ("1284")
 */
export const pagesText = (pages: number) => `${String(pages).replace(/\B(?=(\d{3})+$)/g, ".")} in tutto`;

/** 15 → "15 min", 60 → "1 ora", 90 → "1 ora e 30 min", 120 → "2 ore" */
export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  const h = hours === 1 ? "1 ora" : `${hours} ore`;
  return rest === 0 ? h : `${h} e ${rest} min`;
}

const after = (t: Timer) => (t.kind === "after" ? durationText(t.minutes) : null);

/** "Dopo 15 min · spegni dopo 2 ore", come nella proposta; null se la stampante non dice niente */
export function powerText(p: PowerSettings): string | null {
  const parts: string[] = [];
  if (p.sleep) parts.push(p.sleep.kind === "never" ? "Mai in stand-by" : `Dopo ${after(p.sleep)}`);
  if (p.off) {
    const off = p.off.kind === "never" ? "non si spegne da sola" : `spegni dopo ${after(p.off)}`;
    parts.push(parts.length ? off : capitalize(off));
  }
  return parts.length ? parts.join(" · ") : null;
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
