// Il foglio da comporre in Documenti: si salva da solo poco dopo ogni modifica e prima di lasciarlo, e si riapre con
// i suoi file. Un salvataggio alla volta: vale quello che finisce per ultimo (saveComposition).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { asCommandError, readComposition, saveComposition } from "../api";
import { composeSheet } from "./composeSheet";
import { sheetSize, usedSources, type Composition } from "./composition";
import { openDocument } from "./pages";
import { withCause } from "./scan";
import type { ArchiveState } from "./useArchive";
import type { CompositionState, OpenSource } from "./useComposition";
import { documentPreviews } from "./usePreview";
import { thumbnailSize } from "./usePrintRun";

/** Il nome finché non lo si cambia in Documenti */
export const UNTITLED = "Foglio senza titolo";

/** Quanto si aspetta dopo la prima modifica non salvata: le altre intanto si salvano con lei */
export const SAVE_DELAY_MS = 500;

/** Una composizione letta da Documenti, con i file già aperti */
export interface OpenedSheets {
  id: string;
  name: string;
  composition: Composition;
  sources: Map<string, OpenSource>;
}

/** Il documento in cui si salva */
interface Saved {
  /** null finché non si è salvato la prima volta */
  id: string | null;
  name: string;
  composition: Composition | null;
  /** I file che sono già nell'archivio */
  files: ReadonlySet<string>;
  running: Promise<boolean> | null;
}

const unsaved = (): Saved => ({ id: null, name: UNTITLED, composition: null, files: new Set(), running: null });

export interface SavedSheets {
  /** Il nome in Documenti, o «Foglio senza titolo» */
  name: string;
  /** "new": mai riempito, non si salva; "pending": ci sono modifiche che non sono ancora in Documenti */
  status: "new" | "pending" | "saved" | "failed";
  /** Perché l'ultimo salvataggio non è riuscito */
  error: string | null;
  /** Salva subito quello che manca; false se non è riuscito */
  flush: () => Promise<boolean>;
  /** Come `adjust` della composizione; se non c'era niente da salvare resta così: aprire un foglio non lo cambia in Documenti */
  adapt: CompositionState["adjust"];
  /** Il foglio aperto diventa questo */
  load: (opened: OpenedSheets) => void;
  /** Lascia il foglio, anche quello che non è salvato */
  close: () => void;
  /**
   * Lascia il foglio per eliminarlo: prima lo salva com'è, così dal Cestino torna intero, e non si risalva più da solo.
   * null, e il foglio resta aperto, se non si riesce a salvarlo (le ultime modifiche si perderebbero) o se intanto
   * `may` non vale più
   */
  discard: (may: () => boolean) => Promise<{ id: string; name: string } | null>;
  /** Il suo id in Documenti; null finché non si salva */
  id: string | null;
}

/** Legge una composizione da Documenti e apre i suoi file, o dice perché non si può */
export async function openSaved(id: string): Promise<OpenedSheets | string> {
  const sources = new Map<string, OpenSource>();
  try {
    const { name, composition, sources: files } = await readComposition(id);
    // Uno alla volta, e senza i limiti di openFiles: sono i file che il foglio aveva già
    for (const { id: source, file } of files) sources.set(source, { file, doc: await openDocument(file) });
    return { id, name, composition, sources };
  } catch (e) {
    releaseSheets(sources);
    const error = asCommandError(e);
    return error.kind === "not-found"
      ? "Il foglio non c'è più: forse è stato spostato o cancellato dal Finder."
      : withCause("Non riesco ad aprire il foglio", error.message);
  }
}

export function releaseSheets(sources: ReadonlyMap<string, OpenSource>) {
  for (const s of sources.values()) s.doc.release();
}

/** Il primo foglio, piccolo; `real` false se è rimasto bianco perché non si disegna */
async function drawThumbnail(c: Composition, sources: ReadonlyMap<string, OpenSource>): Promise<{ blob: Blob; real: boolean }> {
  const { width, height } = sheetSize(c);
  const view = { area: { x: 0, y: 0, width, height }, ...thumbnailSize({ widthHmm: width * 100, heightHmm: height * 100 }) };
  const docs = new Map([...sources].map(([id, s]) => [id, s.doc]));
  // Una foto che non si disegna non deve fermare il salvataggio: resta il foglio bianco
  return composeSheet(c.sheets[0], docs, view).then(
    (blob) => ({ blob, real: true }),
    async () => ({ blob: await composeSheet({ id: "", elements: [] }, docs, view), real: false }),
  );
}

