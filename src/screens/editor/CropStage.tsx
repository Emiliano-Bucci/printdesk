// Il ritaglio nell'editor (tavola cp/ritaglio.html): a sinistra, sul palco
// scuro, la pagina intera con il rettangolo da tenere, i suoi angoli e i suoi
// lati da trascinare e le misure in millimetri; a destra i comandi. Annulla e
// il titolo in alto sono la barra dell'editor (DocHead). Invio applica, Esc
// annulla.
//
// Quello che la tavola non disegna resta a portata: le misure sulla pagina si
// aprono per scriverle, o per ripartire dalla pagina intera; i lati si
// prendono lungo tutto il bordo e si vedono sotto il puntatore; i decimi di
// grado si fanno con le frecce sul cursore.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { Check, CircleAlert, History, RotateCcw, RotateCw } from "lucide-react";
import { Segmented } from "../../components/Segmented";
import { css, cx } from "../../../styled-system/css";
import { MAX_STRAIGHTEN, type Ratio, type Rect } from "../../lib/crop";
import { Unfold } from "../../components/Reveal";
import type { PageDocument, PageSize } from "../../lib/pages";
import { dragRect, STRAIGHTEN_STEP, useCrop, type CropView } from "../../lib/useCrop";
import { buttonPrimaryRaw, buttonSecondaryRaw, field, Spinner, textLink } from "../../ui";
import { panelContent } from "./panels/MoreOptions";
import { panel } from "./panels/PrintPanel";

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

/** Lo spazio attorno alla pagina sul palco: le maniglie sporgono dal bordo */
const STAGE_PAD = 12;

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
  /** Il foglio dell'anteprima: dice come si vede una pagina girata */
  sheet: PageSize | null;
  /**
   * Applica: la pagina ritagliata, in JPEG. Finita, il ritaglio si chiude;
   * `needed` è falso se nel frattempo si è annullato
   */
  onApply: (jpeg: File, needed: () => boolean) => Promise<void>;
  onCancel: () => void;
}

/** Il ritaglio: il fondo con la pagina e il pannello, due celle della griglia dell'editor */
export function CropStage({ doc, page, position, turns, sheet, onApply, onCancel }: Props) {
  const crop = useCrop(doc, page, turns, sheet);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  // Il riquadro delle misure è aperto
  const [sizing, setSizing] = useState(false);
  const sizeTagRef = useRef<HTMLButtonElement>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const ready = crop.phase === "ready" && !!crop.rect;
  const apply = async () => {
    if (!ready || applying) return;
    setApplying(true);
    setApplyError(null);
    try {
      const jpeg = await crop.crop(`Pagina ${page} ritagliata.jpg`);
      // Annullato mentre si preparava: la pagina resta com'era
      if (live.current) await onApply(jpeg, () => live.current);
    } catch (e) {
      if (live.current) setApplyError(`Non sono riuscito a ritagliare la pagina: ${e instanceof Error && e.message ? e.message : String(e)}`);
    } finally {
      if (live.current) setApplying(false);
    }
  };

  // Esc chiude prima il riquadro delle misure, poi annulla il ritaglio
  const escape = () => {
    if (!sizing) return onCancel();
    setSizing(false);
    sizeTagRef.current?.focus();
  };
  // Invio applica (non su un comando, che fa il suo; una maniglia non ne ha uno)
  const keys = useRef({ apply, escape });
  keys.current = { apply, escape };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        keys.current.escape();
      } else if (e.key === "Enter") {
        const target = e.target instanceof Element ? e.target : null;
        if (target?.closest("button, input, textarea, select, a")) return;
        e.preventDefault();
        void keys.current.apply();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Stage crop={crop} position={position} disabled={!ready || applying} sizing={sizing} onSizing={setSizing} sizeTagRef={sizeTagRef} />
      <Panel
        crop={crop}
        ready={ready}
        applying={applying}
        error={applyError ?? (crop.phase === "failed" ? `Non riesco a disegnare la pagina: ${crop.error}` : null)}
        onApply={() => void apply()}
        onCancel={onCancel}
      />
    </>
  );
}

