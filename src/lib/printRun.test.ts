import { describe, expect, it, vi } from "vitest";
import type { JobStatus } from "../api";
import { backResume, resumeLabel } from "../screens/editor/RunResult";
import { allPages, chosenPages, movePage, togglePage } from "./pageRange";
import {
  checkedDuplex,
  BUSY_GIVE_UP_MS,
  jobName,
  JOB_POLL_MS,
  newTag,
  pageMarks,
  planSheets,
  runPrint,
  STATUS_GIVE_UP_MS,
  type Duplex,
  type RunDeps,
  type RunPlan,
  type RunState,
} from "./printRun";

const job = (state: JobStatus["state"], finished = false): JobStatus => ({
  state,
  message: null,
  finished,
  reasons: [],
});

interface FakeOptions {
  /** Letture dello stato che falliscono, dalla prima */
  statusFails?: number;
  abortJob?: number;
  /** Invii (dal primo, contando i tentativi) che falliscono con questo errore */
  sendErrors?: Record<number, { kind: string; message: string }>;
  /** Il lavoro entra in coda anche se l'invio fallisce (risposta persa) */
  acceptLost?: boolean;
  renderFailsAt?: number;
  /** La stampante è ferma (carta, sportello) a quest'ora del tempo finto */
  stoppedUntil?: number;
}

/**
 * Stampante finta: ogni lavoro passa da "processing" a "completed" alla
 * seconda lettura. Il tempo è finto: ogni attesa lo fa avanzare.
 */
function fakePrinter(opts: FakeOptions = {}) {
  const log: string[] = [];
  let nextId = 100;
  let sends = 0;
  let clock = 0;
  const reads = new Map<number, number>();
  const names = new Map<string, number>();
  const waits: number[] = [];
  const renderSignals = new Map<number | null, AbortSignal>();
  let statusFails = opts.statusFails ?? 0;
  const deps: Deps & { sleep: NonNullable<Deps["sleep"]> } = {
    async render({ page, upsideDown }, signal) {
      const p = `p${page ?? "bianca"}${upsideDown ? "^" : ""}`;
      log.push(`render ${p}`);
      renderSignals.set(page, signal);
      if (opts.renderFailsAt === page) throw new Error("PDF rovinato");
      return p;
    },
    async send(jpeg, name) {
      sends += 1;
      const error = opts.sendErrors?.[sends];
      if (error && !(error.kind === "unreachable" && opts.acceptLost)) throw error;
      const id = nextId++;
      // Nessun lavoro deve partire mentre un altro è aperto
      for (const [other, n] of reads) {
        if (n < 2 && other !== id) log.push(`ERRORE: ${other} ancora aperto`);
      }
      log.push(`send ${id} ${jpeg} ${name}`);
      reads.set(id, 0);
      names.set(name, id);
      if (error) throw error;
      return id;
    },
    async status(id) {
      if (statusFails > 0) {
        statusFails--;
        clock += 10_000; // una lettura fallita aspetta il suo timeout
        throw { kind: "unreachable", message: "tempo scaduto" };
      }
      const n = (reads.get(id) ?? 0) + 1;
      reads.set(id, n);
      if (opts.abortJob === id && n >= 2) return job("aborted", true);
      return n >= 2 ? job("completed", true) : job("processing");
    },
    async cancel(id, manual) {
      log.push(manual ? `cancel ${id}` : `cancel ${id} da sola`);
    },
    async find(name) {
      log.push(`find ${name}`);
      return names.get(name) ?? null;
    },
    printerStopped: async () => clock < (opts.stoppedUntil ?? 0),
    async turnSheets(signal) {
      log.push("giro i fogli");
      if (signal.aborted) throw signal.reason;
    },
    sleep: async (ms, signal) => {
      waits.push(ms);
      clock += ms;
      await Promise.resolve();
      if (signal.aborted) throw signal.reason;
    },
    now: () => clock,
  };
  const sent = () => log.filter((l) => l.startsWith("send")).map((l) => l.split(" ")[2]);
  return { deps, log, waits, sent, renderSignals, time: () => clock };
}

type Deps = RunDeps<string>;

const pageList = (pages: number) => Array.from({ length: pages }, (_, i) => i + 1);
const plan = (pages: number, copies = 1, start?: number, duplex: Duplex | null = null): RunPlan => ({
  fileName: "Contratto.pdf",
  pages,
  copies,
  tag: "ab12",
  start,
  ...planSheets(pageList(pages), copies, duplex),
});
const run = (p: RunPlan, deps: Deps, onState: (s: RunState) => void = () => {}, signal = new AbortController().signal) =>
  runPrint(p, deps, signal, onState);

