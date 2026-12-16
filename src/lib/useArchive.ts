// I documenti salvati su questo Mac, scansioni e stampe. Vive sopra le
// schermate: Scansione mostra l'ultima, Archivio le elenca tutte.
import { useCallback, useEffect, useState } from "react";
import {
  archivePrint,
  asCommandError,
  deleteScan,
  documentFile,
  listDocuments,
  openScan,
  printSettings,
  renameDocument,
  revealScan,
  type ArchiveEntry,
} from "../api";
import { parsePrintRecord, toPrintRecord, type PrintRecord } from "./printRecord";
import { withCause } from "./scan";
import { documentName, type PrintRequest } from "./usePrintRun";

export interface ArchiveState {
  /** Dalla più recente; null finché non è letto */
  entries: ArchiveEntry[] | null;
  /** Errore da mostrare nella riga dell'Archivio */
  message: string | null;
  report: (message: string | null) => void;
  /** Rilegge la cartella (file cancellati dal Finder) */
  refresh: () => Promise<void>;
  /** Una scansione appena salvata va in cima */
  add: (entry: ArchiveEntry) => void;
  /**
   * Archivia una stampa riuscita di un solo file, che va in cima. Rifiuta se
   * non è riuscito: lo dice il risultato della stampa, non la riga dell'Archivio.
   */
  addPrint: (request: PrintRequest, thumbnail: Blob) => Promise<void>;
  /** false se non è riuscito: il motivo va nella riga dell'Archivio */
  remove: (id: string) => Promise<boolean>;
  /** Dà un nome nuovo al documento. Si risolve con il testo dell'errore, da
   *  mostrare sotto il campo, o null se è andata bene (la lista è aggiornata) */
  rename: (id: string, name: string) => Promise<string | null>;
}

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

export function useArchive(): ArchiveState {
  const [entries, setEntries] = useState<ArchiveEntry[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setMessage(null);
    try {
      setEntries(await listDocuments());
    } catch (e) {
      setEntries((prev) => prev ?? []);
      setMessage(failure("Non riesco a leggere l'archivio", e));
    }
  }, []);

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

  return { entries, message, report: setMessage, refresh, add, addPrint, remove, rename };
}