/** Com'è andata la ricerca dei bordi, in cima al palco: la riga tiene il suo posto anche vuota */
function Hint({ crop }: { crop: CropView }) {
  const n = crop.notice;
  let line = null;
  if (crop.phase === "loading" || n?.kind === "searching") {
    line = (
      <span className={hintQuiet}>
        <Spinner size={14} />
        Cerco i bordi del foglio…
      </span>
    );
  } else if (n?.kind === "found") {
    line = (
      <span className={hintFound}>
        <Check size={14} strokeWidth={2} aria-hidden="true" />
        {n.angle === 0 ? "Bordi trovati, già dritti" : `Bordi trovati e raddrizzati di ${degrees(n.angle, false)}`}
      </span>
    );
  } else if (n?.kind === "available") {
    line = (
      <span className={hintQuiet}>
        <Check size={14} strokeWidth={2} aria-hidden="true" />
        Bordi trovati: puoi tornarci dal pannello
      </span>
    );
  } else if (n) {
    line = (
      <span className={hintMissing}>
        <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />
        Bordi non trovati: sistema gli angoli a mano
      </span>
    );
  }
  return (
    <div role="status" className={css({ h: "28px", flexShrink: 0 })}>
      {line}
    </div>
  );
}

interface StageProps {
  crop: CropView;
  position: string;
  disabled: boolean;
  sizing: boolean;
  onSizing: (open: boolean) => void;
  sizeTagRef: RefObject<HTMLButtonElement | null>;
}

/** Il palco scuro: la pagina intera, il rettangolo da tenere, le sue maniglie e le misure */
function Stage({ crop, position, disabled, sizing, onSizing, sizeTagRef }: StageProps) {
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
    box && page ? Math.max(0.01, Math.min((box.w - 2 * STAGE_PAD) / page.width, (box.h - 2 * STAGE_PAD) / page.height)) : 0;
  // Il foglio sta su pixel interi: a metà tra due, WebKit lo disegna ogni volta un po' diverso
  const pageW = page ? Math.round(page.width * scale) : 0;
  const pageH = page ? Math.round(page.height * scale) : 0;
  const imageW = source ? Math.round(source.width * scale) : 0;
  const imageH = source ? Math.round(source.height * scale) : 0;
  const left = box ? Math.round((box.w - pageW) / 2) : 0;
  const top = box ? Math.round((box.h - pageH) / 2) : 0;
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
  // Con le frecce: un millimetro; con Maiusc dieci, e le proporzioni restano come trascinando
  const nudge = (h: Handle) => (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!rect || !page || !crop.source) return;
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    const mm = (crop.source.dpi / 25.4) * (e.shiftKey ? 10 : 1);
    crop.setRect(dragRect(page, rect, h.sx, h.sy, step[0] * mm, step[1] * mm, aspectFor(e.shiftKey)));
  };

  const pointer = (h: { sx: number; sy: number }) => ({ onPointerDown: down(h), onPointerMove: move, onPointerUp: up, onPointerCancel: up });
  const handleEvents = (h: Handle) => ({ ...pointer(h), onKeyDown: nudge(h) });

  // Le misure aperte non cambiano posto mentre si scrive
  const tagSpot = useRef<TagSpot>("bottom");
  if (rect && !sizing) {
    const r = { x: rect.x * scale, y: rect.y * scale, width: rect.width * scale, height: rect.height * scale };
    tagSpot.current = freeSpot(pageW, pageH, r, -angle);
  }
  const rectStyle = rect && { width: rect.width * scale, height: rect.height * scale, transform: `rotate(${-angle}deg)` };

  return (
    <section aria-label="Ritaglio della pagina" className={stage}>
      <Hint crop={crop} />
      <div ref={area} className={css({ position: "relative", flex: 1, alignSelf: "stretch", minH: 0 })}>
        {source && page && rect && rectStyle && scale > 0 ? (
          <>
            <div
              data-foglio
              className={css({ position: "absolute", bg: "paper", overflow: "hidden" })}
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
              {/* Fuori dal rettangolo la pagina si vela: il velo si ferma ai suoi bordi */}
              <div aria-hidden="true" className={veil} style={{ left: rect.x * scale, top: rect.y * scale, ...rectStyle }} />
            </div>
            <div
              className={frame}
              style={{ left: left + rect.x * scale, top: top + rect.y * scale, ...rectStyle }}
              {...pointer({ sx: 0, sy: 0 })}
            >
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
            </div>
            {crop.mm && (
              <div className={sizeRow} style={{ left, width: pageW, top: top + tagTop(tagSpot.current, pageH) }}>
                <SizeTag crop={crop} below={tagSpot.current !== "bottom"} disabled={disabled} open={sizing} onOpen={onSizing} buttonRef={sizeTagRef} />
              </div>
            )}
          </>
        ) : (
          crop.phase === "loading" && (
            <span className={css({ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "onStage" })}>
              <Spinner size={22} />
            </span>
          )
        )}
      </div>
      <div className={help}>
        <span>Trascina gli angoli</span>
        <span>
          <b className={keyName}>⇧</b> tiene le proporzioni
        </span>
        <span>
          <b className={keyName}>↩</b> applica
        </span>
        <span>
          <b className={keyName}>esc</b> annulla
        </span>
      </div>
    </section>
  );
}

