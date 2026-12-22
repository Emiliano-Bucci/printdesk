// Il ritaglio nell'editor (design/proposte-ux/b3-editor-ritaglio.html, 05-ritaglio):
// a sinistra la pagina intera su sfondo scuro con il rettangolo da tenere, i suoi
// angoli e i suoi lati da trascinare; a destra il pannello "Ritaglia e
// raddrizza". Invio applica, Esc annulla.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Minus, Plus, RotateCcw, RotateCw, Scan, Sparkle } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import { MAX_STRAIGHTEN, type Ratio, type Rect } from "../../lib/crop";
import type { PageDocument } from "../../lib/pages";
import { dragRect, STRAIGHTEN_STEP, useCrop, type CropView } from "../../lib/useCrop";
import { buttonPrimaryRaw, label, Spinner, titleRaw } from "../../ui";

const RATIOS: { value: Ratio; label: string }[] = [
  { value: "free", label: "Libero" },
  { value: "a4", label: "A4" },
  { value: "10x15", label: "10×15" },
  { value: "1:1", label: "1:1" },
];

/** I gradi all'italiana, con una cifra decimale: "+2,2°", "0,0°", "−1,5°" */
export function degrees(angle: number, signed = true): string {
  const text = Math.abs(angle).toFixed(1).replace(".", ",");
  if (!signed || text === "0,0") return `${text}°`;
  return `${angle > 0 ? "+" : "−"}${text}°`;
}

/** Lo spazio attorno alla pagina sul fondo scuro, e sotto per la misura */
const STAGE_PAD = 32;
const SIZE_ROOM = 44;

/** Una maniglia: quale lato muove (-1 sinistra/alto, 1 destra/basso) */
interface Handle {
  sx: number;
  sy: number;
  name: string;
}

const CORNERS: Handle[] = [
  { sx: -1, sy: -1, name: "Angolo in alto a sinistra" },
  { sx: 1, sy: -1, name: "Angolo in alto a destra" },
  { sx: -1, sy: 1, name: "Angolo in basso a sinistra" },
  { sx: 1, sy: 1, name: "Angolo in basso a destra" },
];
const SIDES: Handle[] = [
  { sx: 0, sy: -1, name: "Lato in alto" },
  { sx: 0, sy: 1, name: "Lato in basso" },
  { sx: -1, sy: 0, name: "Lato a sinistra" },
  { sx: 1, sy: 0, name: "Lato a destra" },
];

interface Props {
  doc: PageDocument | null;
  page: number;
  /** "Pagina 1 di 3" */
  position: string;
  /** I quarti di giro della pagina nell'anteprima: il ritaglio parte da lì */
  turns: number;
  /** Applica: la pagina ritagliata, in JPEG. Finita, il ritaglio si chiude */
  onApply: (jpeg: File) => Promise<void>;
  onCancel: () => void;
}

/** Il ritaglio: il fondo con la pagina e il pannello, due celle della griglia dell'editor */
export function CropStage({ doc, page, position, turns, onApply, onCancel }: Props) {
  const crop = useCrop(doc, page, turns);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const ready = crop.phase === "ready" && !!crop.rect;
  const apply = async () => {
    if (!ready || applying) return;
    setApplying(true);
    setApplyError(null);
    try {
      await onApply(await crop.crop(`Pagina ${page} ritagliata.jpg`));
    } catch (e) {
      if (live.current) setApplyError(`Non sono riuscito a ritagliare la pagina: ${e instanceof Error && e.message ? e.message : String(e)}`);
    } finally {
      if (live.current) setApplying(false);
    }
  };

  // Invio applica (non su un comando, che fa il suo), Esc annulla
  const keys = useRef({ apply, onCancel });
  keys.current = { apply, onCancel };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        keys.current.onCancel();
      } else if (e.key === "Enter") {
        const target = e.target instanceof Element ? e.target : null;
        if (target?.closest("button, input, textarea, select, a, [role=button]")) return;
        e.preventDefault();
        void keys.current.apply();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Stage crop={crop} position={position} />
      <Panel crop={crop} ready={ready} applying={applying} error={applyError ?? (crop.phase === "failed" ? `Non riesco a disegnare la pagina: ${crop.error}` : null)} onApply={() => void apply()} />
    </>
  );
}

