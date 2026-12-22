// Il giro di stampa: manda i fogli uno alla volta, ognuno come lavoro a sé,
// e manda il successivo solo quando il precedente è finito. Con più copie
// ripete il giro: 1-2-3, 1-2-3. Mentre la stampante lavora una pagina si
// prepara la successiva, così le due attese non si sommano.
//
// Fronte/retro guidato: la OfficeJet non gira il foglio da sola. Prima
// escono i fronti, poi la stampa si ferma finché l'utente non ha rimesso i
// fogli nel vassoio, poi escono i retro.
import { asCommandError, type JobStatus } from "../api";
import { capitalize, pageWords } from "./words";

export type RunPhase = "preparing" | "sending" | "waiting" | "turn" | "done" | "canceled" | "failed";

/** Un foglio: pagina del documento e copia, contate da 1 */
export interface Sheet {
  /** null: la pagina bianca sul retro dell'ultimo foglio, se le pagine sono dispari */
  page: number | null;
  copy: number;
  /** Per un retro: la pagina sul fronte dello stesso foglio, per dire quale foglio controllare */
  front?: number;
  /** Retro da stampare capovolto: dipende da come la stampante riprende i fogli girati */
  upsideDown?: boolean;
}

/** Come vanno stampati i retro perché combacino con i fronti (foglio di prova) */
export interface Duplex {
  /** I retro in ordine inverso: la stampante riprende per primo l'ultimo foglio uscito */
  reverse: boolean;
  /** I retro capovolti: il foglio rientra dal lato opposto */
  upsideDown: boolean;
}

/**
 * Una stampa riuscita in Documenti: salvata, non salvata (l'archivio o la
 * miniatura non ce l'hanno fatta), o non archiviabile (più file, o un tipo
 * diverso da PDF e JPEG).
 */
export type ArchiveOutcome = "saved" | "not-saved" | "not-archivable";

export interface RunState {
  phase: RunPhase;
  /** Pagine del documento, per i testi ("pagina 5 di 10") */
  pages: number;
  copies: number;
  /** Fogli di tutta la stampa, anche quelli di un giro precedente */
  total: number;
  /** Fronte/retro: quanti fogli escono prima di girarli; null senza fronte/retro */
  turnAt: number | null;
  /** Pagine già trasformate in JPEG, su toPrepare */
  prepared: number;
  /** Pagine da preparare in questo giro (meno di tutte se si riprende a metà) */
  toPrepare: number;
  /** Fogli mandati alla stampante, su total (anche quelli di un giro precedente) */
  sent: number;
  /** Fogli finiti */
  printed: number;
  /** Il foglio in lavorazione */
  current: (Sheet & { jobId: number | null; job: JobStatus | null }) | null;
  /** Per "failed": cosa è andato storto, già in parole semplici */
  error: string | null;
  /** L'ultima lettura del lavoro non è riuscita (la stampante non risponde) */
  unreachable: boolean;
  /** La pagina aspetta la stampante e riparte da sola: occupata con un altro lavoro, o ferma */
  busy: false | "busy" | "not-accepting";
  /** Per "failed": il primo foglio non stampato (indice in sheets), da cui si può riprendere */
  resumeFrom: number | null;
  /** Per "canceled": un foglio era già alla stampante, e può uscire lo stesso */
  jobOpen: boolean;
  /** Retro saltati riprendendo dal successivo: contati in printed, ma non stampati */
  skipped: number;
  /** Per "done": com'è andata in Documenti; assente finché non si sa, o se non conta (foglio di prova) */
  archive?: ArchiveOutcome;
  /** Per "failed": perché, quando la Scrivania lo dice in breve; assente per le altre cause */
  cause?: StopCause;
}

/** Perché una stampa si è fermata, per la frase corta della Scrivania (`unsure`: il foglio forse è partito) */
export type StopCause = "rejected" | "interrupted" | "unreachable" | "unsure";

/** La stampa è in corso: anche ferma ad aspettare i fogli girati */
export const isRunning = (s: RunState | null) =>
  !!s && (s.phase === "preparing" || s.phase === "sending" || s.phase === "waiting" || s.phase === "turn");

