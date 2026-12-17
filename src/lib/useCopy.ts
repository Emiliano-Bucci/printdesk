// La fotocopia: una scansione temporanea (fuori dall'archivio), letta una
// volta e mandata alla stampa senza andare in Documenti.
import { useCallback, useRef, useState } from "react";
import { asCommandError, type DocumentFiles, type ScannerCapabilities, type ScanOutcome, type ScanSettings, type ScanSource } from "../api";
import { defaultSettings, type PrintChoices } from "./printOptions";
import { inputFor, scanErrorText, supportsColor } from "./scan";
import { readEntry } from "./useArchive";
import type { PrintRun } from "./usePrintRun";
import type { ScannerState } from "./useScanner";

/** Il nome della copia: della stampa, e del documento aperto con "Fammela vedere prima" */
export const COPY_NAME = "Fotocopia";

/** La risoluzione della copia, se lo scanner ce l'ha */
export const COPY_DPI = 300;

/** Cosa copiare, come lo sceglie il foglio Fotocopia */
export interface CopyRequest {
  source: ScanSource;
  copies: number;
  /** true a colori, false in bianco e nero */
  color: boolean;
  /** "Fammela vedere prima": la scansione si apre nell'editor invece di andare in stampa */
  preview: boolean;
}

export type CopyOutcome = { kind: "printed" } | { kind: "opened" } | { kind: "cancelled" } | { kind: "error"; text: string };

/** Quello che serve a runCopy, finto nei test */
export interface CopyDeps {
  /** Le capacità dello scanner, da cui si sceglie la risoluzione; null se non si sanno */
  caps: ScannerCapabilities | null;
  /** La scansione temporanea: l'esito, o rifiuta con il CommandError */
  scan: (settings: ScanSettings) => Promise<ScanOutcome>;
  /** Come readEntry: i file della scansione, o il testo dell'errore */
  read: (id: string) => Promise<DocumentFiles | string>;
  print: (job: { files: File[]; copies: number; color: boolean }) => void;
  /** Apre la scansione nell'editor */
  open: (id: string, source: ScanSource) => void | Promise<void>;
}

/** 300 dpi, o la risoluzione dello scanner più vicina a 300 (a pari distanza la più alta) */
export function copyResolution(caps: ScannerCapabilities | null, source: ScanSource): number {
  const resolutions = inputFor(caps, source)?.resolutions ?? [];
  let best: number | null = null;
  for (const dpi of resolutions) {
    if (best === null) best = dpi;
    else {
      const d = Math.abs(dpi - COPY_DPI);
      const bestD = Math.abs(best - COPY_DPI);
      if (d < bestD || (d === bestD && dpi > best)) best = dpi;
    }
  }
  return best ?? COPY_DPI;
}

/** Le impostazioni della scansione della copia, d'accordo con lo scanner */
export function copyScanSettings(request: Pick<CopyRequest, "source" | "color">, caps: ScannerCapabilities | null): ScanSettings {
  const input = inputFor(caps, request.source);
  const wanted = request.color ? "color" : "gray";
  // Un colore che lo scanner non ha: si scansiona nell'altro, la stampa resta come chiesto
  const color = supportsColor(input, wanted) ? wanted : wanted === "color" ? "gray" : "color";
  return { source: request.source, resolution: copyResolution(caps, request.source), color };
}

/** L'alimentatore si è fermato a metà: la copia non parte, le pagine non vanno da nessuna parte */
export const incompleteCopyText = (reason: string) =>
  `Scansione incompleta: ${reason.replace(/[.\s]+$/, "")}. Non ho stampato niente: rimetti i fogli e riprova.`;

/** Scansiona, poi apre la scansione ("Fammela vedere prima") o la legge e la manda in stampa */
export async function runCopy(request: CopyRequest, deps: CopyDeps): Promise<CopyOutcome> {
  let outcome: ScanOutcome;
  try {
    outcome = await deps.scan(copyScanSettings(request, deps.caps));
  } catch (e) {
    const text = scanErrorText(asCommandError(e));
    return text === null ? { kind: "cancelled" } : { kind: "error", text };
  }
  const { entry, incomplete } = outcome;
  if (incomplete) return { kind: "error", text: incompleteCopyText(incomplete.reason) };
  if (request.preview) {
    await deps.open(entry.id, request.source);
    return { kind: "opened" };
  }
  const read = await deps.read(entry.id);
  if (typeof read === "string") return { kind: "error", text: read };
  deps.print({ files: read.files, copies: request.copies, color: request.color });
  return { kind: "printed" };
}

export interface CopyState {
  /** Scansione (o lettura) della copia in corso; la stampa si segue da `run` */
  busy: boolean;
  /** L'esito dell'ultima copia; null prima della prima e dopo `clear` */
  outcome: CopyOutcome | null;
  /** Fa la copia; con una copia già in corso non fa niente */
  start: (request: CopyRequest) => Promise<void>;
  /** Toglie l'esito ("Un'altra copia") */
  clear: () => void;
}

/**
 * La fotocopia con lo scanner e il giro di stampa dell'app. `choices`: la
 * carta della stampante, null finché le sue capacità non si sanno. `open`
 * apre la scansione temporanea nell'editor ("Fammela vedere prima").
 */
export function useCopy(
  scanner: ScannerState,
  run: PrintRun,
  choices: PrintChoices | null,
  open: (id: string, source: ScanSource) => void | Promise<void>,
): CopyState {
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<CopyOutcome | null>(null);
  const copying = useRef(false);
  // Le ultime versioni, lette quando servono: un rendering nel mezzo non ferma la copia
  const latest = useRef({ scanner, run, choices, open });
  latest.current = { scanner, run, choices, open };

  const start = useCallback(async (request: CopyRequest) => {
    if (copying.current) return;
    copying.current = true;
    setBusy(true);
    setOutcome(null);
    try {
      const { scanner: s } = latest.current;
      const result = await runCopy(request, {
        caps: s.caps,
        scan: s.scanTemp,
        read: readEntry,
        open: (id, source) => latest.current.open(id, source),
        print: ({ files, copies, color }) => {
          // La carta si guarda quando serve, a scansione finita: le capacità
          // della stampante arrivano mentre lo scanner lavora
          const { run: r, choices: c } = latest.current;
          if (!c) throw new Error("non so ancora che carta ha la stampante, riprova tra qualche secondo");
          // Il risultato di una stampa di prima non resta a fare da avanzamento della copia
          r.dismiss();
          r.start({
            files,
            name: COPY_NAME,
            pages: files.length,
            order: files.map((_, i) => i + 1),
            fit: "fit",
            // Copie e colore del foglio, messi d'accordo con la stampante; senza bordi e fronte/retro spenti
            settings: defaultSettings(c, { copies, color }),
            choices: c,
            duplex: null,
            archive: false,
          });
        },
      });
      setOutcome(result);
    } catch (e) {
      // L'editor che non si apre, la carta che non si sa, opzioni di stampa non valide
      setOutcome({ kind: "error", text: `La copia non è partita: ${asCommandError(e).message.replace(/[.\s]+$/, "")}.` });
    } finally {
      copying.current = false;
      setBusy(false);
    }
  }, []);

  const clear = useCallback(() => setOutcome(null), []);

  return { busy, outcome, start, clear };
}