/** Le misure: larghe al massimo così ("208 × 295 mm, quasi A4") e alte così */
const TAG_WIDTH = 160;
const TAG_HEIGHT = 23;
/** Il raggio di una maniglia con il suo anello, e un filo d'aria */
const HANDLE = 14;

/** Dove stanno le misure sulla pagina: in fondo come nella tavola, o più su se coprono un angolo */
type TagSpot = "bottom" | "top" | "middle";
/** "middle" è a un terzo: a metà ci sono le barrette dei lati */
const tagTop = (spot: TagSpot, pageH: number) => Math.round(spot === "bottom" ? pageH - 10 - TAG_HEIGHT : spot === "top" ? 10 : pageH / 3);

/** Il primo posto delle misure che non copre gli angoli del rettangolo `r`, girato di `deg` gradi (pixel dello schermo) */
function freeSpot(pageW: number, pageH: number, r: Rect, deg: number): TagSpot {
  const a = (deg * Math.PI) / 180;
  const corners = CORNERS.map(({ sx, sy }) => {
    const dx = (sx * r.width) / 2;
    const dy = (sy * r.height) / 2;
    return { x: r.x + r.width / 2 + dx * Math.cos(a) - dy * Math.sin(a), y: r.y + r.height / 2 + dx * Math.sin(a) + dy * Math.cos(a) };
  });
  const clear = (spot: TagSpot) => {
    const top = tagTop(spot, pageH);
    return corners.every((c) => Math.abs(c.x - pageW / 2) > TAG_WIDTH / 2 + HANDLE || c.y < top - HANDLE || c.y > top + TAG_HEIGHT + HANDLE);
  };
  return (["bottom", "top", "middle"] as const).find(clear) ?? "bottom";
}

interface SizeTagProps {
  crop: CropView;
  /** Il riquadro si apre sotto le misure, non sopra */
  below: boolean;
  disabled: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}

/** Le misure del ritaglio sulla pagina; aprono i campi per scriverle in millimetri */
function SizeTag({ crop, below, disabled, open, onOpen, buttonRef }: SizeTagProps) {
  const root = useRef<HTMLDivElement>(null);
  // Una misura scritta e non confermata vale quando si esce dal campo: prima di
  // toglierlo il fuoco si leva a mano, senza il campo il suo blur non arriva
  const confirm = () => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && root.current?.contains(active)) active.blur();
  };
  const close = () => {
    confirm();
    onOpen(false);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector("input")?.focus();
    // In cattura: le maniglie fermano l'evento
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.current?.contains(e.target)) closeRef.current();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  if (!crop.mm) return null;
  const { width, height, nearA4 } = crop.mm;
  return (
    <div ref={root} className={css({ position: "relative" })}>
      <button
        ref={buttonRef}
        type="button"
        className={sizeTag}
        title="Scrivi le misure"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? close() : onOpen(true))}
      >
        {width} × {height} mm{nearA4 ? ", quasi A4" : ""}
      </button>
      {open && (
        <div role="dialog" aria-label="Misure del ritaglio" className={sizePopover} data-below={below || undefined}>
          <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" })}>
            <Measure label="Larghezza" value={width} disabled={disabled} onChange={(mm) => crop.setSize("width", mm)} />
            <Measure label="Altezza" value={height} disabled={disabled} onChange={(mm) => crop.setSize("height", mm)} />
          </div>
          <button
            type="button"
            className={wholeButton}
            disabled={disabled}
            onClick={() => {
              confirm();
              crop.reset();
            }}
          >
            Riparti dalla pagina intera
          </button>
        </div>
      )}
    </div>
  );
}

