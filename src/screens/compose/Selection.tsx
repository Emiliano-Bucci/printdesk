// Lo strato sopra il foglio: l'elemento scelto con le sue maniglie, le guide e la misura. Non sta mai nel disegno.
import { RotateCw } from "lucide-react";
import { css } from "../../../styled-system/css";
import { bounds, frame, type Corner, type Placed } from "../../lib/composition";
import type { Rect, Size } from "../../lib/crop";
import type { Guide } from "../../lib/guides";
import { formatTenths } from "../../lib/mm";
import type { Grip, SheetGestures } from "./useSheetGestures";

const CORNERS: Record<Corner, readonly [left: string, top: string, degrees: number]> = {
  nw: ["0%", "0%", 45],
  ne: ["100%", "0%", 135],
  se: ["100%", "100%", 45],
  sw: ["0%", "100%", 135],
};

/** Il puntatore nella direzione in cui la maniglia si trascina, anche con l'elemento girato */
export function handleCursor(degrees: number, angle: number): string {
  const along = Math.round((((degrees + angle) % 180) + 180) / 45) % 4;
  return ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][along];
}

/** Dove sta un elemento a video: prima della rotazione, girato intorno al centro */
export const placedStyle = (e: Placed, scale: number) => ({
  left: (e.cx - e.width / 2) * scale,
  top: (e.cy - e.height / 2) * scale,
  width: e.width * scale,
  height: e.height * scale,
  transform: e.angle ? `rotate(${e.angle}deg)` : undefined,
});

/** Quello che si legge sotto l'elemento: dove va, quanto è girato o quanto è grande */
export function badgeText(e: Placed, kind: Grip["kind"] | undefined): string {
  if (kind === "rotate") return `${formatTenths(e.angle)}°`;
  if (kind === "move") {
    const { x, y } = frame(e);
    return `${formatTenths(x)} mm da sinistra, ${formatTenths(y)} dall'alto`;
  }
  return `${formatTenths(e.width)} × ${formatTenths(e.height)} mm`;
}

export function Selection({ element: e, scale, sheet, gestures }: { element: Placed; scale: number; sheet: Size; gestures: SheetGestures }) {
  const { active, grab } = gestures;
  const b = bounds(e);
  return (
    <div aria-hidden="true">
      {active?.guides.map((g) => (
        <GuideLine key={g.axis} guide={g} sheet={sheet} scale={scale} />
      ))}
      <div data-selbox className={box} style={placedStyle(e, scale)}>
        {/* Spostando si vede solo il bordo: le maniglie coprirebbero le guide */}
        <div style={{ visibility: active?.kind === "move" ? "hidden" : undefined }}>
          {(Object.keys(CORNERS) as Corner[]).map((corner) => {
            const [left, top, degrees] = CORNERS[corner];
            return (
              <span
                key={corner}
                data-handle={corner}
                className={cornerHandle}
                style={{ left, top, cursor: handleCursor(degrees, e.angle) }}
                {...grab(e, { kind: "resize", corner })}
              />
            );
          })}
          <span className={stem} />
          <span data-handle="rotate" title="Trascina per girare" className={rotateHandle} {...grab(e, { kind: "rotate" })}>
            <RotateCw size={13} strokeWidth={2} aria-hidden="true" />
          </span>
        </div>
      </div>
      <span data-badge className={badge} style={{ left: e.cx * scale, top: (b.y + b.height) * scale + 14 }}>
        {badgeText(e, active?.kind)}
      </span>
    </div>
  );
}

