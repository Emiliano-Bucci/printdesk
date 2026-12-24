// Tiene il giro di stampa vivo anche cambiando schermata.
import { useCallback, useEffect, useRef, useState } from "react";
import { cancelPrintJob, findPrintJob, FramedPage, printerStatus, printJobStatus, printPage, type PrintOptions } from "../api";
import {
  blankPage,
  croppedForPrint,
  effectiveFit,
  isPdf,
  openDocuments,
  openWithCrops,
  TEST_SHEET_PAGES,
  testSheetDocument,
  type Fit,
  type PageDocument,
  type PageLook,
} from "./pages";
import { defaultSettings, summary, toPrintOptions, type PrintChoices, type PrintSettings } from "./printOptions";
import {
  newTag,
  planSheets,
  runPrint,
  startState,
  type ArchiveOutcome,
  type Duplex,
  type RunState,
  type Sheet,
  type SheetPlan,
} from "./printRun";
import { printerKey, type SavedPrinter } from "./storage";
import { isStranger, STRANGER } from "./usePrinterStatus";

export interface PrintJobInfo {
  fileName: string;
  /** Il foglio di prova del fronte/retro, con quello che si è provato: alla
   *  fine si chiede com'è venuto, e si può ristampare uguale. null per una
   *  stampa qualsiasi. */
  testSheet: TestSheet | null;
  /** Parte dal foglio da comporre, non dall'editor: la si segue lì */
  composed: boolean;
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
  /** Chiesto dal foglio da comporre */
  composed?: boolean;
}

/** I fogli composti da stampare, dal primo all'ultimo */
export interface SheetsRequest {
  name: string;
  /** Quanti sono: ognuno è una pagina del documento che apre `open` */
  sheets: number;
  open: () => Promise<PageDocument>;
  settings: PrintSettings;
  choices: PrintChoices;
  /** Fronte/retro guidato: come rimettere i fogli */
  duplex: Duplex;
}

/** Cosa stampare: le pagine scelte, nell'ordine scelto, e come */
export interface PrintRequest {
  /** I file aperti nell'editor: le loro pagine una dopo l'altra */
  files: readonly File[];
  /** Il nome della stampa, se non è quello dei file (un documento dell'archivio) */
  name?: string;
  /** Pagine del documento */
  pages: number;
  /** Le pagine da stampare, nell'ordine dell'intervallo scritto */
  order: number[];
  /** Come la pagina entra nel foglio, come nell'anteprima: Adatta se assente */
  fit?: Fit;
  /** Quarti di giro scelti per pagina, come nell'anteprima */
  turns?: Readonly<Record<number, number>>;
  /** Le pagine ritagliate nell'editor: il JPEG che sostituisce ognuna */
  crops?: Readonly<Record<number, File>>;
  settings: PrintSettings;
  choices: PrintChoices;
  /** Fronte/retro guidato: come rimettere i fogli; null senza */
  duplex: Duplex | null;
  /** false: niente Documenti e niente miniatura, come il foglio di prova (la fotocopia) */
  archive?: boolean;
}

export interface PrintRun {
  state: RunState | null;
  info: PrintJobInfo | null;
  /** Annullamento chiesto e non ancora concluso */
  canceling: boolean;
  start: (request: PrintRequest) => void;
  /** I fogli composti: già disegnati per la carta, e in Documenti non vanno come stampa */
  startSheets: (request: SheetsRequest) => void;
  /** Il foglio di prova del fronte/retro: con le impostazioni da provare, e a colori o no */
  startTestSheet: (sheet: TestSheet) => void;
  /** Fronte/retro: l'utente ha rimesso i fogli girati nel vassoio */
  turned: () => void;
  /** Dopo un errore: il primo foglio non stampato, da cui si riprende */
  resumeSheet: Sheet | null;
  /** La stampa che si vede è di un'altra stampante: si riprende solo tornando a usare lei */
  elsewhere: SavedPrinter | null;
  /**
   * Dopo un errore: riprende dal primo foglio non stampato, con le stesse
   * opzioni. `skip` salta quel foglio: un retro il cui foglio è già uscito.
   */
  resume: (skip?: boolean) => void;
  cancel: () => void;
  /** Toglie il risultato (stampato, annullato, non riuscito) */
  dismiss: () => void;
}

/**
 * Archivia una stampa riuscita di un solo PDF o JPEG, con la miniatura della
 * prima pagina. Rifiuta se non è riuscito.
 */