/**
 * `P` è la pagina pronta da mandare (il JPEG): si prepara una volta e si
 * manda tante volte quante sono le copie e i tentativi con la stampante occupata.
 */
export interface RunDeps<P> {
  /** Il foglio come pagina pronta per la stampante */
  render: (sheet: Sheet, signal: AbortSignal) => Promise<P>;
  send: (page: P, jobName: string) => Promise<number>;
  status: (jobId: number) => Promise<JobStatus>;
  /** `manual`: chiesto dal pulsante Annulla, parte anche durante l'attesa dopo un tempo scaduto */
  cancel: (jobId: number, manual: boolean) => Promise<void>;
  /** Il lavoro con questo nome, se la stampante ce l'ha */
  find: (jobName: string) => Promise<number | null>;
  /** La stampante è ferma (carta, sportello): finché lo è, l'attesa non scade */
  printerStopped: () => Promise<boolean>;
  /** Fronte/retro: si risolve quando l'utente ha rimesso i fogli girati nel vassoio */
  turnSheets: (signal: AbortSignal) => Promise<void>;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}

export interface SheetPlan {
  /** Tutti i fogli, in ordine di stampa */
  sheets: Sheet[];
  /** Fronte/retro: l'indice del primo retro; null senza fronte/retro */
  turnAt: number | null;
}

export interface RunPlan extends SheetPlan {
  fileName: string;
  /** Pagine del documento, per i nomi dei lavori */
  pages: number;
  copies: number;
  /** Distingue i lavori di questa stampa da quelli di un'altra dello stesso file */
  tag: string;
  /** Da quale foglio partire (indice in sheets): il primo se assente */
  start?: number;
  /** I retro lasciati indietro dalle riprese ("Riprendi dal retro successivo") */
  skipped?: number;
}

const E2E = import.meta.env.DEV && import.meta.env.MODE === "e2e";
// Nelle prove e2e il tempo scorre dieci volte più in fretta
const TIME = E2E ? 0.1 : 1;
/** Ogni quanto leggere lo stato del lavoro */
export const JOB_POLL_MS = 2_000 * TIME;
/** Da quanto tempo le letture dello stato falliscono, prima di arrendersi */
export const STATUS_GIVE_UP_MS = 60_000 * TIME;
/** Una prova e2e che guarda la stampa senza risposta può allungare l'attesa (window.__e2e.slowGiveUp) */
const giveUpMs = () => (E2E && window.__e2e?.slowGiveUp ? STATUS_GIVE_UP_MS * 10 : STATUS_GIVE_UP_MS);
/** Attese fra un tentativo e l'altro con la stampante occupata (l'ultima si ripete) */
export const BUSY_WAITS_MS = [5_000, 10_000, 15_000, 20_000, 30_000].map((ms) => ms * TIME);
/** Per quanto riprovare con la stampante occupata */
export const BUSY_GIVE_UP_MS = 5 * 60_000 * TIME;
/** Pagina partita senza risposta: ogni quanto cercarla fra i lavori, e quante volte */
export const LOST_WAIT_MS = 3_000 * TIME;
export const LOST_TRIES = 5;
/** Il nome del file nel nome del lavoro, al massimo (in caratteri) */
const JOB_FILE_CHARS = 80;
/** Un nome IPP ha al massimo 255 byte: oltre, la parte Rust lo taglia */
const JOB_NAME_BYTES = 255;
const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

/** 4 caratteri esadecimali: bastano a distinguere due stampe dello stesso file */
export function newTag(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(2));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** "foto.pdf · pagina 2 di 3 · copia 1 di 2 · #a1b2" */
export function jobName(fileName: string, sheet: Sheet, pages: number, copies: number, tag: string): string {
  const p = sheet.page === null ? " · pagina bianca" : pages > 1 ? ` · pagina ${sheet.page} di ${pages}` : "";
  const c = copies > 1 ? ` · copia ${sheet.copy} di ${copies}` : "";
  const suffix = `${p}${c} · #${tag}`;
  return `${shortFileName(fileName, JOB_NAME_BYTES - utf8Bytes(suffix))}${suffix}`;
}

