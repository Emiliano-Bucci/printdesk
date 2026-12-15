// Tiene il giro di stampa vivo anche cambiando schermata.
import { useCallback, useEffect, useRef, useState } from "react";
import { cancelPrintJob, findPrintJob, printerStatus, printJobStatus, printPage, type PrintOptions } from "../api";
import { openDocument, type PageDocument } from "./pages";
import { summary, toPrintOptions, type PrintChoices, type PrintSettings } from "./printOptions";
import { newTag, runPrint, sheetIndex, type RunState, type Sheet } from "./printRun";
import type { SavedPrinter } from "./storage";

export interface PrintJobInfo {
  fileName: string;
  /** "3 pagine · a colori · A4 · carta comune" */
  summary: string;
}

export interface PrintRun {
  state: RunState | null;
  info: PrintJobInfo | null;
  /** Annullamento chiesto e non ancora concluso */
  canceling: boolean;
  start: (file: File, pages: number, settings: PrintSettings, choices: PrintChoices) => void;
  /** Dopo un errore: riprende dal primo foglio non stampato, con le stesse opzioni */
  resume: () => void;
  cancel: () => void;
  /** Toglie il risultato (stampato, annullato, non riuscito) */
  dismiss: () => void;
}

export const isRunning = (s: RunState | null) =>
  !!s && (s.phase === "preparing" || s.phase === "sending" || s.phase === "waiting");

/** Quello che serve per ripartire: la stessa stampa, sulla stessa stampante */
interface Job {
  file: File;
  pages: number;
  copies: number;
  options: PrintOptions;
  printer: SavedPrinter;
  tag: string;
}

export function usePrintRun(printer: SavedPrinter): PrintRun {
  const [state, setState] = useState<RunState | null>(null);
  const [info, setInfo] = useState<PrintJobInfo | null>(null);
  const [canceling, setCanceling] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const job = useRef<Job | null>(null);
  const printerRef = useRef(printer);
  printerRef.current = printer;

  // Chi esce dall'app a metà stampa non lascia un lavoro aperto sulla stampante
  useEffect(() => () => controller.current?.abort(new DOMException("Annullato", "AbortError")), []);

  const go = useCallback((j: Job, start?: Sheet) => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setCanceling(false);
    // La destinazione resta quella dell'avvio per tutta la stampa: se la
    // stampante sparisce la stampa si ferma, non passa a un altro indirizzo
    const { printer: { target: to }, options } = j;
    const sheet = { widthHmm: options.widthHmm, heightHmm: options.heightHmm };
    void (async () => {
      let doc: PageDocument | null = null;
      try {
        doc = await openDocument(j.file);
        const d = doc;
        await runPrint(
          { fileName: j.file.name, pages: j.pages, copies: j.copies, tag: j.tag, start },
          {
            render: (page, signal) => d.render(page, sheet, signal),
            send: (jpeg, jobName) => printPage(to, { ...options, jobName }, jpeg),
            status: (jobId) => printJobStatus(to, jobId),
            cancel: (jobId) => cancelPrintJob(to, jobId),
            find: (jobName) => findPrintJob(to, jobName),
            printerStopped: async () => (await printerStatus(to)).state === "stopped",
          },
          ctrl.signal,
          setState,
        );
      } catch (e) {
        // Il file non si riapre (spostato, cambiato): in questo giro non è
        // partito niente, ma i fogli prima della ripresa erano già usciti
        const message = e instanceof Error && e.message ? e.message : String(e);
        const before = start ? sheetIndex(start, j.pages) : 0;
        setState({
          phase: "failed",
          pages: j.pages,
          copies: j.copies,
          prepared: 0,
          toPrepare: 0,
          sent: before,
          printed: before,
          current: null,
          error: `Non riesco ad aprire il file: ${message}`,
          unreachable: false,
          busy: false,
          resumeFrom: start ?? null,
        });
      } finally {
        doc?.release();
        controller.current = null;
        setCanceling(false);
      }
    })();
  }, []);

  const start = useCallback(
    (file: File, pages: number, settings: PrintSettings, choices: PrintChoices) => {
      if (controller.current) return;
      // Prima delle opzioni: se non sono valide non resta un giro appeso
      const options = toPrintOptions(settings, choices, file.name);
      const j: Job = { file, pages, copies: settings.copies, options, printer: printerRef.current, tag: newTag() };
      job.current = j;
      setInfo({ fileName: file.name, summary: summary(settings, choices, pages) });
      go(j);
    },
    [go],
  );

  const resumeFrom = state?.phase === "failed" ? state.resumeFrom : null;
  const resume = useCallback(() => {
    if (controller.current || !job.current || !resumeFrom) return;
    // Se nel frattempo la stessa stampante ha cambiato indirizzo (e l'utente
    // l'ha accettato), si riprende al nuovo; mai su un'altra stampante
    const now = printerRef.current;
    const same = !!now.uuid && now.uuid === job.current.printer.uuid;
    if (same) job.current = { ...job.current, printer: now };
    go(job.current, resumeFrom);
  }, [go, resumeFrom]);

  const cancel = useCallback(() => {
    if (!controller.current) return;
    setCanceling(true);
    controller.current.abort(new DOMException("Annullato", "AbortError"));
  }, []);

  const dismiss = useCallback(() => {
    if (controller.current) return;
    job.current = null;
    setState(null);
    setInfo(null);
  }, []);

  return { state, info, canceling, start, resume, cancel, dismiss };
}
