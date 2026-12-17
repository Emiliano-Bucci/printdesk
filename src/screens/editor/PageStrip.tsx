// La colonna delle pagine (design/proposte-ux/b2-editor-stampa.html): le
// miniature vere, una casella per togliere una pagina dalla stampa, e il
// riordino trascinando o con le frecce sulla maniglia. Durante la stampa la
// casella lascia il posto a com'è andata ogni pagina. In modalità scansione
// (lotto 4) le pagine si riordinano e basta, e in fondo c'è la pagina in corso.
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { CircleAlert, GripVertical, Plus } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import type { PageList } from "../../lib/pageRange";
import type { PageMark } from "../../lib/printRun";
import type { Fit, PageDocument, SheetOptions } from "../../lib/pages";
import { usePageImage } from "../../lib/usePageImage";
import { Spinner } from "../../ui";
import { Sweep } from "./panels/ScanPanel";

const MARK_WORDS: Record<PageMark, string> = { printed: "stampata", printing: "in stampa", waiting: "in attesa", todo: "da stampare" };

/** Risoluzione delle miniature: un foglio A4 largo 100 px circa */
const THUMB_DPI = 14;
/** Il tipo del trascinamento interno: un file trascinato porta "Files", e lo prende la finestra */
const DRAG_TYPE = "application/x-printdesk-page";

interface Props {
  doc: PageDocument | null;
  list: PageList | null;
  sheet: Pick<SheetOptions, "widthHmm" | "heightHmm"> | null;
  fit: Fit;
  turns: Readonly<Record<number, number>>;
  /** La pagina nell'anteprima */
  current: number | null;
  onSelect: (page: number) => void;
  onToggle: (page: number) => void;
  onMove: (page: number, to: number) => void;
  /** Durante la stampa: le pagine della stampa, nel suo ordine, con com'è andata ognuna.
   *  Un elenco vuoto: la colonna si guarda e basta (il foglio di prova). null: si cambia */
  marks: readonly [number, PageMark][] | null;
  onAdd: () => void;
  adding: boolean;
  addError: string | null;
  /**
   * La modalità scansione: niente caselle né "Aggiungi un file" (le pagine
   * arrivano dallo scanner), e `pending`, la pagina in corso, dopo le altre
   */
  scan?: { pending: number | null };
}

const LAST_PAGE = "Almeno una pagina va stampata";

