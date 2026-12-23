// I documenti salvati su questo Mac, scansioni e stampe. Vive sopra le
// schermate: Scansione mostra l'ultima, Archivio le elenca tutte.
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  archivePrint,
  asCommandError,
  deleteScan,
  documentFile,
  listDocuments,
  openScan,
  printSettings,
  prunePrints,
  readDocument,
  renameDocument,
  replacePages,
  revealScan,
  savePages,
  shareArchived,
  trashDocument,
  type ArchiveEntry,
  type DocumentFiles,
  type SaveFormat,
  type ShareAnchor,
} from "../api";
import { MAX_NAME_BYTES } from "./documents";
import { loadKeepPrints, saveKeepPrints, type KeepPrints } from "./storage";
import { parsePrintRecord, toPrintRecord, type PrintRecord } from "./printRecord";
import { withCause } from "./scan";
import { documentName, type PrintRequest } from "./usePrintRun";

export interface ArchiveState {
  /** Dalla più recente; null finché non è letto */
  entries: ArchiveEntry[] | null;
  /** Errore da mostrare nella riga dell'Archivio */
  message: string | null;
  /** Cambia la riga dell'Archivio; con una funzione, a partire dal messaggio di adesso */
  report: Dispatch<SetStateAction<string | null>>;
  /** Rilegge la cartella (file cancellati dal Finder) */
  refresh: () => Promise<void>;
  /** Una scansione appena salvata va in cima */
  add: (entry: ArchiveEntry) => void;
  /**
   * Archivia una stampa riuscita di un solo file, che va in cima. Rifiuta se
   * non è riuscito: lo dice il risultato della stampa, non la riga dell'Archivio.
   */
  addPrint: (request: PrintRequest, thumbnail: Blob) => Promise<void>;
  /**
   * Salva pagine JPEG come documento nuovo (un PDF, o un JPEG per pagina con
   * `format` "jpeg"), che va in cima. Si risolve con la voce salvata, o con il
   * testo dell'errore da mostrare dove è partito.
   */
  savePages: (name: string, dpi: number, pages: readonly Blob[], format?: SaveFormat) => Promise<ArchiveEntry | string>;
  /**
   * Sostituisce le pagine di una scansione con queste: la voce resta al suo
   * posto nell'elenco. Si risolve come savePages.
   */
  replacePages: (id: string, dpi: number, pages: readonly Blob[]) => Promise<ArchiveEntry | string>;
  /** false se non è riuscito: il motivo va nella riga dell'Archivio */
  remove: (id: string) => Promise<boolean>;
  /**
   * Toglie subito il documento da tutto quello che l'archivio restituisce e
   * lo sposta nel Cestino del Mac dopo TRASH_DELAY_MS. Se l'archivio si
   * smonta prima, resta sul disco; se il Cestino non riesce, ricompare con il
   * motivo nella riga dell'Archivio.
   */
  trash: (id: string) => void;
  /** Entro TRASH_DELAY_MS rimette il documento, senza chiamare il backend */
  undoTrash: (id: string) => void;
  /** Dà un nome nuovo al documento. Si risolve con il testo dell'errore, da
   *  mostrare sotto il campo, o null se è andata bene (la lista è aggiornata) */
  rename: (id: string, name: string) => Promise<string | null>;
  /** `Tieni le stampe per…`: 30 o 90 giorni, null è «Sempre» */
  keepPrints: KeepPrints;
  /** Salva la scelta e, con un numero di giorni, toglie le stampe più vecchie e rilegge l'elenco */
  setKeepPrints: (days: KeepPrints) => Promise<void>;
  /** prune_prints in corso: la scelta resta spenta */
  pruning: boolean;
}

/** Il tempo per Annulla prima che il documento vada nel Cestino */
export const TRASH_DELAY_MS = 6_000;

const failure = (what: string, e: unknown) => withCause(what, asCommandError(e).message);

/** Apre il file con l'app predefinita. Si risolve con il testo dell'errore,
 *  o null se è andata bene: lo mostra la schermata da cui è partito. */
export const openEntry = (id: string) =>
  openScan(id).then(
    () => null,
    (e: unknown) => failure("Non riesco ad aprire il file", e),
  );

/** Come openEntry, ma mostra il file nel Finder */
export const revealEntry = (id: string) =>
  revealScan(id).then(
    () => null,
    (e: unknown) => failure("Non riesco ad aprire il Finder", e),
  );

