import { describe, expect, it } from "vitest";
import type { PrinterStatus } from "../api";
import type { RunState } from "./printRun";
import { pagePill, statusView, timeLeft } from "./statusView";

const ready: PrinterStatus = {
  state: "idle",
  reasons: [],
  message: null,
  markers: [
    { name: "black ink", kind: "black", colors: ["#000000"], level: 60, lowLevel: 1 },
    { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 40, lowLevel: 1 },
  ],
  mediaReady: ["iso_a4_210x297mm"],
  defaultMedia: "A4",
  name: "HP OfficeJet 3830 series [000001]",
  model: "HP OfficeJet 3830 series",
  moreInfoUrl: null,
  uuid: null,
  uri: "ipp://192.168.1.20:631/ipp/print",
  powerSave: false,
  checkedAt: 0,
};

const idle = { state: null, fileName: "" };

/** Una stampa di 3 pagine, alla prima */
function run(over: Partial<RunState> = {}) {
  const state: RunState = {
    phase: "waiting",
    pages: 3,
    copies: 1,
    total: 3,
    turnAt: null,
    prepared: 3,
    toPrepare: 3,
    sent: 1,
    printed: 0,
    current: { page: 1, copy: 1, jobId: 7, job: null },
    error: null,
    unreachable: false,
    busy: false,
    resumeFrom: null,
    jobOpen: false,
    skipped: 0,
    ...over,
  };
  return { state, fileName: "relazione.pdf" };
}