export function PageStrip({ doc, list, sheet, fit, turns, current, onSelect, onToggle, onMove, marks, onAdd, adding, addError, scan }: Props) {
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  // Spostata con la tastiera, la maniglia resta a fuoco nel posto nuovo
  const refocus = useRef<number | null>(null);
  const handles = useRef(new Map<number, HTMLButtonElement>());
  useEffect(() => {
    if (refocus.current === null) return;
    handles.current.get(refocus.current)?.focus();
    refocus.current = null;
  });

  const order = list?.order ?? [];
  // L'ultima pagina rimasta non si toglie: la casella lo dice, invece di non rispondere
  const onCount = order.length - (list?.off.size ?? 0);
  const markOf = new Map(marks ?? []);
  const shown = marks?.length ? marks.map(([p]) => p) : order;

  const move = (page: number, to: number) => {
    const max = order.length - 1;
    const dest = Math.max(0, Math.min(max, to));
    const from = order.indexOf(page);
    if (dest === from) return;
    onMove(page, dest);
    // Lasciata su un'altra pagina finisce dopo, se scendeva, o prima, se saliva: lo si dice
    const next = order[dest];
    const where = next === undefined ? "" : dest > from ? `, dopo la pagina ${next}` : `, prima della pagina ${next}`;
    setSaid(`Pagina ${page} spostata al posto ${dest + 1} di ${order.length}${where}.`);
  };

  const onKey = (page: number, e: KeyboardEvent) => {
    const at = order.indexOf(page);
    const to =
      e.key === "ArrowUp" ? at - 1 : e.key === "ArrowDown" ? at + 1 : e.key === "Home" ? 0 : e.key === "End" ? order.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    refocus.current = page;
    move(page, to);
  };

  const drop = (page: number, e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const from = Number(e.dataTransfer.getData(DRAG_TYPE) || dragged);
    if (from && from !== page) move(from, order.indexOf(page));
    setDragged(null);
  };

  return (
    <section
      aria-label="Pagine"
      className={css({
        display: "flex",
        flexDirection: "column",
        minH: 0,
        bg: "card",
        borderRight: "1px solid {colors.divider}",
      })}
    >
      <h3 className={css(labelRaw, { px: "18px", pt: "18px", pb: "4px" })}>Pagine</h3>
      <ol className={css({ listStyle: "none", m: 0, px: "14px", pt: "6px", pb: "14px", flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "14px" })}>
        {shown.map((page) => {
          const on = !list?.off.has(page);
          const mark = markOf.get(page);
          return (
            <li
              key={page}
              draggable={!marks}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_TYPE, String(page));
                e.dataTransfer.effectAllowed = "move";
                setDragged(page);
              }}
              onDragEnd={() => {
                setDragged(null);
                setOver(null);
              }}
              onDragOver={(e) => {
                if (dragged === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setOver(page);
              }}
              onDragLeave={() => setOver((o) => (o === page ? null : o))}
              onDrop={(e) => drop(page, e)}
              className={css({ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" })}
              style={{ opacity: dragged === page ? 0.45 : 1 }}
            >
              <div className={css({ position: "relative" })}>
                <Thumb
                  doc={doc}
                  page={page}
                  sheet={sheet}
                  fit={fit}
                  turns={turns[page]}
                  selected={current === page}
                  dimmed={!on && !marks}
                  alert={mark === "waiting"}
                  dropHere={over === page && dragged !== page}
                  onSelect={() => onSelect(page)}
                />
                {!marks && (
                  <>
                    {!scan && (
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={on && onCount <= 1}
                        title={on && onCount <= 1 ? LAST_PAGE : undefined}
                        aria-describedby={on && onCount <= 1 ? "strip-last-page" : undefined}
                        onChange={() => onToggle(page)}
                        aria-label={`Stampa la pagina ${page}`}
                        className={checkbox}
                      />
                    )}
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) handles.current.set(page, el);
                        else handles.current.delete(page);
                      }}
                      aria-label={`Sposta la pagina ${page}`}
                      aria-describedby="strip-move-help"
                      className={handle}
                      onKeyDown={(e) => onKey(page, e)}
                    >
                      <GripVertical size={16} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </>
                )}
                {mark === "printed" && <span className={printedBadge} aria-hidden="true" />}
              </div>
              <span
                className={css({ alignSelf: "stretch", fontSize: "13px", display: "flex", justifyContent: "center", alignItems: "center", gap: "4px" })}
                style={{ color: token.var(mark === "waiting" ? "colors.error" : "colors.muted") }}
              >
                {mark === "waiting" && <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />}
                {page}
                {mark ? ` · ${MARK_WORDS[mark]}` : on ? "" : " · esclusa"}
              </span>
            </li>
          );
        })}
        {scan?.pending != null && (
          <li className={css({ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" })}>
            {/* Il foglio vuoto della pagina che lo scanner sta leggendo, con la riga di luce */}
            <div
              aria-hidden="true"
              className={css({ position: "relative", w: "100px", borderRadius: "4px", overflow: "hidden", bg: "paper" })}
              style={{ aspectRatio: String(sheet ? sheet.widthHmm / sheet.heightHmm : 210 / 297), boxShadow: `0 0 0 3px ${token.var("colors.primary")}` }}
            >
              <Sweep />
            </div>
            <span className={css({ alignSelf: "stretch", fontSize: "13px", textAlign: "center", color: "muted" })}>{`${scan.pending} · in corso`}</span>
          </li>
        )}
      </ol>
      <p id="strip-last-page" hidden>
        {LAST_PAGE}
      </p>
      <p id="strip-move-help" hidden>
        Usa le frecce su e giù per spostarla.
      </p>
      <p aria-live="polite" className={css({ srOnly: true })}>
        {said}
      </p>
      {!marks && !scan && (
        <div className={css({ px: "14px", pb: "14px", display: "flex", flexDirection: "column", gap: "6px" })}>
          {addError && (
            <span role="alert" className={css({ fontSize: "12px", color: "error", lineHeight: 1.35 })}>
              {addError}
            </span>
          )}
          <button type="button" className={addButton} onClick={onAdd} disabled={!list || adding}>
            {adding ? <Spinner size={16} /> : <Plus size={18} strokeWidth={2} aria-hidden="true" />}
            <span className={css({ display: "flex", flexDirection: "column", lineHeight: 1.25 })}>
              <strong>Aggiungi</strong>
              <span className={css({ fontWeight: "normal" })}>un file</span>
            </span>
          </button>
        </div>
      )}
    </section>
  );
}

function Thumb({
  doc,
  page,
  sheet,
  fit,
  turns,
  selected,
  dimmed,
  alert,
  dropHere,
  onSelect,
}: {
  doc: PageDocument | null;
  page: number;
  sheet: Props["sheet"];
  fit: Fit;
  turns: number | undefined;
  selected: boolean;
  dimmed: boolean;
  alert: boolean;
  dropHere: boolean;
  onSelect: () => void;
}) {
  const box = useRef<HTMLButtonElement>(null);
  const visible = useVisible(box);
  const url = usePageImage({ doc, page, sheet, look: { fit, turns }, dpi: THUMB_DPI, inQueue: true, enabled: visible });
  const ratio = sheet ? sheet.widthHmm / sheet.heightHmm : 210 / 297;
  return (
    <button
      ref={box}
      type="button"
      aria-label={`Mostra la pagina ${page}`}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={thumb}
      style={{
        aspectRatio: String(ratio),
        opacity: dimmed ? 0.5 : 1,
        boxShadow: alert
          ? `0 0 0 3px ${token.var("colors.error")}`
          : selected
            ? `0 0 0 3px ${token.var("colors.primary")}`
            : dropHere
              ? `0 0 0 3px ${token.var("colors.softHover")}`
              : `0 0 0 1px ${token.var("colors.paper.edge")}`,
      }}
    >
      {url && <img src={url} alt="" draggable={false} className={css({ w: "100%", h: "100%", display: "block", objectFit: "contain" })} />}
    </button>
  );
}

/** L'elemento è nella colonna visibile: le miniature lontane si disegnano quando ci si arriva */
function useVisible(ref: React.RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setVisible(true);
        io.disconnect();
      }
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible;
}

