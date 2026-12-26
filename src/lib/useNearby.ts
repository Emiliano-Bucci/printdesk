// Le altre stampanti, per l'elenco «Passa a»: quali si trovano in rete adesso e
// come stanno. Si guarda solo a elenco aperto. La coda di Rust è una sola per
// tutte (queue.rs): una che non c'è, chiesta a vuoto, terrebbe ferma quella in
// uso, quindi lo stato si legge solo di quelle che la ricerca ha trovato.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { discoverPrinters, endpointOf, printerStatus, sameEndpoint, type FoundPrinter, type PrinterStatus } from "../api";
import { blockingAlerts, describe } from "./describe";
import { normalizeUuid, printerKey, shortLabel, type SavedPrinter } from "./storage";
import { isStranger } from "./usePrinterStatus";

/** Lo stato di una stampante si chiede al massimo ogni tanto, anche riaprendo l'elenco */
const STATUS_EVERY_MS = 60_000;
const SEARCH_MS = 3_000;

/** Pronta, con un problema, trovata ma senza lo stato, non trovata, o ancora da cercare */
export type NearbyState = "ready" | "trouble" | "online" | "missing" | "looking";

export interface Neighbour {
  /** Con l'indirizzo a cui si trova adesso: usandola, si salva quello */
  printer: SavedPrinter;
  state: NearbyState;
  /** "pronta", "carta finita", "in rete", "non trovata", "la cerco" */
  word: string;
}

const isSame = (p: SavedPrinter, f: FoundPrinter) => {
  const uuid = normalizeUuid(f.uuid);
  return p.uuid && uuid ? p.uuid === uuid : sameEndpoint(p.target, endpointOf(f));
};

/** Una stampante trovata in rete, come si salva */
export const savedFrom = (f: FoundPrinter): SavedPrinter => ({
  target: endpointOf(f),
  label: shortLabel(f.model ?? f.name),
  uuid: normalizeUuid(f.uuid),
});

/**
 * Quella in uso non risponde: cosa proporre fra quelle trovate. Prima una già
 * conosciuta, se no la prima nuova; null se c'è solo lei, o niente
 */
export function suggestPrinter(all: readonly SavedPrinter[], active: SavedPrinter, found: readonly FoundPrinter[]): SavedPrinter | null {
  const others = found.filter((f) => !isSame(active, f));
  for (const p of all) {
    const f = printerKey(p) === printerKey(active) ? undefined : others.find((f) => isSame(p, f));
    if (f) return { ...p, target: endpointOf(f) };
  }
  return others.length > 0 ? savedFrom(others[0]) : null;
}

/** Come sta, in poche parole; `status` null: trovata, ma lo stato non si è letto */
export function nearbyWord(status: PrinterStatus | null): Pick<Neighbour, "state" | "word"> {
  if (!status) return { state: "online", word: "in rete" };
  const problem = blockingAlerts(describe(status))[0];
  if (problem) return { state: "trouble", word: problem.title.charAt(0).toLowerCase() + problem.title.slice(1) };
  return { state: "ready", word: status.state === "processing" ? "in stampa" : "pronta" };
}

interface Read {
  at: number;
  status: PrinterStatus | null;
  /** A quell'indirizzo risponde un'altra stampante */
  stranger: boolean;
}

/** Le stampanti di `all` tranne quella in uso. `open`: l'elenco è aperto */
export function useNearby(all: readonly SavedPrinter[], active: SavedPrinter, open: boolean): Neighbour[] {
  const [found, setFound] = useState<FoundPrinter[] | null>(null);
  const [reads, setReads] = useState<Record<string, Read>>({});
  /** Quando si è chiesto lo stato di ognuna, anche se non ha risposto */
  const asked = useRef(new Map<string, number>());
  const searchedAt = useRef(-Infinity);
  const activeKey = printerKey(active);
  const others = useMemo(() => all.filter((p) => printerKey(p) !== activeKey), [all, activeKey]);
  const othersRef = useRef(others);
  othersRef.current = others;
  // Senza altre stampanti non c'è niente da cercare
  const looking = open && others.length > 0;

  const look = useCallback(async (closed: () => boolean) => {
    let nearby: FoundPrinter[];
    try {
      nearby = await discoverPrinters(SEARCH_MS);
    } catch (e) {
      console.error("discover_printers", e);
      nearby = [];
    }
    if (closed()) return;
    setFound(nearby);
    searchedAt.current = Date.now();
    // Una alla volta, e chiuso l'elenco non se ne chiedono altre
    for (const p of othersRef.current) {
      const key = printerKey(p);
      const f = nearby.find((f) => isSame(p, f));
      if (!f || Date.now() - (asked.current.get(key) ?? -Infinity) < STATUS_EVERY_MS) continue;
      asked.current.set(key, Date.now());
      const status = await printerStatus(endpointOf(f)).catch(() => null);
      setReads((r) => ({ ...r, [key]: { at: Date.now(), status, stranger: !!status && isStranger(p, status) } }));
      if (closed()) return;
    }
  }, []);

  useEffect(() => {
    if (!looking) return;
    // Riaperto dopo un po', o su un'altra rete: quello che si sapeva non vale più
    const old = Date.now() - STATUS_EVERY_MS;
    setReads((r) => Object.fromEntries(Object.entries(r).filter(([, read]) => read.at > old)));
    if (searchedAt.current <= old) setFound(null);
    let closed = false;
    void look(() => closed);
    return () => {
      closed = true;
    };
  }, [looking, look]);

  return useMemo(
    () =>
      others.map((p): Neighbour => {
        if (!found) return { printer: p, state: "looking", word: "la cerco" };
        const f = found.find((f) => isSame(p, f));
        const read = reads[printerKey(p)];
        if (!f || read?.stranger) return { printer: p, state: "missing", word: "non trovata" };
        return { printer: { ...p, target: endpointOf(f) }, ...nearbyWord(read?.status ?? null) };
      }),
    [others, found, reads],
  );
}