function Hint({ crop }: { crop: CropView }) {
  const n = crop.notice;
  if (crop.phase === "loading" || n?.kind === "searching") {
    return (
      <span role="status" className={hint}>
        <Spinner size={14} />
        Cerco i bordi del foglio…
      </span>
    );
  }
  if (!n) return <span role="status" className={css({ srOnly: true })} />;
  return (
    <span role="status" className={hint}>
      <Sparkle size={16} strokeWidth={2} aria-hidden="true" />
      {n.kind === "found"
        ? n.angle === 0
          ? "Bordi del foglio trovati, già dritti: controlla e applica"
          : `Bordi del foglio trovati e raddrizzati di ${degrees(n.angle, false)}: controlla e applica`
        : "Bordi non trovati: sistema gli angoli a mano"}
    </span>
  );
}

/** Il fondo scuro: la pagina intera, il rettangolo da tenere e le sue maniglie */
function Stage({ crop, position }: { crop: CropView; position: string }) {
  const area = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { source, page, rect, geometry } = crop;
  const scale =
    box && page ? Math.max(0.01, Math.min((box.w - 2 * STAGE_PAD) / page.width, (box.h - 2 * STAGE_PAD - SIZE_ROOM) / page.height)) : 0;
  // Il foglio sta su pixel interi: a metà tra due, WebKit lo disegna ogni volta un po' diverso
  const pageW = page ? Math.round(page.width * scale) : 0;
  const pageH = page ? Math.round(page.height * scale) : 0;
  const imageW = source ? Math.round(source.width * scale) : 0;
  const imageH = source ? Math.round(source.height * scale) : 0;
  const left = box ? Math.round((box.w - pageW) / 2) : 0;
  const top = box ? Math.round((box.h - SIZE_ROOM - pageH) / 2) : 0;
  const angle = geometry?.angle ?? 0;

  // Il trascinamento: da dove è partito e com'era il rettangolo
  const drag = useRef<{ id: number; x: number; y: number; start: Rect; sx: number; sy: number } | null>(null);
  const aspectFor = (shift: boolean) => {
    if (!rect) return null;
    return crop.geometry?.ratio !== "free" || shift ? rect.width / rect.height : null;
  };
  /** Uno spostamento sullo schermo, in pixel della pagina lungo i lati del rettangolo (ruotato di -angolo) */
  const toPage = (dx: number, dy: number) => {
    const a = (angle * Math.PI) / 180;
    return { x: (Math.cos(a) * dx - Math.sin(a) * dy) / scale, y: (Math.sin(a) * dx + Math.cos(a) * dy) / scale };
  };
  const down = (h: { sx: number; sy: number }) => (e: ReactPointerEvent<HTMLElement>) => {
    if (!rect || !page || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, start: rect, sx: h.sx, sy: h.sy };
  };
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !page) return;
    const p = toPage(e.clientX - d.x, e.clientY - d.y);
    crop.setRect(dragRect(page, d.start, d.sx, d.sy, p.x, p.y, d.sx || d.sy ? aspectFor(e.shiftKey) : null));
  };
  const up = (e: ReactPointerEvent<HTMLElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  // Con le frecce: un millimetro, dieci con Maiuscole
  const nudge = (h: Handle) => (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!rect || !page || !crop.source) return;
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    const mm = (crop.source.dpi / 25.4) * (e.shiftKey ? 10 : 1);
    crop.setRect(dragRect(page, rect, h.sx, h.sy, step[0] * mm, step[1] * mm, aspectFor(false)));
  };

  const pointer = (h: { sx: number; sy: number }) => ({ onPointerDown: down(h), onPointerMove: move, onPointerUp: up, onPointerCancel: up });
  const handleEvents = (h: Handle) => ({ ...pointer(h), onKeyDown: nudge(h) });

  return (
    <section aria-label="Ritaglio della pagina" className={stage}>
      <Hint crop={crop} />
      <div ref={area} className={css({ position: "relative", flex: 1, minH: 0, overflow: "hidden" })}>
        {source && page && rect && scale > 0 ? (
          <>
            <div
              className={css({ position: "absolute", bg: "paper", boxShadow: "paper" })}
              style={{ left, top, width: pageW, height: pageH }}
            >
              <img
                src={source.url}
                alt={`La pagina da ritagliare, ${position.toLowerCase()}`}
                draggable={false}
                className={css({ position: "absolute", display: "block", maxW: "none" })}
                style={{
                  width: imageW,
                  height: imageH,
                  left: (pageW - imageW) / 2,
                  top: (pageH - imageH) / 2,
                  transform: `rotate(${(geometry?.turns ?? 0) * 90}deg)`,
                }}
              />
            </div>
            <div
              className={frame}
              style={{
                left: left + rect.x * scale,
                top: top + rect.y * scale,
                width: rect.width * scale,
                height: rect.height * scale,
                transform: `rotate(${-angle}deg)`,
              }}
              {...pointer({ sx: 0, sy: 0 })}
            >
              <i className={cx(gridLine, css({ left: "33.3%", top: 0, bottom: 0, w: "1px" }))} />
              <i className={cx(gridLine, css({ left: "66.6%", top: 0, bottom: 0, w: "1px" }))} />
              <i className={cx(gridLine, css({ top: "33.3%", left: 0, right: 0, h: "1px" }))} />
              <i className={cx(gridLine, css({ top: "66.6%", left: 0, right: 0, h: "1px" }))} />
              {SIDES.map((h) => (
                <span
                  key={h.name}
                  role="button"
                  tabIndex={0}
                  aria-label={`${h.name}: trascinalo, o spostalo con le frecce`}
                  className={side}
                  data-side={h.sy < 0 ? "top" : h.sy > 0 ? "bottom" : h.sx < 0 ? "left" : "right"}
                  {...handleEvents(h)}
                />
              ))}
              {CORNERS.map((h) => (
                <span
                  key={h.name}
                  role="button"
                  tabIndex={0}
                  aria-label={`${h.name}: trascinalo, o spostalo con le frecce`}
                  className={corner}
                  data-corner={`${h.sy < 0 ? "top" : "bottom"}-${h.sx < 0 ? "left" : "right"}`}
                  {...handleEvents(h)}
                />
              ))}
              {crop.mm && (
                <span className={sizeTag} style={{ transform: `translateX(-50%) rotate(${angle}deg)` }}>
                  {crop.mm.width} × {crop.mm.height} mm{crop.mm.nearA4 ? " · quasi A4" : ""}
                </span>
              )}
            </div>
          </>
        ) : (
          crop.phase === "loading" && (
            <span className={css({ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "onStage" })}>
              <Spinner size={22} />
            </span>
          )
        )}
      </div>
      <div className={bottom}>
        {source && <img src={source.url} alt="" className={css({ w: "38px", h: "auto", flexShrink: 0, display: "block", boxShadow: "paper" })} />}
        <span>{position}</span>
        <span className={css({ ml: "auto", textAlign: "right" })}>
          Trascina gli angoli · <b className={keyName}>⇧</b> mantiene le proporzioni · <b className={keyName}>↩</b> applica ·{" "}
          <b className={keyName}>esc</b> annulla
        </span>
      </div>
    </section>
  );
}

