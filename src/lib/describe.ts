// Traduce lo stato IPP nelle parole dell'interfaccia (barra laterale, avvisi
// della Scrivania e pagina Stampante: tavole in design/proposte-ux/cp/).
import type { Marker, PrinterStatus, Reason } from "../api";
import { HP302_YIELD, type InkLevels } from "./printOptions";
import { capitalize } from "./words";

/** Sotto questa percentuale l'inchiostro è "basso" (docs/PIANO.md). */
export const LOW_INK_PERCENT = 20;

/** L'unica cartuccia di cui si conosce la resa: HP 302, nera e tricromia */
const KNOWN = "302";
/** Le OfficeJet 3830 la montano tutte, anche quando non lo dicono */
const USES_KNOWN = /officejet 383\d/i;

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

/** Le pagine che restano a questo livello, arrotondate a 5: una stima, solo con le HP 302 */
export function inkPages(ink: Pick<Ink, "kind" | "level" | "cartridge">): number | null {
  if (ink.level === null || ink.kind === "other" || ink.cartridge !== KNOWN) return null;
  return Math.round((HP302_YIELD[ink.kind] * ink.level) / 100 / 5) * 5;
}

/** Quante sono HP 302: solo di quelle si dice il nome e si stimano le pagine */
export function knownInks(inks: readonly Ink[]): "all" | "some" | "none" {
  const known = inks.filter((i) => i.cartridge === KNOWN).length;
  return known === 0 ? "none" : inks.every((i) => i.kind === "other" || i.cartridge === KNOWN) ? "all" : "some";
}

const YIELD = {
  all: "Cartucce HP 302. Le pagine sono una stima sulla loro resa",
  some: "Stimo le pagine solo della HP 302: dell'altra cartuccia non conosco la resa",
  none: "Non conosco la resa di queste cartucce, quindi non stimo le pagine",
};

/** Da dove vengono le pagine stimate, o perché non ci sono (senza il punto: la frase può continuare) */
export const inkYield = (inks: readonly Ink[]) => YIELD[knownInks(inks)];

/** I livelli da cui stimare l'inchiostro di una stampa: null dove la resa non si conosce */
export function estimableLevels(status: PrinterStatus | null): InkLevels {
  const inks = status ? describeInks(status.markers, status.model) : [];
  const level = (kind: "black" | "color") => inks.find((i) => i.kind === kind && i.cartridge === KNOWN)?.level ?? null;
  return { black: level("black"), color: level("color") };
}

export function describeInks(markers: Marker[], model: string | null): Ink[] {
  const order = { black: 0, color: 1, other: 2 };
  return [...markers]
    .sort((a, b) => order[a.kind] - order[b.kind])
    .map((m) => {
      const label = m.kind === "black" ? "Nero" : m.kind === "color" ? "Tricromia" : m.name;
      const low = m.level !== null && m.level <= LOW_INK_PERCENT;
      const cartridge = m.kind === "other" ? null : (m.number ?? (USES_KNOWN.test(model ?? "") ? KNOWN : null));
      let note: string | null = null;
      if (m.level !== null && m.kind !== "other" && cartridge === KNOWN) {
        const pages = (HP302_YIELD[m.kind] * m.level) / 100;
        note = pages < 10 ? "meno di 10 pagine" : `circa ${Math.round(pages / 5) * 5} pagine`;
        if (low) note += ` · serve una HP ${KNOWN}`;
      }
      return { label, kind: m.kind, level: m.level, low, cartridge, note };
    });
}