export type OnPrintDone = (request: PrintRequest, thumbnail: Blob) => Promise<void>;

/** Il lato lungo della miniatura che va in archivio, in pixel */
export const THUMBNAIL_LONG_SIDE = 400;
const THUMBNAIL_QUALITY = 0.8;

/** In archivio vanno solo le stampe di un solo file, PDF o JPEG */
export function isArchivable(files: readonly File[]): boolean {
  if (files.length !== 1) return false;
  const [file] = files;
  return isPdf(file) || file.type === "image/jpeg" || (!file.type.startsWith("image/") && /\.jpe?g$/i.test(file.name));
}

/** L'archivio di una stampa: condiviso dalle riprese, così si archivia una volta */
interface JobArchive {
  request: PrintRequest;
  /** La prima pagina in JPEG; null finché non c'è, o se non si è potuta fare */
  thumbnail: Blob | null;
  /** Già fatto (o in corso): una ripresa che finisce non archivia di nuovo */
  archived: boolean;
}

/** Quello che serve per ripartire: la stessa stampa, sulla stessa stampante */
interface Job {
  name: string;
  open: () => Promise<PageDocument>;
  pages: number;
  fit: Fit;
  turns: Readonly<Record<number, number>>;
  /** Le pagine ritagliate: con Adatta vanno alla stampante alla loro misura */
  crops: Readonly<Record<number, File>>;
  copies: number;
  plan: SheetPlan;
  options: PrintOptions;
  printer: SavedPrinter;
  tag: string;
  /** I retro lasciati indietro dalle riprese */
  skipped?: number;
  /**
   * Come va in archivio a stampa riuscita: l'oggetto da archiviare, o perché
   * no (più file, un altro tipo). null: non se ne parla (foglio di prova).
   */
  archive: JobArchive | "not-archivable" | null;
}

/** All'indirizzo risponde un'altra stampante: non è partito niente */
class WrongPrinter extends Error {
  constructor() {
    super(`${STRANGER.message} Non ho mandato niente.`);
  }
}

