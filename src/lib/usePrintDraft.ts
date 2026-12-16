// Il documento aperto nell'editor: i file scelti (da "Scegli file", trascinati
// sulla finestra o aggiunti), le loro pagine e come stamparle.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { allPages, extendList, listFromRange, movePage, parseRange, rangeOf, togglePage, type PageList } from "./pageRange";
import { joinDocuments, openDocuments, type Fit, type Opened, type PageDocument } from "./pages";

export interface PrintDraft {
  /** I file aperti, nell'ordine in cui sono entrati */
  files: readonly File[];
  /** Le pagine di tutti i file, una dopo l'altra; null finché non sono aperte.
   *  Lo chiude il draft: chi lo usa non chiama release(). */
  doc: PageDocument | null;
  /** Pagine del documento, null finché non sono contate (o se il file non si apre) */
  pages: number | null;
  counting: boolean;
  /** Il file non si può stampare, in parole semplici */
  error: string | null;
  /** Un file aggiunto non è entrato: il documento resta com'era */
  addError: string | null;
  /** Un file sta passando sopra la finestra */
  dragging: boolean;
  /** Le pagine nella colonna, in ordine, con quelle tolte dalla stampa */
  list: PageList | null;
  /** Il campo "Pagine" come lo scrive l'utente ("1-3, 5"); vuoto: tutte */
  range: string;
  /** Il campo non si legge: la colonna resta com'era */
  rangeError: string | null;
  setRange: (text: string) => void;
  /** Toglie o rimette una pagina dalla stampa */
  toggle: (page: number) => void;
  /** Sposta una pagina al posto `to` della colonna (da 0) */
  move: (page: number, to: number) => void;
  /** Adatta, Reale o Riempi, per tutte le pagine */
  fit: Fit;
  setFit: (fit: Fit) => void;
  /** Quarti di giro scelti, per pagina */
  turns: Readonly<Record<number, number>>;
  /** Gira la pagina di un quarto: 1 a destra, -1 a sinistra */
  rotate: (page: number, by: 1 | -1) => void;
  /** Apre questi file al posto di quelli aperti */
  choose: (files: File | readonly File[]) => void;
  /** Aggiunge le pagine di questi file in fondo */
  add: (files: readonly File[]) => void;
  clear: () => void;
}

const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

/**
 * Da chiamare all'avvio: un file lasciato sulla finestra non deve mai aprirsi al
 * posto dell'app, anche nelle schermate senza usePrintDraft (la ricerca).
 */
export function preventFileNavigation() {
  const stop = (e: DragEvent) => {
    if (hasFiles(e)) e.preventDefault();
  };
  window.addEventListener("dragover", stop);
  window.addEventListener("drop", stop);
}

/** Apre i file; se non si può, il motivo in parole semplici */
const tryOpen = (files: readonly File[], before?: Opened): Promise<PageDocument | string> =>
  openDocuments(files, before).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));

/**
 * `enabled` false (stampa in corso): i file trascinati vengono ignorati.
 * `onChosen`: è arrivato un file trascinato (lo chiama anche chi apre con `choose`).
 */
