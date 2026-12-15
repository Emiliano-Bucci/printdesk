// Tiene il giro di stampa vivo anche cambiando schermata.
import { useCallback, useEffect, useRef, useState } from "react";
import { cancelPrintJob, findPrintJob, FramedPage, printerStatus, printJobStatus, printPage, type PrintOptions } from "../api";
import { blankPage, openDocument, TEST_SHEET_PAGES, testSheetDocument, type PageDocument } from "./pages";
import { defaultSettings, summary, toPrintOptions, type PrintChoices, type PrintSettings } from "./printOptions";
import { newTag, planSheets, runPrint, startState, type Duplex, type RunState, type Sheet, type SheetPlan } from "./printRun";
import type { SavedPrinter } from "./storage";

export interface PrintJobInfo {
  fileName: string;
  /** Il foglio di prova del fronte/retro, con quello che si è provato: alla
   *  fine si chiede com'è venuto, e si può ristampare uguale. null per una
   *  stampa qualsiasi. */
  testSheet: TestSheet | null;
  /** "3 pagine · a colori · A4 · carta comune" */
  summary: string;
}

/** Il foglio di prova stampato: la carta della stampante, il colore e i retro provati */
export interface TestSheet {
  choices: PrintChoices;
  color: boolean;
  duplex: Duplex;
}

/** Cosa stampare: le pagine scelte, nell'ordine scelto, e come */
export interface PrintRequest {
  file: File;
  /** Pagine del documento */
  pages: number;
  /** Le pagine da stampare, nell'ordine dell'intervallo scritto */
  order: number[];
  settings: PrintSettings;
  choices: PrintChoices;
  /** Fronte/retro guidato: come rimettere i fogli; null senza */
  duplex: Duplex | null;
}

export interface PrintRun {
  state: RunState | null;
  info: PrintJobInfo | null;
  /** Annullamento chiesto e non ancora concluso */
  canceling: boolean;
  start: (request: PrintRequest) => void;
  /** Il foglio di prova del fronte/retro: con le impostazioni da provare, e a colori o no */
  startTestSheet: (sheet: TestSheet) => void;
  /** Fronte/retro: l'utente ha rimesso i fogli girati nel vassoio */
  turned: () => void;
  /** Dopo un errore: il primo foglio non stampato, da cui si riprende */
  resumeSheet: Sheet | null;
  /**
   * Dopo un errore: riprende dal primo foglio non stampato, con le stesse
   * opzioni. `skip` salta quel foglio: un retro il cui foglio è già uscito.
   */
  resume: (skip?: boolean) => void;
  cancel: () => void;
  /** Toglie il risultato (stampato, annullato, non riuscito) */
  dismiss: () => void;
}

/** Quello che serve per ripartire: la stessa stampa, sulla stessa stampante */
interface Job {
  name: string;
  open: () => Promise<PageDocument>;
  pages: number;
  copies: number;
  plan: SheetPlan;
  options: PrintOptions;
  printer: SavedPrinter;
  tag: string;
  /** I retro lasciati indietro dalle riprese */
  skipped?: number;
}

