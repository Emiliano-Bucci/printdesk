import { describe, expect, it } from "vitest";
import type { PrinterStatus } from "../api";
import type { RunState } from "./printRun";
import { statusView } from "./statusView";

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
    expect(v.word).toBe("Pronta.");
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
    expect(v.word).toBe("Serve carta.");
    expect(v.alert).toBe(true);
    expect(v.stopped).toBe(false);
  });

  it("prima lettura: lo stato salvato, con Un attimo.", () => {
    const v = statusView({ status: null, lastGood: ready, error: null }, idle, null);
    expect(v.word).toBe("Un attimo.");
    expect(v.inks).toHaveLength(2);
    expect(v.stale).toBe(false);
  });

  it("non risponde: livelli dell'ultimo contatto, più tenui", () => {
    const v = statusView({ status: null, lastGood: ready, error: { kind: "unreachable", message: "timeout" } }, idle, null);
    expect(v.word).toBe("Non risponde.");
    expect(v.detail).toMatch(/^Ultimo contatto /);
    expect(v.alert).toBe(true);
    expect(v.stale).toBe(true);
  });

  it("scansione in corso: rotella e avanzamento", () => {
    const v = statusView({ status: ready, lastGood: ready, error: null }, idle, { step: "scanning", page: 1 });
    expect(v.word).toBe("In scansione.");
    expect(v.busy).toBe(true);
  });

  describe("durante una stampa", () => {
    const ok = { status: ready, lastGood: ready, error: null };

    it("in stampa: rotella, file e foglio", () => {
      const v = statusView(ok, run(), null);
      expect(v).toMatchObject({ word: "In stampa.", busy: true, alert: false, stopped: false, silent: null });
      expect(v.detail).toBe("relazione.pdf · pagina 1 di 3.");
    });

    it("prepara le pagine", () => {
      expect(statusView(ok, run({ phase: "preparing", current: null }), null).detail).toBe("relazione.pdf · preparo le pagine.");
    });

    it("aspetta la stampante occupata: lo dice, e riprova da solo", () => {
      const v = statusView(ok, run({ busy: "busy" }), null);
      expect(v.word).toBe("In stampa.");
      expect(v.detail).toBe("La stampante sta finendo un altro lavoro: riprovo da solo.");
    });

    it("ferma dalla stampante (sportello aperto): la sua parola, Ferma e l'avviso", () => {
      const door = { ...ready, state: "stopped" as const, reasons: [{ keyword: "door-open", severity: "error" as const }] };
      const v = statusView({ status: door, lastGood: door, error: null }, run(), null);
      expect(v).toMatchObject({ word: "In pausa.", stopped: true, alert: true, busy: false, silent: null });
      expect(v.detail).toBe("relazione.pdf · in pausa alla pagina 1 di 3.");
    });

    it("fogli da girare: il vassoio vuoto non è un avviso", () => {
      const empty = { ...ready, reasons: [{ keyword: "media-empty", severity: "error" as const }] };
      const v = statusView({ status: empty, lastGood: empty, error: null }, run({ phase: "turn", turnAt: 2 }), null);
      expect(v).toMatchObject({ word: "Gira i fogli.", alert: false, stopped: false, busy: false });
    });

    it("l'invio non ha risposta anche se lo stato risponde: Non risponde, come la scheda corta", () => {
      const v = statusView(ok, run({ unreachable: true }), null);
      expect(v).toMatchObject({ word: "Non risponde.", alert: true, stopped: false, silent: "unreachable" });
    });
  });

  it("stampa bloccata: Non stampa., e la scheda corta lo sa", () => {
    const v = statusView({ status: null, lastGood: ready, error: { kind: "stalled", message: "nessuna risposta alla stampa" } }, idle, null);
    expect(v).toMatchObject({ word: "Non stampa.", alert: true, stale: true, silent: "stalled" });
  });

  it("risparmio energetico già alla prima lettura, dallo stato salvato", () => {
    const sleeping = { ...ready, powerSave: true };
    const v = statusView({ status: null, lastGood: sleeping, error: null }, idle, null);
    expect(v.word).toBe("Un attimo.");
    expect(v.powerSave).toBe(true);
  });
});
