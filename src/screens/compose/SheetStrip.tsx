// La colonna dei fogli (componi/stampa.html), come quella delle pagine dell'editor: le miniature vere, «Foglio» in
// fondo per aggiungerne uno. Passando su una miniatura compaiono la maniglia per spostarla e il pulsante per toglierla.
import { useCallback, useEffect, useRef } from "react";
import { GripVertical, Plus, X } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import { composeSheet } from "../../lib/composeSheet";
import { MAX_SHEETS, sheetSize, type CompositionSheet } from "../../lib/composition";
import type { Size } from "../../lib/crop";
import { noRepeat, onceAGesture } from "../../lib/gesture";
import type { PageMark } from "../../lib/printRun";
import type { CompositionState, OpenSource } from "../../lib/useComposition";
import { useDrawnImage } from "../../lib/usePageImage";
import { useReorder } from "../../lib/useReorder";
import { useSettled } from "../../lib/useSettled";
import { useVisible } from "../../lib/useVisible";
import { addButton, column, handleRaw, heading, pageList, isUnderway, MarkWord, pageNumber, PrintedBadge, row, thumb, thumbRing, THUMB_DPI, UnderwayBar } from "../editor/PageStrip";

export function SheetStrip({
  work,
  marks,
  ended,
}: {
  work: CompositionState;
  /** Durante e dopo la stampa i fogli non si cambiano: com'è andato ognuno, dal numero (da 1). null: si cambiano */
  marks: readonly [sheet: number, mark: PageMark][] | null;
  /** La stampa non va più avanti: niente barretta sul foglio a cui è arrivata */
  ended?: boolean;
}) {
  const markOf = new Map(marks ?? []);
  const { sheet: current, sources } = work;
  // Durante un gesto le miniature restano com'erano: si ridisegnano una volta, alla fine
  const composition = useSettled(work.composition, work.busy);
  const { sheets } = composition;
  const size = sheetSize(composition);
  const root = useRef<HTMLElement>(null);
  const { dragged, over, said, tell, rowProps, handleProps } = useReorder({
    order: sheets.map((s) => s.id),
    type: "application/x-printdesk-sheet",
    onMove: work.moveSheet,
    say: (_, from, to) => `Foglio ${from + 1} spostato al posto ${to + 1} di ${sheets.length}: ora è il foglio ${to + 1}.`,
  });
  // Il foglio scelto si vede sempre, anche appena aggiunto in fondo
  useEffect(() => {
    root.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [current.id]);

  const remove = (id: string, n: number) => {
    work.removeSheet(id);
    tell(`Foglio ${n} eliminato.`);
    // Il pulsante premuto se ne va: il fuoco passa al foglio che si guarda
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[aria-current="true"]')?.focus({ preventScroll: true }));
  };

  return (
    <section ref={root} aria-label="Fogli" className={column}>
      <h3 className={heading}>Fogli</h3>
      <ol className={pageList}>
        {sheets.map((sheet, i) => {
          const chosen = sheet.id === current.id;
          const several = sheets.length > 1 && !marks;
          const mark = markOf.get(i + 1);
          return (
            <li key={sheet.id} {...rowProps(sheet.id)} draggable={several} className={row} style={{ opacity: dragged === sheet.id ? 0.45 : 1 }}>
              <div className={frame}>
                <Thumb
                  sheet={sheet}
                  size={size}
                  sources={sources}
                  number={i + 1}
                  selected={chosen}
                  underway={!ended && isUnderway(mark)}
                  dropHere={over === sheet.id && dragged !== sheet.id}
                  onSelect={() => work.select(sheet.id)}
                />
                {several && (
                  <>
                    <button
                      type="button"
                      aria-label={`Elimina il foglio ${i + 1}`}
                      title="Elimina il foglio"
                      className={removeButton}
                      onClick={onceAGesture(() => remove(sheet.id, i + 1))}
                      onKeyDown={noRepeat}
                    >
                      <X size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      {...handleProps(sheet.id)}
                      aria-label={`Sposta il foglio ${i + 1}`}
                      aria-describedby="sheets-move-help"
                      className={moveButton}
                    >
                      <GripVertical size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </>
                )}
                {mark === "printed" && <PrintedBadge />}
              </div>
              <span className={pageNumber} style={{ color: token.var(chosen ? "colors.text" : "colors.muted"), fontWeight: chosen ? 600 : 400 }}>
                {i + 1}
                {mark && <MarkWord mark={mark} />}
              </span>
            </li>
          );
        })}
      </ol>
      <p id="sheets-move-help" hidden>
        Usa le frecce su e giù per spostarlo.
      </p>
      <p aria-live="polite" className={css({ srOnly: true })}>
        {said}
      </p>
      {!marks && (
        <button
          type="button"
          className={addButton}
          title={sheets.length >= MAX_SHEETS ? `Al massimo ${MAX_SHEETS} fogli` : "Aggiungi un foglio dopo questo"}
          disabled={sheets.length >= MAX_SHEETS}
          onClick={() => {
            work.addSheet();
            tell(`Foglio ${work.index + 2} aggiunto.`);
          }}
        >
          <Plus size={15} strokeWidth={2} aria-hidden="true" />
          Foglio
        </button>
      )}
    </section>
  );
}

function Thumb({
  sheet,
  size: { width, height },
  sources,
  number,
  selected,
  underway,
  dropHere,
  onSelect,
}: {
  sheet: CompositionSheet;
  size: Size;
  sources: ReadonlyMap<string, OpenSource>;
  number: number;
  selected: boolean;
  underway: boolean;
  dropHere: boolean;
  onSelect: () => void;
}) {
  const box = useRef<HTMLButtonElement>(null);
  const visible = useVisible(box);
  // I file di un foglio ci sono già quando ci arriva l'elemento: uno in più su un altro foglio non lo ridisegna
  const open = useRef(sources);
  open.current = sources;
  const draw = useCallback(
    (signal: AbortSignal) => {
      const docs = new Map([...open.current].map(([id, s]) => [id, s.doc]));
      return composeSheet(sheet, docs, { area: { x: 0, y: 0, width, height }, dpi: THUMB_DPI, quality: 0.8 }, signal);
    },
    [sheet, width, height],
  );
  const empty = sheet.elements.length === 0;
  const url = useDrawnImage(visible && !empty ? draw : null, { inQueue: true, gone: empty });
  return (
    <button
      ref={box}
      type="button"
      aria-label={`Mostra il foglio ${number}`}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={thumb}
      style={{ aspectRatio: String(width / height), boxShadow: thumbRing(selected, dropHere) }}
    >
      {url && <img src={url} alt="" draggable={false} className={css({ w: "100%", h: "100%", display: "block" })} />}
      {underway && <UnderwayBar />}
    </button>
  );
}

const frame = css({ position: "relative" });
// Si vedono passando sulla miniatura, o arrivandoci con Tab
const hoverRaw = css.raw(handleRaw, {
  opacity: 0,
  transition: "opacity {durations.ctl} {easings.ctl}, background {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  "div:hover > &, div:focus-within > &": { opacity: 1 },
});
const moveButton = css(hoverRaw);
const removeButton = css(hoverRaw, { right: "auto", left: "2px", cursor: "pointer" });
