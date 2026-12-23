// La composizione aperta: i fogli con la loro storia, quale si guarda e i file da cui vengono gli elementi.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addElements,
  addOnePerSheet,
  addSheet,
  arrangeNew,
  duplicateElement,
  MAX_SHEETS,
  moveSheet,
  removeSheet,
  replaceElement,
  startComposition,
  usedSources,
  type AreaOf,
  type Composition,
  type CompositionSheet,
  type NewElement,
  type Placed,
} from "./composition";
import type { Size } from "./crop";
import { cropToRatio, sameCrop, type CropRatio } from "./elementCrop";
import { adjustAll, canRedo, canUndo, change, closeGesture, redo, startHistory, undo, type History } from "./history";
import { filesProblem, openFiles, type FileDocument } from "./pages";
import type { DocumentPages } from "./usePrintDraft";

/** Il foglio finché la stampante non dice le sue carte */
const FIRST_PAPER: Composition["paper"] = { media: "iso_a4_210x297mm", width: 210, height: 297 };

/**
 * Quanti file può avere una composizione: più dei 40 dell'editor, perché una
 * scansione dall'alimentatore ne porta uno per foglio. Il peso resta quello
 */
const MAX_SOURCES = 100;

export interface OpenSource {
  file: File;
  doc: FileDocument;
}

/** Una pagina che si può mettere sul foglio */
export interface AskedPage {
  /** Il file da cui viene */
  name: string;
  doc: FileDocument;
  page: number;
  /** In millimetri, prima della rotazione */
  size: Size;
  /** I gradi di cui è già girata */
  angle?: number;
  /** Il suo numero nel documento da cui viene; senza, si contano di seguito */
  number?: number;
}

/** Le pagine scelte tutte sul foglio che si guarda, o una per foglio */
export type PlaceHow = "together" | "each";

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
  /**
   * L'elemento che si sta ritagliando, com'è adesso, e le proporzioni scelte: una bozza, che entra nella
   * composizione con `endCrop(true)`. Scegliendo altro, o passando a un altro foglio, entra da sola
   */
  cropping: { element: Placed; ratio: CropRatio } | null;
  startCrop: (elementId: string) => void;
  editCrop: (to: (e: Placed) => Placed) => void;
  setCropRatio: (ratio: CropRatio) => void;
  /** Chiude il ritaglio: lo applica, in un passo solo, o lascia l'elemento com'era */
  endCrop: (apply: boolean) => void;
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
  /**
   * Mette i file dove arriva la stampante (`areaOf`), sul foglio che si guarda. Se uno ha più pagine
   * prima chiede quali (`asking`). `onPlaced` quando sono sul foglio: non se non si aprono, o se si annulla.
   */
  addFiles: (files: readonly File[], areaOf: AreaOf, onPlaced?: () => void) => void;
  /** Come addFiles, per un documento salvato: `load` ne legge i file, o dice perché non si può */
  addDocument: (name: string, load: () => Promise<readonly File[] | string>, areaOf: AreaOf) => void;
  /** Come addFiles, per una scansione: non si chiede niente, e una pagina sola resta alla sua misura vera */
  addScan: (files: readonly File[], how: PlaceHow, areaOf: AreaOf) => void;
  /**
   * Come addFiles, per le pagine scelte nell'editor, con i ritagli e le rotazioni: se sono più di una si chiede
   * come metterle, e sono già scelte
   */
  addPages: (load: Promise<DocumentPages>, areaOf: AreaOf) => void;
  /** Perché questi file non entrerebbero: con quelli che ci sono sarebbero troppi, o troppo pesanti */
  refuses: (files: readonly File[]) => string | null;
  /** Le pagine fra cui scegliere, finché non si risponde con placeAsked o cancelAsked */
  asking: { name: string; pages: readonly AskedPage[]; chosen: readonly number[] } | null;
  /** I posti in `asking.pages` delle pagine scelte */
  placeAsked: (chosen: readonly number[], how: PlaceHow, areaOf: AreaOf) => void;
  cancelAsked: () => void;
  opening: boolean;
  /** Perché gli ultimi file non sono entrati, in parole semplici: il foglio è rimasto com'era */
  error: string | null;
  dismissError: () => void;
  /** Lascia tutto e chiude i file: resta un foglio vuoto */
  clear: () => void;
  /** Al posto di quello che c'è, questa composizione con i suoi file già aperti: la storia riparte da qui */
  load: (composition: Composition, sources: ReadonlyMap<string, OpenSource>) => void;
}

