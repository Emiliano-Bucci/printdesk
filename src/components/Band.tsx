// La fascia comune (tavola Sistema, design/proposte-ux/cp/sistema.html, .band):
// un problema alla volta, in alto, con il suo rimedio. Rossa per i blocchi,
// ambra per gli avvisi, blu (oggi verde pino chiaro: resta il nome del tono) per le domande. Icona, titolo, testo e
// a destra i pulsanti: il principale (il rimedio) è al massimo uno.
import { useId, type ReactNode } from "react";
import { CircleAlert, CircleCheck, Droplet, Info, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";
import { buttonPrimaryRaw, buttonSecondaryRaw, Spinner } from "../ui";

export type BandTone = "rosso" | "ambra" | "blu" | "verde";

export interface BandAction {
  label: string;
  /** Riceve il pulsante premuto: chi apre una domanda ci riporta il fuoco */
  onClick: (button: HTMLElement) => void;
  icon?: LucideIcon;
  /** Il comando è partito: lo spinner al posto dell'icona, e spento */
  busy?: boolean;
  disabled?: boolean;
  /** Con `roomy`: un secondario di solo testo (`.btn.g`), per lasciar perdere la domanda */
  plain?: boolean;
  /** Il data-opener: chi apre un'altra vista ci rimette il focus al ritorno */
  opener?: string;
}

const TONE_ICON: Record<BandTone, LucideIcon> = { rosso: CircleAlert, ambra: Droplet, blu: Info, verde: CircleCheck };

const bandRaw = css.raw({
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
  // Il fatto (la scansione salvata): il verde chiaro della fascia blu, con il segno verde
  "&[data-tone=blu], &[data-tone=verde]": { bg: "band.blu", borderColor: "band.bluBorder" },
});

const band = css(bandRaw);
const bandCompact = css(bandRaw, { alignItems: "center", gap: "12px", px: "12px", py: "9px" });

const iconColor: Record<BandTone, string> = {
  rosso: css({ color: "error" }),
  ambra: css({ color: "warning" }),
  // L'`--ink` delle tavole: al buio più chiaro del primario
  blu: css({ color: "ctl.ghostText" }),
  verde: css({ color: "success" }),
};

const small = { minH: "36px", px: "14px", fontSize: "14px" } as const;
/** Il `.btn` delle tavole della Scrivania: 38 px di altezza, 16 di lato */
const roomyButton = { minH: "38px", h: "38px", px: "16px", fontSize: "14px" } as const;
const primaryButton = css(buttonPrimaryRaw, small);
// Il pulsante secondario comune (`.btn.s`): fondo e filetto degli stati dei controlli
const secondaryButton = css(buttonSecondaryRaw, small);
const secondaryCompact = css(buttonSecondaryRaw, { h: "34px", minH: "34px", px: "16px", fontSize: "13px" });
const primaryRoomy = css(buttonPrimaryRaw, roomyButton);
const secondaryRoomy = css(buttonSecondaryRaw, roomyButton);
// Il pulsante di testo (`.btn.g`): sopra e premuto cambia solo il colore
const plainRoomy = css(buttonSecondaryRaw, roomyButton, {
  px: "8px",
  bg: "transparent",
  color: "ctl.ghostText",
  boxShadow: "none",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "transparent", color: "ctl.ghostHover", boxShadow: "none" },
  "&:active:enabled, &:active:hover:enabled": { bg: "transparent", color: "ctl.ghostActive", boxShadow: "none" },
});

const titleText = css({ display: "block", fontSize: "15px", fontWeight: "semibold", color: "text" });
const titleCompact = css({ display: "block", fontSize: "14px", lineHeight: 1.3, fontWeight: "bold", color: "text" });
// La riga è quella del testo della tavola (15 px × 1,3), più alta del carattere
const textCompact = css({ fontSize: "12.5px", lineHeight: "19.5px", color: "muted", fontVariantNumeric: "tabular-nums" });
const textSmall = css({ fontSize: "13px", lineHeight: 1.45, color: "band.text" });
// Il fattore 1.4 anche sul testo (come nelle tavole): con 21 px la sua riga sporgerebbe da quella del titolo
const textRoomyLine = css({ fontSize: "15px", lineHeight: 1.4 });
const textRoomy = css({ fontSize: "13px", lineHeight: 1.4, color: "band.text" });

const actionsRaw = { display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "flex-end", flexShrink: 0, ml: "auto" } as const;
const actionsCenter = css(actionsRaw, { alignSelf: "center" });
const actionsTop = css(actionsRaw, { alignSelf: "flex-start" });

function ActionButton({ action, primary, roomy, compact }: { action: BandAction; primary?: boolean; roomy?: boolean; compact?: boolean }) {
  const Icon = action.icon;
  const secondary = roomy ? (action.plain ? plainRoomy : secondaryRoomy) : compact ? secondaryCompact : secondaryButton;
  return (
    <button
      type="button"
      className={primary ? (roomy ? primaryRoomy : primaryButton) : secondary}
      data-part={primary ? "primary" : undefined}
      data-opener={action.opener}
      onClick={(e) => action.onClick(e.currentTarget)}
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
  label,
  announce = tone !== "ambra",
  roomy = false,
  compact = false,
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
  /** Il nome della regione per chi usa un lettore di schermo, se il titolo non basta */
  label?: string;
  /**
   * Si annuncia appena compare (role="alert"): il blocco e la domanda sì,
   * l'avviso no; il fatto (verde) senza interrompere (role="status"). Spento quando lo annuncia già la pillola di stato.
   */
  announce?: boolean;
  /**
   * Come nelle tavole della Scrivania (cp/scrivania-cartafinita,
   * cp/scrivania-nonrisponde): i pulsanti `.btn` da 38 px in alto, accanto al
   * titolo, e il testo sulle righe da 21 px del titolo
   */
  roomy?: boolean;
  /** Bassa, sopra il foglio da comporre (componi/fuori-area.html) */
  compact?: boolean;
}) {
  const Icon = icon ?? TONE_ICON[tone];
  const titleId = useId();
  return (
    <section
      data-band
      data-tone={tone}
      className={compact ? bandCompact : band}
      role={announce ? (tone === "verde" ? "status" : "alert") : undefined}
      aria-label={label}
      aria-labelledby={label ? undefined : titleId}
    >
      <Icon size={20} strokeWidth={2} aria-hidden="true" className={iconColor[tone]} style={{ flexShrink: 0, marginTop: 1 }} />
      <div className={css({ flex: "1 1 220px", minW: 0, display: "flex", flexDirection: "column", gap: roomy || compact ? 0 : "2px" })}>
        <strong id={titleId} data-part="title" className={compact ? titleCompact : titleText}>
          {title}
        </strong>
        {text &&
          (roomy ? (
            // Il testo piccolo sulle righe del titolo (15 px, 21 di riga), come lo `.sm` in linea delle tavole
            <div className={textRoomyLine}>
              <span data-part="text" data-selectable className={textRoomy}>
                {text}
              </span>
            </div>
          ) : (
            <span data-part="text" data-selectable className={compact ? textCompact : textSmall}>
              {text}
            </span>
          ))}
      </div>
      {(secondary.length > 0 || primary) && (
        <div className={roomy ? actionsTop : actionsCenter}>
          {secondary.map((a) => (
            <ActionButton key={a.label} action={a} roomy={roomy} compact={compact} />
          ))}
          {primary && <ActionButton action={primary} primary roomy={roomy} />}
        </div>
      )}
    </section>
  );
}