/**
 * Il nome del file entro `JOB_FILE_CHARS` caratteri e `maxBytes` byte. Si
 * taglia per lettere (mai a metà di un emoji, che darebbe un testo non
 * valido) e per byte, così pagina, copia e riferimento non si perdono mai
 * nel taglio della stampante (255 byte, molto meno di 80 ideogrammi e il resto).
 */
function shortFileName(fileName: string, maxBytes: number): string {
  const chars = Array.from(fileName);
  if (chars.length <= JOB_FILE_CHARS && utf8Bytes(fileName) <= maxBytes) return fileName;
  let budget = maxBytes - utf8Bytes("…");
  const kept: string[] = [];
  for (const ch of chars.slice(0, JOB_FILE_CHARS - 1)) {
    budget -= utf8Bytes(ch);
    if (budget < 0) break;
    kept.push(ch);
  }
  return `${kept.join("")}…`;
}

/**
 * I fogli da stampare: le pagine nell'ordine scelto, ripetute per ogni copia.
 * Con il fronte/retro le pagine vanno a coppie sullo stesso foglio: prima i
 * fronti di tutte le copie, poi i retro, nell'ordine e nel verso che il
 * foglio di prova ha confermato. Una copia con le pagine dispari ha l'ultimo
 * retro bianco, così la pila rientra intera e i fogli restano allineati.
 */
export function planSheets(order: readonly number[], copies: number, duplex: Duplex | null): SheetPlan {
  const copyNumbers = Array.from({ length: copies }, (_, i) => i + 1);
  if (!duplex || order.length < 2) {
    return { sheets: copyNumbers.flatMap((copy) => order.map((page) => ({ page, copy }))), turnAt: null };
  }
  const fronts: Sheet[] = [];
  const backs: Sheet[] = [];
  for (const copy of copyNumbers) {
    for (let i = 0; i < order.length; i += 2) {
      fronts.push({ page: order[i], copy });
      const back: Sheet = { page: order[i + 1] ?? null, copy, front: order[i] };
      backs.push(back.page !== null && duplex.upsideDown ? { ...back, upsideDown: true } : back);
    }
  }
  if (duplex.reverse) backs.reverse();
  return { sheets: [...fronts, ...backs], turnAt: fronts.length };
}

/**
 * Dalle risposte al foglio di prova, come stampare i retro la prossima volta.
 * Si corregge rispetto a come è stata stampata la prova (`tried`).
 */
export function checkedDuplex(tried: Duplex, behindOne: 2 | 4, straight: boolean): Duplex {
  return { reverse: behindOne === 4 ? !tried.reverse : tried.reverse, upsideDown: straight ? tried.upsideDown : !tried.upsideDown };
}


/** Lo stesso JPEG serve a tutte le copie: si riconosce da pagina e verso */
const renderKey = (s: Sheet) => `${s.page ?? "bianca"}${s.upsideDown ? "^" : ""}`;

