// La colonna delle pagine (tavola cp/editor.html): le miniature vere, una
// casella per togliere una pagina dalla stampa (tolta resta sbiadita, «3
// esclusa»), il numero sotto, «Aggiungi» in fondo, e il riordino trascinando o
// con le frecce sulla maniglia. Durante la stampa la casella lascia il posto a
// com'è andata ogni pagina: la spunta verde su quelle uscite, la barretta su
// quella in corso, e la parola solo per chi usa il lettore di schermo. In modalità
// scansione le pagine si riordinano e basta, i numeri sono i posti nel PDF, in fondo c'è la pagina in corso,
// e finché non ce n'è nessuna la colonna dice che arrivano lì.
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Check, GripVertical, Plus } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import type { PageList } from "../../lib/pageRange";
import type { PageMark } from "../../lib/printRun";
import { Unfold } from "../../components/Reveal";
import type { Fit, PageDocument, SheetOptions } from "../../lib/pages";
import { usePageImage } from "../../lib/usePageImage";
import { buttonSecondaryRaw, checkboxRaw, Spinner } from "../../ui";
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
  /** La stampa non va più avanti (non riuscita o annullata): niente barretta sulla pagina a cui è arrivata */
  ended?: boolean;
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

export function PageStrip({ doc, list, sheet, fit, turns, current, onSelect, onToggle, onMove, marks, ended, onAdd, adding, addError, scan }: Props) {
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

  // In scansione il numero è il posto, come nel PDF che uscirà; altrove è la pagina del documento
  const numberOf = (page: number) => (scan ? order.indexOf(page) + 1 : page);

  const move = (page: number, to: number) => {
    const max = order.length - 1;
    const dest = Math.max(0, Math.min(max, to));
    const from = order.indexOf(page);
    if (dest === from) return;
    onMove(page, dest);
    // In scansione spostarla le cambia numero: si dice quello della maniglia prima e dopo
    if (scan) return setSaid(`Pagina ${from + 1} spostata al posto ${dest + 1} di ${order.length}: ora è la pagina ${dest + 1}.`);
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
    <section aria-label="Pagine" className={column}>
      <h3 className={heading}>Pagine</h3>
      {scan && !shown.length && scan.pending == null && <p className={emptyNote}>{SCAN_EMPTY}</p>}
      <ol className={pageList}>
        {shown.map((page) => {
          const on = !list?.off.has(page);
          const mark = markOf.get(page);
          const chosen = current === page;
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
              className={row}
              // Trascinata: sbiadita tutta. Tolta dalla stampa: solo la miniatura e la casella, il testo si legge
              style={{ opacity: dragged === page ? 0.45 : 1 }}
            >
              <div className={css({ position: "relative" })} style={{ opacity: !on && !marks && dragged !== page ? 0.45 : 1 }}>
                <Thumb
                  doc={doc}
                  page={page}
                  number={numberOf(page)}
                  sheet={sheet}
                  fit={fit}
                  turns={turns[page]}
                  selected={chosen}
                  underway={!ended && (mark === "printing" || mark === "waiting")}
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
                        className={pageBox}
                      />
                    )}
                    <button
                      type="button"
                      ref={(el) => {
                        if (el) handles.current.set(page, el);
                        else handles.current.delete(page);
                      }}
                      aria-label={`Sposta la pagina ${numberOf(page)}`}
                      aria-describedby="strip-move-help"
                      className={handle}
                      onKeyDown={(e) => onKey(page, e)}
                    >
                      <GripVertical size={14} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </>
                )}
                {mark === "printed" && (
                  <span className={printedBadge} aria-hidden="true">
                    <Check size={12} strokeWidth={2} />
                  </span>
                )}
              </div>
              <span
                className={pageNumber}
                style={{
                  color: token.var(chosen ? "colors.text" : "colors.muted"),
                  fontWeight: chosen ? 600 : 400,
                }}
              >
                {numberOf(page)}
                {mark ? (
                  <span className={css({ srOnly: true })}>{` · ${MARK_WORDS[mark]}`}</span>
                ) : on ? (
                  ""
                ) : (
                  // A schermo «3 esclusa»; il punto resta nel testo, per chi lo legge intero
                  <>
                    <span className={css({ display: "none" })}> ·</span> esclusa
                  </>
                )}
              </span>
            </li>
          );
        })}
        {scan?.pending != null && (
          <li className={row}>
            {/* Il foglio vuoto della pagina che lo scanner sta leggendo, con la riga di luce */}
            <div
              aria-hidden="true"
              className={css({ position: "relative", w: "76px", borderRadius: "sheet", overflow: "hidden", bg: "paper" })}
              style={{ aspectRatio: String(sheet ? sheet.widthHmm / sheet.heightHmm : 210 / 297), boxShadow: `0 0 0 2px ${token.var("colors.focusRing")}` }}
            >
              <Sweep />
            </div>
            <span className={pageNumber} style={{ color: token.var("colors.text"), fontWeight: 600 }}>
              {scan.pending}
              <span className={css({ srOnly: true })}> · in corso</span>
            </span>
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
        <div className={css({ alignSelf: "stretch", display: "flex", flexDirection: "column", gap: "6px" })}>
          <Unfold open={!!addError} gap={6}>
            <span role="alert" className={css({ display: "block", fontSize: "12px", color: "error", lineHeight: 1.35 })}>
              {addError}
            </span>
          </Unfold>
          <button type="button" className={addButton} title="Aggiungi un file in fondo" onClick={onAdd} disabled={!list || adding}>
            {adding ? <Spinner size={15} /> : <Plus size={15} strokeWidth={2} aria-hidden="true" />}
            Aggiungi
          </button>
        </div>
      )}
    </section>
  );
}

