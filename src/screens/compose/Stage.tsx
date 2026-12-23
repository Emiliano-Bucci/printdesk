// Il foglio che si guarda, al centro: sopra Aggiungi, Annulla e Ripeti, sotto quale foglio è e lo zoom. Gli elementi
// stanno al loro posto in millimetri, con il bordo che la stampante non raggiunge disegnato sopra.
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  BringToFront,
  Copy,
  Crop,
  Redo2,
  RotateCcw,
  RotateCw,
  SendToBack,
  Trash,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { css } from "../../../styled-system/css";
import { Band } from "../../components/Band";
import { Popover } from "../../components/Reveal";
import {
  bringAllInside,
  bringInside,
  bounds,
  isOutside,
  outside,
  removeElement,
  replaceElement,
  sheetSize,
  stepBackward,
  stepForward,
  turnQuarter,
  type AreaOf,
  type Composition,
  type Placed,
} from "../../lib/composition";
import type { Rect } from "../../lib/crop";
import { uncropped } from "../../lib/elementCrop";
import type { CompositionState, OpenSource } from "../../lib/useComposition";
import { formatTenths } from "../../lib/mm";
import { useSettled } from "../../lib/useSettled";
import { plural } from "../../lib/words";
import { dividerRaw, footer, stageColumnRaw, toolButtonRaw } from "../editor/Preview";
import { useZoom, ZoomButtons } from "../editor/Zoom";
import { CropLayer } from "./CropLayer";
import { AddMenu, type AddFrom } from "./AddMenu";
import { EmptySheet } from "./EmptySheet";
import { ElementPicture } from "./ElementPicture";
import { OutsideHatch, placedStyle, Selection } from "./Selection";
import { useSheetGestures, type SheetGestures } from "./useSheetGestures";
import { useSheetKeys } from "./useSheetKeys";

/** Lo spazio intorno al foglio: ai lati quello dell'editor, sopra e sotto anche quello della fascia */
const ROOM = { width: 64, height: 107 };

/** Quanto sporge la maniglia per girare, sopra l'elemento */
const ROTATE_REACH = 46;

interface Props {
  work: CompositionState;
  /** Dove la stampante arriva, foglio per foglio; null finché non si sa */
  areaOf: AreaOf | null;
  /** Da dove si prende quello che va sul foglio */
  from: AddFrom;
  /** «Aggiungi» e il foglio: dove torna il fuoco chiudendo una finestra */
  addRef: RefObject<HTMLButtonElement | null>;
  surface: RefObject<HTMLDivElement | null>;
  /** Trascinando un angolo le proporzioni restano */
  locked: boolean;
  undo: (() => void) | null;
  redo: (() => void) | null;
  /** L'ultimo salvataggio non è riuscito */
  unsaved: { text: string; onRetry: () => void } | null;
  /** Durante e dopo la stampa il foglio si guarda e basta: a che punto è, al posto di quanti elementi ha */
  printing?: string;
}

