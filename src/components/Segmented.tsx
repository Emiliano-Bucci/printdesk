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
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** L'etichetta solo per chi usa il lettore di schermo (una barra degli strumenti) */
  hideLabel?: boolean;
  /** Opzioni da 38 px invece di 44: il foglio Fotocopia (design/proposte-ux/b4-fotocopia.html) */
  dense?: boolean;
}

export function Segmented<T extends string | number>({ label, options, value, onChange, disabled, hideLabel, dense }: Props<T>) {
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "6px" })}>
      {!hideLabel && <span className={labelStyle}>{label}</span>}
      <div role="group" aria-label={label} className={group}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              aria-pressed={on}
              disabled={disabled || o.disabled}
              title={o.title}
              onClick={() => onChange(o.value)}
              className={dense ? (on ? optionOnDense : optionDense) : on ? optionOn : option}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const group = css({ display: "flex", bg: "zone", borderRadius: "12px", p: "3px", gap: "2px" });

const optionRaw = css.raw({
  flex: 1,
  border: 0,
  bg: "transparent",
  borderRadius: "10px",
  minH: "touch",
  fontSize: "14px",
  fontWeight: "medium",
  color: "text",
  px: "8px",
  whiteSpace: "nowrap",
  transition: "background .15s, color .15s",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.45, cursor: "not-allowed" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
});
const option = css(optionRaw);
const optionOnRaw = css.raw(optionRaw, {
  bg: "primary",
  color: "onPrimary",
  fontWeight: "semibold",
  _hover: { _enabled: { bg: "primary" } },
  // Scelta fatta ma bloccata durante la scansione: resta leggibile
  _disabled: { opacity: 0.75, cursor: "default" },
});
const optionOn = css(optionOnRaw);
const denseRaw = css.raw({ minH: "38px" });
const optionDense = css(optionRaw, denseRaw);
const optionOnDense = css(optionOnRaw, denseRaw);