const SCAN_EMPTY = "Ogni pagina scansionata arriva qui. Le salvi tutte in un PDF.";

function Thumb({
  doc,
  page,
  number,
  sheet,
  fit,
  turns,
  selected,
  underway,
  dropHere,
  onSelect,
}: {
  doc: PageDocument | null;
  page: number;
  /** Il numero scritto sotto */
  number: number;
  sheet: Props["sheet"];
  fit: Fit;
  turns: number | undefined;
  selected: boolean;
  /** La pagina in corso: la barretta del primario in fondo alla miniatura */
  underway: boolean;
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
      aria-label={`Mostra la pagina ${number}`}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={thumb}
      style={{
        aspectRatio: String(ratio),
        // La pagina scelta ha l'anello di 2 px del colore della scelta, le altre il filo del foglio
        boxShadow: selected
          ? `0 0 0 2px ${token.var("colors.focusRing")}`
          : dropHere
            ? `0 0 0 2px ${token.var("colors.softHover")}`
            : `0 0 0 1px ${token.var("colors.editor.thumbLine")}`,
      }}
    >
      {url && <img src={url} alt="" draggable={false} className={css({ w: "100%", h: "100%", display: "block", objectFit: "contain" })} />}
      {underway && <span aria-hidden="true" className={underwayBar} />}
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

// La colonna della tavola cp/editor.html: larga 124 px (la griglia dell'editor),
// «Pagine» in alto a sinistra, le miniature al centro, «Aggiungi» in fondo
const column = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "14px",
  minW: 0,
  minH: 0,
  px: "12px",
  py: "16px",
  bg: "card",
  borderRight: "1px solid {colors.divider}",
  lineHeight: 1.4,
});

const heading = css({ alignSelf: "flex-start", m: 0, fontSize: "13px", fontWeight: "semibold", lineHeight: 1.4, color: "text" });

// Vicina al titolo quanto nella tavola cp/scansione: 12 px, non i 14 della colonna
const emptyNote = css({ alignSelf: "stretch", m: 0, mt: "-2px", fontSize: "12.5px", lineHeight: 1.4, color: "muted" });

// Scorre da bordo a bordo della colonna: gli anelli, il fuoco e le spunte delle miniature non si tagliano
const pageList = css({
  alignSelf: "stretch",
  flex: 1,
  minH: 0,
  overflowY: "auto",
  listStyle: "none",
  mx: "-12px",
  my: "-8px",
  px: "12px",
  py: "8px",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "14px",
});

// Larga quanto la colonna: un'etichetta che cambia durante la stampa non sposta la miniatura
const row = css({ alignSelf: "stretch", flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" });

const pageNumber = css({
  position: "relative",
  alignSelf: "stretch",
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  gap: "4px",
  fontSize: "13px",
  lineHeight: 1.4,
  fontVariantNumeric: "tabular-nums",
  // Su una riga sola: «3 esclusa» non va a capo e non sposta le pagine sotto
  whiteSpace: "nowrap",
});

const thumb = css({
  position: "relative",
  display: "block",
  w: "76px",
  p: 0,
  border: 0,
  borderRadius: "sheet",
  overflow: "hidden",
  bg: "paper",
  cursor: "pointer",
  transition: "box-shadow {durations.ctl} {easings.ctl}",
});

// La casella della tavola: 16 px nell'angolo della miniatura
const pageBox = css(checkboxRaw, {
  position: "absolute",
  top: "6px",
  left: "6px",
  w: "16px",
  h: "16px",
  borderRadius: "4px",
  backgroundSize: "11px",
  cursor: "pointer",
  // Sulla carta, che resta bianca anche al buio; spuntata è più chiara del
  // pulsante, come l'anello della pagina scelta (`--ink` di cp/editor-scuro.html)
  backgroundColor: "paper",
  "&:hover:enabled:not(:checked)": { boxShadow: "inset 0 0 0 1.5px {colors.editor.onThumb}" },
  "&:checked": { backgroundColor: "focusRing" },
  // L'ultima pagina rimasta non si toglie: resta spuntata, ma si vede che non risponde
  "&:checked:disabled": { backgroundColor: "focusRing", boxShadow: "none", opacity: 0.45 },
});

const handle = css({
  position: "absolute",
  top: "2px",
  right: "2px",
  w: "22px",
  h: "26px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: 0,
  borderRadius: "6px",
  bg: "transparent",
  color: "editor.onThumb",
  cursor: "grab",
  transition: "background {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  _hover: { bg: "zone", color: "muted" },
  _focusVisible: { bg: "zone", color: "muted" },
});

// La pagina uscita: il tondo verde con la spunta, a cavallo dell'angolo della miniatura
const printedBadge = css({
  position: "absolute",
  top: "-6px",
  right: "-6px",
  w: "20px",
  h: "20px",
  borderRadius: "50%",
  bg: "success",
  color: "onPrimary",
  display: "grid",
  placeItems: "center",
});

const underwayBar = css({ position: "absolute", inset: "auto 0 0 0", h: "3px", bg: "primary" });

// Il pulsante secondario piccolo della tavola (`.btn.s`, alto 34 px)
const addButton = css(buttonSecondaryRaw, { w: "100%", h: "34px", minH: "34px", px: "12px", fontSize: "13px" });
