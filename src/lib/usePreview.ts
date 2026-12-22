// L'anteprima di una scansione dell'archivio: la Scansione (ultima scansione)
// e la Scrivania (Recenti) con usePreview, le schede di Documenti con una
// cache condivisa (createPreviewCache e useCachedPreview).
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { scanPreview } from "../api";

/** Prima pagina dell'archivio come indirizzo blob:, liberato al cambio. */
export function usePreview(id: string | null): string | null {
  const [url, setUrl] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    let made: string | null = null;
    scanPreview(id)
      .then((bytes) => {
        if (!alive) return;
        made = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        setUrl({ id, url: made });
      })
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  return url && url.id === id ? url.url : null;
}

export type PreviewCache = {
  /** Chi mostra l'anteprima di id la tiene finché non chiama la funzione che riceve */
  acquire(id: string, onChange: () => void): () => void;
  /** L'indirizzo blob: dell'anteprima, se è già letta. Leggere conta come uso (è il getSnapshot di useSyncExternalStore): l'anteprima diventa la più recente e non si libera prima che la scheda si sottoscriva */
  get(id: string): string | null;
  /** Dimentica l'anteprima (la scansione non c'è più) e libera il suo indirizzo */
  drop(id: string): void;
};

type Slot = {
  state: "queued" | "loading" | "ready" | "failed";
  url: string | null;
  refs: number;
  listeners: Set<() => void>;
};

/**
 * Le anteprime di molte schede insieme: una sola richiesta per id, al più
 * maxInFlight in volo, e le anteprime che nessuno mostra più tenute per
 * riusarle (al più maxIdle, liberate dalla meno recente). Un errore non si
 * ricorda: con la scheda di nuovo montata si riprova.
 */
export function createPreviewCache({
  maxIdle = 48,
  maxInFlight = 4,
  load = scanPreview,
}: { maxIdle?: number; maxInFlight?: number; load?: (id: string) => Promise<ArrayBuffer> } = {}): PreviewCache {
  // In ordine d'uso: le prime sono le meno recenti
  const slots = new Map<string, Slot>();
  const queue: string[] = [];
  let inFlight = 0;

  const forget = (id: string, slot: Slot) => {
    if (slot.url) URL.revokeObjectURL(slot.url);
    slots.delete(id);
  };

  // La più recente in fondo. Vale anche per la lettura durante il render: una scheda
  // che rientra mentre altre escono, nello stesso commit, legge l'anteprima prima di
  // sottoscriversi, e non deve finire tra le meno recenti da liberare.
  const touch = (id: string, slot: Slot) => {
    slots.delete(id);
    slots.set(id, slot);
  };

  const trim = () => {
    let idle = 0;
    for (const slot of slots.values()) if (slot.refs === 0 && slot.state === "ready") idle++;
    for (const [id, slot] of slots) {
      if (idle <= maxIdle) break;
      if (slot.refs > 0 || slot.state !== "ready") continue;
      forget(id, slot);
      idle--;
    }
  };

  // Dopo il commit: prima di potare lasciamo sottoscriversi le schede appena rese
  let trimQueued = false;
  const scheduleTrim = () => {
    if (trimQueued) return;
    trimQueued = true;
    queueMicrotask(() => {
      trimQueued = false;
      trim();
    });
  };

  const pump = () => {
    while (inFlight < maxInFlight && queue.length > 0) {
      const id = queue.shift()!;
      const slot = slots.get(id);
      if (!slot || slot.state !== "queued") continue;
      slot.state = "loading";
      inFlight++;
      load(id)
        .then(
          (bytes) => {
            if (slots.get(id) !== slot) return;
            slot.url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
            slot.state = "ready";
          },
          () => {
            if (slots.get(id) === slot) slot.state = "failed";
          },
        )
        .finally(() => {
          inFlight--;
          if (slots.get(id) === slot) {
            if (slot.refs === 0 && slot.state === "failed") slots.delete(id);
            else for (const listener of slot.listeners) listener();
            scheduleTrim();
          }
          pump();
        });
    }
  };

  return {
    acquire(id, onChange) {
      let slot = slots.get(id);
      if (slot) touch(id, slot);
      else {
        slot = { state: "queued", url: null, refs: 0, listeners: new Set() };
        slots.set(id, slot);
        queue.push(id);
      }
      const held = slot;
      held.refs++;
      held.listeners.add(onChange);
      pump();
      return () => {
        held.refs--;
        held.listeners.delete(onChange);
        if (slots.get(id) !== held || held.refs > 0) return;
        // Nessuno la aspetta più: in coda non serve, in errore si riproverà
        if (held.state === "queued" || held.state === "failed") slots.delete(id);
        else scheduleTrim();
      };
    },
    get(id) {
      const slot = slots.get(id);
      if (!slot) return null;
      if (slot.url) touch(id, slot);
      return slot.url;
    },
    drop(id) {
      const slot = slots.get(id);
      if (slot) forget(id, slot);
    },
  };
}

/**
 * Le anteprime dei documenti: una richiesta per documento, poche alla volta, riusate
 * fra Documenti (filtri, ricerca, pannello, visite) e la scelta di un documento.
 */
export const documentPreviews = createPreviewCache();

/** L'anteprima di id da una cache condivisa: null finché non è letta o se non si legge */
export function useCachedPreview(cache: PreviewCache, id: string | null): string | null {
  const subscribe = useCallback((onChange: () => void) => (id ? cache.acquire(id, onChange) : () => {}), [cache, id]);
  const read = useCallback(() => (id ? cache.get(id) : null), [cache, id]);
  return useSyncExternalStore(subscribe, read);
}
