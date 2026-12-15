// L'anteprima di una scansione dell'archivio: la Scansione (ultima scansione)
// e la Scrivania (Recenti).
import { useEffect, useState } from "react";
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