describe("statusView", () => {
  it("pronta: parola, inchiostri, nessun avviso", () => {
    const v = statusView({ status: ready, lastGood: ready, error: null }, idle, null);
    expect(v.word).toBe("Pronta");
    expect(v.alert).toBe(false);
    expect(v.powerSave).toBe(false);
    expect(v.inks.map((i) => i.label)).toEqual(["Nero", "Tricromia"]);
  });

  it("risparmio energetico solo da ferma, non mentre stampa", () => {
    const sleeping = { ...ready, powerSave: true };
    expect(statusView({ status: sleeping, lastGood: sleeping, error: null }, idle, null).powerSave).toBe(true);
    const busy = { ...sleeping, state: "processing" as const };
    expect(statusView({ status: busy, lastGood: busy, error: null }, idle, null).powerSave).toBe(false);
  });

  it("carta finita: avviso, senza Ferma", () => {
    const empty = { ...ready, reasons: [{ keyword: "media-empty", severity: "report" as const }] };
    const v = statusView({ status: empty, lastGood: empty, error: null }, idle, null);
    expect(v.word).toBe("Serve carta");
    expect(v.alert).toBe(true);
    expect(v.stopped).toBe(false);
  });

  it("prima lettura: lo stato salvato, con Un attimo.", () => {
    const v = statusView({ status: null, lastGood: ready, error: null }, idle, null);
    expect(v.word).toBe("Un attimo");
    expect(v.inks).toHaveLength(2);
    expect(v.stale).toBe(false);
  });

  it("non risponde: livelli dell'ultimo contatto, più tenui", () => {
    const v = statusView({ status: null, lastGood: ready, error: { kind: "unreachable", message: "timeout" } }, idle, null);
    expect(v.word).toBe("Non risponde");
    expect(v.detail).toMatch(/^Ultimo contatto /);
    expect(v.alert).toBe(true);
    expect(v.stale).toBe(true);
  });

  it("non risponde ma ritrovata altrove: la pillola dice all'indirizzo vecchio", () => {
    const error = { kind: "unreachable" as const, message: "timeout" };
    const moved = { target: { host: "192.168.1.57" }, label: "OfficeJet 3833", uuid: "u1" };
    expect(statusView({ status: null, lastGood: ready, error, moved }, idle, null).pill).toEqual({
      word: "Non risponde",
      detail: "all'indirizzo vecchio",
      tone: "idle",
    });
    expect(statusView({ status: null, lastGood: ready, error, moved: null }, idle, null).pill.detail).toMatch(/^ultimo contatto /);
  });

  it("scansione in corso: rotella e avanzamento", () => {
    const v = statusView({ status: ready, lastGood: ready, error: null }, idle, { step: "scanning", page: 1 });
    expect(v.word).toBe("In scansione");
    expect(v.busy).toBe(true);
  });

  describe("durante una stampa", () => {
    const ok = { status: ready, lastGood: ready, error: null };

    it("in stampa: rotella, file e foglio", () => {
      const v = statusView(ok, run(), null);
      expect(v).toMatchObject({ word: "In stampa", busy: true, alert: false, stopped: false, silent: null });
      expect(v.detail).toBe("relazione.pdf · pagina 1 di 3.");
    });

    it("prepara le pagine", () => {
      expect(statusView(ok, run({ phase: "preparing", current: null }), null).detail).toBe("relazione.pdf · preparo le pagine.");
    });

    it("aspetta la stampante occupata: lo dice, e riprova da solo", () => {
      const v = statusView(ok, run({ busy: "busy" }), null);
      expect(v.word).toBe("In stampa");
      expect(v.detail).toBe("La stampante sta finendo un altro lavoro: riprovo da solo.");
    });

    it("ferma dalla stampante (sportello aperto): la sua parola, Ferma e l'avviso", () => {
      const door = { ...ready, state: "stopped" as const, reasons: [{ keyword: "door-open", severity: "error" as const }] };
      const v = statusView({ status: door, lastGood: door, error: null }, run(), null);
      expect(v).toMatchObject({ word: "In pausa", stopped: true, alert: true, busy: false, silent: null });
      expect(v.detail).toBe("relazione.pdf · in pausa alla pagina 1 di 3.");
    });

    it("fogli da girare: il vassoio vuoto non è un avviso", () => {
      const empty = { ...ready, reasons: [{ keyword: "media-empty", severity: "error" as const }] };
      const v = statusView({ status: empty, lastGood: empty, error: null }, run({ phase: "turn", turnAt: 2 }), null);
      expect(v).toMatchObject({ word: "Gira i fogli", alert: false, stopped: false, busy: false });
    });

    it("l'invio non ha risposta anche se lo stato risponde: Non risponde, come la scheda corta", () => {
      const v = statusView(ok, run({ unreachable: true }), null);
      expect(v).toMatchObject({ word: "Non risponde", alert: true, stopped: false, silent: "unreachable" });
    });
  });

  it("stampa bloccata: Non stampa., e la scheda corta lo sa", () => {
    const v = statusView({ status: null, lastGood: ready, error: { kind: "stalled", message: "nessuna risposta alla stampa" } }, idle, null);
    expect(v).toMatchObject({ word: "Non stampa", alert: true, stale: true, silent: "stalled" });
  });

  // La pillola della barra del titolo (T5, tavola Sistema): parola, dettaglio
  // e tono del pallino (ok verde, busy primario, warn ambra, block rosso, idle grigio)
  it("parole della pillola", () => {
    const ok = { status: ready, lastGood: ready, error: null };
    const low: PrinterStatus = {
      ...ready,
      markers: [
        { name: "black ink", kind: "black", colors: ["#000000"], level: 30, lowLevel: 1 },
        { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 12, lowLevel: 1 },
      ],
      reasons: [{ keyword: "marker-supply-low", severity: "warning" }],
    };
    const sleeping = { ...ready, powerSave: true };
    const empty = { ...ready, reasons: [{ keyword: "media-empty", severity: "report" as const }] };
    const emptyInRun = { ...ready, reasons: [{ keyword: "media-empty", severity: "error" as const }] };

    const views = {
      pronta: statusView(ok, idle, null),
      inchiostroBasso: statusView({ status: low, lastGood: low, error: null }, idle, null),
      riposo: statusView({ status: sleeping, lastGood: sleeping, error: null }, idle, null),
      cartaFinita: statusView({ status: empty, lastGood: empty, error: null }, idle, null),
      nonRisponde: statusView({ status: null, lastGood: ready, error: { kind: "unreachable", message: "timeout" } }, idle, null),
      nonStampa: statusView({ status: null, lastGood: ready, error: { kind: "stalled", message: "nessuna risposta" } }, idle, null),
      unAttimo: statusView({ status: null, lastGood: ready, error: null }, idle, null),
      scansione: statusView(ok, idle, { step: "scanning", page: 1 }),
      stampa: statusView(ok, run(), null),
      giraFogli: statusView({ status: emptyInRun, lastGood: emptyInRun, error: null }, run({ phase: "turn", turnAt: 2 }), null),
      pausa: statusView(
        {
          status: { ...ready, state: "stopped", reasons: [{ keyword: "door-open", severity: "error" }] },
          lastGood: ready,
          error: null,
        },
        run(),
        null,
      ),
    };

    expect(views.pronta.pill).toEqual({ word: "Pronta", detail: "A4 nel vassoio", tone: "ok" });
    expect(views.inchiostroBasso.pill).toEqual({ word: "Pronta", detail: "colore al 12%", tone: "warn" });
    expect(views.riposo.pill).toEqual({ word: "A riposo", detail: "si sveglia da sola", tone: "idle" });
    expect(views.cartaFinita.pill).toMatchObject({ word: "Serve carta", tone: "block" });
    expect(views.nonRisponde.pill).toMatchObject({ word: "Non risponde", tone: "idle" });
    expect(views.nonRisponde.pill.detail).toMatch(/^ultimo contatto /);
    expect(views.nonStampa.pill).toMatchObject({ word: "Non stampa" });
    expect(views.unAttimo.pill).toMatchObject({ word: "Un attimo" });
    expect(views.scansione.pill).toMatchObject({ word: "In scansione", tone: "busy" });
    expect(views.stampa.pill).toEqual({ word: "Stampa relazione.pdf", detail: "foglio 1 di 3", tone: "busy" });
    expect(views.giraFogli.pill).toMatchObject({ word: "Gira i fogli", tone: "warn" });

    // Niente punto finale: né nelle parole del blocco né in quelle della pillola
    for (const [name, v] of Object.entries(views)) {
      expect(v.word, `${name}: parola del blocco`).not.toMatch(/\.$/);
      expect(v.pill.word, `${name}: parola della pillola`).not.toMatch(/\.$/);
      expect(v.pill.detail, `${name}: dettaglio della pillola`).not.toMatch(/\.$/);
    }
  });

  it("risparmio energetico già alla prima lettura, dallo stato salvato", () => {
    const sleeping = { ...ready, powerSave: true };
    const v = statusView({ status: null, lastGood: sleeping, error: null }, idle, null);
    expect(v.word).toBe("Un attimo");
    expect(v.powerSave).toBe(true);
  });
});