export function useSavedSheets(work: CompositionState, archive: Pick<ArchiveState, "entries" | "add">): SavedSheets {
  const { composition, busy, load: loadWork, clear: clearWork, adjust } = work;
  const latest = useRef(work);
  latest.current = work;
  const { add } = archive;

  const doc = useRef(unsaved());
  /** Quello che si vede del salvataggio: `doc` cambia senza ridisegnare */
  const [shown, setShown] = useState<{ id: string | null; name: string; composition: Composition | null }>(doc.current);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const stopTimer = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  /** La miniatura dell'ultimo primo foglio: spostando qualcosa sugli altri non si ridisegna */
  const thumbnail = useRef<{ of: Composition; blob: Blob } | null>(null);
  const thumbnailOf = useCallback(async (c: Composition, sources: ReadonlyMap<string, OpenSource>) => {
    const was = thumbnail.current;
    if (was && was.of.sheets[0] === c.sheets[0] && was.of.paper === c.paper && was.of.landscape === c.landscape) return was.blob;
    const { blob, real } = await drawThumbnail(c, sources);
    thumbnail.current = real ? { of: c, blob } : null;
    return blob;
  }, []);

  /** C'è qualcosa da salvare: un foglio mai riempito non conta */
  const isDirty = useCallback(() => {
    const now = latest.current.composition;
    return now !== doc.current.composition && (doc.current.id !== null || usedSources(now).size > 0);
  }, []);

  const saveOnce = useCallback(
    async (to: Saved): Promise<boolean> => {
      const { composition: now, sources } = latest.current;
      try {
        const files = [...usedSources(now)].map((id) => {
          const source = sources.get(id);
          if (!source) throw new Error("manca il file di un elemento del foglio");
          return { id, file: source.file };
        });
        const image = await thumbnailOf(now, sources);
        const send = (id: string | null) =>
          saveComposition({ id: id ?? undefined, name: to.name, composition: now, sources: files, thumbnail: image }, id === null ? undefined : to.files);
        const entry = await send(to.id).catch((e: unknown) => {
          // Eliminato da Documenti mentre era aperto: quello che si vede si salva come nuovo
          if (to.id !== null && asCommandError(e).kind === "not-found") return send(null);
          throw e;
        });
        Object.assign(to, { id: entry.id, name: entry.name, composition: now, files: new Set(files.map((f) => f.id)) });
        documentPreviews.drop(entry.id);
        add(entry);
        if (doc.current === to) {
          setShown({ id: entry.id, name: entry.name, composition: now });
          setError(null);
        }
        return true;
      } catch (e) {
        if (doc.current === to) setError(withCause("Il motivo", asCommandError(e).message));
        return false;
      }
    },
    [add, thumbnailOf],
  );

  const schedule = useCallback(() => {
    if (timer.current !== null || doc.current.running || latest.current.busy || !isDirty()) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      // Un gesto in corso si salva quando finisce
      if (!latest.current.busy) void save();
    }, SAVE_DELAY_MS);
  }, [isDirty]);

  const save = useCallback((): Promise<boolean> => {
    const to = doc.current;
    if (to.running) return to.running;
    stopTimer();
    const tried = latest.current.composition;
    to.running = saveOnce(to).then((ok) => {
      to.running = null;
      // Cambiato intanto: si salva anche quello. Non riuscito, si riprova alla modifica dopo
      if (doc.current === to && (ok || latest.current.composition !== tried)) schedule();
      return ok;
    });
    return to.running;
  }, [saveOnce, schedule, stopTimer]);

  useEffect(schedule, [composition, busy, schedule]);
  useEffect(() => stopTimer, [stopTimer]);

  const flush = useCallback(async () => {
    // Quello in corso può essere partito prima dell'ultima modifica
    await doc.current.running;
    while (isDirty()) if (!(await save())) return false;
    return true;
  }, [isDirty, save]);

  const adapt = useCallback<CompositionState["adjust"]>(
    (to) => {
      const now = latest.current.composition;
      const next = to(now);
      if (doc.current.composition === now) {
        doc.current.composition = next;
        setShown((was) => ({ ...was, composition: next }));
      }
      // Lo stesso oggetto segnato come salvato
      adjust((c) => (c === now ? next : to(c)));
    },
    [adjust],
  );

  const become = useCallback(
    (next: Saved) => {
      stopTimer();
      doc.current = next;
      thumbnail.current = null;
      setShown(next);
      setError(null);
    },
    [stopTimer],
  );
  const load = useCallback(
    ({ id, name, composition: opened, sources }: OpenedSheets) => {
      become({ id, name, composition: opened, files: new Set(sources.keys()), running: null });
      loadWork(opened, sources);
    },
    [become, loadWork],
  );
  const close = useCallback(() => {
    become(unsaved());
    clearWork();
  }, [become, clearWork]);

  const discard = useCallback(async (may: () => boolean) => {
    if (!(await flush()) || !may()) return null;
    const { id, name } = doc.current;
    if (id === null) return null;
    close();
    return { id, name };
  }, [flush, close]);

  // Il nome si cambia in Documenti
  const listed = archive.entries?.find((e) => e.id === shown.id)?.name;
  const name = listed ?? shown.name;
  useEffect(() => {
    // Eliminato e salvato di nuovo, tiene l'ultimo nome
    if (listed && doc.current.id === shown.id) doc.current.name = listed;
  }, [listed, shown.id]);
  const dirty = composition !== shown.composition;
  const status = shown.id === null && usedSources(composition).size === 0 ? "new" : !dirty ? "saved" : error ? "failed" : "pending";
  return useMemo(() => ({ id: shown.id, name, status, error: status === "failed" ? error : null, flush, adapt, load, close, discard }), [shown.id, name, status, error, flush, adapt, load, close, discard]);
}
