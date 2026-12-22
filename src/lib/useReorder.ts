// Il riordino di una colonna di miniature, trascinandole o con le frecce sulla maniglia: le pagine dell'editor e i
// fogli da comporre.
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

interface Options<K> {
  order: readonly K[];
  /** Il tipo del trascinamento: un file trascinato porta "Files", e lo prende la finestra */
  type: string;
  /** L'elemento va al posto `to` (da 0) */
  onMove: (item: K, to: number) => void;
  /** Lo spostamento a parole, per il lettore di schermo */
  say: (item: K, from: number, to: number) => string;
}

export function useReorder<K extends string | number>({ order, type, onMove, say }: Options<K>) {
  const [dragged, setDragged] = useState<K | null>(null);
  const [over, setOver] = useState<K | null>(null);
  const [said, setSaid] = useState("");
  // Spostata con la tastiera, la maniglia resta a fuoco nel posto nuovo
  const refocus = useRef<K | null>(null);
  const handles = useRef(new Map<K, HTMLButtonElement>());
  useEffect(() => {
    if (refocus.current === null) return;
    handles.current.get(refocus.current)?.focus();
    refocus.current = null;
  });

  const move = (item: K, to: number) => {
    const dest = Math.max(0, Math.min(order.length - 1, to));
    const from = order.indexOf(item);
    if (dest === from) return;
    onMove(item, dest);
    setSaid(say(item, from, dest));
  };

  const onKey = (item: K, e: KeyboardEvent) => {
    const at = order.indexOf(item);
    const to = e.key === "ArrowUp" ? at - 1 : e.key === "ArrowDown" ? at + 1 : e.key === "Home" ? 0 : e.key === "End" ? order.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    refocus.current = item;
    move(item, to);
  };

  return {
    dragged,
    over,
    said,
    /** Dice un altro cambio della colonna: un elemento aggiunto o tolto */
    tell: setSaid,
    /** La riga di un elemento: si trascina, e ci si lascia sopra un altro */
    rowProps: (item: K) => ({
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.setData(type, String(item));
        e.dataTransfer.effectAllowed = "move";
        setDragged(item);
      },
      onDragEnd: () => {
        setDragged(null);
        setOver(null);
      },
      onDragOver: (e: DragEvent) => {
        if (dragged === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(item);
      },
      onDragLeave: () => setOver((o) => (o === item ? null : o)),
      onDrop: (e: DragEvent) => {
        e.preventDefault();
        setOver(null);
        if (dragged !== null && dragged !== item) move(dragged, order.indexOf(item));
        setDragged(null);
      },
    }),
    /** La maniglia: su, giù, Inizio e Fine */
    handleProps: (item: K) => ({
      ref: (el: HTMLButtonElement | null) => {
        if (el) handles.current.set(item, el);
        else handles.current.delete(item);
      },
      onKeyDown: (e: KeyboardEvent) => onKey(item, e),
    }),
  };
}