// Nella pillola le parole delle cartucce sono corte; fascia, riquadro ed editor
// tengono il titolo dell'avviso (describe.ts)
describe("parole corte delle cartucce nella pillola", () => {
  const [black, color] = ready.markers;
  const missing = { keyword: "marker-supply-missing", severity: "error" as const };
  const emptied = { keyword: "marker-supply-empty", severity: "error" as const };
  const cases: [string, PrinterStatus, string][] = [
    ["manca quella a colori", { ...ready, markers: [black], reasons: [missing] }, "Manca una cartuccia"],
    ["manca quella nera", { ...ready, markers: [color], reasons: [missing] }, "Manca una cartuccia"],
    ["ne manca una, non si sa quale", { ...ready, reasons: [missing] }, "Manca una cartuccia"],
    ["vuota quella a colori", { ...ready, markers: [black, { ...color, level: 0 }], reasons: [emptied] }, "Colore finito"],
    ["vuota quella nera", { ...ready, markers: [{ ...black, level: 0 }, color], reasons: [emptied] }, "Nero finito"],
    ["una vuota, non si sa quale", { ...ready, reasons: [emptied] }, "Cartuccia finita"],
  ];

  // La HP vera elenca prima la tricromia: l'ordine non cambia le parole
  const bothEmpty = [{ ...black, level: 0 }, { ...color, level: 0 }];
  cases.push(
    ["vuote tutte e due, prima la nera", { ...ready, markers: bothEmpty, reasons: [emptied] }, "Cartucce finite"],
    ["vuote tutte e due, prima quella a colori", { ...ready, markers: [...bothEmpty].reverse(), reasons: [emptied] }, "Cartucce finite"],
  );

  it.each(cases)("%s", (_, status, word) => {
    const state = { status, lastGood: status, error: null };
    expect(statusView(state, idle, null).pill).toMatchObject({ word, tone: "block" });
    // Anche con una stampa ferma, fuori e dentro l'editor
    const stopped = { ...status, state: "stopped" as const };
    const v = statusView({ status: stopped, lastGood: stopped, error: null }, run(), null);
    expect(v.pill.word).toBe(word);
    expect(pagePill(v).word).toBe(word);
  });
});