/** Il pannello "Ritaglia e raddrizza" */
function Panel({ crop, ready, applying, error, onApply }: { crop: CropView; ready: boolean; applying: boolean; error: string | null; onApply: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Il ritaglio si apre dal pulsante Ritaglia, che sparisce: il fuoco va al titolo
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const angle = crop.geometry?.angle ?? 0;
  const ratio = crop.geometry?.ratio ?? "free";
  const busy = !ready || applying;
  const fill = (Math.abs(angle) / MAX_STRAIGHTEN) * 50;

  return (
    <aside aria-labelledby="crop-title" className={panel}>
      <h3 id="crop-title" ref={heading} tabIndex={-1} className={title}>
        Ritaglia e <span className={css({ color: "primary" })}>raddrizza</span>
      </h3>

      <button type="button" className={detectButton} disabled={busy || crop.searching} onClick={crop.detect}>
        <span className={detectIcon}>
          <Scan size={18} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className={css({ flex: 1, minW: 0 })}>
          <b className={css({ fontSize: "14px" })}>Rileva bordi del foglio</b>
          <span className={css({ display: "block", fontSize: "13px", color: "muted" })}>
            {crop.searching || crop.phase === "loading"
              ? "Cerco i bordi…"
              : crop.notice?.kind === "found"
                ? "Già fatto: puoi rifarlo"
                : crop.notice?.kind === "not-found"
                  ? "Non trovati: puoi riprovare"
                  : "Trova il foglio nella pagina"}
          </span>
        </span>
        {crop.found && <Check size={18} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />}
      </button>

      <div>
        <p className={cx(label, css({ mb: "8px" }))}>Proporzioni</p>
        <div role="group" aria-label="Proporzioni" className={css({ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" })}>
          {RATIOS.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={ratio === r.value}
              disabled={busy}
              className={ratioButton}
              onClick={() => crop.setRatio(r.value)}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className={cx(label, css({ mb: "8px" }))}>Ruota</p>
        <div className={css({ display: "flex", alignItems: "center", gap: "10px" })}>
          <button type="button" className={softButton} disabled={busy} onClick={() => crop.turn("left")}>
            <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
            90° a sinistra
          </button>
          <button type="button" className={softButton} disabled={busy} onClick={() => crop.turn("right")}>
            <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
            90° a destra
          </button>
        </div>
      </div>

      <div>
        <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", mb: "10px" })}>
          <p className={label} id="crop-straighten">
            Raddrizza
          </p>
          <b className={css({ fontSize: "14px" })}>{degrees(angle)}</b>
        </div>
        <div className={css({ display: "flex", alignItems: "center", gap: "8px" })}>
          <button
            type="button"
            className={stepButton}
            aria-label="Raddrizza di 0,1° in meno"
            disabled={busy || angle <= -MAX_STRAIGHTEN}
            onClick={() => crop.setAngle(angle - STRAIGHTEN_STEP)}
          >
            <Minus size={16} strokeWidth={2} aria-hidden="true" />
          </button>
          <Slider angle={angle} disabled={busy} onChange={crop.setAngle} fill={fill} />
          <button
            type="button"
            className={stepButton}
            aria-label="Raddrizza di 0,1° in più"
            disabled={busy || angle >= MAX_STRAIGHTEN}
            onClick={() => crop.setAngle(angle + STRAIGHTEN_STEP)}
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" })}>
        <Measure value={crop.mm?.width ?? null} unit="mm larg." disabled={busy} onChange={(mm) => crop.setSize("width", mm)} />
        <Measure value={crop.mm?.height ?? null} unit="mm alt." disabled={busy} onChange={(mm) => crop.setSize("height", mm)} />
      </div>

      {error && (
        <p role="alert" className={css({ m: 0, fontSize: "13px", lineHeight: 1.4, color: "error" })}>
          {error}
        </p>
      )}

      <div className={css({ mt: "auto", display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: "10px" })}>
        <button type="button" className={softButton} disabled={busy} onClick={crop.reset}>
          Ripristina
        </button>
        <button type="button" className={applyButton} disabled={busy} onClick={onApply}>
          {applying ? <Spinner size={16} /> : <Check size={16} strokeWidth={2} aria-hidden="true" />}
          Applica
        </button>
      </div>
    </aside>
  );
}

/** Il cursore di Raddrizza: lo zero al centro, ±10° agli estremi */
function Slider({ angle, fill, disabled, onChange }: { angle: number; fill: number; disabled: boolean; onChange: (angle: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const at = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return angle;
    return ((clientX - r.left) / r.width - 0.5) * 2 * MAX_STRAIGHTEN;
  };
  const keys: Record<string, number> = { ArrowLeft: -STRAIGHTEN_STEP, ArrowDown: -STRAIGHTEN_STEP, ArrowRight: STRAIGHTEN_STEP, ArrowUp: STRAIGHTEN_STEP, PageDown: -1, PageUp: 1 };
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-labelledby="crop-straighten"
      aria-valuemin={-MAX_STRAIGHTEN}
      aria-valuemax={MAX_STRAIGHTEN}
      aria-valuenow={angle}
      aria-valuetext={degrees(angle)}
      aria-disabled={disabled || undefined}
      className={sliderTrack}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = e.pointerId;
        onChange(at(e.clientX));
      }}
      onPointerMove={(e) => {
        if (dragging.current === e.pointerId) onChange(at(e.clientX));
      }}
      onPointerUp={(e) => {
        if (dragging.current === e.pointerId) dragging.current = null;
      }}
      onPointerCancel={() => {
        dragging.current = null;
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === "Home") onChange(-MAX_STRAIGHTEN);
        else if (e.key === "End") onChange(MAX_STRAIGHTEN);
        else if (keys[e.key] !== undefined) onChange(angle + keys[e.key]);
        else return;
        e.preventDefault();
      }}
    >
      <u className={css({ position: "absolute", left: "50%", top: "-5px", w: "2px", h: "14px", bg: "fieldBorder" })} />
      <i
        className={css({ position: "absolute", top: 0, h: "100%", bg: "primary" })}
        style={{ left: `${angle < 0 ? 50 - fill : 50}%`, width: `${fill}%` }}
      />
      <b className={sliderThumb} style={{ left: `${50 + (angle < 0 ? -fill : fill)}%` }} />
    </div>
  );
}

/** Una misura in millimetri: si scrive, e vale con Invio o uscendo dal campo */
function Measure({ value, unit, disabled, onChange }: { value: number | null; unit: string; disabled: boolean; onChange: (mm: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === null ? "" : String(value));
  const commit = () => {
    if (text === null) return;
    const mm = Number.parseInt(text.replace(/[^\d]/g, ""), 10);
    setText(null);
    if (Number.isFinite(mm) && mm > 0 && mm !== value) onChange(mm);
  };
  return (
    <label className={measure}>
      <input
        type="text"
        inputMode="numeric"
        value={shown}
        disabled={disabled}
        className={measureInput}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape" && text !== null) {
            // Esc toglie quello che si è scritto; un altro Esc chiude il ritaglio
            e.preventDefault();
            setText(null);
          }
        }}
      />
      <small className={css({ fontSize: "smaller", color: "muted", flexShrink: 0 })}>{unit}</small>
    </label>
  );
}


