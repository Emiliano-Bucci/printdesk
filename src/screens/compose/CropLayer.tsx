// Il ritaglio sopra il foglio (componi/ritaglia.html): la parte tagliata velata, la cornice con le sue maniglie e la
// misura di quello che resta. La pagina sta sotto, intera, disegnata con gli altri elementi (Stage).
import { useEffect, useRef, type KeyboardEvent } from "react";
import { css, cx } from "../../../styled-system/css";
import { bounds, type Placed } from "../../lib/composition";
import { dragHandle, handleAt, ratioValue, slidePage, uncropped, type CropRatio, type Handle } from "../../lib/elementCrop";
import { badge, badgeText, box, cornerHandle, handleCursor, placedStyle } from "./Selection";
import type { SheetGestures } from "./useSheetGestures";
import { ARROWS } from "./useSheetKeys";

/** In giro alla cornice, dall'angolo in alto a sinistra: con Tab si va così */
const HANDLES: readonly Handle[] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const NAMES = ["Angolo in alto a sinistra", "Lato in alto", "Angolo in alto a destra", "Lato a destra", "Angolo in basso a destra", "Lato in basso", "Angolo in basso a sinistra", "Lato a sinistra"];
const HELP = "crop-keys";

interface Props {
  cropping: { element: Placed; ratio: CropRatio };
  name: string;
  scale: number;
  gestures: SheetGestures;
  onEdit: (to: (e: Placed) => Placed) => void;
}

export function CropLayer({ cropping: { element: e, ratio }, name, scale, gestures, onEdit }: Props) {
  const first = useRef<HTMLButtonElement>(null);
  // Il pulsante o l'elemento da cui si è aperto non si può più premere: si comincia dalla cornice
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  const page = uncropped(e);
  const all = bounds(page);
  // Girato di un quarto, l'angolo in alto a sinistra della pagina sul foglio è un altro
  const turned = Math.round(e.angle / 90) * 2 + HANDLES.length;

  const onArrow = (to: (e: Placed, dx: number, dy: number) => Placed) => (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (!arrow || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    if (gestures.held()) return;
    const mm = event.shiftKey ? 10 : 1;
    onEdit((now) => to(now, arrow[0] * mm, arrow[1] * mm));
  };
  const resize = (handle: Handle) => (now: Placed, dx: number, dy: number) => {
    const at = handleAt(now, handle);
    return dragHandle(now, handle, { x: at.x + dx, y: at.y + dy }, ratioValue(now, ratio));
  };

  return (
    <div data-crop role="group" aria-label={`Ritaglio di ${name}`}>
      <span id={HELP} className={css({ srOnly: true })}>
        Con le frecce si sposta di 1 millimetro, con Maiuscole di 10
      </span>
      <button
        type="button"
        data-crop-page
        // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
        tabIndex={0}
        aria-label="Sposta la pagina dietro la cornice"
        aria-describedby={HELP}
        className={pageArea}
        style={{ ...placedStyle(page, scale), cursor: e.crop ? "move" : "default" }}
        onKeyDown={onArrow(slidePage)}
        {...gestures.grab(e, { kind: "slide" })}
      >
        {/* Il velo è l'ombra della cornice, tagliata ai bordi della pagina */}
        <span
          className={cut}
          style={{
            left: `${(e.crop?.x ?? 0) * 100}%`,
            top: `${(e.crop?.y ?? 0) * 100}%`,
            width: `${(e.crop?.width ?? 1) * 100}%`,
            height: `${(e.crop?.height ?? 1) * 100}%`,
          }}
        />
      </button>
      <div data-crop-frame className={box} style={placedStyle(e, scale)}>
        <span className={thirds} />
        {HANDLES.map((handle, i) => {
          const [hx, hy] = handle;
          const corner = hx !== 0 && hy !== 0;
          return (
            <button
              key={NAMES[i]}
              ref={i === 0 ? first : undefined}
              type="button"
              data-crop-handle={`${hx},${hy}`}
              tabIndex={0}
              aria-label={NAMES[(i + turned) % HANDLES.length]}
              aria-describedby={HELP}
              className={cx(corner ? cornerHandle : sideHandle, handleButton)}
              style={{
                left: `${(hx + 1) * 50}%`,
                top: `${(hy + 1) * 50}%`,
                cursor: handleCursor((Math.atan2(hy, hx) * 180) / Math.PI, e.angle),
                ...(!corner && (hx ? { width: 8, height: 24 } : { width: 24, height: 8 })),
              }}
              onKeyDown={onArrow(resize(handle))}
              {...gestures.grab(e, { kind: "crop", handle })}
            />
          );
        })}
      </div>
      <span data-badge aria-hidden="true" className={badge} style={{ left: e.cx * scale, top: (all.y + all.height) * scale + 14 }}>
        {badgeText(e, undefined)}
      </span>
    </div>
  );
}

const pageArea = css({ position: "absolute", p: 0, border: 0, bg: "transparent", overflow: "hidden", touchAction: "none", pointerEvents: "auto", _focusVisible: { outlineColor: "compose.select" } });
const cut = css({ position: "absolute", boxShadow: "0 0 0 9999px {colors.compose.cut}" });
const thirds = css({
  position: "absolute",
  inset: 0,
  _before: { content: '""', position: "absolute", insetBlock: 0, left: "33.33%", right: "33.33%", borderInline: "1px solid {colors.compose.thirds}" },
  _after: { content: '""', position: "absolute", insetInline: 0, top: "33.33%", bottom: "33.33%", borderBlock: "1px solid {colors.compose.thirds}" },
});
const sideHandle = css({
  position: "absolute",
  borderRadius: "4px",
  bg: "paper",
  boxShadow: "inset 0 0 0 2px {colors.compose.select}, 0 1px 3px rgba(34,38,31,.3)",
  transform: "translate(-50%, -50%)",
  pointerEvents: "auto",
  touchAction: "none",
  _before: { content: '""', position: "absolute", inset: "-8px" },
});
const handleButton = css({ p: 0, border: 0, _focusVisible: { outlineColor: "compose.select" } });