export function describe(status: PrinterStatus): Description {
  const { reasons, state } = status;
  const media = status.defaultMedia ?? "A4";
  const stopped = state === "stopped";
  const alerts: Alert[] = [];

  // Titoli e testi della tavola Sistema e del catalogo (docs/design/catalogo/scrivania.md):
  // i titoli senza il punto finale
  const paper = find(reasons, "media-empty", "media-needed");
  if (paper) {
    alerts.push({
      id: "paper",
      title: "Carta finita",
      action: `Metti fogli ${media} nel vassoio.`,
      icon: "paper",
      stops: stopped || paper.severity === "error",
      heading: ["Carica", "la carta"],
    });
  }
  if (has(reasons, "media-jam")) {
    alerts.push({
      id: "jam",
      title: "Carta inceppata",
      action: "Apri lo sportello, togli il foglio con delicatezza e richiudi.",
      icon: "jam",
      stops: true,
      heading: ["Togli", "il foglio"],
    });
  }
  if (has(reasons, "door-open", "cover-open", "interlock-open")) {
    alerts.push({
      id: "door",
      title: "Sportello aperto",
      action: "Chiudi lo sportello delle cartucce: la stampa riparte da sola.",
      icon: "door",
      stops: true,
      heading: ["Chiudi", "lo sportello"],
    });
  }
  if (has(reasons, "marker-supply-missing", "cartridge-missing", "marker-supply-not-recognized")) {
    // La cartuccia che la stampante non elenca più: senza saperlo, "una"
    const kinds = new Set(status.markers.map((m) => m.kind));
    const missing = !kinds.has("color") && kinds.has("black") ? "a colori" : !kinds.has("black") && kinds.has("color") ? "nera" : null;
    alerts.push({
      id: "cartridge",
      title: missing ? `Manca la cartuccia ${missing}` : "Manca una cartuccia",
      action: "Mettila al suo posto: senza non stampa.",
      icon: "cartridge",
      stops: true,
      heading: ["Controlla", "la cartuccia"],
    });
  }
  if (has(reasons, "marker-supply-empty", "toner-empty")) {
    // La stampante vera elenca prima la tricromia: con due vuote non ne nomina una sola
    const empties = status.markers.filter((m) => m.level !== null && m.level <= 0 && m.kind !== "other");
    const several = empties.length > 1;
    const empty = empties[0]?.kind;
    alerts.push({
      id: "empty",
      title: several
        ? "Le cartucce sono vuote"
        : empty === "color"
          ? "La cartuccia a colori è vuota"
          : empty === "black"
            ? "La cartuccia nera è vuota"
            : "Una cartuccia è vuota",
      action: several ? "Cambiale per continuare a stampare." : empty === "color" ? "Cambiala per stampare a colori." : "Cambiala per continuare a stampare.",
      icon: "cartridge",
      stops: true,
      heading: ["Cambia", several ? "le cartucce" : "la cartuccia"],
    });
  }

  const inks = describeInks(status.markers, status.model);
  const lowInks = inks.filter((i) => i.low);
  if (lowInks.length > 0 || has(reasons, "marker-supply-low", "toner-low")) {
    const which = lowInks.map((i) => `${i.label} al ${i.level}%`).join(", ");
    alerts.push({
      id: "low-ink",
      title: "Inchiostro in esaurimento",
      action: `${which ? `${which}: ` : ""}tieni pronta una cartuccia ${knownInks(lowInks.length > 0 ? lowInks : inks) === "all" ? `HP ${KNOWN}` : "nuova"}.`,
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

/** "circa 20 pagine", "meno di 10 pagine": quante ne restano a questo livello */
function pagesLeft(ink: Ink): string | null {
  const pages = inkPages(ink);
  if (pages === null) return null;
  return pages < 10 ? "meno di 10 pagine" : `circa ${pages} pagine`;
}

/**
 * La fascia ambra dell'inchiostro basso (cp/scrivania-inchiostro.html):
 * «Colore quasi finito» con «Restano circa 20 pagine a colori. Stampa pure: …».
 */
export function lowInkNotice(inks: Ink[]): { title: string; text: string } {
  const low = inks.filter((i) => i.low && i.kind !== "other");
  const color = low.find((i) => i.kind === "color");
  const black = low.find((i) => i.kind === "black");
  const title = color && black ? "Inchiostro quasi finito" : color ? "Colore quasi finito" : black ? "Nero quasi finito" : "Inchiostro quasi finito";
  const parts = [black && pagesLeft(black) && `${pagesLeft(black)} in nero`, color && pagesLeft(color) && `${pagesLeft(color)} a colori`].filter(Boolean);
  // Senza la resa resta la percentuale: «Colore al 12%.»
  const levels = low.filter((i) => i.level !== null).map((i) => `${i.kind === "black" ? "nero" : "colore"} al ${i.level}%`);
  const left =
    parts.length === low.length && parts.length > 0
      ? `Restano ${parts.join(" e ")}.`
      : levels.length > 0
        ? `${capitalize(levels.join(" e "))}.`
        : "Una cartuccia sta finendo.";
  const next = low.length > 1 ? "cambiarle" : "cambiarla";
  return { title, text: `${left} Stampa pure: ti avvisiamo di nuovo quando serve ${next}.` };
}

/**
 * L'avviso più importante in una riga sola, sopra il pulsante del pannello
 * Stampa (catalogo editor.md, «Avvisi sopra il pulsante»): prima quello che
 * ferma la stampante, poi l'inchiostro. `stops`: rosso, altrimenti ambra
 */
export function printNotice(d: Description): { text: string; stops: boolean } | null {
  const alerts = blockingAlerts(d);
  const alert = alerts.find((a) => a.stops) ?? alerts[0];
  if (alert) {
    // Il rimedio della carta ci sta nella riga; gli altri li dice la Scrivania
    const text = alert.id === "paper" ? `${alert.title}: metti fogli ${d.media} nel vassoio` : alert.title;
    return { text, stops: alert.stops };
  }
  const low = d.inks.filter((i) => i.low && i.kind !== "other");
  if (low.length === 0) return null;
  const left = low.length === 1 ? (pagesLeft(low[0]) ?? `${low[0].level}%`) : null;
  return { text: [lowInkNotice(d.inks).title, left].filter(Boolean).join(": "), stops: false };
}

/**
 * L'ultimo contatto corto, per la pillola: oggi solo "alle 10.32" (tavola
 * cp/scrivania-nonrisponde), gli altri giorni come formatContact
 */
export function shortContact(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  if (d.toDateString() !== new Date(now).toDateString()) return formatContact(ms, now);
  return `alle ${d.getHours()}.${String(d.getMinutes()).padStart(2, "0")}`;
}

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
