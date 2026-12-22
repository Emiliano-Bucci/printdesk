import { describe, expect, it } from "vitest";
import type { RunState } from "../../lib/printRun";
import { backResume, deskResume, outcomeText, resumeLabel } from "./RunResult";
import { turnSteps } from "./TurnSheets";

describe("turnSteps", () => {
  it("dice quanti fogli aspettare e come rimetterli", () => {
    const [wait, tray, load] = turnSteps(3);
    expect(wait).toBe("Aspetta che siano usciti tutti e 3 i fogli, poi prendili insieme, senza cambiarne l'ordine.");
    expect(tray).toMatch(/Togli la carta rimasta nel vassoio/);
    expect(load).toMatch(/lato bianco in alto/);
    expect(turnSteps(1)[0]).toBe("Aspetta che il foglio sia uscito, poi prendilo.");
  });
});

describe("resumeLabel", () => {
  const run = (resumeFrom: number | null, copies = 1) => ({ resumeFrom, copies, turnAt: null, total: 6 });

  it("riprova dall'inizio, da una pagina, dalla pagina bianca", () => {
    expect(resumeLabel(run(null), null)).toBeNull();
    expect(resumeLabel(run(0), { page: 1, copy: 1 })).toBe("Riprova");
    expect(resumeLabel(run(2), { page: 3, copy: 1 })).toBe("Riprendi da pagina 3");
    expect(resumeLabel(run(3), { page: null, copy: 1 })).toBe("Riprendi dalla pagina bianca");
    expect(resumeLabel(run(4, 2), { page: 2, copy: 2 })).toBe("Riprendi da pagina 2, copia 2");
  });

  it("fermata su un retro: si riprende da quel retro", () => {
    const back = { resumeFrom: 3, copies: 1, turnAt: 2, total: 4 };
    expect(resumeLabel(back, { page: 4, copy: 1, front: 3 })).toBe("Riprendi da questo retro");
    // Sui fronti resta la pagina
    expect(resumeLabel({ ...back, resumeFrom: 1 }, { page: 3, copy: 1 })).toBe("Riprendi da pagina 3");
  });
});

describe("backResume", () => {
  const back = (resumeFrom: number, copies = 1) => ({ resumeFrom, copies, turnAt: 4, total: 8 });

  it("dice quale foglio guardare, e offre il retro dopo se c'è", () => {
    expect(backResume(back(5), { page: 4, copy: 1, front: 3 })).toEqual({
      check:
        "Controlla il foglio della pagina 3 sul fronte. Se è ancora nel vassoio, o lo rimetti dove la stampante lo prende per primo, riprendi da questo retro. Se è uscito e lo lasci fuori, riprendi dal retro successivo.",
      next: true,
    });
    expect(backResume(back(5, 2), { page: 4, copy: 1, front: 3 })?.check).toMatch(/^Controlla il foglio della pagina 3, copia 1 sul fronte\./);
  });

  it("all'ultimo retro non c'è un retro dopo", () => {
    const last = backResume(back(7), { page: null, copy: 1, front: 3 });
    expect(last?.next).toBe(false);
    expect(last?.check).not.toMatch(/successivo/);
  });

  it("niente sui fronti o senza fronte/retro", () => {
    expect(backResume(back(2), { page: 3, copy: 1 })).toBeNull();
    expect(backResume({ resumeFrom: 2, copies: 1, turnAt: null, total: 4 }, { page: 3, copy: 1 })).toBeNull();
  });
});

