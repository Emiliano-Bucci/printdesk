// Il giro di stampa: manda le pagine una alla volta, ognuna come lavoro a sé,
// e manda la successiva solo quando la precedente è finita. Con più copie
// ripete il giro: 1-2-3, 1-2-3. Mentre la stampante lavora una pagina si
// prepara la successiva, così le due attese non si sommano.
import { asCommandError, type JobStatus } from "../api";

export type RunPhase = "preparing" | "sending" | "waiting" | "done" | "canceled" | "failed";

/** Un foglio: pagina e copia, contate da 1 */
export interface Sheet {
  page: number;
  copy: number;
}

export interface RunState {
  phase: RunPhase;
  /** Pagine del documento */
  pages: number;
  copies: number;
  /** Pagine già trasformate in JPEG, su toPrepare */
  prepared: number;
  /** Pagine da preparare in questo giro (meno di pages se si riprende a metà) */
  toPrepare: number;
  /** Fogli mandati alla stampante, su pages × copies (anche quelli di un giro precedente) */
  sent: number;
  /** Fogli finiti */
  printed: number;
  /** Il foglio in lavorazione */
  current: { page: number; copy: number; jobId: number | null; job: JobStatus | null } | null;
  /** Per "failed": cosa è andato storto, già in parole semplici */
  error: string | null;
  /** L'ultima lettura del lavoro non è riuscita (la stampante non risponde) */
  unreachable: boolean;
  /** La pagina aspetta la stampante e riparte da sola: occupata con un altro lavoro, o ferma */
  busy: false | "busy" | "not-accepting";
  /** Per "failed": il primo foglio non stampato, da cui si può riprendere */
  resumeFrom: Sheet | null;
}

export interface RunDeps {
  /** La pagina n (da 1) come JPEG */
  render: (page: number, signal: AbortSignal) => Promise<Blob>;
  send: (jpeg: Blob, jobName: string) => Promise<number>;
  status: (jobId: number) => Promise<JobStatus>;
  /** `manual`: chiesto dal pulsante Annulla, parte anche durante l'attesa dopo un tempo scaduto */
  cancel: (jobId: number, manual: boolean) => Promise<void>;
  /** Il lavoro con questo nome, se la stampante ce l'ha */
  find: (jobName: string) => Promise<number | null>;
  /** La stampante è ferma (carta, sportello): finché lo è, l'attesa non scade */
  printerStopped: () => Promise<boolean>;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}

export interface RunPlan {
  fileName: string;
  pages: number;
  copies: number;
  /** Distingue i lavori di questa stampa da quelli di un'altra dello stesso file */
  tag: string;
  /** Da dove partire: il primo foglio se assente */
  start?: Sheet;
}

// Nelle prove e2e il tempo scorre dieci volte più in fretta
const TIME = import.meta.env.DEV && import.meta.env.MODE === "e2e" ? 0.1 : 1;
/** Ogni quanto leggere lo stato del lavoro */
export const JOB_POLL_MS = 2_000 * TIME;
/** Da quanto tempo le letture dello stato falliscono, prima di arrendersi */
export const STATUS_GIVE_UP_MS = 60_000 * TIME;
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

export const totalSheets = (s: Pick<RunState, "pages" | "copies">) => s.pages * s.copies;