const stage = css({
  gridColumn: "1 / 3",
  position: "relative",
  display: "flex",
  flexDirection: "column",
  minW: 0,
  minH: 0,
  bg: "stage",
  overflow: "hidden",
});

const hint = css({
  position: "absolute",
  top: "14px",
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: 3,
  display: "flex",
  alignItems: "center",
  gap: "8px",
  px: "14px",
  py: "8px",
  borderRadius: "pill",
  bg: "stage/82",
  color: "onStage",
  fontSize: "13px",
  whiteSpace: "nowrap",
  maxW: "calc(100% - 32px)",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

const frame = css({
  position: "absolute",
  zIndex: 1,
  outline: "2px solid",
  outlineColor: "onStage.bar",
  // Fuori dal rettangolo la pagina si vela
  boxShadow: "0 0 0 9999px color-mix(in srgb, {colors.stage} 55%, transparent)",
  cursor: "move",
  touchAction: "none",
  transformOrigin: "center",
});

const gridLine = css({ position: "absolute", pointerEvents: "none", bg: "paper/55" });

const corner = css({
  position: "absolute",
  w: "28px",
  h: "28px",
  borderStyle: "solid",
  borderWidth: "6px",
  borderColor: "paper",
  touchAction: "none",
  zIndex: 2,
  filter: "drop-shadow(0 0 2px color-mix(in srgb, {colors.stage} 80%, transparent))",
  // Più facile da prendere: l'area attiva è più grande del disegno
  _after: { content: '""', position: "absolute", inset: "-14px" },
  "&[data-corner=top-left]": { left: "-5px", top: "-5px", borderRightWidth: 0, borderBottomWidth: 0, cursor: "nwse-resize" },
  "&[data-corner=top-right]": { right: "-5px", top: "-5px", borderLeftWidth: 0, borderBottomWidth: 0, cursor: "nesw-resize" },
  "&[data-corner=bottom-left]": { left: "-5px", bottom: "-5px", borderRightWidth: 0, borderTopWidth: 0, cursor: "nesw-resize" },
  "&[data-corner=bottom-right]": { right: "-5px", bottom: "-5px", borderLeftWidth: 0, borderTopWidth: 0, cursor: "nwse-resize" },
  _focusVisible: { outline: "2px solid", outlineColor: "onStage.sky", outlineOffset: "4px" },
});

const side = css({
  position: "absolute",
  bg: "paper",
  borderRadius: "3px",
  touchAction: "none",
  zIndex: 2,
  boxShadow: "0 0 0 1.5px color-mix(in srgb, {colors.stage} 70%, transparent)",
  _after: { content: '""', position: "absolute", inset: "-14px" },
  "&[data-side=top]": { w: "34px", h: "5px", left: "calc(50% - 17px)", top: "-4px", cursor: "ns-resize" },
  "&[data-side=bottom]": { w: "34px", h: "5px", left: "calc(50% - 17px)", bottom: "-4px", cursor: "ns-resize" },
  "&[data-side=left]": { h: "34px", w: "5px", top: "calc(50% - 17px)", left: "-4px", cursor: "ew-resize" },
  "&[data-side=right]": { h: "34px", w: "5px", top: "calc(50% - 17px)", right: "-4px", cursor: "ew-resize" },
  _focusVisible: { outline: "2px solid", outlineColor: "onStage.sky", outlineOffset: "4px" },
});

const sizeTag = css({
  position: "absolute",
  bottom: "-38px",
  left: "50%",
  px: "10px",
  py: "5px",
  borderRadius: "8px",
  bg: "card",
  color: "text",
  fontSize: "12px",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  pointerEvents: "none",
});

const bottom = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  px: "18px",
  py: "12px",
  flexShrink: 0,
  bg: "stage/60",
  color: "onStage",
  fontSize: "13px",
  zIndex: 2,
});

