// Traduce lo stato IPP nelle parole dell'interfaccia (barra laterale, avvisi
// della Scrivania e pagina Stampante: design/proposte-ux/b1, b7, b8).
import type { Marker, PrinterStatus, Reason } from "../api";

/** Sotto questa percentuale l'inchiostro è "basso" (docs/PIANO.md). */
export const LOW_INK_PERCENT = 20;

/** La cartuccia della OfficeJet 3833: HP 302, nera e tricromia */
const CARTRIDGE = "302";
/** Pagine ISO di una HP 302 piena, per stimare quante ne restano dal livello */
const HP302_YIELD = { black: 190, color: 165 } as const;

export type StateWord = "Pronta." | "In stampa." | "In pausa." | "Serve carta." | "Non risponde.";

export type AlertIcon = "paper" | "jam" | "door" | "cartridge" | "ink" | "info";

export interface Alert {
  id: string;
  title: string;
  /** Cosa fare, non solo cosa non va */
  action: string;
  icon: AlertIcon;
  /** Ferma la stampa: solo questi usano il colore di errore */
  stops: boolean;
  /** Titolo della zona chiara quando è l'avviso principale: [prima, evidenziata] */
  heading?: [string, string];
}

export interface Ink {
  label: "Nero" | "Tricromia" | string;
  kind: Marker["kind"];
  level: number | null;
  low: boolean;
  /** Il numero della cartuccia ("302"); nessuno per un consumabile che non conosciamo */
  cartridge: string | null;
  /** "circa 55 pagine · serve una HP 302" */
  note: string | null;
}

export interface Description {
  word: StateWord;
  detail: string;
  /** "Ferma" accanto alla parola, quando la stampante si è fermata */
  stopped: boolean;
  alerts: Alert[];
  inks: Ink[];
  media: string;
}

const has = (reasons: Reason[], ...keywords: string[]) =>
  reasons.some((r) => keywords.includes(r.keyword));

const find = (reasons: Reason[], ...keywords: string[]) =>
  reasons.find((r) => keywords.includes(r.keyword));

/** Le pagine che restano in una HP 302 a questo livello, arrotondate a 5 (stima sulla resa dichiarata) */
export function inkPages(ink: Pick<Ink, "kind" | "level">): number | null {
  if (ink.level === null || ink.kind === "other") return null;
  return Math.round((HP302_YIELD[ink.kind] * ink.level) / 100 / 5) * 5;
}

export function describeInks(markers: Marker[]): Ink[] {
  const order = { black: 0, color: 1, other: 2 };
  return [...markers]
    .sort((a, b) => order[a.kind] - order[b.kind])
    .map((m) => {
      const label = m.kind === "black" ? "Nero" : m.kind === "color" ? "Tricromia" : m.name;
      const low = m.level !== null && m.level <= LOW_INK_PERCENT;
      let note: string | null = null;
      if (m.level !== null && m.kind !== "other") {
        const pages = (HP302_YIELD[m.kind] * m.level) / 100;
        note = pages < 10 ? "meno di 10 pagine" : `circa ${Math.round(pages / 5) * 5} pagine`;
        if (low) note += ` · serve una HP ${CARTRIDGE}`;
      }
      return { label, kind: m.kind, level: m.level, low, cartridge: m.kind === "other" ? null : CARTRIDGE, note };
    });
}

export function describe(status: PrinterStatus): Description {
  const { reasons, state } = status;
  const media = status.defaultMedia ?? "A4";
  const stopped = state === "stopped";
  const alerts: Alert[] = [];

  const paper = find(reasons, "media-empty", "media-needed");
  if (paper) {
    alerts.push({
      id: "paper",
      title: "Carta finita",
      action: `Metti fogli ${media} nel vassoio${stopped || state === "processing" ? ", poi la stampa riparte" : " prima di stampare"}.`,
      icon: "paper",
      stops: stopped || paper.severity === "error",
      heading: ["Carica", "la carta"],
    });
  }
  if (has(reasons, "media-jam")) {
    alerts.push({
      id: "jam",
      title: "Carta inceppata",
      action: "Apri lo sportello e togli il foglio tirandolo piano verso di te.",
      icon: "jam",
      stops: true,
      heading: ["Togli", "il foglio"],
    });
  }
  if (has(reasons, "door-open", "cover-open", "interlock-open")) {
    alerts.push({
      id: "door",
      title: "Sportello aperto",
      action: "Chiudi lo sportello delle cartucce per continuare.",
      icon: "door",
      stops: true,
      heading: ["Chiudi", "lo sportello"],
    });
  }
  if (has(reasons, "marker-supply-missing", "cartridge-missing", "marker-supply-not-recognized")) {
    alerts.push({
      id: "cartridge",
      title: "Cartuccia mancante o non riconosciuta",
      action: "Togli la cartuccia e rimettila finché scatta.",
      icon: "cartridge",
      stops: true,
      heading: ["Controlla", "la cartuccia"],
    });
  }
  if (has(reasons, "marker-supply-empty", "toner-empty")) {
    alerts.push({
      id: "empty",
      title: "Cartuccia vuota",
      action: "Sostituisci la cartuccia HP 302 vuota per continuare a stampare.",
      icon: "cartridge",
      stops: true,
      heading: ["Cambia", "la cartuccia"],
    });
  }

  const inks = describeInks(status.markers);
  const lowInks = inks.filter((i) => i.low);
  if (lowInks.length > 0 || has(reasons, "marker-supply-low", "toner-low")) {
    const which = lowInks.map((i) => `${i.label} al ${i.level}%`).join(", ");
    alerts.push({
      id: "low-ink",
      title: "Inchiostro in esaurimento",
      action: `${which ? `${which}: ` : ""}tieni pronta una cartuccia HP 302.`,
      icon: "ink",
      stops: false,
    });
  }

  let word: StateWord;
  let detail: string;
  if (paper) {
    word = "Serve carta.";
    detail = stopped
      ? "Il vassoio è vuoto. La stampa è ferma."
      : `Il vassoio è vuoto. Metti fogli ${media} prima di stampare.`;
  } else if (state === "processing") {
    word = "In stampa.";
    detail = status.message ?? "Sta stampando.";
  } else if (stopped || has(reasons, "paused", "moving-to-paused")) {
    word = "In pausa.";
    detail = status.message ?? "La stampante si è fermata. Guarda gli avvisi qui accanto.";
  } else {
    word = "Pronta.";
    const door = has(reasons, "door-open", "cover-open") ? "" : ", sportelli chiusi";
    detail = `Carta ${media} nel vassoio${door}.`;
  }

  return { word, detail, stopped, alerts, inks, media };
}

/** Avvisi che cambiano la schermata (tutti tranne l'inchiostro basso). */
export const blockingAlerts = (d: Description) => d.alerts.filter((a) => a.id !== "low-ink");

/** "9:41" oppure "ieri alle 9:41" */
export function formatContact(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString("it-IT", { hour: "numeric", minute: "2-digit" });
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return `oggi alle ${time}`;
  const yesterday = new Date(now - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return `ieri alle ${time}`;
  return `il ${d.toLocaleDateString("it-IT", { day: "numeric", month: "long" })} alle ${time}`;
}