describe("runPrint", () => {
  it("manda le pagine una alla volta e ripete il giro per le copie: 1-2-3, 1-2-3", async () => {
    const { deps, log, sent } = fakePrinter();
    const end = await run(plan(3, 2), deps);
    expect(end.phase).toBe("done");
    expect(end.sent).toBe(6);
    expect(end.printed).toBe(6);
    expect(sent()).toEqual(["p1", "p2", "p3", "p1", "p2", "p3"]);
    expect(log.some((l) => l.startsWith("ERRORE"))).toBe(false);
    expect(log.find((l) => l.startsWith("send"))).toBe("send 100 p1 Contratto.pdf · pagina 1 di 3 · copia 1 di 2 · #ab12");
  });

  it("prepara la pagina successiva mentre la stampante lavora quella corrente", async () => {
    const { deps, log } = fakePrinter();
    await run(plan(3), deps);
    const order = log.filter((l) => l.startsWith("render") || l.startsWith("send")).map((l) => l.split(" ").slice(0, 2).join(" "));
    // La 2 è pronta prima che parta la 1 sia finita, mai due pagine avanti
    expect(order).toEqual(["render p1", "render p2", "send 100", "render p3", "send 101", "send 102"]);
  });

  it("con una copia rifà ogni pagina una volta sola; con più copie tiene le pagine e non le rifà", async () => {
    const one = fakePrinter();
    await run(plan(3), one.deps);
    expect(one.log.filter((l) => l.startsWith("render"))).toEqual(["render p1", "render p2", "render p3"]);

    const two = fakePrinter();
    const states: RunState[] = [];
    await run(plan(3, 2), two.deps, (s) => states.push(s));
    expect(two.log.filter((l) => l.startsWith("render"))).toEqual(["render p1", "render p2", "render p3"]);
    expect(states[states.length - 1].prepared).toBe(3);
    expect(states[states.length - 1].toPrepare).toBe(3);
  });

  it("annullando a metà annulla il lavoro aperto e si ferma", async () => {
    const { deps, log } = fakePrinter();
    const ctrl = new AbortController();
    const end = await run(
      plan(3),
      deps,
      (s) => {
        if (s.phase === "waiting" && s.current?.page === 2) ctrl.abort();
      },
      ctrl.signal,
    );
    expect(end.phase).toBe("canceled");
    expect(end.resumeFrom).toBeNull();
    expect(log.filter((l) => !l.startsWith("render"))).toEqual([
      "send 100 p1 Contratto.pdf · pagina 1 di 3 · #ab12",
      "send 101 p2 Contratto.pdf · pagina 2 di 3 · #ab12",
      "cancel 101",
    ]);
  });

  it("annullando mentre la pagina viaggia annulla il lavoro appena creato", async () => {
    const { deps, log } = fakePrinter();
    const ctrl = new AbortController();
    const send = deps.send;
    deps.send = async (jpeg, name) => {
      const id = await send(jpeg, name);
      ctrl.abort();
      return id;
    };
    const end = await run(plan(1), deps, () => {}, ctrl.signal);
    expect(end.phase).toBe("canceled");
    expect(log).toContain("cancel 100");
  });

  it("sopporta qualche lettura fallita e segnala che non risponde", async () => {
    const { deps } = fakePrinter({ statusFails: 3 });
    const states: RunState[] = [];
    const end = await run(plan(1), deps, (s) => states.push(s));
    expect(end.phase).toBe("done");
    expect(states.some((s) => s.unreachable)).toBe(true);
    expect(end.unreachable).toBe(false);
  });

  it("si arrende dopo un minuto senza risposte, contando il tempo e non i tentativi", async () => {
    // Ogni lettura fallita dura 10 s più l'attesa di 2 s: dalla prima, che parte
    // a 2 s, il minuto passa alla sesta (finisce a 72 s, cioè 70 s dopo)
    const { deps, log, waits } = fakePrinter({ statusFails: 100 });
    const end = await run(plan(2), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/non risponde/);
    expect(end.resumeFrom).toBe(0);
    // Il lavoro era già della stampante: il foglio può uscire, non si riprende con un clic
    expect(end.cause).toBe("unsure");
    expect(end.error).toMatch(/Guarda nel vassoio prima di riprendere\.$/);
    // Annullata da sola: non passa durante l'attesa della stampa bloccata
    expect(log).toContain("cancel 100 da sola");
    expect(log.filter((l) => l.startsWith("send"))).toHaveLength(1);
    const polls = waits.filter((w) => w === JOB_POLL_MS).length;
    expect(polls).toBe(Math.floor(STATUS_GIVE_UP_MS / (10_000 + JOB_POLL_MS)) + 1);
  });

  it("se si arrende con la stampa bloccata lo dice, senza mandare a controllare il Wi‑Fi", async () => {
    const { deps } = fakePrinter();
    deps.status = async () => {
      throw { kind: "stalled", message: "la stampante è accesa ma la stampa non risponde", retryInMs: 15_000 };
    };
    const end = await run(plan(1), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/^La stampante è accesa ma non risponde più alla stampa/);
    expect(end.error).not.toMatch(/Wi‑Fi/);
  });

  it("un lavoro interrotto dalla stampante ferma il giro e si riprende da quella pagina", async () => {
    const { deps, sent } = fakePrinter({ abortJob: 101 });
    const end = await run(plan(3), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/pagina 2/);
    expect(end.printed).toBe(1);
    expect(end.resumeFrom).toBe(1);
    expect(sent()).toEqual(["p1", "p2"]);
  });

  it("annullata dal pannello della stampante: il giro si ferma senza riannullare", async () => {
    const { deps, log } = fakePrinter();
    const status = deps.status;
    deps.status = async (id) => (id === 100 ? job("canceled", true) : status(id));
    const end = await run(plan(2), deps);
    expect(end.phase).toBe("canceled");
    expect(log.filter((l) => !l.startsWith("render"))).toEqual(["send 100 p1 Contratto.pdf · pagina 1 di 2 · #ab12"]);
  });

  it("annullando durante la preparazione non manda niente", async () => {
    const { deps, log } = fakePrinter();
    const ctrl = new AbortController();
    const end = await run(
      plan(3),
      deps,
      (s) => {
        if (s.phase === "preparing" && s.prepared === 1) ctrl.abort();
      },
      ctrl.signal,
    );
    expect(end.phase).toBe("canceled");
    expect(log.filter((l) => l.startsWith("send"))).toEqual([]);
  });

  it("se l'annullamento sulla stampante fallisce il giro finisce comunque", async () => {
    const { deps } = fakePrinter();
    deps.cancel = async () => {
      throw { kind: "unreachable", message: "tempo scaduto" };
    };
    const ctrl = new AbortController();
    const end = await run(
      plan(2),
      deps,
      (s) => {
        if (s.phase === "waiting") ctrl.abort();
      },
      ctrl.signal,
    );
    expect(end.phase).toBe("canceled");
    expect(end.error).toBeNull();
  });

  it("una pagina rifiutata ferma il giro con un messaggio e si riprende da lì", async () => {
    const { deps } = fakePrinter({ sendErrors: { 2: { kind: "rejected", message: "formato non supportato" } } });
    const end = await run(plan(2), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toBe("La pagina 2 non è partita: formato non supportato");
    expect(end.resumeFrom).toBe(1);
  });

  it("una scansione in corso ferma il giro a parole, senza cercare la pagina", async () => {
    const { deps, log } = fakePrinter({
      sendErrors: { 1: { kind: "scanning", message: "c'è una scansione in corso: la stampa può partire quando ha finito" } },
    });
    const end = await run(plan(1), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toBe("La pagina 1 non è partita: c'è una scansione in corso. Riprova quando è finita.");
    expect(end.resumeFrom).toBe(0);
    expect(log.some((l) => l.startsWith("find"))).toBe(false);
  });

  it("dopo un errore ferma anche la pagina che stava preparando in anticipo", async () => {
    const rejected = { kind: "rejected", message: "la stampante non accetta queste opzioni o questo formato" };
    const { deps, renderSignals } = fakePrinter({ sendErrors: { 1: rejected } });
    const end = await run(plan(3), deps);
    expect(end.phase).toBe("failed");
    expect(renderSignals.get(2)?.aborted).toBe(true);
  });

  it("un errore nella preparazione della pagina 2 stampa la 1 e si ferma alla 2", async () => {
    const { deps, sent } = fakePrinter({ renderFailsAt: 2 });
    const end = await run(plan(3), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/pagina 2: PDF rovinato/);
    expect(end.printed).toBe(1);
    expect(end.resumeFrom).toBe(1);
    expect(sent()).toEqual(["p1"]);
  });

  it("un errore nella preparazione della prima pagina non manda niente", async () => {
    const { deps, log } = fakePrinter({ renderFailsAt: 1 });
    const end = await run(plan(2), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/PDF rovinato/);
    expect(log.filter((l) => l.startsWith("send"))).toEqual([]);
  });
});

describe("stampante occupata", () => {
  it("aspetta 5 s, poi 10 s, e riprova la stessa pagina", async () => {
    const busy = { kind: "busy", message: "la stampante è occupata" };
    const { deps, waits, sent } = fakePrinter({ sendErrors: { 1: busy, 2: busy } });
    const states: RunState[] = [];
    const end = await run(plan(2), deps, (s) => states.push(s));
    expect(end.phase).toBe("done");
    expect(sent()).toEqual(["p1", "p2"]);
    expect(waits.slice(0, 2)).toEqual([5_000, 10_000]);
    expect(states.some((s) => s.busy && s.phase === "sending")).toBe(true);
    expect(end.busy).toBe(false);
  });

  it("dopo 5 minuti si arrende e lascia riprendere da quella pagina", async () => {
    const busy = { kind: "busy", message: "la stampante è occupata" };
    const errors = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [i + 2, busy]));
    const { deps, waits } = fakePrinter({ sendErrors: errors });
    const end = await run(plan(2), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/occupata/);
    expect(end.resumeFrom).toBe(1);
    const waited = waits.filter((w) => w !== JOB_POLL_MS).reduce((a, b) => a + b, 0);
    expect(waited).toBeGreaterThanOrEqual(BUSY_GIVE_UP_MS);
    expect(waited).toBeLessThan(BUSY_GIVE_UP_MS + 60_000);
  });
});

