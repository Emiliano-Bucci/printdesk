// I file trascinati sulla finestra: l'editor li apre, il foglio da comporre li mette sul foglio.
import { useEffect, useRef, useState } from "react";

const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

/**
 * Come chiamare quello che passa sopra la finestra: il nome se è un file solo,
 * "3 file" se sono di più. Durante il trascinamento WebKit spesso non dà i
 * file ma solo quanti sono (gli item): allora "il file".
 */
function dragLabel(e: DragEvent): string {
  const files = e.dataTransfer?.files;
  if (files && files.length === 1) return files[0].name;
  const count = files?.length || Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === "file").length;
  return count > 1 ? `${count} file` : "il file";
}

/**
 * Da chiamare all'avvio: un file lasciato sulla finestra non deve mai aprirsi al
 * posto dell'app, anche nelle schermate senza useFileDrop (la ricerca).
 */
export function preventFileNavigation() {
  const stop = (e: DragEvent) => {
    if (hasFiles(e)) e.preventDefault();
  };
  window.addEventListener("dragover", stop);
  window.addEventListener("drop", stop);
}

/** I passaggi che qualcuno accetta: chi non ascolta non li rifiuta al posto suo, in qualunque ordine arrivino */
const accepted = new WeakSet<Event>();

/**
 * Che cosa sta passando sopra la finestra ("relazione.pdf", "3 file", "il
 * file" se il sistema non dice il nome), o false. Lasciati, i file vanno a
 * `onFiles`; con `enabled` false si ignorano.
 */
export function useFileDrop(enabled: boolean, onFiles: (files: readonly File[]) => void): string | false {
  const [dragging, setDragging] = useState<string | false>(false);
  // Trascinamento su tutta la finestra (tauri.conf.json: dragDropEnabled false,
  // così il webview riceve i File). Il drop va sempre fermato, altrimenti il
  // webview aprirebbe il file al posto dell'app.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth += 1;
      if (enabledRef.current) setDragging(dragLabel(e));
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (enabledRef.current) accepted.add(e);
      if (e.dataTransfer) e.dataTransfer.dropEffect = accepted.has(e) ? "copy" : "none";
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const dropped = Array.from(e.dataTransfer?.files ?? []);
      if (dropped.length === 0 || !enabledRef.current) return;
      onFilesRef.current(dropped);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
  return dragging;
}