/** 4 caratteri esadecimali: bastano a distinguere due stampe dello stesso file */
export function newTag(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(2));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** "foto.pdf · pagina 2 di 3 · copia 1 di 2 · #a1b2" */
export function jobName(fileName: string, sheet: Sheet, pages: number, copies: number, tag: string): string {
  const p = pages > 1 ? ` · pagina ${sheet.page} di ${pages}` : "";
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

/** I fogli da stampare, in ordine, a partire da `start` */
export function sheetsFrom(pages: number, copies: number, start: Sheet = { page: 1, copy: 1 }): Sheet[] {
  const out: Sheet[] = [];
  for (let copy = start.copy; copy <= copies; copy++) {
    for (let page = copy === start.copy ? start.page : 1; page <= pages; page++) out.push({ page, copy });
  }
  return out;
}

/** Quanti fogli vengono prima di `sheet` */
export const sheetIndex = (sheet: Sheet, pages: number) => (sheet.copy - 1) * pages + (sheet.page - 1);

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

class Stop extends Error {
  constructor(
    readonly phase: "canceled" | "failed",
    message = "",
    /** Per "failed": il foglio da cui riprendere */
    readonly resumeFrom: Sheet | null = null,
  ) {
    super(message);
  }
}

const errorText = (e: unknown) => asCommandError(e).message;

export async function runPrint(
  plan: RunPlan,
  deps: RunDeps,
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
  const sheets = sheetsFrom(plan.pages, plan.copies, plan.start);
  const before = plan.start ? sheetIndex(plan.start, plan.pages) : 0;

  // Il JPEG di una pagina resta in memoria solo se la stampa lo usa ancora
  // (le copie successive); altrimenti si rifà.
  const lastUse = new Map<number, number>();
  sheets.forEach((s, i) => lastUse.set(s.page, i));
  const kept = new Map<number, Blob>();
  const rendered = new Set<number>();

  let state: RunState = {
    phase: "preparing",
    pages: plan.pages,
    copies: plan.copies,
    prepared: 0,
    toPrepare: lastUse.size,
    sent: before,
    printed: before,
    current: null,
    error: null,
    unreachable: false,
    busy: false,
    resumeFrom: null,
  };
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
    if (sheets.length === 0) throw new Stop("failed", "Il file non ha pagine da stampare.");
    let next = prepare(0);

    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i];
      let jpeg: Blob;
      try {
        jpeg = await next;
      } catch (e) {
        if (signal.aborted) throw new Stop("canceled");
        throw new Stop("failed", `Non sono riuscito a preparare la pagina ${sheet.page}: ${errorText(e)}`, sheet);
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
      const jobId = await sendPage(jpeg, jobName(plan.fileName, sheet, plan.pages, plan.copies, plan.tag), sheet);
      openJob = jobId;
      // Annullato mentre la pagina viaggiava: il lavoro esiste già
      stopIfAborted();
      update({ phase: "waiting", busy: false, sent: state.sent + 1, current: { ...sheet, jobId, job: null } });
      await follow(jobId, sheet);
      update({ printed: state.printed + 1 });
    }
    update({ phase: "done", current: null });
  } catch (e) {
    stopRenders();
    const stop = e instanceof Stop ? e : new Stop("failed", errorText(e), state.current);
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
      phase: stop.phase,
      error: failed ? stop.message : null,
      resumeFrom: failed ? stop.resumeFrom : null,
      unreachable: false,
      busy: false,
    });
  } finally {
    signal.removeEventListener("abort", stopRenders);
  }
  return state;

  async function prepare(i: number): Promise<Blob> {
    const { page } = sheets[i];
    const jpeg = kept.get(page) ?? (await deps.render(page, renders.signal));
    if (lastUse.get(page)! > i) kept.set(page, jpeg);
    else kept.delete(page);
    if (!rendered.has(page)) {
      rendered.add(page);
      update({ prepared: rendered.size });
    }
    return jpeg;
  }

  /**
   * Manda la pagina: se la stampante è occupata o ferma aspetta, se la
   * risposta si perde la cerca fra i lavori.
   */
  async function sendPage(jpeg: Blob, name: string, sheet: Sheet): Promise<number> {
    let waitingSince = now();
    for (let attempt = 0; ; attempt++) {
      try {
        return await deps.send(jpeg, name);
      } catch (e) {
        if (signal.aborted) throw new Stop("canceled");
        const err = asCommandError(e);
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
              sheet,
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
            `La pagina ${sheet.page} potrebbe essere partita: la stampante non ha risposto dopo l'invio. Guarda nel vassoio prima di riprendere.`,
            sheet,
          );
        }
        if (err.retryInMs !== undefined) {
          // La stampa non rispondeva già prima: l'app non l'ha nemmeno cercata (stall.rs)
          const what = err.kind === "stalled" ? "è accesa ma non risponde alla stampa" : "non risponde";
          throw new Stop(
            "failed",
            `La pagina ${sheet.page} non è partita: la stampante ${what}. Aspetta qualche minuto, poi riprendi.`,
            sheet,
          );
        }
        if (err.kind === "scanning") {
          // Stampa e scansione si escludono (activity.rs): niente è partito
          throw new Stop("failed", `La pagina ${sheet.page} non è partita: c'è una scansione in corso. Riprova quando è finita.`, sheet);
        }
        throw new Stop("failed", `La pagina ${sheet.page} non è partita: ${err.message}`, sheet);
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
  async function follow(jobId: number, sheet: Sheet): Promise<void> {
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
        if (now() - failingSince >= STATUS_GIVE_UP_MS) {
          const message =
            asCommandError(e).kind === "stalled"
              ? "La stampante è accesa ma non risponde più alla stampa. Aspetta qualche minuto: se resta così, spegnila con il suo tasto e riaccendila."
              : "La stampante non risponde più. Controlla che sia accesa e sul Wi‑Fi.";
          throw new Stop("failed", message, sheet);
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
        throw new Stop("failed", `La stampante ha interrotto la pagina ${sheet.page}${why}`, sheet);
      }
      return;
    }
  }
}
