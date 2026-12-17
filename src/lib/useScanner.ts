// Scanner della stampante e scansione in corso. Vive sopra le schermate,
// così una scansione continua se si cambia sezione o si apre la ricerca.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  asCommandError,
  cancelScan,
  ESCL,
  findScanner,
  sameEndpoint,
  scannerCapabilities,
  startScan,
  type ArchiveEntry,
  type CommandError,
  type Endpoint,
  type SaveFormat,
  type ScanEvent,
  type ScannerCapabilities,
  type ScanOutcome,
  type ScanSettings,
  type ScanSource,
} from "../api";
import { DEFAULT_SETTINGS, fitSettings, incompleteText, scanErrorText, scanName, type ScanPhase } from "./scan";
import { loadScanner, loadScanPrefs, saveScanner, saveScanPrefs, type SavedPrinter, type ScanPrefs } from "./storage";

export interface ScanMessage {
  /** "error" anche per gli avvisi (scansione incompleta): stessa icona e colore */
  tone: "info" | "error";
  text: string;
}

export interface ScannerState {
  /** Indirizzo eSCL dello scanner; null finché non è trovato */
  target: Endpoint | null;
  caps: ScannerCapabilities | null;
  /** Ricerca dello scanner o lettura delle capacità in corso */
  finding: boolean;
  loadError: CommandError | null;
  /** Prima apertura della schermata: cerca lo scanner */
  ensureLoaded: () => void;
  reload: () => Promise<void>;

  /** Impostazioni già messe d'accordo con lo scanner */
  settings: ScanSettings;
  format: SaveFormat;
  change: (patch: Partial<ScanSettings>) => void;
  setFormat: (format: SaveFormat) => void;

  /** null quando non c'è nessuna scansione in corso */
  phase: ScanPhase | null;
  cancelling: boolean;
  /** Esito da mostrare nella riga della schermata Scansione */
  message: ScanMessage | null;
  /** Un errore (o null per toglierlo) nella riga della schermata Scansione */
  report: (error: string | null) => void;
  start: () => Promise<void>;
  /**
   * Una scansione temporanea (la fotocopia): `startScan` con `keep: "temp"`,
   * con la stessa fase e lo stesso Annulla di `start`, ma niente archivio,
   * niente `onSaved`/`onScanned` e niente riga dei messaggi. Si risolve con
   * l'esito, o rifiuta con il CommandError (anche "busy" se c'è già una
   * scansione in corso, "unreachable" se lo scanner non è ancora trovato).
   */
  scanTemp: (settings: ScanSettings) => Promise<ScanOutcome>;
  cancel: () => void;
}

/** La fase della scansione che segue gli eventi di start_scan, con l'ora in cui arriva ognuno */
function phaseOf(e: ScanEvent, format: SaveFormat): ScanPhase {
  if (e.event === "started") return { step: "starting" };
  const at = Date.now();
  if (e.event === "scanning") return { step: "scanning", page: e.page, at };
  if (e.event === "pageReceived") return { step: "received", page: e.page, bytes: e.bytes, at };
  return { step: "saving", format, at };
}

/**
 * `onSaved` riceve ogni scansione salvata, per metterla nell'archivio.
 * `onScanned`, dopo, la stessa voce con da dove è stata letta: chi la apre
 * nell'editor (lotto 3, T6). Una scansione non salvata non arriva a nessuno.
 */
