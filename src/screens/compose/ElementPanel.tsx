// La scheda Elemento (componi/elemento.html e ruota.html): che cos'è, quanto è grande, dove sta e quanto è girato.
import { useRef, useState } from "react";
import { Link2, Link2Off } from "lucide-react";
import { css } from "../../../styled-system/css";
import {
  centerOn,
  fillArea,
  frame,
  moveElement,
  replaceElement,
  resizeTo,
  rotateTo,
  sheetSize,
  type Placed,
} from "../../lib/composition";
import type { Rect } from "../../lib/crop";
import { isPdfName } from "../../lib/pages";
import { formatTenths, parseNumber } from "../../lib/mm";
import type { CompositionState, OpenSource } from "../../lib/useComposition";
import { useElementImage } from "../../lib/useElementImage";
import { useSettled } from "../../lib/useSettled";
import { buttonSecondaryRaw, fieldRaw } from "../../ui";

/** Sotto questa densità una foto stampata si vede sgranata */
const SHARP_DPI = 150;
const THUMB_PX = 46;

/** Che cosa è, e per una foto se alla misura di adesso si stampa bene */
function describe(e: Placed, { file, doc }: OpenSource): string {
  if (isPdfName(file.name)) return doc.pages > 1 ? `PDF, pagina ${e.page} di ${doc.pages}` : "PDF, una pagina";
  if (!doc.pixels) return "Foto";
  const dpi = Math.min(doc.pixels.width / e.width, doc.pixels.height / e.height) * 25.4;
  return dpi >= SHARP_DPI ? "Foto, si stampa nitida" : "Foto, così grande si stampa sgranata";
}

export function ElementPanel({
  work,
  element: e,
  area,
  locked,
  onLock,
}: {
  work: CompositionState;
  element: Placed;
  area: Rect | null;
  locked: boolean;
  onLock: (locked: boolean) => void;
}) {
  const size = sheetSize(work.composition);
  const source = work.sources.get(e.source);
  const edit = (to: (e: Placed) => Placed) => work.edit((c) => replaceElement(c, e.id, to));
  const { x, y } = frame(e);
  const center = useRef<HTMLButtonElement>(null);
  const across = Math.round(e.angle / 90) * 90;
  return (
    <div className={body}>
      <div className={css({ display: "flex", alignItems: "center", gap: "12px" })}>
        <Thumb element={useSettled(e, work.busy)} source={source} />
        <span className={css({ minW: 0 })}>
          <b title={source?.file.name} className={name}>
            {source?.file.name}
          </b>
          <span className={css({ fontSize: "12.5px", color: "muted" })}>{source && describe(e, source)}</span>
        </span>
      </div>
      <div className={pair}>
        <NumberField label="Larghezza" unit="mm" value={e.width} valid={(n) => n > 0} onChange={(width) => edit((el) => resizeTo(el, { width }, locked))} />
        <button
          type="button"
          aria-pressed={locked}
          aria-label="Blocca le proporzioni"
          title={locked ? "Proporzioni bloccate" : "Proporzioni libere"}
          className={lock}
          onClick={() => onLock(!locked)}
        >
          {locked ? <Link2 size={16} strokeWidth={2} aria-hidden="true" /> : <Link2Off size={16} strokeWidth={2} aria-hidden="true" />}
        </button>
        <NumberField label="Altezza" unit="mm" value={e.height} valid={(n) => n > 0} onChange={(height) => edit((el) => resizeTo(el, { height }, locked))} />
      </div>
      <div className={pair}>
        <NumberField label="Da sinistra" unit="mm" value={x} onChange={(to) => edit((el) => moveElement(el, to - frame(el).x, 0))} />
        <span />
        <NumberField label="Dall'alto" unit="mm" value={y} onChange={(to) => edit((el) => moveElement(el, 0, to - frame(el).y))} />
      </div>
      <div className={pair}>
        <NumberField label="Rotazione" unit="gradi" value={e.angle} onChange={(angle) => edit((el) => rotateTo(el, angle))} />
        <span />
        {/* All'angolo retto più vicino: una foto girata di un quarto resta girata */}
        {e.angle !== across && (
          <button
            type="button"
            className={straighten}
            onClick={() => {
              edit((el) => rotateTo(el, across));
              // Il pulsante se ne va: il fuoco resta lì accanto, ma non in un campo, che si terrebbe ⌘Z e le frecce
              center.current?.focus();
            }}
          >
            Raddrizza
          </button>
        )}
      </div>
      <div className={css({ display: "flex", gap: "8px" })}>
        <button ref={center} type="button" className={action} onClick={() => edit((el) => centerOn(el, size))}>
          Centra
        </button>
        <button type="button" className={action} onClick={() => edit((el) => fillArea(el, area ?? { x: 0, y: 0, ...size }))}>
          Riempi il foglio
        </button>
      </div>
    </div>
  );
}

function Thumb({ element: e, source }: { element: Placed; source: OpenSource | undefined }) {
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  const image = useElementImage(source?.doc, e.page, THUMB_PX * dpr, e.width / e.height);
  const fit = THUMB_PX / Math.max(e.width, e.height);
  return (
    <span className={thumb}>
      <canvas ref={image} width={0} height={0} aria-hidden="true" style={{ width: e.width * fit, height: e.height * fit }} />
    </span>
  );
}

/** Un numero con la sua unità: si scrive, e vale con Invio o uscendo dal campo */
function NumberField({
  label,
  unit,
  value,
  valid = () => true,
  onChange,
}: {
  label: string;
  unit: string;
  value: number;
  valid?: (n: number) => boolean;
  onChange: (n: number) => void;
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

const body = css({ display: "flex", flexDirection: "column", gap: "16px", pt: "4px", lineHeight: 1.4 });
const name = css({ display: "block", fontSize: "14px", fontWeight: "bold", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
const thumb = css({ flex: "none", w: "52px", h: "52px", borderRadius: "8px", overflow: "hidden", display: "grid", placeItems: "center", bg: "soft" });
const pair = css({ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 24px minmax(0, 1fr)", gap: "8px", alignItems: "end" });
const fieldLabel = css({ display: "block", fontSize: "12.5px", color: "muted", mb: "4px" });
const input = css(fieldRaw, { h: "36px", minH: "36px", fontSize: "13.5px", pr: "50px", fontVariantNumeric: "tabular-nums" });
const unitText = css({ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)", fontSize: "12.5px", color: "muted", pointerEvents: "none" });
const lock = css({
  h: "36px",
  w: "24px",
  p: 0,
  border: 0,
  borderRadius: "6px",
  bg: "transparent",
  display: "grid",
  placeItems: "center",
  color: "muted",
  transition: "background {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  "&[aria-pressed=true]": { color: "focusRing" },
  _hover: { bg: "soft" },
});
const smallRaw = css.raw(buttonSecondaryRaw, { px: 0, fontSize: "13px" });
const straighten = css(smallRaw, { h: "36px", minH: "36px" });
const action = css(smallRaw, { flex: 1, h: "34px", minH: "34px" });
