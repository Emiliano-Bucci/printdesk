// Il documento aperto nell'editor: i file scelti (da "Scegli file", trascinati
// sulla finestra o aggiunti), le loro pagine e come stamparle.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { allPages, extendList, listFromRange, movePage, parseRange, rangeOf, togglePage, type PageList } from "./pageRange";
import { joinDocuments, openDocument, openDocuments, pageImage, shownTurns, withCrops, type Fit, type Opened, type PageDocument, type PageSize } from "./pages";
import type { PrintSettings } from "./printOptions";
import type { PrintRecord } from "./printRecord";

/** Una stampa archiviata riaperta nell'editor (Ristampa così, Cambia e stampa) */
export interface Reopened {
  /** Le sue impostazioni, al posto di quelle globali; null se il record non le ha */
  settings: PrintSettings | null;
  /** Pagine, ordine, adattamento e rotazioni sono proprio quelli della stampa;
   *  null finché il file non è aperto */
  same: boolean | null;
}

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
  /**
   * Un file sta passando sopra la finestra: come chiamarlo ("relazione.pdf",
   * "3 file", "il file" se il sistema non dice il nome); false se non c'è
   */
  dragging: string | false;
  /** Le pagine nella colonna, in ordine, con quelle tolte dalla stampa */
  list: PageList | null;
  /** Il campo "Pagine" come lo scrive l'utente ("1-3, 5"); vuoto: tutte */
  range: string;
  /** Il campo non si legge: la colonna resta com'era */
  rangeError: string | null;
  setRange: (text: string) => void;
  /**
   * Le pagine si scelgono con il campo («Scegli» nella riga Pagine). Non si
   * capisce da `range`: lo scrivono anche le pagine tolte dalla colonna, e lì
   * la riga dice «Tutte» (cp/editor.html), finché sono in ordine. Sta qui e non nel pannello, che si
   * smonta durante una stampa
   */
  picking: boolean;
  setPicking: (picking: boolean) => void;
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

/** Il documento dell'editor, che si apre anche da una stampa archiviata (Documenti) */
export interface EditorDraft extends PrintDraft {
  /** Riapre la copia di una stampa archiviata, con pagine, ordine, adattamento e rotazioni del suo record */
  open: (file: File, record: Partial<PrintRecord>) => void;
  /** Apre i file di un documento dell'archivio (Apri in Documenti, Modifica sulla Scrivania) con il suo nome */
  openArchived: (files: readonly File[], name: string) => void;
  /**
   * Il nome del documento dell'archivio aperto con `openArchived`, al posto
   * di quello dei file; null per i file scelti dal Mac, o dopo averne aggiunti
   */
  name: string | null;
  /**
   * Dà al documento aperto il nome di un documento dell'archivio, senza
   * riaprirlo: le pagine salvate in Documenti così come sono nella colonna
   */
  rename: (name: string) => void;
  /** La stampa riaperta con `open`, finché non si sceglie altro o se ne cambiano le impostazioni */
  reopened: Reopened | null;
  /** Un'impostazione cambiata: da qui valgono quelle globali */
  dropReopened: () => void;
  /** Il documento aperto senza i ritagli: cambia solo quando cambiano i file */
  docKey: PageDocument | null;
  /** Le pagine ritagliate, per numero di pagina: il JPEG che sostituisce ognuna */
  crops: Readonly<Record<number, File>>;
  /**
   * Sostituisce la pagina con quella ritagliata (un JPEG con la sua densità):
   * finisce quando `doc` la mostra. I quarti di giro della pagina sono già nel
   * ritaglio e ripartono da zero; una foto orizzontale raddrizzata a mano sul
   * foglio `sheet` resta però dritta anche ritagliata. Rifiuta se il JPEG non si apre o se nel
   * frattempo si è aperto un altro documento. Se `needed` dice che il ritaglio
   * non serve più (annullato mentre il JPEG si apriva) non cambia niente e dà false.
   */
  setCrop: (page: number, jpeg: File, needed: () => boolean, sheet?: PageSize | null) => Promise<boolean>;
  /**
   * Tutte le pagine del documento, nell'ordine del documento, come JPEG alla
   * loro misura vera (pageImage, a CROP_DPI): quelle ritagliate con il loro
   * JPEG. Con `only` disegna solo quelle pagine, nel suo ordine. Con `turns` le
   * pagine girate escono come le mostra l'anteprima sul foglio `sheet`
   * (shownTurns); senza, tutte com'erano. Rifiuta se nel frattempo si è aperto
   * un altro documento.
   */
  pageJpegs: (options?: PageJpegsOptions) => Promise<Blob[]>;
}

export interface PageJpegsOptions {
  /** Quali pagine e in che ordine; senza, tutte nell'ordine del documento */
  only?: readonly number[];
  /** I quarti di giro scelti dall'utente, per numero di pagina */
  turns?: Readonly<Record<number, number>>;
  /** Il foglio dell'anteprima */
  sheet?: PageSize | null;
}

