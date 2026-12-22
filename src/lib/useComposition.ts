// La composizione aperta: i fogli con la loro storia, quale si guarda e i file da cui vengono gli elementi.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addElements,
  addSheet,
  duplicateElement,
  moveSheet,
  placeNew,
  removeSheet,
  startComposition,
  usedSources,
  type Composition,
  type CompositionSheet,
  type Placed,
} from "./composition";
import type { Rect } from "./crop";
import { adjustAll, canRedo, canUndo, change, closeGesture, redo, startHistory, undo, type History } from "./history";
import { openFiles, type FileDocument } from "./pages";

/** Il foglio finché la stampante non dice le sue carte */
const FIRST_PAPER: Composition["paper"] = { media: "iso_a4_210x297mm", width: 210, height: 297 };

export interface OpenSource {
  file: File;
  doc: FileDocument;
}

export interface CompositionState {
  composition: Composition;
  /** Il foglio che si guarda, e il suo posto (da 0) */
  sheet: CompositionSheet;
  index: number;
  sources: ReadonlyMap<string, OpenSource>;
  select: (sheetId: string) => void;
  /** L'elemento scelto, se sta sul foglio che si guarda */
  chosen: Placed | null;
  choose: (elementId: string | null) => void;
  /** Una copia, che diventa quella scelta */
  duplicate: (elementId: string) => void;
  /** Un cambio, che si può annullare; con `gesture` i cambi di fila sono un passo solo */
  edit: (to: (c: Composition) => Composition, gesture?: string) => void;
  /** Il gesto è finito: il prossimo cambio è un passo nuovo */
  endGesture: () => void;
  /** Un gesto è in corso: niente disegni pesanti finché dura */
  busy: boolean;
  /** Un cambio che non è dell'utente: vale per tutta la storia, e Annulla non lo disfa */
  adjust: (to: (c: Composition) => Composition) => void;
  /** Annulla e Ripeti: la composizione a cui si arriva, o null se non c'è niente */
  undo: (() => Composition) | null;
  redo: (() => Composition) | null;
  addSheet: () => void;
  removeSheet: (sheetId: string) => void;
  moveSheet: (sheetId: string, to: number) => void;
  /** Mette la prima pagina di ogni file in mezzo ad `area`, sul foglio che si guarda */
  addFiles: (files: readonly File[], area: Rect) => void;
  opening: boolean;
  /** Perché gli ultimi file non sono entrati, in parole semplici: il foglio è rimasto com'era */
  error: string | null;
  dismissError: () => void;
}

/** Non `crypto.randomUUID`: manca dove la pagina non conta come sicura, e l'app si apre da `tauri://` */
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** I file che servono ancora: anche quelli degli elementi che Annulla e Ripeti possono riportare */
const neededSources = (h: History<Composition>) => new Set([...h.past, h.present, ...h.future].flatMap((c) => [...usedSources(c)]));

