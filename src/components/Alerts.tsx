// Gli avvisi della stampante come fascia (Band): il blocco rosso con il suo
// rimedio, l'inchiostro basso ambra. Un problema alla volta: chi li mostra
// sceglie quale (il primo blocco, e l'inchiostro solo se niente blocca).
import { CircleAlert, DoorOpen, Droplet, FileWarning, Info, RotateCw, StickyNote, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { lowInkNotice, type Alert, type AlertIcon, type Ink } from "../lib/describe";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { Band, type BandAction } from "./Band";

const ALERT_ICONS: Record<AlertIcon, LucideIcon> = {
  paper: StickyNote,
  jam: FileWarning,
  door: DoorOpen,
  cartridge: CircleAlert,
  ink: Droplet,
  info: Info,
};

/** I blocchi che le tavole della Scrivania disegnano con l'icona del blocco; gli altri tengono la loro */
const ON_BOARDS = new Set(["paper", "unreachable", "stalled"]);

/**
 * Il rimedio di un blocco (catalogo, docs/design/catalogo/scrivania.md): carta,
 * foglio inceppato e cartuccia si controllano di nuovo, chi non risponde si
 * riprova. Lo sportello basta chiuderlo: nessun pulsante.
 */
export function remedyLabel(alert: Pick<Alert, "id">): string | null {
  switch (alert.id) {
    case "door":
      return null;
    case "paper":
      return "Ho messo la carta";
    case "unreachable":
    case "stalled":
      return "Riprova ora";
    default:
      return "Fatto, controlla";
  }
}

function remedy(alert: Alert, state: Pick<PrinterStatusState, "refresh" | "refreshing">): BandAction | null {
  const label = remedyLabel(alert);
  if (!label) return null;
  const again = alert.id === "unreachable" || alert.id === "stalled";
  return { label, icon: again ? RotateCw : undefined, onClick: state.refresh, busy: state.refreshing };
}

/**
 * Un blocco come fascia rossa: titolo e testo dell'avviso (o `text`, quando la
 * vista ha qualcosa da aggiungere), il rimedio come pulsante principale e prima
 * gli altri pulsanti della vista (Annulla, Cosa controllare).
 */
export function AlertBand({
  alert,
  state,
  text,
  secondary,
  announce,
  desk = false,
}: {
  alert: Alert;
  state: Pick<PrinterStatusState, "refresh" | "refreshing">;
  text?: ReactNode;
  secondary?: BandAction[];
  /** Spento quando lo annuncia già la pillola di stato (non risponde, non stampa) */
  announce?: boolean;
  /**
   * Sulla Scrivania (cp/scrivania-cartafinita, cp/scrivania-nonrisponde):
   * l'icona del blocco nei due casi disegnati, il rimedio senza icona e la fascia larga (Band roomy)
   */
  desk?: boolean;
}) {
  const fix = remedy(alert, state);
  return (
    <Band
      tone="rosso"
      announce={announce}
      icon={desk && ON_BOARDS.has(alert.id) ? CircleAlert : ALERT_ICONS[alert.icon]}
      title={alert.title}
      text={text ?? alert.action}
      primary={desk && fix ? { ...fix, icon: undefined } : fix}
      secondary={secondary}
      roomy={desk}
    />
  );
}

/** L'inchiostro basso come fascia ambra: la cartuccia, e le pagine rimaste */
export function LowInkBand({
  inks,
  onClose,
  desk = false,
}: {
  inks: Ink[];
  onClose?: () => void;
  /** Sulla Scrivania (cp/scrivania-inchiostro): la fascia larga (Band roomy) */
  desk?: boolean;
}) {
  const { title, text } = lowInkNotice(inks);
  return <Band tone="ambra" title={title} text={text} onClose={onClose} roomy={desk} />;
}
