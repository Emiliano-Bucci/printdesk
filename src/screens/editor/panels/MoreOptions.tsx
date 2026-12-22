// Le righe del pannello Stampa (tavole cp/editor.html, cp/editor-foto.html,
// cp/editor-pagine.html): etichetta a sinistra e controllo a destra, alte
// 48 px, con un filo sotto. Le scelte che stavano in «Altre opzioni» (pagine,
// qualità, fronte e retro, senza bordi) sono righe come le altre.
import type { ReactNode } from "react";
import { css, cx } from "../../../../styled-system/css";
import { token } from "../../../../styled-system/tokens";
import { MAX_RANGE_CHARS } from "../../../lib/pageRange";
import type { PrintDraft } from "../../../lib/usePrintDraft";
import { switchKnob, switchTrack } from "../../../ui";

/** Una riga: l'etichetta (con la sua spiegazione sotto, se c'è) e il controllo */
export function Row({
  label,
  labelId,
  help,
  helpId,
  last = false,
  changed = false,
  roomy = false,
  children,
}: {
  label: string;
  /** Per legare il controllo all'etichetta (aria-labelledby) */
  labelId?: string;
  help?: ReactNode;
  /** Per legare il controllo alla spiegazione (aria-describedby) */
  helpId?: string;
  /** L'ultima riga del suo gruppo: senza filo sotto */
  last?: boolean;
  /** Cambiata perché la stampante non la offre più: evidenziata finché non si tocca */
  changed?: boolean;
  /** Una spiegazione che va a capo: spazio tra il testo e i fili */
  roomy?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cx(last ? rowLast : row, roomy && !!help && rowRoomy, changed && rowChanged)} data-changed={changed || undefined}>
      <span className={rowLabel}>
        <span id={labelId}>{label}</span>
        {help && (
          <span id={helpId} className={rowHelp}>
            {help}
          </span>
        )}
      </span>
      {children}
    </div>
  );
}

/** L'interruttore di una riga: il nome è l'etichetta della riga, la descrizione la sua spiegazione */
export function RowSwitch({
  labelId,
  helpId,
  on,
  disabled,
  onChange,
}: {
  labelId: string;
  helpId: string;
  on: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelId}
      aria-describedby={helpId}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={switchTrack}
    >
      <span className={switchKnob} />
    </button>
  );
}

export const PAGES_HELP = "Per esempio 1-3, 5. Oppure togli le pagine dalla colonna a sinistra.";

/** Il campo delle pagine sotto la riga Pagine, con l'aiuto (o l'errore) sotto */
export function PagesField({ draft }: { draft: PrintDraft }) {
  return (
    <div className={pagesBlock}>
      <input
        className={pagesInput}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        aria-label="Quali pagine"
        aria-describedby="pages-help"
        maxLength={MAX_RANGE_CHARS}
        placeholder={draft.pages ? `Tutte (1-${draft.pages})` : "Tutte"}
        value={draft.range}
        disabled={!draft.list}
        aria-invalid={!!draft.rangeError}
        onChange={(e) => {
          // Chi scrive ha scelto «Scegli»: il campo resta anche se le pagine tornano in ordine
          draft.setPicking(true);
          draft.setRange(e.target.value);
        }}
      />
      <span id="pages-help" aria-live="polite" className={pagesHelp} style={{ color: token.var(draft.rangeError ? "colors.error" : "colors.muted") }}>
        {draft.rangeError ?? PAGES_HELP}
      </span>
    </div>
  );
}

// La scheda del pannello (`.insp` delle tavole): testo di 15 px, le righe che
// scorrono, il piede sullo scontrino. Vale per Stampa, Salva, Condividi e la scansione
export const panelBody = css({ flex: 1, minH: 0, display: "flex", flexDirection: "column", fontSize: "15px", lineHeight: 1.4, "&[hidden]": { display: "none" } });
export const panelContent = css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", pt: "12px", px: "18px" });
export const panelFooterRaw = css.raw({
  flexShrink: 0,
  display: "flex",
  flexDirection: "column",
  pt: "14px",
  px: "18px",
  pb: "16px",
  borderTop: "1px solid {colors.divider}",
  bg: "editor.receipt",
});
export const panelFooter = css(panelFooterRaw);

