// Il file scelto per la stampa, da "Scegli file" o trascinato sulla finestra.
import { useCallback, useEffect, useRef, useState } from "react";
import { fileProblem, isPdf, openDocument, pagesProblem, type PageDocument } from "./pages";

export interface PrintDraft {
  file: File | null;
  /** Pagine del file, null finché non sono contate (o se il file non si apre) */
  pages: number | null;
  counting: boolean;
  /** Il file non si può stampare, in parole semplici */
  error: string | null;
  /** Un file sta passando sopra la finestra */
  dragging: boolean;
  /** Le pagine da stampare, come le scrive l'utente ("1-3, 5"); vuoto: tutte */
  range: string;
  setRange: (text: string) => void;
  choose: (file: File) => void;
  clear: () => void;
}

/** "420 KB", "3,2 MB" */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("it-IT", { maximumFractionDigits: 1 })} MB`;
}

const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

/**
 * Da chiamare all'avvio: un file lasciato sulla finestra non deve mai aprirsi al
 * posto dell'app, anche nelle schermate senza usePrintDraft (la ricerca).
 */
export function preventFileNavigation() {
  const stop = (e: DragEvent) => {
    if (hasFiles(e)) e.preventDefault();
  };
  window.addEventListener("dragover", stop);
  window.addEventListener("drop", stop);
}

/**
 * `enabled` false (stampa in corso): i file trascinati vengono ignorati.
 * `onDropped` porta alla schermata Stampa quando arriva un file.
 */
export function usePrintDraft({ enabled, onDropped }: { enabled: boolean; onDropped?: () => void }): PrintDraft {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [range, setRange] = useState("");
  // Solo l'ultimo file scelto conta: un conteggio lento non sovrascrive quello nuovo
  const token = useRef(0);
  // Il documento resta aperto finché il file è scelto: la stampa usa lo stesso
  // (openDocument lo condivide) invece di caricare di nuovo il PDF
  const doc = useRef<PageDocument | null>(null);
  const closeDoc = () => {
    doc.current?.release();
    doc.current = null;
  };

  const choose = useCallback((f: File) => {
    const mine = ++token.current;
    closeDoc();
    setFile(f);
    setPages(null);
    setRange("");
    const problem = fileProblem(f);
    setError(problem);
    setCounting(!problem);
    if (problem) return;
    // Un'immagine rotta (o enorme) si scopre subito, non al momento di stampare
    openDocument(f)
      .then((d) => {
        if (token.current !== mine) {
          d.release();
          return;
        }
        const tooMany = pagesProblem(d.pages);
        if (tooMany) {
          d.release();
          setError(tooMany);
          return;
        }
        doc.current = d;
        setPages(d.pages);
      })
      .catch((e: unknown) => {
        if (token.current !== mine) return;
        if (e instanceof Error && e.name === "PasswordException") {
          setError("Questo PDF è protetto da password: PrintDesk non sa ancora aprirlo.");
          return;
        }
        const what = isPdf(f) ? "questo PDF" : "questa immagine";
        setError(`Non riesco ad aprire ${what}${e instanceof Error && e.message ? `: ${e.message}` : "."}`);
      })
      .finally(() => {
        if (token.current === mine) setCounting(false);
      });
  }, []);

  const clear = useCallback(() => {
    token.current++;
    closeDoc();
    setFile(null);
    setPages(null);
    setRange("");
    setCounting(false);
    setError(null);
  }, []);

  useEffect(() => () => {
    token.current++;
    closeDoc();
  }, []);

  // Trascinamento su tutta la finestra (tauri.conf.json: dragDropEnabled false,
  // così il webview riceve i File). Il drop va sempre fermato, altrimenti il
  // webview aprirebbe il file al posto dell'app.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const onDroppedRef = useRef(onDropped);
  onDroppedRef.current = onDropped;
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth += 1;
      if (enabledRef.current) setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = enabledRef.current ? "copy" : "none";
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const f = e.dataTransfer?.files[0];
      if (!f || !enabledRef.current) return;
      choose(f);
      onDroppedRef.current?.();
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
  }, [choose]);

  return { file, pages, counting, error, dragging, range, setRange, choose, clear };
}
