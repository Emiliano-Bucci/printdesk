// Le altre stampanti, per l'elenco «Passa a»: quali si trovano in rete adesso e
// come stanno. Si guarda solo a elenco aperto. La coda di Rust è una sola per
// tutte (queue.rs): una che non c'è, chiesta a vuoto, terrebbe ferma quella in
// uso, quindi lo stato si legge solo di quelle che la ricerca ha trovato.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { discoverPrinters, endpointOf, printerStatus, sameEndpoint, type FoundPrinter, type PrinterStatus } from "../api";
import { blockingAlerts, describe } from "./describe";
import { loadLastStatus, normalizeUuid, printerKey, shortLabel, type SavedPrinter } from "./storage";
import { isStranger } from "./usePrinterStatus";
import { usePoll } from "./usePoll";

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

/** La stessa stampante: per uuid, o per indirizzo se una delle due non lo dice */
export const samePrinter = (a: SavedPrinter, b: SavedPrinter) => (a.uuid && b.uuid ? a.uuid === b.uuid : sameEndpoint(a.target, b.target));
const isSame = (p: SavedPrinter, f: FoundPrinter) => samePrinter(p, savedFrom(f));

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

const RANK: NearbyState[] = ["ready", "trouble", "online", "looking", "missing"];
/** Tolta quella in uso, a quale passare: la prima che risponde, se no la prima vista in rete */
export const nextPrinter = (others: readonly Neighbour[]): SavedPrinter | null =>
  [...others].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state))[0]?.printer ?? null;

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
  /** Collegata con l'indirizzo un attimo fa: vale anche se la rete non la mostra */
  byHand?: boolean;
}

const recent = (at: number) => Date.now() - at < STATUS_EVERY_MS;

/**
 * Le stampanti di `all` tranne quella in uso. `open`: l'elenco è aperto. Finché lo è
 * si cerca in rete ogni minuto, e subito quando se ne aggiunge una; lo stato invece si
 * chiede una volta sola, o quando una ricompare: la porta 631 della HP si blocca
 */
export function useNearby(all: readonly SavedPrinter[], active: SavedPrinter, open: boolean): Neighbour[] {
  /** L'ultima ricerca, e per quali stampanti: una aggiunta dopo è ancora da cercare */
  const [found, setFound] = useState<{ list: FoundPrinter[]; asked: ReadonlySet<string> } | null>(null);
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
  const othersKey = others.map(printerKey).join(" ");
  /** Quelle dell'elenco di prima: una che non c'era, e non è in uso, è stata appena aggiunta */
  const known = useRef<ReadonlySet<string>>(new Set(all.map(printerKey)));
  const added = useRef(new Set<string>());
  /** Lo stato già chiesto da quando l'elenco è aperto */
  const read = useRef(new Set<string>());
  /** Cambia chiudendo l'elenco o cambiandolo: una ricerca partita prima non conta più */
  const turn = useRef(0);

  useEffect(() => {
    const keys = all.map(printerKey);
    for (const key of keys) if (!known.current.has(key)) added.current.add(key);
    // Usata, quello che se ne sa non viene più dall'averla collegata a mano
    added.current.delete(activeKey);
    known.current = new Set(keys);
  }, [all, activeKey]);

  // Prima del giro qui sotto, che riparte con le stesse dipendenze
  useEffect(() => {
    if (!looking) return;
    read.current.clear();
    // Riaperto dopo un po', o su un'altra rete: quello che si sapeva non vale più
    const last: Record<string, Read> = {};
    for (const p of othersRef.current) {
      const key = printerKey(p);
      const status = loadLastStatus(key);
      if (!status || !recent(status.checkedAt)) continue;
      last[key] = { at: status.checkedAt, status, stranger: false, byHand: added.current.has(key) };
      asked.current.set(key, Math.max(status.checkedAt, asked.current.get(key) ?? 0));
    }
    // Di ognuna vale la lettura più nuova: può averla fatta mentre era in uso
    setReads((r) => {
      const kept = Object.entries(r).filter(([key, read]) => recent(read.at) && read.at >= (last[key]?.at ?? 0));
      return { ...last, ...Object.fromEntries(kept) };
    });
    if (!recent(searchedAt.current)) setFound(null);
    return () => {
      turn.current += 1;
    };
  }, [looking, othersKey]);

  // Con `othersKey` fra le dipendenze una aggiunta fa ripartire il giro
  const look = useCallback(async () => {
    const mine = turn.current;
    const closed = () => turn.current !== mine;
    let nearby: FoundPrinter[];
    try {
      nearby = await discoverPrinters(SEARCH_MS);
    } catch (e) {
      console.error("discover_printers", e);
      nearby = [];
    }
    if (closed()) return;
    searchedAt.current = Date.now();
    const seen = new Map<string, FoundPrinter>();
    for (const p of othersRef.current) {
      const f = nearby.find((f) => isSame(p, f));
      if (f) seen.set(printerKey(p), f);
      else read.current.delete(printerKey(p));
    }
    setReads((r) => Object.fromEntries(Object.entries(r).filter(([key, read]) => seen.has(key) || recent(read.at))));
    setFound({ list: nearby, asked: new Set(othersRef.current.map(printerKey)) });
    // Una alla volta, e chiuso l'elenco non se ne chiedono altre
    for (const p of othersRef.current) {
      const key = printerKey(p);
      const f = seen.get(key);
      if (!f || read.current.has(key) || recent(asked.current.get(key) ?? -Infinity)) continue;
      read.current.add(key);
      asked.current.set(key, Date.now());
      const status = await printerStatus(endpointOf(f)).catch(() => null);
      setReads((r) => ({ ...r, [key]: { at: Date.now(), status, stranger: !!status && isStranger(p, status) } }));
      if (closed()) return;
    }
  }, [othersKey]);
  usePoll(look, STATUS_EVERY_MS, looking, STATUS_EVERY_MS);

  return useMemo(
    () =>
      others.map((p): Neighbour => {
        const key = printerKey(p);
        const read = reads[key];
        const f = found?.list.find((f) => isSame(p, f));
        if (!f && read?.byHand && read.status) return { printer: p, ...nearbyWord(read.status) };
        if (!found?.asked.has(key) && !f) return { printer: p, state: "looking", word: "la cerco" };
        if (!f || read?.stranger) return { printer: p, state: "missing", word: "non trovata" };
        return { printer: { ...p, target: endpointOf(f) }, ...nearbyWord(read?.status ?? null) };
      }),
    [others, found, reads],
  );
}