/** La risposta, o l'errore dell'annullamento se arriva prima: la domanda non si può interrompere */
function beforeAbort<T>(answer: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    void answer.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** Pagine già pronte per il foglio: niente da adattare, girare o ritagliare */
const AS_IS = { fit: "fit", turns: {}, crops: {} } as const satisfies Partial<Job>;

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

/** Quanto è grande una miniatura dell'archivio, per un foglio di questa misura */
export function thumbnailSize(sheet: { widthHmm: number; heightHmm: number }) {
  // I dpi a cui il lato lungo del foglio misura THUMBNAIL_LONG_SIDE pixel:
  // mezzo pixel in meno, così l'arrotondamento non lo porta oltre
  const longInches = Math.max(sheet.widthHmm, sheet.heightHmm) / 2540;
  return { dpi: (THUMBNAIL_LONG_SIDE - 0.5) / longInches, quality: THUMBNAIL_QUALITY };
}

/** La prima pagina da stampare, piccola, per l'archivio. null se non si disegna. */
async function makeThumbnail(doc: PageDocument, page: number, sheet: { widthHmm: number; heightHmm: number }, look: PageLook) {
  try {
    return await doc.render(page, { ...sheet, ...thumbnailSize(sheet) }, look);
  } catch {
    return null;
  }
}

/**
 * `known`: si sa già (letto da poco) che all'indirizzo c'è la stampante giusta.
 * Se no lo si chiede prima della prima pagina: da un'altra persona lo stesso
 * indirizzo può essere di un'altra stampante.
 */
export function usePrintRun(printer: SavedPrinter, onDone?: OnPrintDone, known: () => boolean = () => true): PrintRun {
  const [state, setState] = useState<RunState | null>(null);
  const [info, setInfo] = useState<PrintJobInfo | null>(null);
  const [canceling, setCanceling] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const job = useRef<Job | null>(null);
  // Fronte/retro: chi aspetta che l'utente rimetta i fogli
  const turnWaiter = useRef<(() => void) | null>(null);
  const printerRef = useRef(printer);
  printerRef.current = printer;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const knownRef = useRef(known);
  knownRef.current = known;

  /**
   * A stampa riuscita: archivia, una volta sola anche con le riprese, e
   * mette l'esito nello stato. Dopo la fine del giro, così un archivio lento
   * non tiene la stampa "in corso".
   */
  const archiveDone = useCallback(async (j: Job) => {
    const a = j.archive;
    if (a === null) return;
    // Lo stato resta di questa stampa: se l'utente è passato ad altro, non si tocca
    const show = (archive: ArchiveOutcome) => {
      if (job.current?.archive === a) setState((s) => s && s.phase === "done" ? { ...s, archive } : s);
    };
    if (a === "not-archivable") return show("not-archivable");
    if (a.archived) return;
    a.archived = true;
    const save = onDoneRef.current;
    if (!save || !a.thumbnail) return show("not-saved");
    try {
      await save(a.request, a.thumbnail);
      show("saved");
    } catch {
      show("not-saved");
    }
  }, []);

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
    const { fit, turns, crops } = j;
    let framed: { jpeg: Blob; page: FramedPage } | null = null;
    const { signal } = ctrl;
    void (async () => {
      let doc: PageDocument | null = null;
      // La miniatura per l'archivio: si disegna insieme alla prima pagina e
      // va aspettata prima che il documento si chiuda. Non fallisce mai.
      let thumbnail: Promise<void> = Promise.resolve();
      let done = false;
      try {
        if (j.printer.uuid && !knownRef.current()) {
          // Se non risponde lo dirà la stampa, con il suo avviso
          const status = await beforeAbort(printerStatus(to).catch(() => null), signal);
          if (status && isStranger(j.printer, status)) throw new WrongPrinter();
        }
        doc = await j.open();
        const d = doc;
        // Dalla prima pagina stampata, una volta sola anche con le riprese
        const a = j.archive;
        if (a && a !== "not-archivable" && !a.thumbnail && !a.archived) {
          const first = a.request.order[0];
          thumbnail = makeThumbnail(d, first, sheet, { fit, turns: turns[first] }).then((jpeg) => {
            a.thumbnail = jpeg;
          });
        }
        const final = await runPrint(
          { fileName: j.name, pages: j.pages, copies: j.copies, tag: j.tag, start, skipped: j.skipped, ...j.plan },
          {
            render: ({ page, upsideDown }, signal) => {
              if (page === null) return blankPage(sheet);
              const look = { fit, turns: turns[page], upsideDown };
              // Una pagina ritagliata con Adatta: il suo JPEG intero, la stampante lo adatta al foglio
              const crop = crops[page];
              if (crop && fit === "fit") return croppedForPrint(crop, sheet, look);
              return d.render(page, sheet, look, signal);
            },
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
        done = final.phase === "done";
      } catch (e) {
        // Il file non si riapre (spostato, cambiato): in questo giro non è
        // partito niente, ma i fogli prima della ripresa erano già usciti
        const message = e instanceof Error && e.message ? e.message : String(e);
        const canceled = signal.aborted;
        setState({
          ...startState({ ...j.plan, pages: j.pages, copies: j.copies, start, skipped: j.skipped }),
          phase: canceled ? "canceled" : "failed",
          error: canceled ? null : e instanceof WrongPrinter ? message : `Non riesco ad aprire il file: ${message}`,
          resumeFrom: canceled ? null : e instanceof WrongPrinter ? (start ?? 0) : (start ?? null),
        });
      } finally {
        await thumbnail;
        doc?.release();
        controller.current = null;
        setCanceling(false);
      }
      if (done) await archiveDone(j);
    })();
  }, [archiveDone]);

  /** Una stampa nuova: da qui in poi è quella che si vede, si annulla e si riprende */
  const launch = useCallback(
    (what: Omit<Job, "printer" | "tag">, shown: Pick<PrintJobInfo, "testSheet" | "composed" | "summary" | "order">) => {
      const j: Job = { ...what, printer: printerRef.current, tag: newTag() };
      job.current = j;
      setInfo({ fileName: j.name, sheets: j.plan.sheets, ...shown });
      // Subito in corso, anche mentre si controlla la stampante: si vede, si annulla, e intanto non si cambia
      const toPrepare = new Set(j.plan.sheets.map((s) => s.page)).size;
      setState(startState({ ...j.plan, pages: j.pages, copies: j.copies }, toPrepare));
      go(j);
    },
    [go],
  );

  const start = useCallback(
    ({ files, name: named, pages, order, fit, turns, crops, settings, choices, duplex, archive: keep }: PrintRequest) => {
      if (controller.current || order.length === 0 || files.length === 0) return;
      const name = named ?? documentName(files);
      // Prima delle opzioni: se non sono valide non resta un giro appeso
      const options = toPrintOptions(settings, choices, name);
      const plan = planSheets(order, settings.copies, settings.duplex ? duplex : null);
      const cropped = crops && Object.keys(crops).length ? crops : null;
      const open = () => (cropped ? openWithCrops(files, cropped) : openDocuments(files));
      // Il senza bordi che parte davvero (permesso da carta e formato), non la preferenza salvata
      const look = { fit: effectiveFit(fit ?? "fit", options.borderless), turns: turns ?? {} };
      const request: PrintRequest = { files, pages, order, fit, turns, settings, choices, duplex };
      // Senza chi archivia (o con `archive: false`) non si prepara nemmeno la
      // miniatura. Una stampa con pagine ritagliate non va in archivio come il
      // file di partenza: le pagine ritagliate si salvano a parte (Salva in Documenti)
      const archive =
        keep === false || !onDoneRef.current || cropped ? null : isArchivable(files) ? { request, thumbnail: null, archived: false } : "not-archivable";
      launch(
        { name, open, pages, ...look, crops: cropped ?? {}, copies: settings.copies, plan, options, archive },
        { testSheet: null, composed: false, summary: summary(settings, choices, order.length), order },
      );
    },
    [launch],
  );

  const startSheets = useCallback(
    ({ name, sheets, open, settings, choices, duplex }: SheetsRequest) => {
      if (controller.current || sheets === 0) return;
      const options = toPrintOptions(settings, choices, name);
      const order = Array.from({ length: sheets }, (_, i) => i + 1);
      const plan = planSheets(order, settings.copies, settings.duplex ? duplex : null);
      launch(
        { name, open, pages: sheets, ...AS_IS, copies: settings.copies, plan, options, archive: null },
        { testSheet: null, composed: true, summary: summary(settings, choices, sheets), order },
      );
    },
    [launch],
  );

  const startTestSheet = useCallback(
    ({ choices, color, duplex, composed }: TestSheet) => {
      if (controller.current) return;
      const name = "Foglio di prova fronte-retro";
      // La carta della stampante (comune, del formato di partenza), una copia,
      // con i bordi: conta solo come rientrano i fogli. Il colore resta quello scelto.
      const test = { ...defaultSettings(choices), color, copies: 1, borderless: false, duplex: true };
      const options = toPrintOptions(test, choices, name);
      const order = Array.from({ length: TEST_SHEET_PAGES }, (_, i) => i + 1);
      const plan = planSheets(order, 1, duplex);
      const open = async () => testSheetDocument();
      // Il foglio di prova non va in archivio
      launch(
        { name, open, pages: TEST_SHEET_PAGES, ...AS_IS, copies: 1, plan, options, archive: null },
        { testSheet: { choices, color, duplex, composed }, composed: !!composed, summary: summary(test, choices, TEST_SHEET_PAGES), order },
      );
    },
    [launch],
  );

  const resumeFrom = state?.phase === "failed" ? state.resumeFrom : null;
  const resumeSheet = resumeFrom === null ? null : (job.current?.plan.sheets[resumeFrom] ?? null);
  const own = state && job.current ? job.current.printer : null;
  const elsewhere = own && printerKey(own) !== printerKey(printer) ? own : null;
  const resume = useCallback(
    (skip = false) => {
      const j = job.current;
      if (controller.current || !j || resumeFrom === null) return;
      // Metà su una stampante e metà su un'altra no: si riprende sulla sua
      if (printerKey(j.printer) !== printerKey(printerRef.current)) return;
      const from = skip ? resumeFrom + 1 : resumeFrom;
      if (from >= j.plan.sheets.length) return;
      // Se nel frattempo la stampante ha cambiato indirizzo (e l'utente l'ha
      // accettato), si riprende al nuovo
      const next = { ...j, printer: printerRef.current, skipped: (j.skipped ?? 0) + (skip ? 1 : 0) };
      job.current = next;
      // Subito in preparazione, senza aspettare che il documento si riapra: chi
      // riprende dalla Scrivania trova nell'editor l'avanzamento, non l'errore di prima
      const toPrepare = new Set(next.plan.sheets.slice(from).map((s) => s.page)).size;
      setState(startState({ ...next.plan, pages: next.pages, copies: next.copies, start: from, skipped: next.skipped }, toPrepare));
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

  return { state, info, canceling, start, startSheets, startTestSheet, turned, resumeSheet, elsewhere, resume, cancel, dismiss };
}