function abortable(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Lo stato all'avvio, o alla ripresa: i fogli prima di `start` sono già usciti */
export function startState(
  plan: Pick<RunPlan, "pages" | "copies" | "sheets" | "turnAt" | "start" | "skipped">,
  toPrepare = 0,
): RunState {
  const before = Math.min(plan.start ?? 0, plan.sheets.length);
  return {
    phase: "preparing",
    pages: plan.pages,
    copies: plan.copies,
    total: plan.sheets.length,
    turnAt: plan.turnAt,
    prepared: 0,
    toPrepare,
    sent: before,
    printed: before,
    current: null,
    error: null,
    unreachable: false,
    busy: false,
    resumeFrom: null,
    jobOpen: false,
    skipped: plan.skipped ?? 0,
  };
}

class Stop extends Error {
  constructor(
    readonly phase: "canceled" | "failed",
    message = "",
    /** Per "failed": il foglio da cui riprendere (indice) */
    readonly resumeFrom: number | null = null,
    /** Per "failed": la causa che la Scrivania dice in breve (non Error.cause) */
    readonly stopCause?: StopCause,
  ) {
    super(message);
  }
}

const errorText = (e: unknown) => asCommandError(e).message;

export async function runPrint<P>(
  plan: RunPlan,
  deps: RunDeps<P>,
  signal: AbortSignal,
  onState: (s: RunState) => void,
): Promise<RunState> {
  const sleep = deps.sleep ?? abortable;
  // Le pagine preparate in anticipo si fermano anche quando la stampa si
  // interrompe per un errore, non solo quando l'utente annulla
  const renders = new AbortController();
  const stopRenders = () => renders.abort(new DOMException("Annullato", "AbortError"));
  signal.addEventListener("abort", stopRenders, { once: true });
  const now = deps.now ?? Date.now;
  const { sheets, turnAt } = plan;
  const before = Math.min(plan.start ?? 0, sheets.length);

  // La pagina pronta resta in memoria solo se la stampa la usa ancora
  // (le copie successive); altrimenti si rifà.
  const lastUse = new Map<string, number>();
  for (let i = before; i < sheets.length; i++) lastUse.set(renderKey(sheets[i]), i);
  const kept = new Map<string, P>();
  const rendered = new Set<string>();

  let state = startState(plan, lastUse.size);
  const update = (patch: Partial<RunState>) => {
    state = { ...state, ...patch };
    onState(state);
  };
  const stopIfAborted = () => {
    if (signal.aborted) throw new Stop("canceled");
  };
  const wait = async (ms: number) => {
    try {
      await sleep(ms, signal);
    } catch {
      throw new Stop("canceled");
    }
  };
  onState(state);

  // Lavoro mandato e non ancora finito: va annullato se si interrompe
  let openJob: number | null = null;

  try {
    if (before >= sheets.length) throw new Stop("failed", "Il file non ha pagine da stampare.");
    let next = prepare(before);

    for (let i = before; i < sheets.length; i++) {
      const sheet = sheets[i];
      // Riprendendo dai retro i fogli sono già stati girati: l'attesa viene
      // sempre prima del primo retro, quindi un errore lì è dopo il giro
      if (i === turnAt && i > before) {
        // I fronti sono usciti tutti: l'utente rimette i fogli nel vassoio.
        // Intanto il primo retro si prepara.
        update({ phase: "turn", current: null });
        try {
          await deps.turnSheets(signal);
        } catch {
          throw new Stop("canceled");
        }
        stopIfAborted();
      }
      let page: P;
      try {
        page = await next;
      } catch (e) {
        if (signal.aborted) throw new Stop("canceled");
        throw new Stop("failed", `Non sono riuscito a preparare ${pageWords(sheet)}: ${errorText(e)}`, i);
      }
      stopIfAborted();
      // La prossima si prepara mentre questa viaggia e si stampa. Un suo errore
      // si legge quando tocca a lei: il catch qui evita solo l'avviso di una
      // promessa rifiutata che nessuno sta ancora aspettando.
      if (i + 1 < sheets.length) {
        next = prepare(i + 1);
        next.catch(() => undefined);
      }

      update({ phase: "sending", current: { ...sheet, jobId: null, job: null } });
      const jobId = await sendPage(page, jobName(plan.fileName, sheet, plan.pages, plan.copies, plan.tag), i);
      openJob = jobId;
      // Annullato mentre la pagina viaggiava: il lavoro esiste già
      stopIfAborted();
      update({ phase: "waiting", busy: false, sent: state.sent + 1, current: { ...sheet, jobId, job: null } });
      await follow(jobId, i);
      update({ printed: state.printed + 1 });
    }
    update({ phase: "done", current: null });
  } catch (e) {
    stopRenders();
    const stop = e instanceof Stop ? e : new Stop("failed", errorText(e), state.printed);
    const hadJob = openJob !== null;
    if (openJob !== null) {
      const id = openJob;
      openJob = null;
      // Se il lavoro è già finito la stampante risponde con un errore che non conta
      // Solo l'Annulla dell'utente passa durante l'attesa: una stampa che si
      // è arresa da sola non insiste con la stampante bloccata
      await deps.cancel(id, stop.phase === "canceled").catch(() => undefined);
    }
    const failed = stop.phase === "failed";
    update({
      jobOpen: stop.phase === "canceled" && hadJob,
      phase: stop.phase,
      error: failed ? stop.message : null,
      resumeFrom: failed ? stop.resumeFrom : null,
      cause: failed ? stop.stopCause : undefined,
      unreachable: false,
      busy: false,
    });
  } finally {
    signal.removeEventListener("abort", stopRenders);
  }
  return state;

  async function prepare(i: number): Promise<P> {
    const key = renderKey(sheets[i]);
    const page = kept.get(key) ?? (await deps.render(sheets[i], renders.signal));
    if (lastUse.get(key)! > i) kept.set(key, page);
    else kept.delete(key);
    if (!rendered.has(key)) {
      rendered.add(key);
      update({ prepared: rendered.size });
    }
    return page;
  }

  /**
   * Manda la pagina: se la stampante è occupata o ferma aspetta, se la
   * risposta si perde la cerca fra i lavori.
   */
  async function sendPage(page: P, name: string, i: number): Promise<number> {
    const what = pageWords(sheets[i]);
    let waitingSince = now();
    for (let attempt = 0; ; attempt++) {
      try {
        return await deps.send(page, name);
      } catch (e) {
        if (signal.aborted) throw new Stop("canceled");
        const raw = asCommandError(e);
        // La manutenzione (activity.rs) finisce da sola entro pochi minuti: si aspetta come per «occupata»
        const err = raw.kind === "maintenance" ? { ...raw, kind: "busy" as const } : raw;
        if (err.kind === "busy" || err.kind === "not-accepting") {
          // Ferma per la carta o uno sportello: aspetta l'utente, senza scadenza
          if (err.kind === "not-accepting" && (await deps.printerStopped().catch(() => false))) waitingSince = now();
          stopIfAborted();
          if (now() - waitingSince >= BUSY_GIVE_UP_MS) {
            throw new Stop(
              "failed",
              err.kind === "busy"
                ? "La stampante è occupata con un altro lavoro da più di 5 minuti. Riprova quando ha finito."
                : "La stampante non accetta lavori da più di 5 minuti. Controlla il suo pannello, poi riprova.",
              i,
            );
          }
          update({ busy: err.kind });
          await wait(BUSY_WAITS_MS[Math.min(attempt, BUSY_WAITS_MS.length - 1)]);
          continue;
        }
        if (err.kind === "unreachable") {
          // La pagina può essere arrivata anche se la risposta no
          const found = await findLost(name);
          if (found !== null) return found;
          throw new Stop(
            "failed",
            `${capitalize(what)} potrebbe essere partita: la stampante non ha risposto dopo l'invio. Guarda nel vassoio prima di riprendere.`,
            i,
            "unsure",
          );
        }
        if (err.retryInMs !== undefined) {
          // La stampa non rispondeva già prima: l'app non l'ha nemmeno cercata (stall.rs)
          const why = err.kind === "stalled" ? "è accesa ma non risponde alla stampa" : "non risponde";
          throw new Stop(
            "failed",
            `${capitalize(what)} non è partita: la stampante ${why}. Aspetta qualche minuto, poi riprendi.`,
            i,
            "unreachable",
          );
        }
        if (err.kind === "scanning") {
          // Stampa e scansione si escludono (activity.rs): niente è partito
          throw new Stop("failed", `${capitalize(what)} non è partita: c'è una scansione in corso. Riprova quando è finita.`, i);
        }
        if (err.kind === "protocol") {
          // Una risposta che non si legge: la pagina è arrivata, e può uscire
          throw new Stop("failed", `${capitalize(what)} potrebbe essere partita: ${err.message}. Guarda nel vassoio prima di riprendere.`, i, "unsure");
        }
        throw new Stop("failed", `${capitalize(what)} non è partita: ${err.message}`, i, err.kind === "rejected" ? "rejected" : undefined);
      }
    }
  }

  /** Il lavoro della pagina persa, se la stampante l'ha messo in coda */
  async function findLost(name: string): Promise<number | null> {
    let answers = 0;
    let pause = LOST_WAIT_MS;
    for (let i = 0; i < LOST_TRIES; i++) {
      await wait(pause);
      pause = LOST_WAIT_MS;
      try {
        const id = await deps.find(name);
        if (id !== null) return id;
        // Due risposte senza il lavoro: non c'è
        if (++answers >= 2) return null;
      } catch (e) {
        stopIfAborted();
        // Dopo un invio scaduto l'app lascia in pace la stampa per un po'
        // (stall.rs): la prossima ricerca aspetta che riprovi davvero
        pause = Math.max(LOST_WAIT_MS, asCommandError(e).retryInMs ?? 0);
      }
    }
    return null;
  }

  /** Segue il lavoro finché è finito; si ferma con Stop se non è stato stampato. */
  async function follow(jobId: number, i: number): Promise<void> {
    const sheet = sheets[i];
    let failingSince: number | null = null;
    for (;;) {
      await wait(JOB_POLL_MS);
      let job: JobStatus;
      const asked = now();
      try {
        job = await deps.status(jobId);
      } catch (e) {
        stopIfAborted();
        // Dall'inizio della prima lettura fallita: conta anche il suo timeout
        failingSince ??= asked;
        if (now() - failingSince >= giveUpMs()) {
          const message =
            asCommandError(e).kind === "stalled"
              ? "La stampante è accesa ma non risponde più alla stampa. Aspetta qualche minuto: se resta così, spegnila con il suo tasto e riaccendila."
              : "La stampante non risponde più. Controlla che sia accesa e sul Wi‑Fi.";
          // Il lavoro era già suo: il foglio può uscire lo stesso
          throw new Stop("failed", `${message} Guarda nel vassoio prima di riprendere.`, i, "unsure");
        }
        if (!state.unreachable) update({ unreachable: true });
        continue;
      }
      stopIfAborted();
      failingSince = null;
      update({ unreachable: false, current: { ...sheet, jobId, job } });
      if (!job.finished) continue;
      // Finito: non c'è più niente da annullare
      openJob = null;
      if (job.state === "canceled") throw new Stop("canceled");
      if (job.state === "aborted") {
        const why = job.message ? `: ${job.message}` : ".";
        throw new Stop("failed", `La stampante ha interrotto ${pageWords(sheet)}${why}`, i, "interrupted");
      }
      return;
    }
  }
}

/** Com'è andata una pagina del documento durante la stampa, per la colonna dell'editor */
export type PageMark = "printed" | "printing" | "waiting" | "todo";

/**
 * Le pagine della stampa nell'ordine scelto, quello della colonna (che non si
 * rimescola quando si preme Stampa, anche col fronte/retro), ognuna col suo stato:
 * stampata quando tutti i suoi fogli (una copia ciascuno) sono usciti; in
 * stampa, o in attesa se un avviso la ferma, quella del foglio in lavorazione
 * (o da cui si riprende dopo un errore); da stampare le altre.
 */
export function pageMarks(
  sheets: readonly Sheet[],
  order: readonly number[],
  run: Pick<RunState, "printed" | "current" | "resumeFrom">,
  stuck: boolean,
): [page: number, mark: PageMark][] {
  const last = new Map<number, number>();
  sheets.forEach((s, i) => s.page !== null && last.set(s.page, i));
  const active = run.current?.page ?? (run.resumeFrom !== null ? (sheets[run.resumeFrom]?.page ?? null) : null);
  return order
    .filter((page) => last.has(page))
    .map((page) => {
      const i = last.get(page)!;
      return [page, i < run.printed ? "printed" : page === active ? (stuck ? "waiting" : "printing") : "todo"];
    });
}