describe("stampante che non accetta lavori", () => {
  const notAccepting = { kind: "not-accepting", message: "la stampante non accetta lavori in questo momento" };
  const always = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [i + 1, notAccepting]));

  it("ferma per la carta: aspetta senza scadenza, poi stampa", async () => {
    // Ferma per 20 minuti, poi la carta è rimessa
    const stoppedUntil = 20 * 60_000;
    const errors = Object.fromEntries(Object.entries(always).filter(([n]) => Number(n) <= 45));
    const { deps, sent, time } = fakePrinter({ sendErrors: errors, stoppedUntil });
    const states: RunState[] = [];
    const end = await run(plan(1), deps, (s) => states.push(s));
    expect(end.phase).toBe("done");
    expect(sent()).toEqual(["p1"]);
    expect(time()).toBeGreaterThan(stoppedUntil);
    expect(states.some((s) => s.busy === "not-accepting")).toBe(true);
  });

  it("non ferma ma non accetta per 5 minuti: si arrende con un messaggio suo", async () => {
    const { deps } = fakePrinter({ sendErrors: always });
    const end = await run(plan(1), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/non accetta lavori da più di 5 minuti/);
    expect(end.error).not.toMatch(/occupata/);
  });
});

describe("connessione rifiutata", () => {
  it("la pagina non è partita: non la cerca fra i lavori", async () => {
    const refused = { kind: "not-connected", message: "la stampante non risponde (connessione rifiutata o rete irraggiungibile)" };
    const { deps, log } = fakePrinter({ sendErrors: { 2: refused } });
    const end = await run(plan(3), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/La pagina 2 non è partita/);
    expect(end.resumeFrom).toBe(1);
    expect(log.some((l) => l.startsWith("find"))).toBe(false);
  });
});