export function useComposition(): CompositionState {
  const [history, setHistory] = useState(() => startHistory(startComposition(FIRST_PAPER, newId())));
  const historyRef = useRef(history);
  historyRef.current = history;
  const composition = history.present;
  const { sheets } = composition;

  const [selected, setSelected] = useState(sheets[0].id);
  // Il foglio scelto può sparire con Annulla o Ripeti: si guarda quello rimasto al suo posto
  const lastIndex = useRef(0);
  const found = sheets.findIndex((s) => s.id === selected);
  const index = found < 0 ? Math.min(lastIndex.current, sheets.length - 1) : found;
  const sheet = sheets[index];
  useEffect(() => {
    lastIndex.current = index;
  }, [index]);
  // E da lì in poi è quello scelto, anche se cambia posto
  useLayoutEffect(() => {
    if (found < 0) setSelected(sheet.id);
  }, [found, sheet.id]);
  const sheetRef = useRef(sheet.id);
  sheetRef.current = sheet.id;

  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen = sheet.elements.find((e) => e.id === chosenId) ?? null;

  const [sources, setSources] = useState<ReadonlyMap<string, OpenSource>>(new Map());
  const sourcesRef = useRef(sources);
  const keepSources = useCallback((next: ReadonlyMap<string, OpenSource>) => {
    sourcesRef.current = next;
    setSources(next);
  }, []);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = useCallback((to: (c: Composition) => Composition, gesture?: string) => {
    setHistory((h) => change(h, to(h.present), gesture));
  }, []);
  const endGesture = useCallback(() => setHistory(closeGesture), []);
  const adjust = useCallback((to: (c: Composition) => Composition) => {
    setHistory((h) => adjustAll(h, to));
  }, []);
  const travel = (step: typeof undo) => () => {
    const before = historyRef.current.present.sheets;
    const next = step(historyRef.current);
    setHistory(next);
    // Cambiato un foglio che non si guarda: si va a vederlo
    const changed = next.present.sheets.filter((s) => before.some((b) => b.id === s.id && b.elements !== s.elements));
    if (changed.length > 0 && !changed.some((s) => s.id === sheetRef.current)) setSelected(changed[0].id);
    return next.present;
  };

  // Un'apertura alla volta; chiusa la schermata, quella in corso non conta più
  const token = useRef(0);
  const busy = useRef(false);
  const addFiles = useCallback(
    async (files: readonly File[], area: Rect) => {
      if (busy.current || files.length === 0) return;
      busy.current = true;
      const mine = token.current;
      const onSheet = sheetRef.current;
      setError(null);
      setOpening(true);
      const used = usedSources(historyRef.current.present);
      const kept = [...sourcesRef.current].filter(([id]) => used.has(id)).map(([, s]) => s.file);
      let docs: FileDocument[] = [];
      try {
        docs = await openFiles(files, { files: kept.length, bytes: kept.reduce((n, f) => n + f.size, 0), pages: 0 });
        const sizes = await Promise.all(docs.map((d) => d.measure(1)));
        if (token.current !== mine) return docs.forEach((d) => d.release());
        const added: Placed[] = [];
        const next = new Map(sourcesRef.current);
        docs.forEach((doc, i) => {
          const source = newId();
          next.set(source, { file: files[i], doc });
          const size = { width: sizes[i].widthHmm / 100, height: sizes[i].heightHmm / 100 };
          added.push(placeNew({ id: newId(), source, page: 1 }, size, area));
        });
        keepSources(next);
        // Il foglio può essere stato eliminato mentre i file si aprivano: vanno su quello che si guarda
        const target = historyRef.current.present.sheets.some((x) => x.id === onSheet) ? onSheet : sheetRef.current;
        edit((c) => addElements(c, target, added));
      } catch (e) {
        docs.forEach((d) => d.release());
        if (token.current === mine) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (token.current === mine) {
          busy.current = false;
          setOpening(false);
        }
      }
    },
    [edit, keepSources],
  );
  // I file che nessun passo della storia può più riportare si chiudono
  useEffect(() => {
    const needed = neededSources(history);
    const gone = [...sourcesRef.current].filter(([id]) => !needed.has(id));
    if (gone.length === 0) return;
    for (const [, s] of gone) s.doc.release();
    keepSources(new Map([...sourcesRef.current].filter(([id]) => needed.has(id))));
  }, [history, keepSources]);
  useEffect(
    () => () => {
      token.current++;
      busy.current = false;
      for (const s of sourcesRef.current.values()) s.doc.release();
      sourcesRef.current = new Map();
    },
    [],
  );

  return useMemo(
    () => ({
      composition,
      sheet,
      index,
      sources,
      select: (id) => {
        setSelected(id);
        setChosenId(null);
      },
      chosen,
      choose: setChosenId,
      duplicate: (id) => {
        const copy = newId();
        edit((c) => duplicateElement(c, id, copy));
        setChosenId(copy);
      },
      edit,
      endGesture,
      busy: history.gesture !== null,
      adjust,
      undo: canUndo(history) ? travel(undo) : null,
      redo: canRedo(history) ? travel(redo) : null,
      addSheet: () => {
        const id = newId();
        edit((c) => addSheet(c, id, sheet.id));
        setSelected(id);
      },
      removeSheet: (id) => {
        // Tolto quello che si guarda, si passa a quello dopo, o al precedente se era l'ultimo
        if (id === sheet.id) setSelected((sheets[index + 1] ?? sheets[index - 1] ?? sheet).id);
        edit((c) => removeSheet(c, id));
      },
      moveSheet: (id, to) => edit((c) => moveSheet(c, id, to)),
      addFiles: (files, area) => void addFiles(files, area),
      opening,
      error,
      dismissError: () => setError(null),
    }),
    [composition, sheet, sheets, index, chosen, sources, history, edit, endGesture, adjust, addFiles, opening, error],
  );
}
