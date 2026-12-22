// Il foglio che si guarda, al centro: sopra Aggiungi, Annulla e Ripeti, sotto quale foglio è e lo zoom. Gli elementi
// stanno al loro posto in millimetri, con il bordo che la stampante non raggiunge disegnato sopra.
import { useRef } from "react";
import { ChevronDown, Plus, Redo2, TriangleAlert, Undo2 } from "lucide-react";
import { css } from "../../../styled-system/css";
import { Band } from "../../components/Band";
import { Popover } from "../../components/Reveal";
import { bringAllInside, isOutside, sheetSize, type Composition, type Placed } from "../../lib/composition";
import type { Rect } from "../../lib/crop";
import type { CompositionState, OpenSource } from "../../lib/useComposition";
import { useElementImage } from "../../lib/useElementImage";
import { plural } from "../../lib/words";
import { buttonSecondaryRaw, Spinner } from "../../ui";
import { dividerRaw, footer, stageColumnRaw, toolButtonRaw } from "../editor/Preview";
import { useZoom, ZoomButtons } from "../editor/Zoom";
import { EmptySheet } from "./EmptySheet";

/** Lo spazio intorno al foglio: ai lati quello dell'editor, sopra e sotto anche quello della fascia */
const ROOM = { width: 64, height: 107 };

interface Props {
  work: CompositionState;
  /** Dove la stampante arriva; null finché non si sa */
  area: Rect | null;
  /** Apre la scelta di un file da mettere sul foglio */
  onPick: () => void;
  undo: (() => void) | null;
  redo: (() => void) | null;
}

export function Stage({ work, area, onPick, undo, redo }: Props) {
  const { composition, sheet, index, sources } = work;
  const stage = useRef<HTMLDivElement>(null);
  const size = sheetSize(composition);
  const view = useZoom(stage, size, { room: ROOM });
  const { scale } = view;
  const { elements } = sheet;
  const out = area ? outsideText(composition, area) : null;

  return (
    <section aria-label="Foglio" className={center}>
      <div role="toolbar" aria-label="Il foglio" className={tools}>
        <button type="button" className={addButton} disabled={work.opening} title="Aggiungi un file (⌘O)" onClick={onPick}>
          {work.opening ? <Spinner size={16} /> : <Plus size={16} strokeWidth={2} aria-hidden="true" />}
          Aggiungi
          <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
        </button>
        <span aria-hidden="true" className={separator} />
        <button type="button" className={stepButton} aria-label="Annulla" title="Annulla" disabled={!undo} onClick={() => undo?.()}>
          <Undo2 size={16} strokeWidth={2} aria-hidden="true" />
        </button>
        <button type="button" className={stepButton} aria-label="Ripeti" title="Ripeti" disabled={!redo} onClick={() => redo?.()}>
          <Redo2 size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <div className={css({ position: "relative", flex: 1, minH: 0, alignSelf: "stretch", display: "flex" })}>
        <div ref={stage} className={css({ flex: 1, minW: 0, overflow: "auto", display: "flex", p: "32px" })}>
          <div data-sheet className={paper} style={{ width: size.width * scale, height: size.height * scale }}>
            <div className={css({ position: "absolute", inset: 0, overflow: "hidden" })}>
              {elements.map((e) => (
                <Element key={e.id} element={e} source={sources.get(e.source)} scale={scale} />
              ))}
            </div>
            {area && <Margins area={area} width={size.width} height={size.height} scale={scale} />}
            {elements.length === 0 && <EmptySheet opening={work.opening} onFile={onPick} />}
          </div>
        </div>
        {/* Sopra il foglio, nello spazio libero: comparendo non lo sposta e non lo rimpicciolisce */}
        <Popover open={!!work.error || !!out} className={notice}>
          {work.error ? (
            <Band
              compact
              tone="rosso"
              title="Non l'ho messo sul foglio"
              text={work.error}
              secondary={[{ label: "Ho capito", onClick: work.dismissError }]}
            />
          ) : (
            out &&
            area && (
              <Band
                compact
                announce
                tone="ambra"
                icon={TriangleAlert}
                title={out.title}
                text={out.text}
                secondary={[{ label: "Riporta dentro", onClick: () => work.edit((c) => bringAllInside(c, area)) }]}
              />
            )
          )}
        </Popover>
      </div>

      <div className={footer}>
        <span>
          Foglio {index + 1} di {composition.sheets.length}
          {elements.length > 0 && `, ${plural(elements.length, "elemento", "elementi")}`}
        </span>
        <ZoomButtons view={view} />
      </div>
    </section>
  );
}