function GuideLine({ guide: { axis, at, gap }, sheet, scale }: { guide: Guide; sheet: Size; scale: number }) {
  const upright = axis === "x";
  const middle = gap && ((gap.from + gap.to) / 2) * scale;
  return (
    <>
      <span
        data-guide={axis}
        className={line}
        style={upright ? { left: at * scale, top: 0, width: 1, height: sheet.height * scale } : { top: at * scale, left: 0, height: 1, width: sheet.width * scale }}
      />
      {gap && (
        <>
          <span
            className={line}
            style={
              upright
                ? { left: gap.across * scale, top: gap.from * scale, width: 1, height: (gap.to - gap.from) * scale }
                : { top: gap.across * scale, left: gap.from * scale, height: 1, width: (gap.to - gap.from) * scale }
            }
          />
          <span data-gap className={gapLabel} style={upright ? { left: gap.across * scale + 28, top: middle } : { top: gap.across * scale - 14, left: middle }}>
            {formatTenths(gap.to - gap.from)} mm
          </span>
        </>
      )}
    </>
  );
}

/** La parte degli elementi che la stampante non raggiunge, a righe: si vede anche oltre il bordo del foglio */
export function OutsideHatch({ elements, area, scale }: { elements: readonly Placed[]; area: Rect; scale: number }) {
  const [x, y, w, h] = [area.x, area.y, area.width, area.height].map((mm) => mm * scale);
  // Tutto meno l'area stampabile: un rettangolo enorme con il buco in mezzo
  const clip = `path(evenodd, "M-9999 -9999H19999V19999H-9999Z M${x} ${y}h${w}v${h}h${-w}Z")`;
  return (
    <div aria-hidden="true" className={hatchLayer} style={{ clipPath: clip }}>
      {elements.map((e) => (
        <span key={e.id} data-hatch className={hatch} style={placedStyle(e, scale)} />
      ))}
    </div>
  );
}

export const box = css({ position: "absolute", zIndex: 2, pointerEvents: "none", boxShadow: "0 0 0 2px {colors.compose.select}" });
export const cornerHandle = css({
  position: "absolute",
  w: "14px",
  h: "14px",
  borderRadius: "50%",
  bg: "paper",
  boxShadow: "inset 0 0 0 2.5px {colors.compose.select}, 0 1px 3px rgba(34,38,31,.3)",
  transform: "translate(-50%, -50%)",
  pointerEvents: "auto",
  touchAction: "none",
  // Si prende anche qualche pixel intorno
  _before: { content: '""', position: "absolute", inset: "-6px", borderRadius: "50%" },
});
const stem = css({ position: "absolute", left: "50%", top: "-22px", w: "2px", h: "22px", ml: "-1px", bg: "compose.select" });
const rotateHandle = css({
  position: "absolute",
  left: "50%",
  top: "-34px",
  w: "24px",
  h: "24px",
  borderRadius: "50%",
  bg: "compose.select",
  color: "paper",
  display: "grid",
  placeItems: "center",
  transform: "translate(-50%, -50%)",
  pointerEvents: "auto",
  touchAction: "none",
  cursor: "grab",
  _active: { cursor: "grabbing" },
});
export const badge = css({
  position: "absolute",
  transform: "translateX(-50%)",
  px: "9px",
  py: "3px",
  borderRadius: "7px",
  bg: "compose.badge",
  color: "paper",
  fontSize: "12px",
  lineHeight: 1.4,
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
  pointerEvents: "none",
  zIndex: 3,
});
const line = css({ position: "absolute", bg: "compose.guide", pointerEvents: "none", zIndex: 2 });
const gapLabel = css({
  position: "absolute",
  transform: "translate(-50%, -50%)",
  px: "6px",
  py: "1px",
  borderRadius: "5px",
  bg: "compose.guide",
  color: "paper",
  fontSize: "11px",
  lineHeight: 1.4,
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  pointerEvents: "none",
  zIndex: 3,
});
const hatchLayer = css({ position: "absolute", inset: 0, zIndex: 1, pointerEvents: "none" });
const hatch = css({
  position: "absolute",
  backgroundImage: "repeating-linear-gradient(45deg, {colors.compose.outside} 0 3px, {colors.compose.outsideGap} 3px 7px)",
});