/** Non `crypto.randomUUID`: manca dove la pagina non conta come sicura, e l'app si apre da `tauri://` */
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** I file che servono ancora: anche quelli degli elementi che Annulla e Ripeti possono riportare */
const neededSources = (h: History<Composition>) => new Set([...h.past, h.present, ...h.future].flatMap((c) => [...usedSources(c)]));

const blank = () => startComposition(FIRST_PAPER, newId());

export function useComposition(): CompositionState {
  const [history, setHistory] = useState(() => startHistory(blank()));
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
  const [cropping, setCropping] = useState<CompositionState["cropping"]>(null);
  const croppingRef = useRef(cropping);
  const keepCropping = useCallback((next: typeof cropping) => {
    croppingRef.current = next;
    setCropping(next);
  }, []);
  const endCrop = useCallback(
    (apply: boolean) => {
      const element = croppingRef.current?.element;
      keepCropping(null);
      if (apply && element) edit((c) => replaceElement(c, element.id, (now) => (sameCrop(now, element) ? now : element)));
    },
    [edit, keepCropping],
  );
  const changeCrop = useCallback(
    (to: (c: NonNullable<typeof cropping>) => NonNullable<typeof cropping>) => {
      if (croppingRef.current) keepCropping(to(croppingRef.current));
    },
    [keepCropping],
  );
  const left = cropping !== null && chosen?.id !== cropping.element.id;
  useLayoutEffect(() => {
    if (left) endCrop(true);
  }, [left, endCrop]);
  const travel = (step: typeof undo) => () => {
    const before = historyRef.current.present.sheets;
    const next = step(historyRef.current);
    setHistory(next);
    // Cambiato un foglio che non si guarda: si va a vederlo
    const changed = next.present.sheets.filter((s) => before.some((b) => b.id === s.id && b.elements !== s.elements));
    if (changed.length > 0 && !changed.some((s) => s.id === sheetRef.current)) setSelected(changed[0].id);
    return next.present;
  };

  // Un'apertura alla volta, scelta delle pagine compresa; chiusa la schermata, quella in corso non conta più
  const token = useRef(0);
  const busy = useRef(false);
  const [asking, setAsking] = useState<CompositionState["asking"]>(null);
  /** I file aperti di cui si stanno scegliendo le pagine, e il foglio a cui erano destinati */
  const asked = useRef<{ docs: FileDocument[]; files: readonly File[]; pages: AskedPage[]; onSheet: string; onPlaced?: () => void } | null>(null);

  /** Mette le pagine sul foglio e chiude i file di cui non se ne usa nessuna */
  const put = useCallback(
    ({ docs, files, onSheet, onPlaced }: Omit<NonNullable<typeof asked.current>, "pages">, pages: readonly AskedPage[], how: PlaceHow, areaOf: AreaOf, trueSize = false) => {
      const now = historyRef.current.present;
      // Il foglio può essere stato eliminato mentre i file si aprivano: vanno su quello che si guarda
      const target = now.sheets.some((x) => x.id === onSheet) ? onSheet : sheetRef.current;
      const ids = new Map(docs.map((d) => [d, newId()]));
      const items: NewElement[] = pages.map((p) => ({ id: newId(), source: ids.get(p.doc)!, page: p.page, ...p.size, angle: p.angle }));
      let to: (c: Composition) => Composition;
      if (how === "each") {
        // Gli id si decidono qui: React può rifare il cambio
        const sheetIds = items.map(newId);
        const perSheet = (c: Composition) => {
          let at = 0;
          return addOnePerSheet(c, target, items, areaOf, () => sheetIds[at++]);
        };
        if (!perSheet(now)) throw new Error(`Servirebbero troppi fogli: insieme se ne stampano al massimo ${MAX_SHEETS}.`);
        to = (c) => perSheet(c) ?? c;
        // Si guarda il primo foglio riempito
        if (now.sheets.some((x) => x.id === target && x.elements.length > 0)) setSelected(sheetIds[0]);
      } else {
        const at = now.sheets.findIndex((x) => x.id === target);
        const added = arrangeNew(items, areaOf(at), now.sheets[at].elements, trueSize);
        to = (c) => addElements(c, target, added);
      }
      const next = new Map(sourcesRef.current);
      docs.forEach((doc, i) => {
        if (pages.some((p) => p.doc === doc)) next.set(ids.get(doc)!, { file: files[i], doc });
        else doc.release();
      });
      keepSources(next);
      edit(to);
      onPlaced?.();
    },
    [edit, keepSources],
  );

  /** I file degli elementi sui fogli, che contano per i limiti */
  const inUse = useCallback(() => {
    const used = usedSources(historyRef.current.present);
    const kept = [...sourcesRef.current].filter(([id]) => used.has(id)).map(([, s]) => s.file);
    return { files: kept.length, bytes: kept.reduce((n, f) => n + f.size, 0), pages: 0 };
  }, []);

  /**
   * Apre i file; `name` è il documento da cui vengono: allora anche più file
   * di una pagina si scelgono. Con `scanned` vanno così come dice, senza
   * chiedere. Le pagine dell'editor (DocumentPages) sono già scelte
   */
  const open = useCallback(
    async (load: () => Promise<readonly File[] | DocumentPages | string>, areaOf: AreaOf, { name, scanned, onPlaced }: { name?: string; scanned?: PlaceHow; onPlaced?: () => void } = {}) => {
      if (busy.current) return;
      busy.current = true;
      const mine = token.current;
      const onSheet = sheetRef.current;
      setError(null);
      setOpening(true);
      let docs: FileDocument[] = [];
      try {
        const loaded = await load();
        if (typeof loaded === "string") throw new Error(loaded);
        if (token.current !== mine) return;
        const picked = "pages" in loaded ? loaded : null;
        const crops = picked ? picked.pages.flatMap((p) => p.crop ?? []) : [];
        const files = "pages" in loaded ? [...loaded.files, ...crops] : loaded;
        // Un ritaglio prende il posto della sua pagina: non conta come una in più
        docs = await openFiles(files, { ...inUse(), pages: -crops.length }, MAX_SOURCES);
        const all = docs.flatMap((doc, i) => Array.from({ length: doc.pages }, (_, k) => ({ name: files[i].name, doc, page: k + 1 })));
        // I ritagli stanno in fondo, nell'ordine delle loro pagine
        let crop = all.length - crops.length;
        const wanted: Omit<AskedPage, "size">[] = picked
          ? picked.pages.map((p) => ({ ...all[p.crop ? crop++ : p.page - 1], name: all[p.page - 1].name, angle: p.angle, number: p.page }))
          : all;
        const pages = await Promise.all(
          wanted.map(async (p): Promise<AskedPage> => {
            const { widthHmm, heightHmm } = await p.doc.measure(p.page);
            return { ...p, size: { width: widthHmm / 100, height: heightHmm / 100 } };
          }),
        );
        if (token.current !== mine) return docs.forEach((d) => d.release());
        const several = name || picked ? pages.length > 1 : docs.some((d) => d.pages > 1);
        if (scanned) put({ docs, files, onSheet }, pages, scanned, areaOf, true);
        else if (several) {
          asked.current = { docs, files, pages, onSheet, onPlaced };
          setAsking({
            name: name ?? picked?.name ?? (files.length > 1 ? `${files.length} file` : files[0].name),
            pages,
            // I file di una pagina sola entrano già scelti: di quelli non c'è niente da decidere
            chosen: pages.flatMap((p, i) => (picked || p.doc.pages === 1 ? [i] : [])),
          });
        } else put({ docs, files, onSheet, onPlaced }, pages, "together", areaOf);
      } catch (e) {
        docs.forEach((d) => d.release());
        if (token.current === mine) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (token.current === mine) {
          busy.current = !!asked.current;
          setOpening(false);
        }
      }
    },
    [put, inUse],
  );
  const addFiles = useCallback(
    (files: readonly File[], areaOf: AreaOf, onPlaced?: () => void) => void (files.length > 0 && open(async () => files, areaOf, { onPlaced })),
    [open],
  );

  /** Chiude la scelta delle pagine, e dà quello che si era aperto */
  const answered = useCallback(() => {
    const was = asked.current;
    asked.current = null;
    busy.current = false;
    setAsking(null);
    return was;
  }, []);
  const cancelAsked = useCallback(() => answered()?.docs.forEach((d) => d.release()), [answered]);
  const placeAsked = useCallback(
    (chosen: readonly number[], how: PlaceHow, areaOf: AreaOf) => {
      const was = answered();
      if (!was) return;
      try {
        put(was, chosen.map((i) => was.pages[i]), how, areaOf);
      } catch (e) {
        was.docs.forEach((d) => d.release());
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [answered, put],
  );
  // I file che nessun passo della storia può più riportare si chiudono
  useEffect(() => {
    const needed = neededSources(history);
    const gone = [...sourcesRef.current].filter(([id]) => !needed.has(id));
    if (gone.length === 0) return;
    for (const [, s] of gone) s.doc.release();
    keepSources(new Map([...sourcesRef.current].filter(([id]) => needed.has(id))));
  }, [history, keepSources]);
  const letGo = useCallback(() => {
    token.current++;
    busy.current = false;
    asked.current?.docs.forEach((d) => d.release());
    asked.current = null;
    for (const s of sourcesRef.current.values()) s.doc.release();
    sourcesRef.current = new Map();
  }, []);
  useEffect(() => letGo, [letGo]);
  const load = useCallback<CompositionState["load"]>(
    (next, files) => {
      letGo();
      keepSources(files);
      setHistory(startHistory(next));
      setSelected(next.sheets[0].id);
      setChosenId(null);
      keepCropping(null);
      setAsking(null);
      setOpening(false);
      setError(null);
    },
    [letGo, keepSources, keepCropping],
  );
  const clear = useCallback(() => load(blank(), new Map()), [load]);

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
      cropping,
      startCrop: (id) => {
        const element = sheet.elements.find((e) => e.id === id);
        if (!element) return;
        setChosenId(id);
        keepCropping({ element, ratio: "free" });
      },
      editCrop: (to) => changeCrop((c) => ({ ...c, element: to(c.element) })),
      setCropRatio: (ratio) => changeCrop((c) => ({ ratio, element: cropToRatio(c.element, ratio) })),
      endCrop,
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
      addFiles,
      addDocument: (name, load, areaOf) => void open(load, areaOf, { name }),
      addScan: (files, how, areaOf) => void open(async () => files, areaOf, { scanned: how }),
      addPages: (pages, areaOf) => void open(() => pages, areaOf),
      refuses: (files) => filesProblem(files, inUse(), MAX_SOURCES),
      asking,
      placeAsked,
      cancelAsked,
      opening,
      error,
      dismissError: () => setError(null),
      clear,
      load,
    }),
    [composition, sheet, sheets, index, chosen, cropping, sources, history, edit, endGesture, adjust, addFiles, open, inUse, asking, placeAsked, cancelAsked, opening, error, clear, load, keepCropping, changeCrop, endCrop],
  );
}
