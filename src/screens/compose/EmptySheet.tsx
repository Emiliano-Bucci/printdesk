// Il foglio ancora vuoto (componi/vuoto.html): come riempirlo, e da dove prendere le cose.
import { File, FolderOpen, ScanLine, type LucideIcon } from "lucide-react";
import { css } from "../../../styled-system/css";

/** `onScan` e `onDocument` arrivano con le loro finestre: finché mancano i due pulsanti non fanno niente */
export function EmptySheet({
  opening,
  onFile,
  onScan,
  onDocument,
}: {
  /** I file scelti si stanno aprendo: intanto non se ne aggiungono altri */
  opening: boolean;
  onFile: () => void;
  onScan?: () => void;
  onDocument?: () => void;
}) {
  return (
    <div className={middle}>
      <div className={box}>
        <h2 className={css({ m: 0, fontSize: "18px", fontWeight: "demibold", letterSpacing: "-0.005em", lineHeight: 1.4 })}>Il foglio è vuoto</h2>
        <p className={css({ m: 0, mb: "10px", fontSize: "14px", lineHeight: 1.4, color: "compose.text", maxW: "25ch" })}>
          Trascina qui foto e PDF, oppure scegli da dove prenderli.
        </p>
        <Choice icon={File} title="Un file" text="PDF o foto dal Mac" disabled={opening} onClick={onFile} />
        <Choice icon={ScanLine} title="Una scansione" text="Dal vetro o dall'alimentatore" disabled={opening} onClick={onScan} />
        <Choice icon={FolderOpen} title="Un documento" text="Stampe e scansioni salvate" disabled={opening} onClick={onDocument} />
      </div>
    </div>
  );
}

function Choice({ icon: Icon, title, text, disabled, onClick }: { icon: LucideIcon; title: string; text: string; disabled: boolean; onClick?: () => void }) {
  return (
    <button type="button" className={choice} disabled={disabled} onClick={onClick}>
      <Icon size={18} strokeWidth={2} aria-hidden="true" className={css({ flex: "none", color: "compose.icon" })} />
      <span className={css({ lineHeight: 1.2 })}>
        <b className={css({ display: "block", fontSize: "14px", fontWeight: "semibold" })}>{title}</b>
        <span className={css({ fontSize: "12px", fontWeight: "normal", color: "compose.muted" })}>{text}</span>
      </span>
    </button>
  );
}

// In mezzo senza trasformazioni, che sfumerebbero testo e bordi
const middle = css({ position: "absolute", inset: 0, zIndex: 2, display: "flex", alignItems: "center", justifyContent: "center" });

// Dentro il foglio; su un formato stretto o con lo zoom piccolo esce, ma si legge intero
const box = css({
  flexShrink: 0,
  boxSizing: "border-box",
  w: "calc(100% - 40px)",
  h: "calc(100% - 40px)",
  minW: "250px",
  minH: "290px",
  borderRadius: "10px",
  border: "1.5px dashed {colors.compose.dash}",
  bg: "compose.empty",
  color: "compose.ink",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "10px",
  textAlign: "center",
});

const choice = css({
  w: "220px",
  h: "48px",
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  px: "14px",
  border: 0,
  borderRadius: "button",
  bg: "paper",
  color: "compose.ink",
  textAlign: "left",
  fontSize: "14px",
  boxShadow: "inset 0 0 0 1px {colors.compose.line}",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  _disabled: { opacity: 0.5, cursor: "default" },
  "&:hover:enabled": { bg: "compose.hover", boxShadow: "inset 0 0 0 1px {colors.compose.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "compose.active", boxShadow: "inset 0 0 0 1px {colors.compose.lineHover}" },
  // Sul foglio, che resta bianco anche al buio, l'anello chiaro non si vedrebbe
  _focusVisible: { outlineColor: "compose.icon" },
});