interface PanelProps {
  crop: CropView;
  ready: boolean;
  applying: boolean;
  error: string | null;
  onApply: () => void;
  onCancel: () => void;
}

/** I comandi del ritaglio, a destra */
function Panel({ crop, ready, applying, error, onApply, onCancel }: PanelProps) {
  const root = useRef<HTMLElement>(null);
  // Il ritaglio si apre dal pulsante Ritaglia, che sparisce: il fuoco va al pannello
  useEffect(() => root.current?.focus({ preventScroll: true }), []);
  const angle = crop.geometry?.angle ?? 0;
  const busy = !ready || applying;

  return (
    <aside ref={root} tabIndex={-1} aria-label="Ritaglio" className={cx(panel, panelText)}>
      <div className={panelContent}>
        <div className={ratioBlock}>
          <span className={rowLabel}>Proporzioni</span>
          <Segmented<Ratio> label="Proporzioni" hideLabel inline options={RATIOS} value={crop.geometry?.ratio ?? "free"} disabled={busy} onChange={crop.setRatio} />
        </div>

        <div className={turnRow}>
          <span className={rowLabel}>Ruota</span>
          <span className={css({ display: "flex", gap: "6px" })}>
            <button type="button" className={turnButton} aria-label="90° a sinistra" title="90° a sinistra" disabled={busy} onClick={() => crop.turn("left")}>
              <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <button type="button" className={turnButton} aria-label="90° a destra" title="90° a destra" disabled={busy} onClick={() => crop.turn("right")}>
              <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        </div>

        <div className={straightenBlock}>
          <div className={css({ display: "flex", justifyContent: "space-between" })}>
            <span id="crop-straighten" className={rowLabel}>
              Raddrizza
            </span>
            <b className={angleValue}>{degrees(angle)}</b>
          </div>
          <Slider angle={angle} disabled={busy} onChange={crop.setAngle} />
          <div aria-hidden="true" className={ticks}>
            <span>−{MAX_STRAIGHTEN}°</span>
            <span>0°</span>
            <span>+{MAX_STRAIGHTEN}°</span>
          </div>
        </div>

        {crop.found && (
          <button type="button" className={backButton} disabled={busy} onClick={crop.backToEdges}>
            <History size={15} strokeWidth={2} aria-hidden="true" />
            Torna ai bordi trovati
          </button>
        )}

        <Unfold open={!!error}>
          <p role="alert" className={css({ m: 0, mt: "12px", fontSize: "13px", color: "error" })}>
            {error}
          </p>
        </Unfold>
      </div>

      <div className={footer}>
        <button type="button" className={cancelButton} onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className={applyButton} disabled={busy} onClick={onApply}>
          {applying ? <Spinner size={16} /> : <Check size={16} strokeWidth={2} aria-hidden="true" />}
          Applica
        </button>
      </div>
    </aside>
  );
}

