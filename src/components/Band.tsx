// La fascia comune (tavola Sistema, design/proposte-ux/cp/sistema.html, .band):
// un problema alla volta, in alto, con il suo rimedio. Rossa per i blocchi,
// ambra per gli avvisi, blu (mirtillo) per le domande. Icona, titolo, testo e
// a destra i pulsanti: il principale (il rimedio) è al massimo uno.
import { useId, type ReactNode } from "react";
import { CircleAlert, Droplet, Info, X, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";
import { buttonPrimaryRaw, buttonSecondaryRaw, Spinner } from "../ui";

export type BandTone = "rosso" | "ambra" | "blu";

export interface BandAction {
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
  /** Il comando è partito: lo spinner al posto dell'icona, e spento */
  busy?: boolean;
  disabled?: boolean;
  /** Il data-opener: chi apre un'altra vista ci rimette il focus al ritorno */
  opener?: string;
}

const TONE_ICON: Record<BandTone, LucideIcon> = { rosso: CircleAlert, ambra: Droplet, blu: Info };

const band = css({
  display: "flex",
  // In un pannello stretto (la stampa in pausa) i pulsanti vanno sotto il testo
  flexWrap: "wrap",
  alignItems: "flex-start",
  gap: "14px",
  px: "16px",
  py: "14px",
  borderRadius: "10px",
  border: "1px solid",
  flexShrink: 0,
  "&[data-tone=rosso]": { bg: "band.rosso", borderColor: "band.rossoBorder" },
  "&[data-tone=ambra]": { bg: "band.ambra", borderColor: "band.ambraBorder" },
  "&[data-tone=blu]": { bg: "band.blu", borderColor: "band.bluBorder" },
});

const iconColor: Record<BandTone, string> = {
  rosso: css({ color: "error" }),
  ambra: css({ color: "warning" }),
  blu: css({ color: "primary" }),
};

const small = { minH: "36px", px: "14px", fontSize: "14px" } as const;
const primaryButton = css(buttonPrimaryRaw, small);
// Il pulsante secondario comune (`.btn.s`): fondo e filetto degli stati dei controlli
const secondaryButton = css(buttonSecondaryRaw, small);

function ActionButton({ action, primary }: { action: BandAction; primary?: boolean }) {
  const Icon = action.icon;
  return (
    <button
      type="button"
      className={primary ? primaryButton : secondaryButton}
      data-part={primary ? "primary" : undefined}
      data-opener={action.opener}
      onClick={action.onClick}
      disabled={action.disabled || action.busy}
    >
      {action.busy ? <Spinner size={14} /> : Icon && <Icon size={15} strokeWidth={2} aria-hidden="true" />}
      {action.label}
    </button>
  );
}

export function Band({
  tone,
  title,
  text,
  icon,
  primary,
  secondary = [],
  onClose,
  label,
  announce = tone !== "ambra",
}: {
  tone: BandTone;
  title: ReactNode;
  text?: ReactNode;
  /** L'icona a sinistra; senza, quella del tono */
  icon?: LucideIcon;
  /** Il rimedio: il pulsante pieno, a destra */
  primary?: BandAction | null;
  /** Gli altri pulsanti, prima del rimedio */
  secondary?: BandAction[];
  /** La chiusura (×) di un avviso che si può lasciar perdere */
  onClose?: () => void;
  /** Il nome della regione per chi usa un lettore di schermo, se il titolo non basta */
  label?: string;
  /**
   * Si annuncia appena compare (role="alert"): il blocco e la domanda sì,
   * l'avviso no. Spento quando lo annuncia già la pillola di stato.
   */
  announce?: boolean;
}) {
  const Icon = icon ?? TONE_ICON[tone];
  const titleId = useId();
  return (
    <section
      data-band
      data-tone={tone}
      className={band}
      role={announce ? "alert" : undefined}
      aria-label={label}
      aria-labelledby={label ? undefined : titleId}
    >
      <Icon size={20} strokeWidth={2} aria-hidden="true" className={iconColor[tone]} style={{ flexShrink: 0, marginTop: 1 }} />
      <div className={css({ flex: "1 1 220px", minW: 0, display: "flex", flexDirection: "column", gap: "2px" })}>
        <strong id={titleId} data-part="title" className={css({ display: "block", fontSize: "15px", fontWeight: "semibold", color: "text" })}>
          {title}
        </strong>
        {text && (
          <span data-part="text" data-selectable className={css({ fontSize: "13px", lineHeight: 1.45, color: "band.text" })}>
            {text}
          </span>
        )}
      </div>
      {(secondary.length > 0 || primary) && (
        <div className={css({ display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end", alignSelf: "center", flexShrink: 0, ml: "auto" })}>
          {secondary.map((a) => (
            <ActionButton key={a.label} action={a} />
          ))}
          {primary && <ActionButton action={primary} primary />}
        </div>
      )}
      {onClose && (
        <button
          type="button"
          aria-label="Chiudi"
          onClick={onClose}
          className={css({
            border: 0,
            bg: "transparent",
            color: "muted",
            p: "4px",
            borderRadius: "6px",
            display: "flex",
            alignSelf: "center",
            // Sopra e premuto cambiano anche il fondo, non solo il colore della ×
            _hover: { color: "text", bg: "softHover" },
            _active: { color: "text", bg: "ctl.lineHover" },
            _focusVisible: { outline: "2px solid", outlineColor: "primary" },
          })}
        >
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}
