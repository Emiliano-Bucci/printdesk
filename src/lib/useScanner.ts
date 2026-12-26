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
  type CommandError,
  type Endpoint,
  type SaveFormat,
  type ScanEvent,
  type ScannerCapabilities,
  type ScanOutcome,
  type ScanSettings,
} from "../api";
import { DEFAULT_SETTINGS, fitSettings, scanName, type ScanPhase } from "./scan";
import { loadScanner, loadScanPrefs, printerKey, saveScanner, saveScanPrefs, type SavedPrinter } from "./storage";

export interface ScannerState {
  /** Indirizzo eSCL dello scanner; null finché non è trovato */
  target: Endpoint | null;
  caps: ScannerCapabilities | null;
  /** Ricerca dello scanner o lettura delle capacità in corso */
  finding: boolean;
  loadError: CommandError | null;
  /** Prima apertura di chi scansiona (l'editor, la fotocopia): cerca lo scanner */
  ensureLoaded: () => void;
  reload: () => Promise<void>;

  /** Impostazioni già messe d'accordo con lo scanner */
  settings: ScanSettings;
  change: (patch: Partial<ScanSettings>) => void;

  /** null quando non c'è nessuna scansione in corso */
  phase: ScanPhase | null;
  cancelling: boolean;
  /**
   * Una scansione temporanea (la modalità scansione dell'editor, la
   * fotocopia): `startScan` con `keep: "temp"`, fuori dall'archivio. Si
   * risolve con l'esito, o rifiuta con il CommandError (anche "busy" se c'è
   * già una scansione in corso, "unreachable" se lo scanner non è ancora
   * trovato).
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

export function useScanner(printer: SavedPrinter): ScannerState {
  // La stampante e il suo indirizzo: cambiando uno dei due si riparte
  const place = `${printerKey(printer)}|${printer.target.host}`;
  const cached = useMemo(() => loadScanner(printer), [place]);
  const [target, setTarget] = useState<Endpoint | null>(cached?.target ?? null);
  const [caps, setCaps] = useState<ScannerCapabilities | null>(cached?.caps ?? null);
  const [finding, setFinding] = useState(false);
  const [loadError, setLoadError] = useState<CommandError | null>(null);
  const [prefs, setPrefs] = useState(() => loadScanPrefs() ?? { settings: DEFAULT_SETTINGS });
  const [phase, setPhase] = useState<ScanPhase | null>(null);
  const [cancelling, setCancelling] = useState(false);

  /** Dove si è cercato l'ultima volta (`place`) */
  const searched = useRef<string | null>(null);
  const placeRef = useRef(place);
  placeRef.current = place;
  /** Cresce a ogni ricerca: il risultato di una ricerca superata si scarta */
  const generation = useRef(0);
  const scanning = useRef(false);
  const targetRef = useRef(target);
  targetRef.current = target;
  const printerRef = useRef(printer);
  printerRef.current = printer;

  const reload = useCallback(async () => {
    const at = placeRef.current;
    searched.current = at;
    const run = ++generation.current;
    const current = () => run === generation.current && placeRef.current === at;
    setFinding(true);
    setLoadError(null);
    const p = printerRef.current;
    try {
      // Indirizzo ricordato: di solito basta. Se non risponde, si cerca
      // di nuovo in rete.
      let found = loadScanner(p)?.target ?? null;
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
      saveScanner(p, { target: found, caps: read });
    } catch (e) {
      if (current()) setLoadError(asCommandError(e));
    } finally {
      if (current()) setFinding(false);
    }
  }, []);

  // Un'altra stampante, o la stessa a un altro indirizzo: si riparte da quello
  // che si sa di lei, già in questo disegno. Mai a metà scansione: durante,
  // la stampante non si cambia (Shell)
  const [shownPlace, setShownPlace] = useState(place);
  if (shownPlace !== place) {
    setShownPlace(place);
    setTarget(cached?.target ?? null);
    setCaps(cached?.caps ?? null);
    setLoadError(null);
    setFinding(false);
  }

  // Si chiude l'app a metà: la scansione non deve restare appesa
  useEffect(
    () => () => {
      if (scanning.current) void cancelScan();
    },
    [],
  );

  // Cambia con la stampante: chi ha lo scanner aperto (un effetto con `ensureLoaded`) cerca subito
  // quello di adesso; a schermate chiuse si aspetta che serva
  const ensureLoaded = useCallback(() => {
    if (searched.current !== place) void reload();
  }, [place, reload]);

  const settings = useMemo(() => fitSettings(prefs.settings, caps), [prefs.settings, caps]);

  const change = useCallback((patch: Partial<ScanSettings>) => {
    setPrefs((p) => {
      const next = { ...p, settings: { ...p.settings, ...patch } };
      saveScanPrefs(next);
      return next;
    });
  }, []);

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
    change,
    phase,
    cancelling,
    scanTemp,
    cancel,
  };
}