export function usePrintRun(printer: SavedPrinter): PrintRun {
  const [state, setState] = useState<RunState | null>(null);
  const [info, setInfo] = useState<PrintJobInfo | null>(null);
  const [canceling, setCanceling] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const job = useRef<Job | null>(null);
  // Fronte/retro: chi aspetta che l'utente rimetta i fogli
  const turnWaiter = useRef<(() => void) | null>(null);
  const printerRef = useRef(printer);
  printerRef.current = printer;

  // Chi esce dall'app a metà stampa non lascia un lavoro aperto sulla stampante
  useEffect(() => () => controller.current?.abort(new DOMException("Annullato", "AbortError")), []);

  const go = useCallback((j: Job, start?: number) => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setCanceling(false);
    // La destinazione resta quella dell'avvio per tutta la stampa: se la
    // stampante sparisce la stampa si ferma, non passa a un altro indirizzo
    const { printer: { target: to }, options } = j;
    const sheet = { widthHmm: options.widthHmm, heightHmm: options.heightHmm };
    // Senza bordi la pagina riempie il foglio: niente bande bianche ai lati
    const fill = options.borderless;
    let framed: { jpeg: Blob; page: FramedPage } | null = null;
    const { signal } = ctrl;
    void (async () => {
      let doc: PageDocument | null = null;
      try {
        doc = await j.open();
        const d = doc;
        await runPrint(
          { fileName: j.name, pages: j.pages, copies: j.copies, tag: j.tag, start, skipped: j.skipped, ...j.plan },
          {
            render: ({ page, upsideDown }, signal) =>
              page === null ? blankPage(sheet) : d.render(page, sheet, { fill, upsideDown }, signal),
            // Il JPEG entra nella busta di print_page una volta per pagina
            // pronta: si riusa solo per i tentativi con la stampante occupata
            // e per le copie di una stampa di una pagina sola, dove la stessa
            // pagina torna di fila. Le pagine tenute per le copie restano Blob.
            send: async (jpeg, jobName) => {
              if (framed?.jpeg !== jpeg) framed = { jpeg, page: await FramedPage.from(jpeg) };
              // Annullata mentre si copiava il JPEG: non parte un lavoro da annullare subito dopo
              signal.throwIfAborted();
              return printPage(to, { ...options, jobName }, framed.page);
            },
            status: (jobId) => printJobStatus(to, jobId),
            cancel: (jobId, manual) => cancelPrintJob(to, jobId, manual),
            find: (jobName) => findPrintJob(to, jobName),
            printerStopped: async () => (await printerStatus(to)).state === "stopped",
            turnSheets: (signal) => {
              // La busta dell'ultimo fronte non serve più: i retro sono altre pagine
              framed = null;
              return new Promise<void>((resolve, reject) => {
                const onAbort = () => {
                  turnWaiter.current = null;
                  reject(signal.reason);
                };
                if (signal.aborted) return onAbort();
                signal.addEventListener("abort", onAbort, { once: true });
                turnWaiter.current = () => {
                  signal.removeEventListener("abort", onAbort);
                  turnWaiter.current = null;
                  resolve();
                };
              });
            },
          },
          ctrl.signal,
          setState,
        );
      } catch (e) {
        // Il file non si riapre (spostato, cambiato): in questo giro non è
        // partito niente, ma i fogli prima della ripresa erano già usciti
        const message = e instanceof Error && e.message ? e.message : String(e);
        setState({
          ...startState({ ...j.plan, pages: j.pages, copies: j.copies, start, skipped: j.skipped }),
          phase: "failed",
          error: `Non riesco ad aprire il file: ${message}`,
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
    ({ file, pages, order, settings, choices, duplex }: PrintRequest) => {
      if (controller.current || order.length === 0) return;
      // Prima delle opzioni: se non sono valide non resta un giro appeso
      const options = toPrintOptions(settings, choices, file.name);
      const plan = planSheets(order, settings.copies, settings.duplex ? duplex : null);
      const open = () => openDocument(file);
      const j: Job = { name: file.name, open, pages, copies: settings.copies, plan, options, printer: printerRef.current, tag: newTag() };
      job.current = j;
      setInfo({ fileName: file.name, testSheet: null, summary: summary(settings, choices, order.length) });
      go(j);
    },
    [go],
  );

  const startTestSheet = useCallback(
    ({ choices, color, duplex }: TestSheet) => {
      if (controller.current) return;
      const name = "Foglio di prova fronte-retro";
      // La carta della stampante (comune, del formato di partenza), una copia,
      // con i bordi: conta solo come rientrano i fogli. Il colore resta quello scelto.
      const test = { ...defaultSettings(choices), color, copies: 1, borderless: false, duplex: true };
      const options = toPrintOptions(test, choices, name);
      const order = Array.from({ length: TEST_SHEET_PAGES }, (_, i) => i + 1);
      const plan = planSheets(order, 1, duplex);
      const open = async () => testSheetDocument();
      const j: Job = { name, open, pages: TEST_SHEET_PAGES, copies: 1, plan, options, printer: printerRef.current, tag: newTag() };
      job.current = j;
      setInfo({ fileName: name, testSheet: { choices, color, duplex }, summary: summary(test, choices, TEST_SHEET_PAGES) });
      go(j);
    },
    [go],
  );

  const resumeFrom = state?.phase === "failed" ? state.resumeFrom : null;
  const resumeSheet = resumeFrom === null ? null : (job.current?.plan.sheets[resumeFrom] ?? null);
  const resume = useCallback(
    (skip = false) => {
      const j = job.current;
      if (controller.current || !j || resumeFrom === null) return;
      const from = skip ? resumeFrom + 1 : resumeFrom;
      if (from >= j.plan.sheets.length) return;
      // Se nel frattempo la stampante ha cambiato indirizzo (e l'utente l'ha
      // accettato), si riprende al nuovo. È sempre la stessa: un'altra
      // stampante rimonta le sezioni (App.tsx), e questo giro con loro.
      const next = { ...j, printer: printerRef.current, skipped: (j.skipped ?? 0) + (skip ? 1 : 0) };
      job.current = next;
      go(next, from);
    },
    [go, resumeFrom],
  );

  const turned = useCallback(() => turnWaiter.current?.(), []);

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

  return { state, info, canceling, start, startTestSheet, turned, resumeSheet, resume, cancel, dismiss };
}