export function useScanner(
  printer: SavedPrinter,
  onSaved: (entry: ArchiveEntry) => void,
  onScanned?: (entry: ArchiveEntry, source: ScanSource) => void,
): ScannerState {
  const host = printer.target.host;
  const cached = useMemo(() => loadScanner(host), [host]);
  const [target, setTarget] = useState<Endpoint | null>(cached?.target ?? null);
  const [caps, setCaps] = useState<ScannerCapabilities | null>(cached?.caps ?? null);
  const [finding, setFinding] = useState(false);
  const [loadError, setLoadError] = useState<CommandError | null>(null);
  const [prefs, setPrefs] = useState(() => loadScanPrefs() ?? { settings: DEFAULT_SETTINGS, format: "pdf" as SaveFormat });
  const [phase, setPhase] = useState<ScanPhase | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState<ScanMessage | null>(null);

  const loadStarted = useRef(false);
  /** Cresce a ogni ricerca: il risultato di una ricerca superata si scarta */
  const generation = useRef(0);
  const scanning = useRef(false);
  const targetRef = useRef(target);
  targetRef.current = target;
  const printerRef = useRef(printer);
  printerRef.current = printer;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const onScannedRef = useRef(onScanned);
  onScannedRef.current = onScanned;

  const reload = useCallback(async () => {
    loadStarted.current = true;
    const run = ++generation.current;
    const current = () => run === generation.current;
    setFinding(true);
    setLoadError(null);
    const p = printerRef.current;
    try {
      // Indirizzo ricordato: di solito basta. Se non risponde, si cerca
      // di nuovo in rete.
      let found = loadScanner(p.target.host)?.target ?? null;
      let read = found ? await scannerCapabilities(found).catch(() => null) : null;
      if (!found || !read) {
        found = (await findScanner(p.target)).target;
        read = await scannerCapabilities(found);
      }
      if (!current()) return;
      // Stesso scanner: si tiene lo stesso oggetto, così chi lo usa non riparte
      const same = found;
      setTarget((t) => (t && sameEndpoint(t, same, ESCL) ? t : same));
      setCaps(read);
      saveScanner({ target: found, caps: read });
    } catch (e) {
      if (current()) setLoadError(asCommandError(e));
    } finally {
      if (current()) setFinding(false);
    }
  }, []);

  // La stampante ha cambiato IP (un'altra rimonta le sezioni, App.tsx): si
  // riparte da quello che si sa di lei e, se la schermata Scansione l'aveva
  // già cercato, si cerca di nuovo lo scanner. Mai a metà scansione: il nuovo
  // indirizzo si accetta solo a stampante libera (usePrinterStatus).
  const shownHost = useRef(host);
  useEffect(() => {
    if (shownHost.current === host) return;
    shownHost.current = host;
    setTarget(cached?.target ?? null);
    setCaps(cached?.caps ?? null);
    setLoadError(null);
    setMessage(null);
    // reload() scarta anche il risultato di una ricerca ancora in corso
    if (loadStarted.current) void reload();
  }, [host, cached, reload]);

  // Si chiude l'app a metà: la scansione non deve restare appesa
  useEffect(
    () => () => {
      if (scanning.current) void cancelScan();
    },
    [],
  );

  const ensureLoaded = useCallback(() => {
    if (!loadStarted.current) void reload();
  }, [reload]);

  const settings = useMemo(() => fitSettings(prefs.settings, caps), [prefs.settings, caps]);

  // Cambiare un'impostazione toglie l'esito della scansione di prima
  const updatePrefs = useCallback((update: (p: ScanPrefs) => ScanPrefs) => {
    setMessage(null);
    setPrefs((p) => {
      const next = update(p);
      saveScanPrefs(next);
      return next;
    });
  }, []);
  const change = useCallback(
    (patch: Partial<ScanSettings>) => updatePrefs((p) => ({ ...p, settings: { ...p.settings, ...patch } })),
    [updatePrefs],
  );
  const setFormat = useCallback((format: SaveFormat) => updatePrefs((p) => ({ ...p, format })), [updatePrefs]);

  const report = useCallback((error: string | null) => setMessage(error ? { tone: "error", text: error } : null), []);

  const start = useCallback(async () => {
    const scanner = targetRef.current;
    if (!scanner || scanning.current) return;
    scanning.current = true;
    setMessage(null);
    setCancelling(false);
    setPhase({ step: "starting" });
    const format = prefs.format;
    const { source } = settings;
    let saved: ArchiveEntry | null = null;
    try {
      const { entry, incomplete } = await startScan(scanner, { settings, format, name: scanName(new Date()) }, (e) =>
        setPhase(phaseOf(e, format)),
      );
      onSavedRef.current(entry);
      saved = entry;
      if (incomplete) {
        setMessage({ tone: "error", text: incompleteText(incomplete.pages, incomplete.reason) });
      } else {
        const where = entry.files.length === 1 ? entry.files[0] : `${entry.files.length} immagini`;
        setMessage({ tone: "info", text: `Salvata nell'archivio: ${where}.` });
      }
    } catch (e) {
      const text = scanErrorText(asCommandError(e));
      setMessage(text ? { tone: "error", text } : { tone: "info", text: "Scansione annullata." });
    } finally {
      scanning.current = false;
      setPhase(null);
      setCancelling(false);
    }
    // A scansione chiusa (pulsante di nuovo libero): chi la apre trova la stampante libera
    if (saved) onScannedRef.current?.(saved, source);
  }, [prefs.format, settings]);

  const scanTemp = useCallback(async (temp: ScanSettings): Promise<ScanOutcome> => {
    const scanner = targetRef.current;
    if (!scanner) throw { kind: "unreachable", message: "scanner non ancora trovato" } satisfies CommandError;
    if (scanning.current) throw { kind: "busy", message: "scansione già in corso" } satisfies CommandError;
    scanning.current = true;
    setCancelling(false);
    setPhase({ step: "starting" });
    // Le pagine temporanee restano JPEG: nome e formato non contano (start_scan)
    const format: SaveFormat = "jpeg";
    try {
      return await startScan(scanner, { settings: temp, format, name: scanName(new Date()), keep: "temp" }, (e) =>
        setPhase(phaseOf(e, format)),
      );
    } finally {
      scanning.current = false;
      setPhase(null);
      setCancelling(false);
    }
  }, []);

  const cancel = useCallback(() => {
    if (!scanning.current) return;
    setCancelling(true);
    void cancelScan();
  }, []);

  return {
    target,
    caps,
    finding,
    loadError,
    ensureLoaded,
    reload,
    settings,
    format: prefs.format,
    change,
    setFormat,
    phase,
    cancelling,
    message,
    report,
    start,
    scanTemp,
    cancel,
  };
}