export function usePrintDraft({ enabled, onChosen }: { enabled: boolean; onChosen?: () => void }): PrintDraft {
  const [files, setFiles] = useState<readonly File[]>([]);
  const [docs, setDocs] = useState<readonly PageDocument[]>([]);
  const [counting, setCounting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [list, setList] = useState<PageList | null>(null);
  const [range, setRangeText] = useState("");
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [fit, setFit] = useState<Fit>("fit");
  const [turns, setTurns] = useState<Readonly<Record<number, number>>>({});
  // Solo l'ultima scelta conta: un'apertura lenta non sovrascrive quella nuova
  const token = useRef(0);
  // I documenti restano aperti finché il file è scelto: la stampa usa gli
  // stessi (openDocument li condivide) invece di caricare di nuovo il PDF
  const open = useRef<readonly PageDocument[]>([]);
  const keep = (next: readonly PageDocument[]) => {
    for (const d of open.current) if (!next.includes(d)) d.release();
    open.current = next;
    setDocs(next);
  };

  const doc = useMemo(() => (docs.length ? joinDocuments(docs) : null), [docs]);
  const pages = doc?.pages ?? null;

  const listRef = useRef(list);
  listRef.current = list;
  const setPages = (next: PageList) => {
    setList(next);
    setRangeText(rangeOf(next));
    setRangeError(null);
  };

  const choose = useCallback((chosen: File | readonly File[]) => {
    const next = Array.isArray(chosen) ? (chosen as readonly File[]) : [chosen as File];
    const mine = ++token.current;
    keep([]);
    setFiles(next);
    setList(null);
    setRangeText("");
    setRangeError(null);
    setFit("fit");
    setTurns({});
    setAddError(null);
    setError(null);
    setCounting(next.length > 0);
    if (next.length === 0) return;
    // Un'immagine rotta (o enorme) si scopre subito, non al momento di stampare
    void tryOpen(next).then((opened) => {
      if (token.current !== mine) {
        if (typeof opened !== "string") opened.release();
        return;
      }
      setCounting(false);
      if (typeof opened === "string") return setError(opened);
      keep([opened]);
      setList(allPages(opened.pages));
    });
  }, []);

  const filesRef = useRef(files);
  filesRef.current = files;
  const add = useCallback((more: readonly File[]) => {
    if (more.length === 0 || open.current.length === 0) return;
    const mine = ++token.current;
    setAddError(null);
    setCounting(true);
    const had = filesRef.current;
    const before: Opened = {
      files: had.length,
      bytes: had.reduce((n, f) => n + f.size, 0),
      pages: open.current.reduce((n, d) => n + d.pages, 0),
    };
    void tryOpen(more, before).then((opened) => {
      if (token.current !== mine) {
        if (typeof opened !== "string") opened.release();
        return;
      }
      setCounting(false);
      if (typeof opened === "string") return setAddError(opened);
      const next = [...open.current, opened];
      const total = before.pages + opened.pages;
      keep(next);
      setFiles((f) => [...f, ...more]);
      const l = listRef.current;
      setPages(l ? extendList(l, total) : allPages(total));
    });
  }, []);

  const clear = useCallback(() => {
    token.current++;
    keep([]);
    setFiles([]);
    setList(null);
    setRangeText("");
    setRangeError(null);
    setFit("fit");
    setTurns({});
    setCounting(false);
    setError(null);
    setAddError(null);
  }, []);

  const setRange = useCallback(
    (text: string) => {
      setRangeText(text);
      if (!list) return;
      const parsed = parseRange(text, list.order.length);
      if (!parsed.ok) return setRangeError(parsed.error);
      setRangeError(null);
      setList(listFromRange(list, parsed.pages));
    },
    [list],
  );

  const toggle = useCallback((page: number) => list && setPages(togglePage(list, page)), [list]);
  const move = useCallback((page: number, to: number) => list && setPages(movePage(list, page, to)), [list]);
  const rotate = useCallback((page: number, by: 1 | -1) => {
    setTurns((t) => ({ ...t, [page]: (((t[page] ?? 0) + by) % 4 + 4) % 4 }));
  }, []);

  useEffect(
    () => () => {
      token.current++;
      for (const d of open.current) d.release();
      open.current = [];
    },
    [],
  );

  // Trascinamento su tutta la finestra (tauri.conf.json: dragDropEnabled false,
  // così il webview riceve i File). Il drop va sempre fermato, altrimenti il
  // webview aprirebbe il file al posto dell'app.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onChosenRef = useRef(onChosen);
  onChosenRef.current = onChosen;
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth += 1;
      if (enabledRef.current) setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = enabledRef.current ? "copy" : "none";
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const dropped = Array.from(e.dataTransfer?.files ?? []);
      if (dropped.length === 0 || !enabledRef.current) return;
      choose(dropped);
      onChosenRef.current?.();
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [choose]);

  return {
    files,
    doc,
    pages,
    counting,
    error,
    addError,
    dragging,
    list,
    range,
    rangeError,
    setRange,
    toggle,
    move,
    fit,
    setFit,
    turns,
    rotate,
    choose,
    add,
    clear,
  };
}