export function Stage({ work, areaOf, from, addRef, surface, locked, undo, redo, unsaved, printing }: Props) {
  const { composition, sheet, index, sources, chosen, busy, cropping } = work;
  const still = printing !== undefined;
  const area = areaOf?.(index) ?? null;
  const stage = useRef<HTMLDivElement>(null);
  const size = sheetSize(composition);
  const view = useZoom(stage, size, { room: ROOM });
  const { scale } = view;
  const { elements } = sheet;
  const gestures = useSheetGestures(work, surface, { scale, area, locked });
  // Tolto l'elemento, il suo pulsante non c'è più: il fuoco resta sul foglio
  const focusSheet = () => surface.current?.focus({ preventScroll: true });
  const [said, setSaid] = useState("");
  const remove = (e: Placed) => {
    work.edit((c) => removeElement(c, e.id));
    setSaid(`${names.get(e.id)} eliminato dal foglio.`);
    focusSheet();
  };
  const names = elementNames(elements, sources);
  useSheetKeys({ work, gestures, undo, redo, onRemove: remove });
  // Finito il ritaglio il fuoco torna sull'elemento: la cornice e il pannello che lo avevano non ci sono più
  const cropped = useRef<string | null>(null);
  useLayoutEffect(() => {
    const was = cropped.current;
    cropped.current = cropping?.element.id ?? null;
    if (was && !cropping && chosen?.id === was) surface.current?.querySelector<HTMLElement>("[data-element][aria-pressed=true]")?.focus({ preventScroll: true });
  }, [cropping, chosen, surface]);
  // Durante un gesto la fascia non va e viene: si guarda com'era prima, e si aggiorna alla fine
  const calm = useSettled({ composition, chosen }, busy);
  const out = areaOf && !still && !cropping ? outsideNews(calm.composition, calm.chosen, area, areaOf, (e) => sources.get(e.source)?.file.name ?? "") : null;
  const bringBack = () => {
    if (out) work.edit(out.bring);
    focusSheet();
  };
  // La fascia non copre le maniglie dell'elemento che esce in alto: passa in fondo
  const handlesTop = calm.chosen ? bounds(calm.chosen).y * scale - ROTATE_REACH : 0;
  const low = !work.error && !unsaved && !!calm.chosen && handlesTop < 0 && (bounds(calm.chosen).y + bounds(calm.chosen).height) * scale < size.height * scale - ROTATE_REACH;
  const hint = cropping ? CROP_HINT : gestures.active?.kind === "rotate" ? ROTATE_HINT : chosen && !gestures.active && !out ? (chosen.crop ? CROPPED_HINT : CHOSEN_HINT) : null;

  return (
    <section aria-label="Foglio" className={center}>
      <div role="toolbar" aria-label="Il foglio" inert={still} className={tools} style={{ visibility: still ? "hidden" : undefined }}>
        <AddMenu from={from} opening={work.opening} disabled={!!cropping} button={addRef} />
        <span aria-hidden="true" className={separator} />
        <button type="button" className={stepButton} aria-label="Annulla" title="Annulla" disabled={!undo} onClick={() => undo?.()}>
          <Undo2 size={16} strokeWidth={2} aria-hidden="true" />
        </button>
        <button type="button" className={stepButton} aria-label="Ripeti" title="Ripeti" disabled={!redo} onClick={() => redo?.()}>
          <Redo2 size={16} strokeWidth={2} aria-hidden="true" />
        </button>
        {chosen && <ElementTools work={work} element={chosen} onRemove={remove} onDone={focusSheet} />}
      </div>

      <div className={css({ position: "relative", flex: 1, minH: 0, alignSelf: "stretch", display: "flex" })}>
        <div
          ref={stage}
          className={table}
          // Se il foglio ci sta tutto non si scorre: un elemento che esce non deve far comparire le barre
          style={{ overflow: view.fitted ? "clip" : "auto" }}
          onPointerDown={(e) => {
            // Un clic fuori dagli elementi; un campo che si stava scrivendo vale lo stesso
            // Ritagliando, un clic fuori non chiude: si applica o si annulla
            if (e.button !== 0 || e.ctrlKey || cropping) return;
            // Sulle barre di scorrimento si scorre soltanto
            const box = e.currentTarget.getBoundingClientRect();
            if (e.clientX - box.left >= e.currentTarget.clientWidth || e.clientY - box.top >= e.currentTarget.clientHeight) return;
            (document.activeElement as HTMLElement | null)?.blur();
            work.choose(null);
          }}
        >
          <div ref={surface} data-sheet role="group" aria-label={`Foglio ${index + 1}`} inert={still} tabIndex={-1} className={paper} style={{ width: size.width * scale, height: size.height * scale }}>
            <div className={css({ position: "absolute", inset: 0, overflow: "hidden", isolation: "isolate" })}>
              {elements.map((e) => (
                // Quello che si ritaglia si vede intero, e sopra gli altri
                <Element key={e.id} element={e.id === cropping?.element.id ? uncropped(cropping.element) : e} raised={e.id === cropping?.element.id} source={sources.get(e.source)} scale={scale} busy={busy} />
              ))}
            </div>
            {area && <Margins area={area} width={size.width} height={size.height} scale={scale} />}
            {!still && !cropping && elements.map((e) => (
              <ElementButton
                key={e.id}
                element={e}
                name={names.get(e.id) ?? ""}
                chosen={e.id === chosen?.id}
                scale={scale}
                gestures={gestures}
                onChoose={() => work.choose(e.id)}
                onCrop={() => work.startCrop(e.id)}
              />
            ))}
            {area && !cropping && <OutsideHatch elements={elements.filter((e) => isOutside(e, area))} area={area} scale={scale} />}
            {/* Sfuma soltanto: il posto non passa dalla molla, così trascinando segue il mouse. Da un elemento all'altro
                passa subito, e con un altro foglio se ne va */}
            <Popover key={sheet.id} open={!!chosen && !cropping} from="still" data-selection className={selectionLayer}>
              {chosen && <Selection element={chosen} scale={scale} sheet={size} gestures={gestures} />}
            </Popover>
            <Popover key={`crop-${sheet.id}`} open={!!cropping} from="still" data-crop-layer className={selectionLayer}>
              {cropping && <CropLayer cropping={cropping} name={names.get(cropping.element.id) ?? ""} scale={scale} gestures={gestures} onEdit={work.editCrop} />}
            </Popover>
            {elements.length === 0 && !still && <EmptySheet opening={work.opening} from={from} />}
          </div>
        </div>
        {/* Sopra il foglio, nello spazio libero: comparendo non lo sposta e non lo rimpicciolisce */}
        <Popover open={!!work.error || !!unsaved || !!out} className={low ? noticeLow : notice}>
          {work.error ? (
            <Band
              compact
              tone="rosso"
              title="Non l'ho messo sul foglio"
              text={work.error}
              secondary={[{ label: "Ho capito", onClick: work.dismissError }]}
            />
          ) : unsaved ? (
            <Band
              compact
              tone="rosso"
              title="Non ho salvato in Documenti"
              text={`${unsaved.text} Riprovo alla prossima modifica.`}
              secondary={[{ label: "Riprova", onClick: unsaved.onRetry }]}
            />
          ) : (
            out && (
              <Band
                compact
                announce
                tone="ambra"
                icon={TriangleAlert}
                title={out.title}
                text={out.text}
                secondary={[{ label: "Riporta dentro", onClick: bringBack }]}
              />
            )
          )}
        </Popover>
      </div>

      <div className={footer}>
        <span>
          {printing ?? hint ?? `Foglio ${index + 1} di ${composition.sheets.length}${elements.length > 0 ? `, ${plural(elements.length, "elemento", "elementi")}` : ""}`}
        </span>
        <ZoomButtons view={view} />
      </div>
      <p aria-live="polite" className={css({ srOnly: true })}>
        {said}
      </p>
    </section>
  );
}

