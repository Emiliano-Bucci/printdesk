// Tiene il giro di stampa vivo anche cambiando schermata.
import { useCallback, useEffect, useRef, useState } from "react";
import { cancelPrintJob, findPrintJob, FramedPage, printerStatus, printJobStatus, printPage, type PrintOptions } from "../api";
import { blankPage, effectiveFit, openDocuments, TEST_SHEET_PAGES, testSheetDocument, type Fit, type PageDocument } from "./pages";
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
  /** I fogli in ordine di stampa: i primi `printed` sono usciti */
  sheets: readonly Sheet[];
  /** Le pagine nell'ordine scelto, quello della colonna */
  order: readonly number[];
}

/** Il foglio di prova stampato: la carta della stampante, il colore e i retro provati */
export interface TestSheet {
  choices: PrintChoices;
  color: boolean;
  duplex: Duplex;
}

/** Cosa stampare: le pagine scelte, nell'ordine scelto, e come */
export interface PrintRequest {
  /** I file aperti nell'editor: le loro pagine una dopo l'altra */
  files: readonly File[];
  /** Pagine del documento */
  pages: number;
  /** Le pagine da stampare, nell'ordine dell'intervallo scritto */
  order: number[];
  /** Come la pagina entra nel foglio, come nell'anteprima: Adatta se assente */
  fit?: Fit;
  /** Quarti di giro scelti per pagina, come nell'anteprima */
  turns?: Readonly<Record<number, number>>;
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
  fit: Fit;
  turns: Readonly<Record<number, number>>;
  copies: number;
  plan: SheetPlan;
  options: PrintOptions;
  printer: SavedPrinter;
  tag: string;
  /** I retro lasciati indietro dalle riprese */
  skipped?: number;
}

/** I caratteri che girano il verso del testo: in un nome di file rovescerebbero « e altri N » */
const BIDI_CONTROLS = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/g;
/** Oltre, il primo nome si accorcia: il conteggio degli altri deve restare visibile */
const FIRST_NAME_MAX = 40;

const cleanName = (name: string) => name.replace(BIDI_CONTROLS, "");
// Per caratteri, non per unità UTF-16: un'emoji non si spezza a metà
const shortName = (name: string) => {
  const chars = Array.from(name);
  return chars.length > FIRST_NAME_MAX ? `${chars.slice(0, FIRST_NAME_MAX - 1).join("").trimEnd()}…` : name;
};

/** Il nome della stampa: il file, o il primo (accorciato) più quanti altri */
export const documentName = (files: readonly File[]): string => {
  const first = cleanName(files[0]?.name ?? "");
  if (files.length > 2) return `${shortName(first)} e altri ${files.length - 1}`;
  if (files.length === 2) return `${shortName(first)} e un altro`;
  return first;
};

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
    const { fit, turns } = j;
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
              page === null ? blankPage(sheet) : d.render(page, sheet, { fit, turns: turns[page], upsideDown }, signal),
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
    ({ files, pages, order, fit, turns, settings, choices, duplex }: PrintRequest) => {
      if (controller.current || order.length === 0 || files.length === 0) return;
      const name = documentName(files);
      // Prima delle opzioni: se non sono valide non resta un giro appeso
      const options = toPrintOptions(settings, choices, name);
      const plan = planSheets(order, settings.copies, settings.duplex ? duplex : null);
      const open = () => openDocuments(files);
      // Il senza bordi che parte davvero (permesso da carta e formato), non la preferenza salvata
      const look = { fit: effectiveFit(fit ?? "fit", options.borderless), turns: turns ?? {} };
      const j: Job = { name, open, pages, ...look, copies: settings.copies, plan, options, printer: printerRef.current, tag: newTag() };
      job.current = j;
      setInfo({ fileName: name, testSheet: null, summary: summary(settings, choices, order.length), sheets: plan.sheets, order });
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
      const j: Job = { name, open, pages: TEST_SHEET_PAGES, fit: "fit", turns: {}, copies: 1, plan, options, printer: printerRef.current, tag: newTag() };
      job.current = j;
      setInfo({ fileName: name, testSheet: { choices, color, duplex }, summary: summary(test, choices, TEST_SHEET_PAGES), sheets: plan.sheets, order });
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
