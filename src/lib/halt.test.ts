// I testi dei blocchi che fermano una stampa: titolo e testo come nella tavola
// Sistema (design/proposte-ux/cp/sistema.html) e nel catalogo
// (docs/design/catalogo/scrivania.md, voci «Carta finita», «Non risponde»,
// «Non stampa», «Carta inceppata», «Sportello aperto», «Cartuccia mancante»,
// «Cartuccia vuota»). I titoli non hanno il punto finale.
import { describe, expect, it } from "vitest";
import type { CommandError, PrinterStatus, Reason } from "../api";
import { haltFor, STALLED, UNREACHABLE } from "./halt";
import type { RunState } from "./printRun";

const BLACK = { name: "black ink", kind: "black", colors: ["#000000"], level: 80, lowLevel: 1 } as const;
const COLOR = { name: "tri-color ink", kind: "color", colors: ["#00FFFF", "#FF00FF", "#FFFF00"], level: 70, lowLevel: 1 } as const;

function status(patch: Partial<PrinterStatus> = {}): PrinterStatus {
  return {
    state: "stopped",
    reasons: [],
    message: null,
    markers: [{ ...BLACK, colors: [...BLACK.colors] }, { ...COLOR, colors: [...COLOR.colors] }],
    mediaReady: ["iso_a4_210x297mm"],
    defaultMedia: "A4",
    name: "HP OfficeJet 3830 series [000001]",
    model: "HP OfficeJet 3830 series",
    moreInfoUrl: null,
    uuid: null,
    uri: "ipp://192.168.1.20:631/ipp/print",
    powerSave: false,
    checkedAt: 0,
    ...patch,
  };
}

const error = (keyword: string): Reason => ({ keyword, severity: "error" });

/** Una stampa di 3 pagine che aspetta la prima */
function run(over: Partial<RunState> = {}): RunState {
  return {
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
}

const unreachable: CommandError = { kind: "unreachable", message: "la stampante non risponde" };
const stalled: CommandError = { kind: "stalled", message: "la stampante è accesa ma la stampa non risponde", retryInMs: 1_500 };

/** Il trattino di «Wi-Fi»: il catalogo scrive quello normale, l'app può usare quello che non va a capo */
const plain = (text: string | undefined) => text?.replace(/\u2011/g, "-");

describe("testi dei blocchi", () => {
  it("carta finita: titolo e testo della tavola Sistema", () => {
    const halt = haltFor(run(), status({ reasons: [error("media-empty")] }), null);
    expect(halt?.title).toBe("Carta finita");
    // «Metti fogli A4 nel vassoio.» (Sistema), con la stampa che riparte quando serve dirlo
    expect(halt?.action).toMatch(/^Metti fogli A4 nel vassoio[.:]/);
    expect(halt?.action).not.toMatch(/, poi la stampa riparte/);
  });

  it("carta inceppata", () => {
    const halt = haltFor(run(), status({ reasons: [error("media-jam")] }), null);
    expect(halt?.title).toBe("Carta inceppata");
    expect(halt?.action).toBe("Apri lo sportello, togli il foglio con delicatezza e richiudi.");
  });

  it("sportello aperto", () => {
    const halt = haltFor(run(), status({ reasons: [error("door-open")] }), null);
    expect(halt?.title).toBe("Sportello aperto");
    expect(halt?.action).toBe("Chiudi lo sportello delle cartucce: la stampa riparte da sola.");
  });

  it("cartuccia mancante: quella a colori non c'è", () => {
    const halt = haltFor(
      run(),
      status({ reasons: [error("marker-supply-missing")], markers: [{ ...BLACK, colors: [...BLACK.colors] }] }),
      null,
    );
    expect(halt?.title).toMatch(/^Manca (la cartuccia (a colori|nera)|una cartuccia)$/);
    expect(halt?.action).toBe("Mettila al suo posto: senza non stampa.");
  });

  it("cartuccia vuota: quella a colori è a zero", () => {
    const halt = haltFor(
      run(),
      status({
        reasons: [error("marker-supply-empty")],
        markers: [{ ...BLACK, colors: [...BLACK.colors] }, { ...COLOR, colors: [...COLOR.colors], level: 0 }],
      }),
      null,
    );
    expect(halt?.title).toBe("La cartuccia a colori è vuota");
    expect(halt?.action).toBe("Cambiala per stampare a colori.");
  });

  it("non risponde", () => {
    const halt = haltFor(run({ unreachable: true }), null, unreachable);
    expect(halt?.title).toBe("La stampante non risponde");
    expect(plain(halt?.action)).toBe("È spenta, o non è sulla stessa rete Wi-Fi del Mac. Riprovo da solo ogni 30 secondi.");
    expect(UNREACHABLE.title).toBe("La stampante non risponde");
    expect(plain(UNREACHABLE.action)).toBe(plain(halt?.action));
  });

  it("non stampa", () => {
    const halt = haltFor(run(), null, stalled);
    expect(halt?.title).toBe("La stampante non stampa");
    expect(halt?.action).toBe("È accesa e lo scanner risponde, ma la stampa non parte.");
    expect(STALLED.action).toBe(halt?.action);
  });

  it("nessun titolo finisce con il punto", () => {
    const halts = [
      haltFor(run(), status({ reasons: [error("media-empty")] }), null),
      haltFor(run(), status({ reasons: [error("media-jam")] }), null),
      haltFor(run(), status({ reasons: [error("door-open")] }), null),
      haltFor(run(), status({ reasons: [error("marker-supply-missing")] }), null),
      haltFor(run(), status({ reasons: [error("marker-supply-empty")] }), null),
      haltFor(run({ unreachable: true }), null, unreachable),
      haltFor(run(), null, stalled),
    ];
    for (const halt of halts) {
      expect(halt?.title).toBeTruthy();
      expect(halt?.title).not.toMatch(/\.$/);
    }
  });
});