const keyName = css({ color: "onStage", fontWeight: "semibold" });

const panel = css({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  minH: 0,
  overflowY: "auto",
  p: "18px 20px 20px",
  bg: "card",
  borderLeft: "1px solid {colors.divider}",
  lineHeight: "normal",
});

const title = css(titleRaw, { m: 0, fontSize: "20px", lineHeight: "normal" });

const detectButton = css({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  w: "100%",
  p: "10px 12px",
  border: 0,
  borderRadius: "button",
  bg: "zone",
  color: "text",
  textAlign: "left",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { cursor: "default" },
});

const detectIcon = css({
  w: "36px",
  h: "36px",
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "10px",
  bg: "card",
  color: "primary",
});

const ratioButton = css({
  minH: "40px",
  border: 0,
  borderRadius: "11px",
  bg: "zone",
  color: "text",
  fontSize: "14px",
  fontWeight: "medium",
  _hover: { _enabled: { bg: "soft" } },
  "&[aria-pressed=true]": { bg: "primary", color: "onPrimary", fontWeight: "semibold", _hover: { _enabled: { bg: "primaryHover" } } },
  _disabled: { cursor: "default" },
});

const softButtonRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  flex: 1,
  minH: "touch",
  px: "18px",
  border: 0,
  borderRadius: "button",
  bg: "soft",
  color: "primary",
  fontSize: "15px",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  _hover: { _enabled: { bg: "softHover" } },
  _disabled: { cursor: "default" },
});
const softButton = css(softButtonRaw);