/** Quanti elementi escono dall'area stampabile, e su quali fogli se sono più di uno; null se nessuno */
function outsideText(c: Composition, area: Rect): { title: string; text: string } | null {
  const counts = c.sheets.map((s) => s.elements.filter((e) => isOutside(e, area)).length);
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const on = counts.flatMap((n, i) => (n ? [i + 1] : []));
  let where = "";
  if (c.sheets.length > 1) where = on.length > 1 ? `, sui fogli ${on.slice(0, -1).join(", ")} e ${on[on.length - 1]}` : `, sul foglio ${on[0]}`;
  return {
    title: total === 1 ? "Una parte di un elemento non si stampa" : `Una parte di ${total} elementi non si stampa`,
    text: `Esce dove la stampante non arriva${where}.`,
  };
}

/** Un elemento al suo posto: la sua immagine, larga e alta in millimetri, girata intorno al centro */
function Element({ element: e, source, scale }: { element: Placed; source: OpenSource | undefined; scale: number }) {
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  const image = useElementImage(source?.doc, e.page, Math.max(e.width, e.height) * scale * dpr, e.width / e.height);
  const name = source?.file.name ?? "";
  return (
    <canvas
      ref={image}
      width={0}
      height={0}
      role="img"
      aria-label={source && source.doc.pages > 1 ? `${name}, pagina ${e.page}` : name}
      className={css({ position: "absolute" })}
      style={{
        left: (e.cx - e.width / 2) * scale,
        top: (e.cy - e.height / 2) * scale,
        width: e.width * scale,
        height: e.height * scale,
        transform: e.angle ? `rotate(${e.angle}deg)` : undefined,
      }}
    />
  );
}

/** Il bordo che la stampante non raggiunge: velato, con il filo tratteggiato dove comincia l'area stampabile */
function Margins({ area, width, height, scale }: { area: Rect; width: number; height: number; scale: number }) {
  const sides = [area.y, width - area.x - area.width, height - area.y - area.height, area.x].map((mm) => `${Math.max(0, mm) * scale}px`);
  if (sides.every((px) => px === "0px")) return null;
  return (
    <>
      <span aria-hidden="true" className={veil} style={{ borderWidth: sides.join(" ") }} />
      <span aria-hidden="true" title="Fin qui arriva la stampante" className={reach} style={{ inset: sides.join(" ") }} />
    </>
  );
}

const center = css(stageColumnRaw, { gap: "10px", pt: "12px" });
const tools = css({ display: "flex", alignItems: "center", gap: "4px", h: "38px", flexShrink: 0 });
const addButton = css(buttonSecondaryRaw, { h: "34px", minH: "34px", px: "16px", fontSize: "14px" });
const separator = css(dividerRaw, { mx: "6px" });
const stepButton = css(toolButtonRaw, { h: "34px", _disabled: { color: "text", opacity: 0.4 } });
const paper = css({ position: "relative", m: "auto", flexShrink: 0, bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet" });
const veil = css({ position: "absolute", inset: 0, borderStyle: "solid", borderColor: "compose.margin", pointerEvents: "none" });
const reach = css({ position: "absolute", border: "1px dashed {colors.compose.dash}", pointerEvents: "none" });
const notice = css({ position: "absolute", top: 0, left: 0, right: 0, zIndex: 3 });