/** Il cursore di Raddrizza: lo zero al centro, ±15° agli estremi; con le frecce un decimo di grado */
function Slider({ angle, disabled, onChange }: { angle: number; disabled: boolean; onChange: (angle: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  /** Quanto si scosta dal centro, in percentuale della guida */
  const fill = (Math.abs(angle) / MAX_STRAIGHTEN) * 50;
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
      title="Frecce: 0,1°"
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
      <i className={sliderLine} />
      <i className={sliderFill} style={{ left: `${angle < 0 ? 50 - fill : 50}%`, width: `${fill}%` }} />
      <i className={sliderThumb} style={{ left: `calc(${50 + (angle < 0 ? -fill : fill)}% - 9px)` }} />
    </div>
  );
}

/** Una misura in millimetri: si scrive, e vale con Invio o uscendo dal campo */
function Measure({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (mm: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const mm = Number.parseInt(text.replace(/[^\d]/g, ""), 10);
    setText(null);
    if (Number.isFinite(mm) && mm > 0 && mm !== value) onChange(mm);
  };
  return (
    <label className={measure}>
      {label} (mm)
      <input
        type="text"
        inputMode="numeric"
        value={text ?? String(value)}
        disabled={disabled}
        className={field}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape" && text !== null) {
            // Esc toglie quello che si è scritto; un altro Esc chiude il riquadro
            e.preventDefault();
            setText(null);
          }
        }}
      />
    </label>
  );
}

const stage = css({
  gridColumn: "1 / 3",
  position: "relative",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "14px",
  minW: 0,
  minH: 0,
  p: "16px",
  bg: "crop.stage",
  overflow: "hidden",
  lineHeight: 1.4,
});

const hintRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  h: "28px",
  px: "12px",
  borderRadius: "pill",
  fontSize: "13px",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
});
const hintQuiet = css(hintRaw, { color: "crop.help" });
const hintFound = css(hintRaw, { bg: "crop.found", color: "crop.foundText" });
const hintMissing = css(hintRaw, { bg: "onStage.bar/14", color: "onStage.bar" });

const veil = css({ position: "absolute", transformOrigin: "center", boxShadow: "0 0 0 9999px color-mix(in srgb, {colors.stage} 45%, transparent)" });

const frame = css({
  position: "absolute",
  zIndex: 1,
  outline: "2px solid",
  outlineColor: "crop.frame",
  cursor: "move",
  touchAction: "none",
  transformOrigin: "center",
});

const corner = css({
  position: "absolute",
  zIndex: 2,
  w: "16px",
  h: "16px",
  borderRadius: "50%",
  bg: "paper",
  boxShadow: "0 0 0 3px {colors.focusRing}",
  touchAction: "none",
  // Più facile da prendere: l'area attiva è più grande del disegno
  _after: { content: '""', position: "absolute", inset: "-14px" },
  "&[data-corner=top-left]": { left: "-8px", top: "-8px", cursor: "nwse-resize" },
  "&[data-corner=top-right]": { right: "-8px", top: "-8px", cursor: "nesw-resize" },
  "&[data-corner=bottom-left]": { left: "-8px", bottom: "-8px", cursor: "nesw-resize" },
  "&[data-corner=bottom-right]": { right: "-8px", bottom: "-8px", cursor: "nwse-resize" },
  _focusVisible: { outline: "2px solid", outlineColor: "onStage.sky", outlineOffset: "6px" },
});

// Un lato si prende lungo tutto il bordo; la barretta al centro si vede solo
// sotto il puntatore o a fuoco, la tavola disegna i soli angoli
const side = css({
  position: "absolute",
  zIndex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  touchAction: "none",
  _before: { content: '""', borderRadius: "3px", bg: "paper", boxShadow: "0 0 0 2px {colors.focusRing}", opacity: 0, transition: "opacity {durations.ctl} {easings.ctl}" },
  "&:hover::before, &:focus-visible::before": { opacity: 1 },
  "&[data-side=top], &[data-side=bottom]": { left: "14px", right: "14px", h: "20px", cursor: "ns-resize", _before: { w: "34px", h: "5px" } },
  "&[data-side=left], &[data-side=right]": { top: "14px", bottom: "14px", w: "20px", cursor: "ew-resize", _before: { w: "5px", h: "34px" } },
  "&[data-side=top]": { top: "-10px" },
  "&[data-side=bottom]": { bottom: "-10px" },
  "&[data-side=left]": { left: "-10px" },
  "&[data-side=right]": { right: "-10px" },
  _focusVisible: { outline: "2px solid", outlineColor: "onStage.sky", outlineOffset: "0" },
});