const applyButton = css(buttonPrimaryRaw, { px: "18px" });

const stepButton = css({
  w: "36px",
  h: "36px",
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: 0,
  borderRadius: "12px",
  bg: "zone",
  color: "primary",
  _hover: { _enabled: { bg: "soft" } },
  _disabled: { opacity: 0.45 },
});

const sliderTrack = css({
  position: "relative",
  flex: 1,
  h: "4px",
  borderRadius: "2px",
  bg: "soft",
  cursor: "pointer",
  touchAction: "none",
  // L'area attiva copre anche la manopola
  _after: { content: '""', position: "absolute", left: 0, right: 0, top: "-16px", bottom: "-16px" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "10px" },
});

const sliderThumb = css({
  position: "absolute",
  top: "-9px",
  w: "22px",
  h: "22px",
  borderRadius: "50%",
  bg: "card",
  boxShadow: "0 0 0 2px {colors.primary}",
  transform: "translateX(-50%)",
});

const measure = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  minH: "touch",
  px: "12px",
  border: "1.5px solid",
  borderColor: "fieldBorder",
  borderRadius: "field",
  bg: "card",
  color: "text",
  fontSize: "14px",
  cursor: "text",
  _focusWithin: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
});

const measureInput = css({
  flex: 1,
  minW: 0,
  w: "100%",
  p: 0,
  border: 0,
  bg: "transparent",
  color: "inherit",
  fontSize: "inherit",
  lineHeight: "normal",
  fontVariantNumeric: "tabular-nums",
  outline: "none",
  _focusVisible: { outline: "none" },
});

