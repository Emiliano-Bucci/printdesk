// Scelta tra poche opzioni affiancate (classe .seg di design/proposte-ux/stile.css).
import { css } from "../../styled-system/css";
import { label as labelStyle } from "../ui";

export interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
  /** Spiegazione al passaggio, per esempio perché è disattivata */
  title?: string;
}

interface Props<T extends string | number> {
  label: string;
  options: SegmentOption<T>[];
  /** "" se la scelta non si sa ancora: nessuna opzione è premuta */
  value: T | "";
  onChange: (value: T) => void;
  disabled?: boolean;
  /** L'etichetta solo per chi usa il lettore di schermo (una barra degli strumenti) */
  hideLabel?: boolean;
  /** Opzioni da 38 px invece di 44: il foglio Fotocopia (design/proposte-ux/b4-fotocopia.html) */
  dense?: boolean;
  /**
   * Piccola, larga quanto le sue opzioni, a destra in una riga con l'etichetta
   * (`.seg` delle tavole cp: il foglio Fotocopia, cp/fotocopia.html, e la
   * barra dell'anteprima e le righe del pannello Stampa dell'editor, cp/editor.html)
   */
  inline?: boolean;
  /** L'id della spiegazione del gruppo (aria-describedby), scritta fuori da qui: la riga Margini dell'editor */
  describedBy?: string;
}

export function Segmented<T extends string | number>({ label, options, value, onChange, disabled, hideLabel, dense, inline, describedBy }: Props<T>) {
  const optionClass = (on: boolean) => (inline ? (on ? optionOnInline : optionInline) : dense ? (on ? optionOnDense : optionDense) : on ? optionOn : option);
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "6px" })}>
      {!hideLabel && <span className={labelStyle}>{label}</span>}
      <div role="group" aria-label={label} aria-describedby={describedBy} className={inline ? groupInline : group}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
              tabIndex={0}
              aria-pressed={on}
              disabled={disabled || o.disabled}
              title={o.title}
              // Un'opzione già scelta non fa niente: non è una scelta nuova
              onClick={() => !on && onChange(o.value)}
              className={optionClass(on)}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Gli stati come nella tavola Stati (cp/stati.html, cp/stati-scuro.html): le
// opzioni stanno sulla guida `soft`; sopra e premuto la schiariscono con un velo,
// la scelta è un tassello pieno; spenta resta sulla guida con il testo
// leggibile. L'anello del fuoco è quello globale (2 px a 2 px).
const group = css({ display: "flex", bg: "soft", borderRadius: "12px", p: "3px", gap: "2px" });

const optionRaw = css.raw({
  flex: 1,
  border: 0,
  bg: "transparent",
  borderRadius: "10px",
  minH: "touch",
  fontSize: "14px",
  fontWeight: "medium",
  color: "ctl.segText",
  px: "8px",
  whiteSpace: "nowrap",
  transition: "background {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "ctl.segHover", color: "text" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.segActive", color: "ctl.segActiveText" },
  _disabled: { bg: "transparent", color: "ctl.offText", cursor: "not-allowed" },
});
const option = css(optionRaw);
/** Il tassello della scelta, lo stesso nelle schede del pannello dell'editor (PanelTabs) */
export const segOnRaw = css.raw({
  bg: "ctl.segOn",
  color: "ctl.segOnText",
  fontWeight: "semibold",
  boxShadow: { base: "0 1px 2px rgba(34,38,31,.16)", _dark: "0 1px 2px rgba(0,0,0,.4)" },
});
const optionOnRaw = css.raw(optionRaw, segOnRaw, {
  "&:hover:enabled": { bg: "ctl.segOn", color: "ctl.segOnText" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.segOn", color: "ctl.segOnText" },
  // Scelta fatta ma bloccata durante la scansione: resta la scelta, leggibile
  _disabled: { bg: "ctl.segOn", color: "ctl.segOnText", cursor: "default" },
});
const optionOn = css(optionOnRaw);
const denseRaw = css.raw({ minH: "38px" });
const optionDense = css(optionRaw, denseRaw);
const optionOnDense = css(optionOnRaw, denseRaw);
// `.seg` delle tavole cp: guida di 2 px, opzioni alte 28 px larghe quanto il testo
const groupInline = css({ display: "inline-flex", alignSelf: "flex-start", bg: "soft", borderRadius: "8px", p: "2px" });
const inlineRaw = css.raw({ flex: "none", minH: "28px", h: "28px", px: "11px", borderRadius: "6px", fontSize: "13px" });
const optionInline = css(optionRaw, inlineRaw);
const optionOnInline = css(optionOnRaw, inlineRaw);