describe("outcomeText", () => {
  const rs = (phase: RunState["phase"], printed: number, total: number, turnAt: number | null = null, skipped = 0) => ({
    phase,
    printed,
    total,
    turnAt,
    skipped,
  });

  it("conta i fogli", () => {
    expect(outcomeText(rs("done", 1, 1))).toBe("Il foglio è uscito.");
    expect(outcomeText(rs("done", 6, 6))).toBe("Sono usciti tutti i 6 fogli.");
    expect(outcomeText(rs("failed", 1, 3))).toBe("È uscito 1 foglio su 3.");
    expect(outcomeText(rs("failed", 2, 3))).toBe("Sono usciti 2 fogli su 3.");
    expect(outcomeText(rs("canceled", 0, 3))).toBe("Non è uscito nessun foglio.");
  });

  it("col fronte/retro: a stampa finita i fogli di carta, a metà le facciate", () => {
    // Un PDF di 3 pagine: 2 fogli, il secondo con il retro bianco
    expect(outcomeText(rs("done", 4, 4, 2))).toBe("Sono usciti tutti i 2 fogli, fronte e retro.");
    expect(outcomeText(rs("done", 2, 2, 1))).toBe("Il foglio è uscito, fronte e retro.");
    expect(outcomeText(rs("failed", 1, 4, 2))).toBe("È uscita 1 facciata su 4.");
    expect(outcomeText(rs("failed", 3, 4, 2))).toBe("Sono uscite 3 facciate su 4.");
    expect(outcomeText(rs("canceled", 0, 4, 2))).toBe("Non è uscita nessuna facciata.");
  });

  it("dice i retro saltati riprendendo dal successivo", () => {
    expect(outcomeText(rs("done", 8, 8, 4, 1))).toBe("Sono usciti tutti i 4 fogli, fronte e retro, un retro saltato.");
    expect(outcomeText(rs("done", 8, 8, 4, 2))).toBe("Sono usciti tutti i 4 fogli, fronte e retro, 2 retro saltati.");
  });
});

describe("deskResume", () => {
  const failed = (printed: number, total: number, more: Partial<RunState> = {}) => ({
    phase: "failed" as const,
    printed,
    total,
    turnAt: null,
    skipped: 0,
    copies: 1,
    resumeFrom: printed,
    ...more,
  });

  it("dice quanto è uscito e perché, e da quale foglio riprende", () => {
    expect(deskResume(failed(1, 3, { cause: "rejected" }))).toEqual({
      text: "È uscito 1 foglio su 3, poi la stampante ha rifiutato il documento.",
      label: "Riprendi dal foglio 2",
      auto: true,
    });
    expect(deskResume(failed(2, 4, { cause: "unreachable" }))?.text).toBe("Sono usciti 2 fogli su 4, poi la stampante non ha più risposto.");
    // Senza una causa da dire in breve, solo quanto è uscito
    expect(deskResume(failed(2, 4))?.text).toBe("Sono usciti 2 fogli su 4.");
  });

  it("un foglio che forse è partito si guarda prima nell'editor: non riparte da sola", () => {
    expect(deskResume(failed(1, 3, { cause: "unsure" }))).toEqual({
      text: "È uscito 1 foglio su 3. Il foglio 2 forse è partito: guarda nel vassoio prima di riprendere.",
      label: "Controlla e riprendi",
      auto: false,
    });
    // Quattro pagine fronte e retro, ferma sul primo retro: i fogli di carta sono due, non tre
    expect(deskResume(failed(2, 4, { cause: "unsure", turnAt: 2 }))).toEqual({
      text: "Sono uscite 2 facciate su 4. Un retro forse è partito: guarda nel vassoio prima di riprendere.",
      label: "Controlla e riprendi",
      auto: false,
    });
    expect(deskResume(failed(0, 3, { cause: "unsure" }))?.text).toBe("Il foglio 1 forse è partito: guarda nel vassoio prima di riprendere.");
  });

  it("dall'inizio riprova; fermata su un retro non riparte da sola", () => {
    expect(deskResume(failed(0, 3, { cause: "rejected" }))).toEqual({
      text: "Non è uscito nessun foglio: la stampante ha rifiutato il documento.",
      label: "Riprova",
      auto: true,
    });
    expect(deskResume(failed(3, 4, { turnAt: 2 }))).toMatchObject({ label: "Riprendi da questo retro", auto: false });
  });

  it("niente se non si può riprendere", () => {
    expect(deskResume(failed(1, 3, { resumeFrom: null }))).toBeNull();
    expect(deskResume({ ...failed(3, 3), phase: "done" })).toBeNull();
  });
});