interface Cropped {
  file: File;
  doc: PageDocument;
}

const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

/**
 * Come chiamare quello che passa sopra la finestra: il nome se è un file solo,
 * "3 file" se sono di più. Durante il trascinamento WebKit spesso non dà i
 * file ma solo quanti sono (gli item): allora "il file".
 */
function dragLabel(e: DragEvent): string {
  const files = e.dataTransfer?.files;
  if (files && files.length === 1) return files[0].name;
  const count = files?.length || Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === "file").length;
  return count > 1 ? `${count} file` : "il file";
}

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

/**
 * La colonna della stampa riaperta: le pagine del record nel suo ordine, con
 * quelle fuori dal documento scartate (tutte, se non ne resta nessuna), e le
 * altre tolte dalla stampa. `same`: tutto torna con il documento.
 */
export function reopenedPages(record: Partial<PrintRecord>, total: number): { list: PageList; turns: Record<number, number>; same: boolean } {
  const wanted = record.order ?? [];
  const pages = wanted.filter((p, i) => p >= 1 && p <= total && wanted.indexOf(p) === i);
  const list = pages.length ? listFromRange(allPages(total), pages) : allPages(total);
  const turns: Record<number, number> = {};
  const savedTurns = Object.entries(record.turns ?? {});
  for (const [key, n] of savedTurns) {
    const page = Number(key);
    const turn = ((n % 4) + 4) % 4;
    if (page >= 1 && page <= total && turn) turns[page] = turn;
  }
  const same =
    !!record.settings &&
    record.pages === total &&
    !!record.fit &&
    !!record.turns &&
    wanted.length > 0 &&
    pages.length === wanted.length &&
    Object.keys(turns).length === savedTurns.filter(([, n]) => n % 4 !== 0).length;
  return { list, turns, same };
}

/** I quarti di giro che annullano quello che il foglio dà da solo a una pagina orizzontale */
const STRAIGHTENED = 3;

/** Il foglio `sheet` gira da solo la pagina `page`: è orizzontale su un foglio verticale (o il contrario) */
const turnedBySheet = async (doc: PageDocument, page: number, sheet: PageSize | null) =>
  Object.keys(await shownTurns(doc, { [page]: STRAIGHTENED }, sheet)).length === 0;

/** Apre i file; se non si può, il motivo in parole semplici */
const tryOpen = (files: readonly File[], before?: Opened): Promise<PageDocument | string> =>
  openDocuments(files, before).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));

/**
 * `enabled` false (stampa in corso): i file trascinati vengono ignorati.
 * `onChosen`: è arrivato un file trascinato (lo chiama anche chi apre con `choose`).
 */