/** Le misure stanno sulla pagina, al centro; la riga lascia passare il puntatore */
const sizeRow = css({
  position: "absolute",
  zIndex: 3,
  display: "flex",
  justifyContent: "center",
  pointerEvents: "none",
  "& > *": { pointerEvents: "auto" },
});

const sizeTag = css({
  display: "block",
  position: "relative",
  border: 0,
  borderRadius: "pill",
  px: "10px",
  py: "3px",
  bg: "card",
  color: "text",
  fontSize: "12px",
  lineHeight: 1.4,
  fontWeight: "semibold",
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  _after: { content: '""', position: "absolute", inset: "-8px 0" },
  transition: "background {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "ctl.secondaryHover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.secondaryActive" },
  _focusVisible: { outline: "2px solid", outlineColor: "onStage.sky", outlineOffset: "2px" },
});

const sizePopover = css({
  position: "absolute",
  bottom: "calc(100% + 10px)",
  "&[data-below]": { bottom: "auto", top: "calc(100% + 10px)" },
  left: "50%",
  transform: "translateX(-50%)",
  w: "250px",
  p: "14px 16px 6px",
  borderRadius: "card",
  bg: "popover.bg",
  boxShadow: "popover",
});

const measure = css({ display: "flex", flexDirection: "column", gap: "6px", minW: 0, fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" });
const wholeButton = css(textLink.raw(), { mt: "6px" });

const help = css({ display: "flex", flexShrink: 0, gap: "16px", color: "crop.help", fontSize: "13px", whiteSpace: "nowrap" });
const keyName = css({ color: "crop.key", fontWeight: "bold" });

// Il pannello nel testo delle tavole cp (15 px, interlinea 1,4)
const panelText = css({ fontSize: "15px", lineHeight: 1.4 });
const rowLabel = css({ fontSize: "14px", fontWeight: "editor.row" });

const ratioBlock = css({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  pt: "6px",
  pb: "14px",
  borderBottom: "1px solid {colors.rowDivider}",
  // La guida è larga quanto il pannello, le opzioni quanto il loro testo
  "& [role=group]": { alignSelf: "stretch" },
});

const turnRow = css({
  display: "flex",
  flexShrink: 0,
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  minH: "48px",
  borderBottom: "1px solid {colors.rowDivider}",
});
const turnButton = css(buttonSecondaryRaw, { w: "34px", h: "30px", minH: "30px", px: 0 });

const straightenBlock = css({ py: "12px", borderBottom: "1px solid {colors.rowDivider}" });
const angleValue = css({ fontWeight: "bold", fontVariantNumeric: "tabular-nums" });
const ticks = css({ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "muted", fontVariantNumeric: "tabular-nums" });

const sliderTrack = css({
  position: "relative",
  h: "24px",
  mt: "6px",
  borderRadius: "field",
  cursor: "pointer",
  touchAction: "none",
  "&[aria-disabled=true]": { cursor: "default" },
});
const sliderLine = css({ position: "absolute", left: 0, right: 0, top: "10px", h: "4px", borderRadius: "2px", bg: "ctl.rowTrack" });
const sliderFill = css({ position: "absolute", top: "10px", h: "4px", bg: "focusRing" });
const sliderThumb = css({
  position: "absolute",
  top: "3px",
  w: "18px",
  h: "18px",
  borderRadius: "50%",
  bg: "card",
  boxShadow: "0 0 0 3px {colors.focusRing}",
});

const backButton = css(textLink.raw(), { alignSelf: "flex-start", flexShrink: 0, minH: "38px", mt: "12px", gap: "8px", whiteSpace: "nowrap" });

export const footer = css({ display: "flex", flexShrink: 0, gap: "8px", pt: "14px", px: "18px", pb: "16px", borderTop: "1px solid {colors.divider}" });
export const cancelButton = css(buttonSecondaryRaw, { flex: 1, minH: "38px", px: "16px", fontSize: "14px" });
export const applyButton = css(buttonPrimaryRaw, { flex: 1.4, minH: "38px", px: "16px", fontSize: "14px" });
