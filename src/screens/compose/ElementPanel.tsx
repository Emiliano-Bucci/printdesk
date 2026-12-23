// La scheda Elemento (componi/elemento.html e ruota.html): che cos'è, quanto è grande, dove sta e quanto è girato.
import { useRef } from "react";
import { Crop, Link2, Link2Off } from "lucide-react";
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
import { uncropped, WHOLE } from "../../lib/elementCrop";
import type { CompositionState, OpenSource } from "../../lib/useComposition";
import { useSettled } from "../../lib/useSettled";
import { buttonSecondaryRaw } from "../../ui";
import { toolButtonRaw } from "../editor/Preview";
import { ElementPicture } from "./ElementPicture";
import { NumberField, pair } from "./NumberField";

/** Sotto questa densità una foto stampata si vede sgranata */
const SHARP_DPI = 150;
const THUMB_PX = 46;

/** Che cosa è, e per una foto se alla misura di adesso si stampa bene */
function describe(e: Placed, { file, doc }: OpenSource): string {
  if (isPdfName(file.name)) return `PDF, ${doc.pages > 1 ? `pagina ${e.page} di ${doc.pages}` : "una pagina"}${e.crop ? ", ritagliata" : ""}`;
  const photo = e.crop ? "Foto ritagliata" : "Foto";
  if (!doc.pixels) return photo;
  // Solo i pixel che si vedono
  const { width, height } = e.crop ?? WHOLE;
  const dpi = Math.min((doc.pixels.width * width) / e.width, (doc.pixels.height * height) / e.height) * 25.4;
  return `${photo}, ${dpi >= SHARP_DPI ? "si stampa nitida" : "così grande si stampa sgranata"}`;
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
      {e.crop && (
        <div className={cropRow}>
          <button type="button" className={textButton} onClick={() => work.startCrop(e.id)}>
            <Crop size={16} strokeWidth={2} aria-hidden="true" />
            Modifica il ritaglio
          </button>
          <button
            type="button"
            className={textButton}
            aria-label="Togli il ritaglio"
            onClick={() => {
              edit(uncropped);
              center.current?.focus();
            }}
          >
            Togli
          </button>
        </div>
      )}
    </div>
  );
}

function Thumb({ element: e, source }: { element: Placed; source: OpenSource | undefined }) {
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  const fit = THUMB_PX / Math.max(e.width, e.height);
  return (
    <span className={thumb}>
      <ElementPicture element={e} doc={source?.doc} longSide={THUMB_PX * dpr} style={{ width: e.width * fit, height: e.height * fit }} />
    </span>
  );
}

const body = css({ display: "flex", flexDirection: "column", gap: "16px", pt: "4px", lineHeight: 1.4 });
const name = css({ display: "block", fontSize: "14px", fontWeight: "bold", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
const thumb = css({ flex: "none", w: "52px", h: "52px", borderRadius: "8px", overflow: "hidden", display: "grid", placeItems: "center", bg: "soft" });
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
const cropRow = css({ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid", borderColor: "border", pt: "14px" });
/** Un pulsante di solo testo nel pannello, a filo con i campi */
export const textButton = css(toolButtonRaw, { px: 0, color: "ctl.ghostText" });