export function usePrintDraft({ enabled, onChosen }: { enabled: boolean; onChosen?: () => void }): EditorDraft {
  const [files, setFiles] = useState<readonly File[]>([]);
  const [docs, setDocs] = useState<readonly PageDocument[]>([]);
  const [counting, setCounting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | false>(false);
  const [list, setList] = useState<PageList | null>(null);
  const [range, setRangeText] = useState("");
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [fit, setFit] = useState<Fit>("fit");
  const [turns, setTurns] = useState<Readonly<Record<number, number>>>({});
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const [reopened, setReopened] = useState<Reopened | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [cropped, setCropped] = useState<Readonly<Record<number, Cropped>>>({});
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

  // Le pagine ritagliate restano aperte finché servono: si chiudono con un
  // altro ritaglio della stessa pagina o con un altro documento
  const croppedRef = useRef(cropped);
  // Cambia con un altro documento (non quando se ne aggiungono file): un
  // ritaglio di prima non va nel documento nuovo
  const generation = useRef(0);
  const dropCrops = () => {
    generation.current++;
    for (const c of Object.values(croppedRef.current)) c.doc.release();
    croppedRef.current = {};
    setCropped({});
  };

  const base = useMemo(() => (docs.length ? joinDocuments(docs) : null), [docs]);
  const doc = useMemo(() => {
    const entries = Object.entries(cropped);
    if (!base || entries.length === 0) return base;
    return withCrops(base, Object.fromEntries(entries.map(([page, c]) => [page, c.doc])));
  }, [base, cropped]);
  const crops = useMemo(() => Object.fromEntries(Object.entries(cropped).map(([page, c]) => [page, c.file])), [cropped]);
  const pages = doc?.pages ?? null;
  const docRef = useRef(doc);
  docRef.current = doc;

  const listRef = useRef(list);
  listRef.current = list;
  const setPages = (next: PageList) => {
    setList(next);
    setRangeText(rangeOf(next));
    setRangeError(null);
  };

  const choose = useCallback((chosen: File | readonly File[], named: string | null = null) => {
    const next = Array.isArray(chosen) ? (chosen as readonly File[]) : [chosen as File];
    const mine = ++token.current;
    keep([]);
    dropCrops();
    setFiles(next);
    setName(named);
    setList(null);
    setRangeText("");
    setRangeError(null);
    setPicking(false);
    setFit("fit");
    setTurns({});
    setReopened(null);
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
      // Con altri file non è più il documento dell'archivio
      setName(null);
      const l = listRef.current;
      setPages(l ? extendList(l, total) : allPages(total));
    });
  }, []);

  const clear = useCallback(() => {
    token.current++;
    keep([]);
    dropCrops();
    setFiles([]);
    setName(null);
    setList(null);
    setRangeText("");
    setRangeError(null);
    setPicking(false);
    setFit("fit");
    setTurns({});
    setReopened(null);
    setCounting(false);
    setError(null);
    setAddError(null);
  }, []);

  const reopen = useCallback((file: File, record: Partial<PrintRecord>) => {
    const mine = ++token.current;
    keep([]);
    dropCrops();
    setFiles([file]);
    setName(null);
    setList(null);
    setRangeText("");
    setRangeError(null);
    setPicking(false);
    setFit(record.fit ?? "fit");
    setTurns({});
    setReopened({ settings: record.settings ?? null, same: null });
    setAddError(null);
    setError(null);
    setCounting(true);
    void tryOpen([file]).then((opened) => {
      if (token.current !== mine) {
        if (typeof opened !== "string") opened.release();
        return;
      }
      setCounting(false);
      if (typeof opened === "string") {
        setReopened((r) => r && { ...r, same: false });
        return setError(opened);
      }
      keep([opened]);
      const { list: pages, turns: turned, same } = reopenedPages(record, opened.pages);
      setPages(pages);
      setTurns(turned);
      setReopened((r) => r && { ...r, same });
    });
  }, []);

  const dropReopened = useCallback(() => setReopened(null), []);
  const rename = useCallback((named: string) => setName(named), []);
  const openArchived = useCallback((chosen: readonly File[], named: string) => choose(chosen, named), [choose]);

  const setCrop = useCallback(async (page: number, jpeg: File, needed: () => boolean, sheet: PageSize | null = null) => {
    const mine = generation.current;
    const opened = await openDocument(jpeg);
    const before = docRef.current;
    const turned = turnsRef.current[page] ?? 0;
    // Raddrizzata a mano: un numero dispari di giri annulla il quarto che dà il
    // foglio, e la foto si vede orizzontale (anche se era capovolta)
    let straightened = false;
    try {
      straightened = turned % 2 !== 0 && !!before && page <= before.pages && (await turnedBySheet(before, page, sheet)) && (await turnedBySheet(opened, 1, sheet));
    } catch {
      // Il documento si è chiuso mentre si misurava: lo dicono i controlli qui sotto
    }
    if (!needed()) {
      opened.release();
      return false;
    }
    if (generation.current !== mine || page < 1 || page > open.current.reduce((n, d) => n + d.pages, 0)) {
      opened.release();
      throw new Error("Il documento è cambiato: il ritaglio non vale più");
    }
    const old = croppedRef.current[page];
    const next = { ...croppedRef.current, [page]: { file: jpeg, doc: opened } };
    croppedRef.current = next;
    setCropped(next);
    old?.doc.release();
    setTurns((t) => {
      if (!t[page]) return t;
      const rest = { ...t };
      delete rest[page];
      return straightened ? { ...rest, [page]: STRAIGHTENED } : rest;
    });
    return true;
  }, []);

  const pageJpegs = useCallback(async ({ only, turns = {}, sheet = null }: PageJpegsOptions = {}) => {
    const mine = generation.current;
    const current = docRef.current;
    if (!current) throw new Error("Il documento non è ancora aperto");
    // Anche un ritaglio applicato intanto: ha già la rotazione dentro, e la pagina girerebbe due volte
    const crops = croppedRef.current;
    const changed = () => generation.current !== mine || !docRef.current || croppedRef.current !== crops;
    const turned = await shownTurns(current, turns, sheet);
    const out: Blob[] = [];
    // Una pagina alla volta: a 300 dpi ognuna occupa decine di MB mentre si disegna
    for (const n of only ?? allPages(current.pages).order) {
      const crop = crops[n];
      const turn = turned[n] ?? 0;
      out.push(crop && !turn ? crop.file : (await pageImage(current, n, undefined, turn)).jpeg);
      if (changed()) throw new Error("Il documento è cambiato: non l'ho salvato");
    }
    return out;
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
      generation.current++;
      for (const c of Object.values(croppedRef.current)) c.doc.release();
      croppedRef.current = {};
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
      if (enabledRef.current) setDragging(dragLabel(e));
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
    picking,
    setPicking,
    toggle,
    move,
    fit,
    setFit,
    turns,
    rotate,
    choose,
    add,
    open: reopen,
    openArchived,
    name,
    rename,
    reopened,
    dropReopened,
    clear,
    docKey: base,
    crops,
    setCrop,
    pageJpegs,
  };
}