describe("stampa bloccata (l'app aspetta prima di riprovare)", () => {
  it("la pagina non è partita: lo dice a parole, senza l'orario del prossimo tentativo", async () => {
    const stalled = {
      kind: "stalled",
      message: "la stampante è accesa ma la stampa non risponde",
      retryInMs: 120_000,
    };
    const { deps, log } = fakePrinter({ sendErrors: { 1: stalled } });
    const end = await run(plan(2), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toBe(
      "La pagina 1 non è partita: la stampante è accesa ma non risponde alla stampa. Aspetta qualche minuto, poi riprendi.",
    );
    expect(end.resumeFrom).toBe(0);
    expect(log.some((l) => l.startsWith("find"))).toBe(false);
  });
});

describe("pagina partita senza risposta", () => {
  const lost = { kind: "unreachable", message: "la stampante non risponde (operation timed out)" };

  it("la ritrova fra i lavori e la segue, senza mandarla due volte", async () => {
    const { deps, log, sent } = fakePrinter({ sendErrors: { 2: lost }, acceptLost: true });
    const end = await run(plan(3), deps);
    expect(end.phase).toBe("done");
    expect(sent()).toEqual(["p1", "p2", "p3"]);
    expect(log).toContain("find Contratto.pdf · pagina 2 di 3 · #ab12");
    expect(end.printed).toBe(3);
  });

  it("con una risposta che non si legge la pagina può essere partita", async () => {
    const { deps } = fakePrinter({ sendErrors: { 2: { kind: "protocol", message: "risposta non valida" } } });
    const end = await run(plan(3), deps);
    expect(end.error).toBe("La pagina 2 potrebbe essere partita: risposta non valida. Guarda nel vassoio prima di riprendere.");
    expect(end.cause).toBe("unsure");
  });

  it("se non la ritrova dice che potrebbe essere partita, non che non è partita", async () => {
    const { deps, sent } = fakePrinter({ sendErrors: { 2: lost } });
    const end = await run(plan(3), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/^La pagina 2 potrebbe essere partita/);
    expect(end.cause).toBe("unsure");
    expect(end.resumeFrom).toBe(1);
    expect(sent()).toEqual(["p1"]);
  });

  it("se la stampa è in attesa dopo il tempo scaduto, la cerca quando l'attesa finisce", async () => {
    const { deps, log, waits } = fakePrinter({ sendErrors: { 2: lost }, acceptLost: true });
    const find = deps.find;
    let refused = 0;
    deps.find = async (name) => {
      if (refused++ < 1) throw { kind: "not-connected", message: "la stampante non risponde", retryInMs: 15_000 };
      return find(name);
    };
    const end = await run(plan(2), deps);
    expect(end.phase).toBe("done");
    expect(log).toContain("find Contratto.pdf · pagina 2 di 2 · #ab12");
    expect(waits).toContain(15_000);
  });

  it("se la ricerca non risponde, dopo qualche tentativo si arrende", async () => {
    const { deps, log } = fakePrinter({ sendErrors: { 1: lost } });
    deps.find = async (name) => {
      log.push(`find ${name}`);
      throw lost;
    };
    const end = await run(plan(1), deps);
    expect(end.phase).toBe("failed");
    expect(end.error).toMatch(/potrebbe essere partita/);
    expect(log.filter((l) => l.startsWith("find"))).toHaveLength(5);
  });
});

describe("ripresa", () => {
  it("riparte dal foglio indicato, contando come stampati quelli prima", async () => {
    const { deps, sent } = fakePrinter();
    const states: RunState[] = [];
    const end = await run(plan(3, 1, 1), deps, (s) => states.push(s));
    expect(sent()).toEqual(["p2", "p3"]);
    expect(states[0].printed).toBe(1);
    expect(states[0].sent).toBe(1);
    expect(states[0].toPrepare).toBe(2);
    expect(end.phase).toBe("done");
    expect(end.printed).toBe(3);
  });

  it("a metà delle copie finisce la copia e fa quelle dopo intere", async () => {
    const { deps, sent } = fakePrinter();
    const end = await run(plan(3, 2, 2), deps);
    expect(sent()).toEqual(["p3", "p1", "p2", "p3"]);
    expect(end.printed).toBe(6);
  });

  it("usa lo stesso nome di lavoro, così la ricerca trova le pagine della stessa stampa", async () => {
    const { deps, log } = fakePrinter();
    await run(plan(2, 1, 1), deps);
    expect(log.find((l) => l.startsWith("send"))).toBe("send 100 p2 Contratto.pdf · pagina 2 di 2 · #ab12");
  });
});

// T16/INV1: cosa offre l'editor quando la stampa si ferma a ogni foglio, e da
// dove riparte davvero. Una ripresa in più, o dal posto sbagliato, ristampa
// fogli già usciti.
describe("riprese offerte", () => {
  const straight = { reverse: false, upsideDown: false };
  /** Ferma la stampa a ogni foglio, rifiutato o interrotto, e dice i pulsanti offerti con i fogli che mandano */
  async function offers(p: RunPlan, how: "rejected" | "aborted") {
    const rows: string[][] = [];
    for (let i = 0; i < p.sheets.length; i++) {
      const broken = how === "aborted" ? { abortJob: 100 + i } : { sendErrors: { [i + 1]: { kind: "rejected", message: "no" } } };
      const failed = await run(p, fakePrinter(broken).deps);
      expect(failed).toMatchObject({ phase: "failed", resumeFrom: i, printed: i });
      const sheet = p.sheets[i];
      const sentFrom = async (start: number) => {
        const { deps, sent } = fakePrinter();
        expect((await run({ ...p, start }, deps)).phase).toBe("done");
        return sent().join(" ");
      };
      const row = [`${resumeLabel(failed, sheet)}: ${await sentFrom(i)}`];
      if (backResume(failed, sheet)?.next) row.push(`Riprendi dal retro successivo: ${await sentFrom(i + 1)}`);
      rows.push(row);
    }
    return rows;
  }

  it("riprese della stampa invariate", async () => {
    for (const how of ["rejected", "aborted"] as const) {
      // Una copia: da pagina N, che da T16 si dice «dal foglio N» come sulla Scrivania
      expect(await offers(plan(3), how)).toEqual([["Riprova: p1 p2 p3"], ["Riprendi dal foglio 2: p2 p3"], ["Riprendi dal foglio 3: p3"]]);
      // Più copie: la pagina e la copia
      expect(await offers(plan(2, 2), how)).toEqual([
        ["Riprova: p1 p2 p1 p2"],
        ["Riprendi da pagina 2, copia 1: p2 p1 p2"],
        ["Riprendi da pagina 1, copia 2: p1 p2"],
        ["Riprendi da pagina 2, copia 2: p2"],
      ]);
      // Fronte e retro: sui fronti il foglio, sui retro questo o il successivo, che all'ultimo non c'è
      expect(await offers(plan(3, 1, undefined, straight), how)).toEqual([
        ["Riprova: p1 p3 p2 pbianca"],
        ["Riprendi dal foglio 2: p3 p2 pbianca"],
        ["Riprendi da questo retro: p2 pbianca", "Riprendi dal retro successivo: pbianca"],
        ["Riprendi da questo retro: pbianca"],
      ]);
    }
    // La pagina bianca fuori dai retro, e niente ripresa se non si sa da dove
    const run4 = { copies: 1, turnAt: null, total: 4 };
    expect(resumeLabel({ ...run4, resumeFrom: 3 }, { page: null, copy: 1 })).toBe("Riprendi dalla pagina bianca");
    expect(resumeLabel({ ...run4, copies: 2, resumeFrom: 3 }, { page: null, copy: 1 })).toBe("Riprendi dalla pagina bianca, copia 1");
    expect(resumeLabel({ ...run4, resumeFrom: null }, null)).toBeNull();
    expect(resumeLabel({ ...run4, resumeFrom: 2 }, null)).toBeNull();
  });
});

describe("planSheets", () => {
  it("senza fronte/retro: le pagine nell'ordine scelto, per ogni copia", () => {
    expect(planSheets([3, 1], 2, null)).toEqual({
      sheets: [
        { page: 3, copy: 1 },
        { page: 1, copy: 1 },
        { page: 3, copy: 2 },
        { page: 1, copy: 2 },
      ],
      turnAt: null,
    });
  });

  it("fronte/retro: prima i fronti di tutte le copie, poi i retro", () => {
    const { sheets, turnAt } = planSheets([1, 2, 3, 4], 2, { reverse: false, upsideDown: false });
    expect(turnAt).toBe(4);
    expect(sheets.map((s) => `${s.page}/${s.copy}`)).toEqual(["1/1", "3/1", "1/2", "3/2", "2/1", "4/1", "2/2", "4/2"]);
  });

  it("pagine dispari: l'ultimo retro di ogni copia è bianco", () => {
    const { sheets, turnAt } = planSheets([1, 2, 3], 1, { reverse: false, upsideDown: false });
    expect(turnAt).toBe(2);
    expect(sheets).toEqual([
      { page: 1, copy: 1 },
      { page: 3, copy: 1 },
      { page: 2, copy: 1, front: 1 },
      { page: null, copy: 1, front: 3 },
    ]);
  });

  it("retro in ordine inverso e capovolti, come dice il foglio di prova", () => {
    const { sheets } = planSheets([1, 2, 3], 1, { reverse: true, upsideDown: true });
    expect(sheets.slice(2)).toEqual([
      { page: null, copy: 1, front: 3 },
      { page: 2, copy: 1, front: 1, upsideDown: true },
    ]);
  });

  it("una pagina sola non ha retro", () => {
    expect(planSheets([4], 1, { reverse: false, upsideDown: false })).toEqual({ sheets: [{ page: 4, copy: 1 }], turnAt: null });
  });
});

describe("pagine scelte nell'editor", () => {
  const pagesOf = (plan: ReturnType<typeof planSheets>) => plan.sheets.map((s) => s.page);

  it("pagine tolte e riordinate: solo quelle scelte, nell'ordine della colonna", () => {
    // 3 pagine, tolta la 3, la 2 spostata in cima
    const list = movePage(togglePage(allPages(3), 3), 2, 0);
    expect(pagesOf(planSheets(chosenPages(list), 1, null))).toEqual([2, 1]);
  });

  it("fronte e retro con le pagine dispari: l'ultimo foglio ha il retro bianco", () => {
    const plan = planSheets(chosenPages(togglePage(allPages(4), 2)), 1, { reverse: false, upsideDown: false });
    expect(pagesOf(plan)).toEqual([1, 4, 3, null]);
    expect(plan.turnAt).toBe(2);
  });

  it("copie in ordine: 1-2, 1-2, anche riordinate", () => {
    expect(pagesOf(planSheets([1, 2], 2, null))).toEqual([1, 2, 1, 2]);
    expect(pagesOf(planSheets([2, 1], 2, null))).toEqual([2, 1, 2, 1]);
  });
});

describe("fronte/retro", () => {
  const duplex = { reverse: false, upsideDown: false };

  it("stampa i fronti, aspetta che l'utente giri i fogli, poi i retro", async () => {
    const { deps, log } = fakePrinter();
    const states: RunState[] = [];
    const end = await run(plan(3, 1, undefined, duplex), deps, (s) => states.push(s));
    expect(end.phase).toBe("done");
    expect(end.printed).toBe(4);
    expect(log.filter((l) => !l.startsWith("render"))).toEqual([
      "send 100 p1 Contratto.pdf · pagina 1 di 3 · #ab12",
      "send 101 p3 Contratto.pdf · pagina 3 di 3 · #ab12",
      "giro i fogli",
      "send 102 p2 Contratto.pdf · pagina 2 di 3 · #ab12",
      "send 103 pbianca Contratto.pdf · pagina bianca · #ab12",
    ]);
    const turn = states.find((s) => s.phase === "turn");
    expect(turn).toMatchObject({ printed: 2, turnAt: 2, current: null });
  });

  it("il primo retro si prepara mentre l'utente gira i fogli", async () => {
    const { deps, log } = fakePrinter();
    // L'utente non ha ancora rimesso i fogli: il retro deve essere pronto lo stesso
    let turned: (() => void) | undefined;
    deps.turnSheets = () => new Promise<void>((resolve) => (turned = resolve));
    const end = run(plan(2, 1, undefined, duplex), deps);
    await vi.waitFor(() => expect(turned).toBeDefined());
    await vi.waitFor(() => expect(log).toContain("render p2"));
    expect(log.filter((l) => l.startsWith("send"))).toHaveLength(1);
    turned!();
    expect((await end).phase).toBe("done");
  });

  it("annullando mentre l'utente gira i fogli si ferma senza mandare i retro", async () => {
    const { deps, log } = fakePrinter();
    const ctrl = new AbortController();
    const end = await run(
      plan(2, 1, undefined, duplex),
      deps,
      (s) => {
        if (s.phase === "turn") ctrl.abort();
      },
      ctrl.signal,
    );
    expect(end.phase).toBe("canceled");
    expect(log.filter((l) => l.startsWith("send"))).toHaveLength(1);
  });

  it("riprendendo dai retro non chiede di girare i fogli: sono già nel vassoio", async () => {
    const { deps, log } = fakePrinter();
    await run(plan(4, 1, 2, duplex), deps);
    expect(log.filter((l) => !l.startsWith("render")).map((l) => l.split(" ").slice(0, 3).join(" "))).toEqual([
      "send 100 p2",
      "send 101 p4",
    ]);
  });

  it("riprendendo dai fronti chiede di girare i fogli quando i fronti sono finiti", async () => {
    const { deps, log } = fakePrinter();
    await run(plan(4, 1, 1, duplex), deps);
    expect(log.filter((l) => !l.startsWith("render")).map((l) => l.split(" ").slice(0, 3).join(" "))).toEqual([
      "send 100 p3",
      "giro i fogli",
      "send 101 p2",
      "send 102 p4",
    ]);
  });

  it("dopo un errore su un retro si riprende da quel retro o dal successivo, anche al contrario e con più copie", async () => {
    const reverse = { reverse: true, upsideDown: false };
    // 3 pagine, 2 copie: fronti 1, 3, 1, 3; retro al contrario bianca, 2, bianca, 2
    const p = plan(3, 2, undefined, reverse);
    expect(p.sheets.slice(p.turnAt!).map((s) => `${s.page ?? "bianca"}/${s.copy} sul ${s.front}`)).toEqual([
      "bianca/2 sul 3",
      "2/2 sul 1",
      "bianca/1 sul 3",
      "2/1 sul 1",
    ]);
    // La stampante interrompe il secondo retro (sesto lavoro, 105)
    const failed = await run(p, fakePrinter({ abortJob: 105 }).deps);
    expect(failed).toMatchObject({ phase: "failed", resumeFrom: 5, printed: 5 });
    expect(p.sheets[failed.resumeFrom!]).toMatchObject({ page: 2, copy: 2, front: 1 });
    const sentFrom = async (start: number) => {
      const { deps, log, sent } = fakePrinter();
      const skipped = start - failed.resumeFrom!;
      const end = await run({ ...p, start, skipped }, deps);
      // Riprendendo dal retro successivo quello saltato è contato fra i fogli, e lo si dice
      expect(end).toMatchObject({ phase: "done", printed: 8, skipped });
      expect(log).not.toContain("giro i fogli");
      return sent();
    };
    // Il foglio è ancora nel vassoio: si rifà quel retro
    expect(await sentFrom(5)).toEqual(["p2", "pbianca", "p2"]);
    // Il foglio è uscito: si passa al retro dopo
    expect(await sentFrom(6)).toEqual(["pbianca", "p2"]);
  });

  it("i retro capovolti si preparano a parte", async () => {
    const { deps, sent } = fakePrinter();
    await run(plan(2, 2, undefined, { reverse: true, upsideDown: true }), deps);
    expect(sent()).toEqual(["p1", "p1", "p2^", "p2^"]);
  });
});

/** Metà di un emoji rimasta sola: serde_json rifiuterebbe il nome */
const LONE_SURROGATE = /\p{Cs}/u;

describe("jobName", () => {
  it("dice pagina e copia solo quando servono, e finisce con il riferimento della stampa", () => {
    expect(jobName("Foto.jpg", { page: 1, copy: 1 }, 1, 1, "ab12")).toBe("Foto.jpg · #ab12");
    expect(jobName("A.pdf", { page: 2, copy: 1 }, 3, 1, "ab12")).toBe("A.pdf · pagina 2 di 3 · #ab12");
    expect(jobName("Foto.jpg", { page: 1, copy: 2 }, 1, 3, "ab12")).toBe("Foto.jpg · copia 2 di 3 · #ab12");
  });

  it("accorcia i nomi di file lunghi", () => {
    const name = jobName(`${"a".repeat(200)}.pdf`, { page: 1, copy: 1 }, 1, 1, "ab12");
    expect(name).toBe(`${"a".repeat(79)}… · #ab12`);
  });

  it("non spezza un emoji al taglio: il nome resta testo valido", () => {
    const name = jobName(`${"a".repeat(78)}😀😀😀.pdf`, { page: 1, copy: 1 }, 1, 1, "ab12");
    expect(name).toBe(`${"a".repeat(78)}😀… · #ab12`);
    expect(name).not.toMatch(LONE_SURROGATE);
    // 79 emoji sarebbero 316 byte: il taglio in byte tiene il riferimento
    const emoji = jobName("😀".repeat(100), { page: 2, copy: 1 }, 3, 1, "ab12");
    expect(emoji).not.toMatch(LONE_SURROGATE);
    expect(emoji).toMatch(/😀… · pagina 2 di 3 · #ab12$/);
    expect(new TextEncoder().encode(emoji).length).toBeLessThanOrEqual(255);
  });

  it("un nome lungo non latino sta nei 255 byte di IPP con pagina, copia e riferimento", () => {
    const name = jobName(`${"契約書".repeat(30)}.pdf`, { page: 2, copy: 1 }, 3, 2, "ab12");
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
    expect(name).toMatch(/^契約書.*… · pagina 2 di 3 · copia 1 di 2 · #ab12$/);
  });

  it("il riferimento cambia da una stampa all'altra", () => {
    const tags = new Set(Array.from({ length: 20 }, newTag));
    expect(tags.size).toBeGreaterThan(15);
    for (const t of tags) expect(t).toMatch(/^[0-9a-f]{4}$/);
  });
});

describe("checkedDuplex", () => {
  const guess = { reverse: false, upsideDown: false };

  it("il 2 dietro all'1 e la freccia dritta: la prova era giusta", () => {
    expect(checkedDuplex(guess, 2, true)).toEqual(guess);
    expect(checkedDuplex({ reverse: true, upsideDown: true }, 2, true)).toEqual({ reverse: true, upsideDown: true });
  });

  it("il 4 dietro all'1 inverte l'ordine dei retro, la freccia capovolta il verso", () => {
    expect(checkedDuplex(guess, 4, true)).toEqual({ reverse: true, upsideDown: false });
    expect(checkedDuplex(guess, 2, false)).toEqual({ reverse: false, upsideDown: true });
    // Si corregge rispetto a come è stata stampata la prova, non rispetto alla stima
    expect(checkedDuplex({ reverse: true, upsideDown: true }, 4, false)).toEqual(guess);
  });
});

describe("pageMarks", () => {
  const sheets = (order: number[], copies = 1, duplex: Duplex | null = null) => planSheets(order, copies, duplex).sheets;
  const run = (printed: number, current: number | null = null, resumeFrom: number | null = null) => ({
    printed,
    current: current === null ? null : { page: current, copy: 1, jobId: null, job: null },
    resumeFrom,
  });

  it("nell'ordine scelto, non in quello dei numeri: stampate, quella in stampa, le altre", () => {
    expect(pageMarks(sheets([2, 1, 3]), [2, 1, 3], run(1, 1), false)).toEqual([
      [2, "printed"],
      [1, "printing"],
      [3, "todo"],
    ]);
  });

  it("col fronte/retro la colonna non si rimescola", () => {
    // Fogli: 1, 3 (fronti), 2, 4 (retro)
    const fb = sheets([1, 2, 3, 4], 1, { reverse: false, upsideDown: false });
    expect(pageMarks(fb, [1, 2, 3, 4], run(2, 2), false).map(([p]) => p)).toEqual([1, 2, 3, 4]);
    // E con un ordine scelto a mano resta quello
    const back = sheets([4, 3, 2, 1], 1, { reverse: false, upsideDown: false });
    expect(pageMarks(back, [4, 3, 2, 1], run(2, 2), false).map(([p]) => p)).toEqual([4, 3, 2, 1]);
  });

  it("un avviso ferma la pagina: in attesa", () => {
    expect(pageMarks(sheets([1, 2]), [1, 2], run(1, 2), true)).toEqual([
      [1, "printed"],
      [2, "waiting"],
    ]);
  });

  it("con le copie, stampata solo quando sono uscite tutte", () => {
    // Fogli: 1, 2, 1, 2
    expect(pageMarks(sheets([1, 2], 2), [1, 2], run(3, 2), false)).toEqual([
      [1, "printed"],
      [2, "printing"],
    ]);
  });

  it("dopo un errore, la pagina da cui si riprende", () => {
    expect(pageMarks(sheets([1, 2, 3]), [1, 2, 3], run(1, null, 1), true)).toEqual([
      [1, "printed"],
      [2, "waiting"],
      [3, "todo"],
    ]);
  });
});