describe("pagePill", () => {
  const empty = { ...ready, state: "stopped" as const, reasons: [{ keyword: "media-empty", severity: "error" as const }] };

  it("carta finita durante una stampa: fuori dall'editor il file e il foglio da cui riparte", () => {
    const v = statusView({ status: empty, lastGood: empty, error: null }, run({ phase: "sending", sent: 1, current: { page: 2, copy: 1, jobId: null, job: null } }), null);
    expect(v.paused).toEqual({ name: "relazione.pdf", sheet: 2 });
    expect(pagePill(v)).toEqual({ word: "Serve carta", file: "relazione.pdf", detail: "in pausa al foglio 2", tone: "block" });
    // Nell'editor la pillola di sempre
    expect(v.pill).toMatchObject({ file: "relazione.pdf", detail: "in pausa" });
  });

  it("la parola «In pausa» non si ripete nel dettaglio", () => {
    const v = statusView({ status: empty, lastGood: empty, error: null }, run({ phase: "sending", sent: 1, current: { page: 2, copy: 1, jobId: null, job: null } }), null);
    expect(pagePill({ ...v, pill: { ...v.pill, word: "In pausa" } }).detail).toBe("al foglio 2");
  });

  it("senza una stampa ferma è la pillola di sempre", () => {
    const v = statusView({ status: empty, lastGood: empty, error: null }, idle, null);
    expect(v.paused).toBeFalsy();
    expect(pagePill(v)).toBe(v.pill);
  });

  it("non risponde: l'ultimo contatto di oggi è solo l'ora, «alle 10.32»", () => {
    // Oggi alle 10.32: stesso giorno di adesso
    const at = new Date();
    at.setHours(10, 32, 0, 0);
    const lastGood = { ...ready, checkedAt: at.getTime() };
    const v = statusView({ status: null, lastGood, error: { kind: "unreachable", message: "timeout" } }, idle, null);
    expect(v.pill.detail).toBe("ultimo contatto alle 10.32");
  });
});

describe("timeLeft", () => {
  it("dice quanto manca in minuti interi, almeno uno", () => {
    expect(timeLeft(1)).toBe("circa 1 minuto");
    expect(timeLeft(2)).toBe("circa 1 minuto");
    expect(timeLeft(9)).toBe("circa 3 minuti");
    expect(timeLeft(0)).toBe("circa 1 minuto");
  });
});

describe("la manutenzione nella pillola", () => {
  const state = { status: ready, lastGood: ready, error: null };

  it("con il tempo dice i minuti al massimo e dà l'avanzamento", () => {
    const v = statusView(state, idle, null, { maintenance: "clean", maintenanceTime: { since: 0, until: 150_000, now: 75_000 } });
    expect(v.pill).toEqual({ word: "Pulisce le testine", detail: "al massimo 2 minuti", tone: "busy" });
    expect(v.progress).toBe(0.5);
  });

  it("senza il tempo resta generica, senza barra", () => {
    const v = statusView(state, idle, null, { maintenance: "align" });
    expect(v.pill.detail).toBe("dura qualche minuto");
    expect(v.progress).toBeNull();
  });
});
