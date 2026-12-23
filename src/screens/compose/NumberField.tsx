// Un numero del pannello con la sua unità, e due affiancati (componi/elemento.html).
import { useState } from "react";
import { css } from "../../../styled-system/css";
import { formatTenths, parseNumber } from "../../lib/mm";
import { fieldRaw } from "../../ui";

/** Un numero con la sua unità: si scrive, e vale con Invio o uscendo dal campo */
export function NumberField({
  label,
  unit,
  value,
  valid = () => true,
  onChange,
  passes,
}: {
  label: string;
  unit: string;
  value: number;
  valid?: (n: number) => boolean;
  onChange: (n: number) => void;
  /** Senza niente di scritto, Invio ed Esc non sono del campo ma di chi lo contiene */
  passes?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = formatTenths(value);
  const commit = () => {
    if (text === null) return;
    setText(null);
    const n = parseNumber(text);
    // Il campo arrotonda: riscrivere quello che c'è non sposta l'elemento di un decimo
    if (n !== null && valid(n) && formatTenths(n) !== shown) onChange(n);
  };
  return (
    <label>
      <span className={fieldLabel}>{label}</span>
      <span className={css({ position: "relative", display: "block" })}>
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={`${label}, ${unit === "mm" ? "millimetri" : unit}`}
          value={text ?? shown}
          className={input}
          onFocus={(e) => e.currentTarget.select()}
          onMouseDown={(e) => {
            // Entrando con un clic si sceglie tutto il numero: WebKit ci metterebbe subito il cursore
            if (e.button !== 0 || document.activeElement === e.currentTarget) return;
            e.preventDefault();
            e.currentTarget.focus();
          }}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (passes && text === null) return;
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              // Toglie quello che si è scritto, e l'elemento resta scelto
              e.preventDefault();
              setText(null);
            }
          }}
        />
        <span aria-hidden="true" className={unitText}>
          {unit}
        </span>
      </span>
    </label>
  );
}

/** Due campi, con in mezzo il posto per il lucchetto */
export const pair = css({ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 24px minmax(0, 1fr)", gap: "8px", alignItems: "end" });
const fieldLabel = css({ display: "block", fontSize: "12.5px", color: "muted", mb: "4px" });
const input = css(fieldRaw, { h: "36px", minH: "36px", fontSize: "13.5px", pr: "50px", fontVariantNumeric: "tabular-nums" });
const unitText = css({ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)", fontSize: "12.5px", color: "muted", pointerEvents: "none" });