const rowRaw = css.raw({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  minH: "48px",
  // Il pannello scorre: una spiegazione lunga alza la riga, non finisce sopra le altre
  flexShrink: 0,
  borderBottom: "1px solid {colors.rowDivider}",
});
const row = css(rowRaw);
const rowRoomy = css({ py: "8px" });
const rowLast = css(rowRaw, { borderBottom: 0 });
// Fino ai bordi del pannello (18 px), come la fascia ambra delle tavole
const rowChanged = css({ bg: "band.ambra", mx: "-18px", px: "18px" });
export const rowLabel = css({ fontSize: "14px", fontWeight: "editor.row" });
const rowHelp = css({ display: "block", fontSize: "12.5px", fontWeight: "normal", mt: "1px", color: "muted" });

/**
 * La riga che riassume colore, carta e margini quando il campo delle pagine
 * è aperto (cp/editor-pagine.html): è un pulsante che le riapre
 */
const summaryRaw = css.raw(rowRaw, {
  w: "100%",
  p: 0,
  border: 0,
  borderBottom: "1px solid {colors.rowDivider}",
  bg: "transparent",
  color: "text",
  textAlign: "left",
  fontSize: "inherit",
  lineHeight: "inherit",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover": { bg: "ctl.rowHover" },
  "&:active": { bg: "ctl.rowActive" },
});
export const summaryRow = css(summaryRaw);
// Cambiata: ambra fino ai bordi. È un pulsante, con i margini in fuori serve anche la larghezza
export const summaryRowChanged = css(summaryRaw, {
  bg: "band.ambra",
  mx: "-18px",
  px: "18px",
  w: "calc(100% + 36px)",
  "&:hover": { bg: "band.ambra", boxShadow: "inset 0 0 0 1px {colors.band.ambraBorder}" },
  "&:active": { bg: "band.ambra", boxShadow: "inset 0 0 0 2px {colors.band.ambraBorder}" },
});
export const summaryValue = css({ fontSize: "13px", color: "muted" });

/**
 * Un comando dentro una frase, che va a capo con il testo come un
 * collegamento («Stampa il foglio di prova», cp/editor-pagine.html): un
 * `<button>` non si spezza, quindi un elemento in linea con il ruolo di pulsante
 */
export function InlineAction({ disabled, title, onClick, children }: { disabled: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <span
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      title={title}
      className={inlineAction}
      onClick={() => !disabled && onClick()}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        if (!disabled) onClick();
      }}
    >
      {children}
    </span>
  );
}

// Il collegamento delle tavole: al buio è più chiaro del pulsante (`--ink` di cp/editor-pagine-scuro.html)
const inlineAction = css({
  color: "ctl.ghostText",
  fontWeight: "semibold",
  textDecoration: "underline",
  cursor: "pointer",
  transition: "color {durations.ctl} {easings.ctl}",
  // Un pulsante testuale: cambia solo il colore, senza sfondo
  "&:hover:not([aria-disabled=true])": { color: "ctl.ghostHover" },
  "&:active:not([aria-disabled=true]), &:active:hover:not([aria-disabled=true])": { color: "ctl.ghostActive" },
  "&[aria-disabled=true]": { opacity: 0.5, cursor: "not-allowed" },
});

const pagesBlock = css({ pb: "12px", borderBottom: "1px solid {colors.rowDivider}" });
const pagesInput = css({
  display: "block",
  boxSizing: "border-box",
  w: "100%",
  h: "34px",
  px: "10px",
  border: 0,
  borderRadius: "7px",
  // Come il pannello, anche al buio (cp/editor-pagine-scuro.html)
  bg: "card",
  color: "text",
  fontSize: "15px",
  fontVariantNumeric: "tabular-nums",
  boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLine}",
  transition: "box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled:not(:focus)": { boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLineHover}" },
  // A fuoco il filo diventa verde pino (cp/editor-pagine.html): niente anello fuori
  "&:focus, &:focus-visible": { outline: "none", boxShadow: "inset 0 0 0 1.5px {colors.focusRing}" },
  "&[aria-invalid=true], &[aria-invalid=true]:focus": { boxShadow: "inset 0 0 0 1.5px {colors.error}" },
  _disabled: { bg: "ctl.fieldOff", color: "ctl.offText", cursor: "not-allowed" },
});
const pagesHelp = css({ fontSize: "12px" });