/** Come openEntry, ma apre il pannello di condivisione del Mac sui file, sopra `anchor` */
export const shareEntry = (id: string, anchor: ShareAnchor) =>
  shareArchived(id, anchor).then(
    () => null,
    (e: unknown) => failure("Non ho condiviso", e),
  );

/**
 * Rilegge i file di un documento per aprirlo nell'editor (read_document). Si
 * risolve con i file e il nome del documento, o con il testo dell'errore da
 * mostrare nella riga dei messaggi da cui è partito.
 */
export const readEntry = (id: string): Promise<DocumentFiles | string> =>
  readDocument(id).catch((e: unknown) =>
    asCommandError(e).kind === "not-found"
      ? "Il file non c'è più: forse è stato spostato o cancellato dal Finder."
      : failure("Non riesco ad aprire il file", e),
  );

/** Una stampa archiviata da riaprire nell'editor: la copia del file e il suo record */
export interface ReopenedPrint {
  file: File;
  record: Partial<PrintRecord>;
}

/**
 * Rilegge la copia del file e le impostazioni di una stampa (document_file e
 * print_settings, tutte e due ogni volta). Si risolve con la stampa, o con il
 * testo dell'errore da mostrare in Documenti.
 */
export async function reopenPrint(id: string): Promise<ReopenedPrint | string> {
  try {
    const [text, file] = await Promise.all([printSettings(id), documentFile(id)]);
    const record = parsePrintRecord(text);
    if (!record) throw new Error("le impostazioni salvate non si leggono");
    return { file, record };
  } catch (e) {
    return failure("Non riesco a riaprire questa stampa", e);
  }
}

/** Il nome di una stampa in archivio: quello del file, senza estensione */
export const printName = (file: File) => documentName([file]).replace(/\.[^.]+$/, "");

/** Il testo dell'errore di un salvataggio in Documenti non riuscito */
export const saveFailure = (e: unknown) => failure("Non ho salvato in Documenti", e);

const CROPPED = " ritagliato";
const CHANGED = " modificato";
/** Caratteri del nome da cui si parte: con CROPPED o CHANGED resta sotto gli 80 caratteri di safe_name (archive/names.rs) */
const CROPPED_BASE_CHARS = 60;
const utf8 = new TextEncoder();

/**
 * Il nome con cui salvare il documento aperto in Documenti: il nome del
 * documento dell'archivio, `name`, o quello dei file senza l'estensione, più
 * `suffix`; senza i caratteri che un nome di file non può avere e entro
 * MAX_NAME_BYTES.
 */