const CROPPED_HINT = "Doppio clic per ritagliare, Canc per eliminare";
const CROP_HINT = (
  <>
    Trascina i bordi per tagliare, la foto per spostarla. <b className={css({ color: "text" })}>↩</b> applica, <b className={css({ color: "text" })}>esc</b> annulla
  </>
);
const CHOSEN_HINT = "Frecce per spostare, Canc per eliminare";
const ROTATE_HINT = "Tieni premuto Maiuscole per girare di 15° alla volta";

interface OutsideNews {
  title: string;
  text: string;
  bring: (c: Composition) => Composition;
}

/** "a", "a e b", "a, b e c" */
const listed = (words: readonly (string | number)[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} e ${words[words.length - 1]}` : `${words[0]}`;

/** Che cosa non si stampa: dell'elemento scelto si dice il nome e di quanto esce, se no quanti sono e dove; null se niente esce */
function outsideNews(
  c: Composition,
  chosen: Placed | null,
  /** L'area del foglio che si guarda, dove sta l'elemento scelto */
  area: Rect | null,
  areaOf: AreaOf,
  nameOf: (e: Placed) => string,
): OutsideNews | null {
  if (chosen && area && isOutside(chosen, area)) {
    const o = outside(chosen, area);
    const sides = ([[o.left, "a sinistra"], [o.top, "in alto"], [o.right, "a destra"], [o.bottom, "in basso"]] as const)
      .filter(([mm]) => mm > 0)
      // Un decimo almeno: "0 mm" direbbe che non esce
      .map(([mm, where]) => `${formatTenths(Math.max(mm, 0.1))} mm ${where}`);
    return {
      title: `Una parte di ${nameOf(chosen)} non si stampa`,
      text: `Esce di ${listed(sides)}, dove la stampante non arriva.`,
      bring: (now) => replaceElement(now, chosen.id, (e) => bringInside(e, area)),
    };
  }
  const counts = c.sheets.map((s, i) => s.elements.filter((e) => isOutside(e, areaOf(i))).length);
  const total = counts.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const on = counts.flatMap((n, i) => (n ? [i + 1] : []));
  const where = c.sheets.length > 1 ? `, ${on.length > 1 ? "sui fogli" : "sul foglio"} ${listed(on)}` : "";
  return {
    title: total === 1 ? "Una parte di un elemento non si stampa" : `Una parte di ${total} elementi non si stampa`,
    text: `Esce dove la stampante non arriva${where}.`,
    bring: (now) => bringAllInside(now, areaOf),
  };
}

/** I comandi dell'elemento scelto, nella barra */
function ElementTools({
  work,
  element,
  onRemove,
  onDone,
}: {
  work: CompositionState;
  element: Placed;
  onRemove: (e: Placed) => void;
  /** Il pulsante premuto si spegne: il fuoco va altrove */
  onDone: () => void;
}) {
  const { id } = element;
  const { elements } = work.sheet;
  const { cropping } = work;
  const at = elements.findIndex((e) => e.id === id);
  const tools: { label: string; icon: LucideIcon; disabled?: boolean; run: () => void }[] = [
    { label: "Gira a sinistra di 90°", icon: RotateCcw, run: () => work.edit((c) => replaceElement(c, id, (e) => turnQuarter(e, -1))) },
    { label: "Gira a destra di 90°", icon: RotateCw, run: () => work.edit((c) => replaceElement(c, id, (e) => turnQuarter(e, 1))) },
    { label: "Porta avanti", icon: BringToFront, disabled: at === elements.length - 1, run: () => { work.edit((c) => stepForward(c, id)); if (at + 1 === elements.length - 1) onDone(); } },
    { label: "Porta dietro", icon: SendToBack, disabled: at === 0, run: () => { work.edit((c) => stepBackward(c, id)); if (at === 1) onDone(); } },
    { label: "Duplica", icon: Copy, run: () => work.duplicate(id) },
    { label: "Elimina", icon: Trash, run: () => onRemove(element) },
  ];
  return (
    <>
      <span aria-hidden="true" className={separator} />
      <button
        type="button"
        className={cropButton}
        aria-label="Ritaglia"
        title="Ritaglia"
        aria-pressed={!!cropping}
        onClick={() => (cropping ? work.endCrop(true) : work.startCrop(id))}
      >
        <Crop size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      {tools.map(({ label, icon: Icon, disabled, run }) => (
        <button key={label} type="button" className={stepButton} aria-label={label} title={label} disabled={disabled || !!cropping} onClick={run}>
          <Icon size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      ))}
    </>
  );
}

const elementName = (e: Placed, source: OpenSource | undefined) => {
  const name = source?.file.name ?? "";
  return source && source.doc.pages > 1 ? `${name}, pagina ${e.page}` : name;
};

/** Il nome di ogni elemento del foglio; più copie della stessa pagina si distinguono con un numero */
function elementNames(elements: readonly Placed[], sources: CompositionState["sources"]): Map<string, string> {
  const plain = elements.map((e) => elementName(e, sources.get(e.source)));
  return new Map(
    elements.map((e, i) => {
      const same = plain.filter((n) => n === plain[i]).length;
      const nth = plain.slice(0, i + 1).filter((n) => n === plain[i]).length;
      return [e.id, same > 1 ? `${plain[i]}, ${nth} di ${same}` : plain[i]];
    }),
  );
}

/** L'immagine di un elemento al suo posto, larga e alta in millimetri, girata intorno al centro */
function Element({ element: e, raised, source, scale, busy }: { element: Placed; raised: boolean; source: OpenSource | undefined; scale: number; busy: boolean }) {
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  // Ridimensionando, l'immagine si allarga: si ridisegna più fitta alla fine del gesto
  const longSide = useSettled(Math.max(e.width, e.height) * scale * dpr, busy);
  return <ElementPicture element={e} doc={source?.doc} longSide={longSide} label={elementName(e, source)} style={{ position: "absolute", zIndex: raised ? 1 : undefined, ...placedStyle(e, scale) }} />;
}

/** Dove si prende un elemento, con il mouse o arrivandoci con Tab: sta sopra tutte le immagini, nello stesso ordine */
function ElementButton({
  element: e,
  name,
  chosen,
  scale,
  gestures,
  onChoose,
  onCrop,
}: {
  element: Placed;
  name: string;
  chosen: boolean;
  scale: number;
  gestures: SheetGestures;
  onChoose: () => void;
  onCrop: () => void;
}) {
  return (
    <button
      type="button"
      data-element
      aria-label={`Scegli ${name}`}
      aria-pressed={chosen}
      // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
      tabIndex={0}
      className={grabArea}
      style={placedStyle(e, scale)}
      onFocus={onChoose}
      onClick={onChoose}
      onDoubleClick={onCrop}
      {...gestures.grab(e, { kind: "move" })}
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
const separator = css(dividerRaw, { mx: "6px" });
const stepButton = css(toolButtonRaw, { h: "34px", _disabled: { color: "text", opacity: 0.4 } });
const cropButton = css(toolButtonRaw, {
  h: "34px",
  "&[aria-pressed=true]": { bg: "primary", color: "onPrimary", "&:hover:enabled": { bg: "primaryHover", color: "onPrimary" }, "&:active:enabled": { bg: "ctl.primaryActive", color: "onPrimary" } },
});
const table = css({ flex: 1, minW: 0, display: "flex", p: "32px" });
// Il fuoco si vede dal bordo della scelta, che arriva con lui; tolta la scelta con Esc, dal suo anello
const grabArea = css({ position: "absolute", p: 0, border: 0, bg: "transparent", cursor: "move", touchAction: "none", _focusVisible: { outlineColor: "compose.select" }, "&[aria-pressed=true]:focus-visible": { outline: "none" } });
const paper = css({ position: "relative", m: "auto", flexShrink: 0, bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet", outline: "none" });
const veil = css({ position: "absolute", inset: 0, borderStyle: "solid", borderColor: "compose.margin", pointerEvents: "none" });
const reach = css({ position: "absolute", border: "1px dashed {colors.compose.dash}", pointerEvents: "none" });
// Sopra il tratteggio, e senza coprire gli elementi: si prendono solo le maniglie
const selectionLayer = css({ position: "absolute", inset: 0, zIndex: 2, pointerEvents: "none" });
const noticeRaw = css.raw({ position: "absolute", left: 0, right: 0, zIndex: 3 });
const notice = css(noticeRaw, { top: 0 });
const noticeLow = css(noticeRaw, { bottom: 0 });