const labelRaw = css.raw({
  fontSize: "13px",
  fontWeight: "semibold",
  letterSpacing: "label",
  textTransform: "uppercase",
  color: "muted",
  m: 0,
});

const thumb = css({
  display: "block",
  w: "100px",
  p: 0,
  border: 0,
  borderRadius: "4px",
  overflow: "hidden",
  bg: "paper",
  cursor: "pointer",
  transition: "box-shadow .15s, opacity .15s",
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "4px" },
});

const checkbox = css({
  position: "absolute",
  top: "6px",
  left: "6px",
  w: "22px",
  h: "22px",
  m: 0,
  accentColor: "primary",
  cursor: "pointer",
  _disabled: { cursor: "not-allowed" },
});

const handle = css({
  position: "absolute",
  top: "2px",
  right: "2px",
  w: "28px",
  h: "32px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: 0,
  borderRadius: "6px",
  bg: "transparent",
  color: "muted",
  cursor: "grab",
  _hover: { bg: "zone" },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", bg: "zone" },
});

const printedBadge = css({
  position: "absolute",
  top: "6px",
  left: "6px",
  w: "22px",
  h: "22px",
  borderRadius: "50%",
  bg: "primary",
  // La spunta disegnata col bordo: niente icona da allineare
  _after: {
    content: '""',
    position: "absolute",
    left: "8px",
    top: "4px",
    w: "5px",
    h: "10px",
    borderRight: "2.5px solid {colors.onPrimary}",
    borderBottom: "2.5px solid {colors.onPrimary}",
    transform: "rotate(45deg)",
  },
});

const addButton = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  minH: "56px",
  border: "2px dashed",
  borderColor: "fieldBorder",
  borderRadius: "14px",
  bg: "transparent",
  color: "primary",
  fontSize: "13px",
  _hover: { _enabled: { bg: "zone" } },
  _disabled: { opacity: 0.5 },
});