export function saveName(files: readonly File[], name?: string | null, suffix = ""): string {
  // Il nome dell'archivio non ha estensione: "Scansione 2026-12-15 09.40" resta intero
  const cleaned = (name ?? documentName(files).replace(/\.[^.\s]+$/, ""))
    .replace(/[/\\:*?"<>|\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let base = "";
  let bytes = utf8.encode(suffix).length;
  for (const c of Array.from(cleaned).slice(0, CROPPED_BASE_CHARS)) {
    bytes += utf8.encode(c).length;
    if (bytes > MAX_NAME_BYTES) break;
    base += c;
  }
  base = base.replace(/^[.\s]+|[.\s]+$/g, "");
  return `${base || "Documento"}${suffix}`;
}

/** Il nome del documento ritagliato da salvare come nuovo: "<nome del documento> ritagliato" (vedi saveName) */
export const croppedName = (files: readonly File[], name?: string | null) => saveName(files, name, CROPPED);
/** Il nome del documento con le pagine riordinate o girate da salvare come nuovo: "<nome del documento> modificato" (vedi saveName) */
export const changedName = (files: readonly File[], name?: string | null) => saveName(files, name, CHANGED);

export function useArchive(): ArchiveState {
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [keepPrints, setKeep] = useState<KeepPrints>(loadKeepPrints);
  const [pruning, setPruning] = useState(false);
  /** La pulizia dell'avvio: la aspetta ogni lettura dell'elenco */
  const startup = useRef<Promise<unknown> | null>(null);

  /** Toglie le stampe più vecchie di `days` giorni; false se non è riuscito (il motivo va nella riga) */
  const prune = useCallback(async (days: number) => {
    setPruning(true);
    try {
      await prunePrints(days);
      return true;
    } catch (e) {
      setMessage(failure("Non ho tolto le stampe vecchie", e));
      return false;
    } finally {
      setPruning(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    setMessage(null);
    // Alla prima lettura, con una scelta salvata, prima si tolgono le stampe
    // vecchie; se non riesce l'elenco si legge lo stesso
    if (!startup.current) {
      const days = loadKeepPrints();
      startup.current = days ? prune(days) : Promise.resolve();
    }
    await startup.current;
    try {
      setEntries(await listDocuments());
    } catch (e) {
      setEntries((prev) => prev ?? []);
      setMessage(failure("Non riesco a leggere l'archivio", e));
    }
  }, [prune]);

  const setKeepPrints = useCallback(
    async (days: KeepPrints) => {
      saveKeepPrints(days);
      setKeep(days);
      if (days === null) return;
      setMessage(null);
      // Non riuscita: l'elenco resta com'era
      if (!(await prune(days))) return;
      try {
        setEntries(await listDocuments());
      } catch (e) {
        setMessage(failure("Non riesco a leggere l'archivio", e));
      }
    },
    [prune],
  );

  // Letto subito (è una cartella locale): la prima apertura dell'Archivio
  // trova già l'elenco e non passa da "Leggo l'archivio…" all'elenco.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const add = useCallback((entry: ArchiveEntry) => {
    setEntries((prev) => [entry, ...(prev ?? []).filter((x) => x.id !== entry.id)]);
  }, []);

  const addPrint = useCallback(
    async (request: PrintRequest, thumbnail: Blob) => {
      const [file] = request.files;
      if (!file || request.files.length > 1) throw new Error("Si archivia la stampa di un solo file");
      add(await archivePrint({ name: printName(file), file, settings: toPrintRecord(request), thumbnail }));
    },
    [add],
  );

  const save = useCallback(
    async (name: string, dpi: number, pages: readonly Blob[], format?: SaveFormat) => {
      try {
        const entry = await savePages(name, dpi, pages, format);
        add(entry);
        return entry;
      } catch (e) {
        return saveFailure(e);
      }
    },
    [add],
  );

  const replace = useCallback(async (id: string, dpi: number, pages: readonly Blob[]) => {
    try {
      const entry = await replacePages(id, dpi, pages);
      setEntries((prev) => prev?.map((x) => (x.id === entry.id ? entry : x)) ?? prev);
      return entry;
    } catch (e) {
      return saveFailure(e);
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    setMessage(null);
    try {
      await deleteScan(id);
      setEntries((prev) => prev?.filter((x) => x.id !== id) ?? prev);
      return true;
    } catch (e) {
      setMessage(failure("Non riesco a eliminare la scansione", e));
      return false;
    }
  }, []);

  /** Le eliminazioni che aspettano il Cestino: per id, il loro timer */
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  const unpend = useCallback((id: string) => {
    setPending((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const trash = useCallback(
    (id: string) => {
      clearTimeout(timers.current.get(id));
      setPending((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
      const timer = setTimeout(() => {
        timers.current.delete(id);
        trashDocument(id).then(
          () => {
            setEntries((prev) => prev?.filter((x) => x.id !== id) ?? prev);
            unpend(id);
          },
          (e: unknown) => {
            // Resta sul disco: ricompare, con il motivo
            unpend(id);
            setMessage(failure("Non riesco a spostare il documento nel Cestino", e));
          },
        );
      }, TRASH_DELAY_MS);
      timers.current.set(id, timer);
    },
    [unpend],
  );

  const undoTrash = useCallback(
    (id: string) => {
      const timer = timers.current.get(id);
      // Già partito verso il Cestino: troppo tardi
      if (timer === undefined) return;
      clearTimeout(timer);
      timers.current.delete(id);
      unpend(id);
    },
    [unpend],
  );

  // App chiusa prima del Cestino: il documento resta e ricompare al riavvio
  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const timer of map.values()) clearTimeout(timer);
      map.clear();
    };
  }, []);

  const visible = useMemo(
    () => (entries && pending.size > 0 ? entries.filter((x) => !pending.has(x.id)) : entries),
    [entries, pending],
  );

  const rename = useCallback(async (id: string, name: string) => {
    try {
      const entry = await renameDocument(id, name);
      setEntries((prev) => prev?.map((x) => (x.id === id ? entry : x)) ?? prev);
      return null;
    } catch (e) {
      const error = asCommandError(e);
      // Nome già usato o non valido: il messaggio di Rust è già quello da mostrare
      return error.kind === "name-taken" || error.kind === "invalid-name"
        ? error.message
        : failure("Non riesco a rinominare il documento", e);
    }
  }, []);

  return {
    entries: visible,
    message,
    report: setMessage,
    refresh,
    add,
    addPrint,
    savePages: save,
    replacePages: replace,
    remove,
    trash,
    undoTrash,
    rename,
    keepPrints,
    setKeepPrints,
    pruning,
  };
}
