import { describe, expect, it } from "vitest";
import type { RunState, Sheet } from "../../lib/printRun";
import { panelSteps, panelSummary, underPreviewText } from "./parts";
import { backResume, deskResume, failureText, outcomeText, resumeLabel } from "./RunResult";
import { turnSteps } from "./TurnSheets";

describe("turnSteps", () => {
  it("dice quanti fogli aspettare e come rimetterli", () => {
    const [wait, tray, load] = turnSteps(3);
    expect(wait).toBe("Aspetta che escano tutti e 3 i fogli, poi prendili insieme senza cambiarne l'ordine.");
    expect(tray).toMatch(/Togli la carta rimasta nel vassoio/);
    expect(load).toMatch(/lato bianco in alto/);
    expect(turnSteps(1)[0]).toBe("Aspetta che esca il foglio, poi prendilo.");
  });
});

describe("resumeLabel", () => {
  const run = (resumeFrom: number | null, copies = 1) => ({ resumeFrom, copies, turnAt: null, total: 6 });

  it("riprova dall'inizio, da una pagina, dalla pagina bianca", () => {
    expect(resumeLabel(run(null), null)).toBeNull();
    expect(resumeLabel(run(0), { page: 1, copy: 1 })).toBe("Riprova");
    expect(resumeLabel(run(2), { page: 3, copy: 1 })).toBe("Riprendi dal foglio 3");
    expect(resumeLabel(run(3), { page: null, copy: 1 })).toBe("Riprendi dalla pagina bianca");
    expect(resumeLabel(run(4, 2), { page: 2, copy: 2 })).toBe("Riprendi da pagina 2, copia 2");
  });

  it("fermata su un retro: si riprende da quel retro", () => {
    const back = { resumeFrom: 3, copies: 1, turnAt: 2, total: 4 };
    expect(resumeLabel(back, { page: 4, copy: 1, front: 3 })).toBe("Riprendi da questo retro");
    // Sui fronti il foglio di carta: la pagina 3 è sul secondo
    expect(resumeLabel({ ...back, resumeFrom: 1 }, { page: 3, copy: 1 })).toBe("Riprendi dal foglio 2");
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
    expect(outcomeText(rs("done", 6, 6))).toBe("Sono usciti tutti e 6 i fogli.");
    expect(outcomeText(rs("failed", 1, 3))).toBe("È uscito 1 foglio su 3.");
    expect(outcomeText(rs("failed", 2, 3))).toBe("Sono usciti 2 fogli su 3.");
    expect(outcomeText(rs("canceled", 0, 3))).toBe("Non è uscito nessun foglio.");
  });

  it("col fronte/retro: a stampa finita e nel giro dei fronti i fogli di carta, nei retro le facciate", () => {
    // Un PDF di 3 pagine: 2 fogli, il secondo con il retro bianco
    expect(outcomeText(rs("done", 4, 4, 2))).toBe("Sono usciti tutti e 2 i fogli, fronte e retro.");
    expect(outcomeText(rs("done", 2, 2, 1))).toBe("Il foglio è uscito, fronte e retro.");
    expect(outcomeText(rs("failed", 1, 4, 2))).toBe("È uscito 1 foglio su 2.");
    expect(outcomeText(rs("failed", 3, 4, 2))).toBe("Sono uscite 3 facciate su 4.");
    expect(outcomeText(rs("canceled", 0, 4, 2))).toBe("Non è uscito nessun foglio.");
  });

  it("dice i retro saltati riprendendo dal successivo", () => {
    expect(outcomeText(rs("done", 8, 8, 4, 1))).toBe("Sono usciti tutti e 4 i fogli, fronte e retro, un retro saltato.");
    expect(outcomeText(rs("done", 8, 8, 4, 2))).toBe("Sono usciti tutti e 4 i fogli, fronte e retro, 2 retro saltati.");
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

describe("i passi del pannello", () => {
  const base: RunState = {
    phase: "waiting",
    pages: 3,
    copies: 1,
    total: 3,
    turnAt: null,
    prepared: 3,
    toPrepare: 3,
    sent: 2,
    printed: 1,
    current: { page: 2, copy: 1, jobId: 101, job: null },
    error: null,
    unreachable: false,
    busy: false,
    resumeFrom: null,
    jobOpen: false,
    skipped: 0,
  };
  const rows = (more: Partial<RunState>, paused = false) => panelSteps({ ...base, ...more }, paused).map((s) => `${s.state} ${s.detail}`);
  const failed = { phase: "failed", resumeFrom: 1 } as const;

  it("in corso: il foglio nella stampante, e all'ultimo si aspetta che esca", () => {
    expect(rows({})).toEqual(["done 3 di 3", "active Foglio 2 di 3", "todo 1 di 3"]);
    expect(rows({ sent: 3, printed: 2 })).toEqual(["done 3 di 3", "done 3 di 3", "active 2 di 3"]);
    expect(rows({ phase: "preparing", prepared: 0, sent: 0, printed: 0, current: null })).toEqual(["active 0 di 3", "todo In attesa", "todo 0 di 3"]);
    expect(rows({ phase: "sending", sent: 1, busy: "busy" })[1]).toBe("active La stampante sta finendo un altro lavoro: riprovo da solo");
  });

  it("in pausa: fermo l'ultimo passo se il foglio è nella stampante, l'invio se non è partito", () => {
    expect(rows({}, true)).toEqual(["done 3 di 3", "done Foglio 2 di 3", "failed In pausa: 1 di 3"]);
    expect(rows({ phase: "sending", sent: 1 }, true)).toEqual(["done 3 di 3", "failed In pausa al foglio 2", "todo 1 di 3"]);
  });

  it("non riuscita: fermo il passo in cui si è fermata", () => {
    const notSent = { sent: 1, current: { page: 2, copy: 1, jobId: null, job: null } };
    expect(rows({ ...failed, ...notSent, cause: "rejected" })).toEqual(["done 3 di 3", "failed Rifiutata al foglio 2", "todo 1 di 3"]);
    expect(rows({ ...failed, ...notSent, cause: "unsure" })[1]).toBe("failed Senza conferma al foglio 2");
    expect(rows({ ...failed, cause: "interrupted" })).toEqual(["done 3 di 3", "done Foglio 2 di 3", "failed Interrotta al foglio 2"]);
    // La pagina 2 non si è preparata: il foglio 1 era uscito
    expect(rows({ ...failed, prepared: 1, sent: 1, current: { page: 1, copy: 1, jobId: 100, job: null } })).toEqual([
      "failed Ferma al foglio 2",
      "todo 1 di 3",
      "todo 1 di 3",
    ]);
  });

  it("col fronte/retro: nel giro dei fronti si contano i fogli, in quello dei retro le facciate", () => {
    const fronts = { turnAt: 2, total: 4 };
    expect(rows(fronts)).toEqual(["done 3 di 3", "active Foglio 2 di 2", "todo 1 di 2"]);
    expect(rows(fronts, true)).toEqual(["done 3 di 3", "done Foglio 2 di 2", "failed In pausa: 1 di 2"]);
    expect(underPreviewText({ ...base, ...fronts }, false)).toBe("Sta stampando il foglio 2");
    expect(underPreviewText({ ...base, ...fronts }, true)).toBe("In pausa al foglio 2");
    // Rifiutato il secondo fronte: titolo, pulsante, passo e riga dicono tutti «foglio 2»
    const refused = { ...base, ...failed, ...fronts, sent: 1, current: { page: 3, copy: 1, jobId: null, job: null }, cause: "rejected" as const };
    // Annullata prima di aver preparato tutto: il passo non è fatto
    expect(rows({ phase: "canceled", prepared: 1, toPrepare: 3 })[0]).toBe("todo 1 di 3");
    expect(rows({ phase: "failed", cause: "rejected", prepared: 1, toPrepare: 3, current: { page: 2, copy: 1, jobId: null, job: null } })[0]).toBe("done 1 di 3");
    expect(panelSteps(refused).map((s) => s.detail)).toEqual(["3 di 3", "Rifiutata al foglio 2", "1 di 2"]);
    expect(underPreviewText(refused, false)).toBe("Fermata al foglio 2");
    expect(failureText(refused, { page: 3, copy: 1 }).title).toBe("La stampante ha rifiutato il foglio 2");
    expect(resumeLabel(refused, { page: 3, copy: 1 })).toBe("Riprendi dal foglio 2");
    const third = { ...refused, turnAt: 3, total: 6, sent: 2, printed: 2, resumeFrom: 2 };
    expect(failureText(third, { page: 5, copy: 1 }).text).toBe("Riprendi da lì: i fogli già usciti non si ristampano.");
    const backs = { ...fronts, sent: 3, printed: 2 };
    expect(rows(backs)).toEqual(["done 3 di 3", "active Facciata 3 di 4", "todo 2 di 4 facciate"]);
    expect(underPreviewText({ ...base, ...backs }, false)).toBe("Sta stampando la facciata 3");
  });

  it("la riga sotto l'anteprima", () => {
    expect(underPreviewText(base, false)).toBe("Sta stampando il foglio 2");
    expect(underPreviewText(base, true)).toBe("In pausa al foglio 2");
    expect(underPreviewText({ ...base, ...failed }, false)).toBe("Fermata al foglio 2");
    expect(underPreviewText({ ...base, phase: "done", printed: 3 }, false)).toBe("3 fogli stampati");
    expect(underPreviewText({ ...base, phase: "canceled" }, false)).toBe("1 foglio su 3, poi annullata");
    expect(underPreviewText({ ...base, phase: "canceled", turnAt: 2, total: 4 }, false)).toBe("1 foglio su 2, poi annullata");
    expect(underPreviewText({ ...base, phase: "canceled", turnAt: 2, total: 4, printed: 3 }, false)).toBe("3 facciate su 4, poi annullata");
  });

  it("la fascia di una stampa non riuscita: rifiutato il primo lo dice la stampante, dopo cosa fare", () => {
    const rejected = { ...base, ...failed, sent: 1, cause: "rejected" as const, error: "La pagina 2 non è partita: no" };
    const second = { page: 2, copy: 1 };
    expect(failureText(rejected, second)).toEqual({
      title: "La stampante ha rifiutato il foglio 2",
      text: "Riprendi da lì: il foglio 1 non si ristampa.",
      // Le parole della stampante, in una riga sua
      reason: "La pagina 2 non è partita: no",
    });
    expect(failureText({ ...rejected, sent: 2, printed: 2, resumeFrom: 2 }, { page: 3, copy: 1 }).text).toMatch(/i fogli già usciti non si ristampano\.$/);
    expect(failureText({ ...rejected, sent: 0, printed: 0, resumeFrom: 0 }, { page: 1, copy: 1 })).toEqual({
      title: "La stampante ha rifiutato il foglio 1",
      text: "La pagina 2 non è partita: no",
    });
    expect(failureText({ ...rejected, cause: "unsure" }, second).title).toBe("Il foglio 2 forse è partito");
  });

  it("«pagine molto pesanti» solo quando la stampante dice che la pagina è troppo grande (0x0408)", () => {
    const refused = (code: string) => ({
      ...base,
      ...failed,
      sent: 1,
      cause: "unsure" as const,
      error: `La pagina 2 potrebbe essere partita: la stampante ha rifiutato la richiesta (codice IPP ${code}). Guarda nel vassoio prima di riprendere.`,
    });
    expect(failureText(refused("0x0408"), { page: 2, copy: 1 }).text).toMatch(/riprendere\. Succede con pagine molto pesanti\.$/);
    expect(failureText(refused("0x0400"), { page: 2, copy: 1 }).text).not.toMatch(/pesanti/);
    const options = { ...refused("0x040B"), cause: "rejected" as const };
    expect(JSON.stringify(failureText(options, { page: 2, copy: 1 }))).not.toMatch(/pesanti/);
  });

  it("la fascia nomina il foglio con le parole del pulsante che riprende", () => {
    const at = (more: Partial<RunState>, sheet: Sheet) => {
      const rs = { ...base, ...failed, cause: "rejected" as const, error: "no", ...more };
      return [failureText(rs, sheet).title, resumeLabel(rs, sheet)];
    };
    expect(at({}, { page: 2, copy: 1 })).toEqual(["La stampante ha rifiutato il foglio 2", "Riprendi dal foglio 2"]);
    expect(at({ copies: 2, total: 6 }, { page: 2, copy: 1 })).toEqual(["La stampante ha rifiutato la pagina 2, copia 1", "Riprendi da pagina 2, copia 1"]);
    // Sui fronti il foglio di carta, sui retro il retro
    expect(at({ turnAt: 2, total: 4 }, { page: 3, copy: 1 })).toEqual(["La stampante ha rifiutato il foglio 2", "Riprendi dal foglio 2"]);
    expect(at({ turnAt: 2, total: 4, printed: 3, sent: 3, resumeFrom: 3 }, { page: 4, copy: 1, front: 3 })).toEqual([
      "La stampante ha rifiutato il retro della pagina 3",
      "Riprendi da questo retro",
    ]);
  });

  it("un lavoro trattenuto lo dice, e non è «Sta stampando»", () => {
    const job = { state: "held" as const, message: null, finished: false, reasons: [] };
    const held = { current: { page: 2, copy: 1, jobId: 101, job } };
    expect(rows(held)[1]).toBe("active Foglio 2 di 3 · trattenuto dalla stampante");
    expect(rows({ ...held, turnAt: 1, total: 4 })[1]).toBe("active Facciata 2 di 4 · trattenuta dalla stampante");
    expect(underPreviewText({ ...base, ...held }, false)).toBe("In attesa al foglio 2");
    // In coda è il momento fra l'invio e la stampa: come nella tavola, resta il conteggio
    expect(rows({ current: { page: 2, copy: 1, jobId: 101, job: { ...job, state: "pending" } } })[1]).toBe("active Foglio 2 di 3");
  });

  it("annullata con un foglio che può ancora uscire: non dice «Niente di stampato»", () => {
    const canceled = { ...base, phase: "canceled" as const, sent: 1, printed: 0 };
    expect(underPreviewText({ ...canceled, jobOpen: true }, false)).toBe("Annullata");
    expect(underPreviewText({ ...canceled, sent: 0 }, false)).toBe("Niente di stampato");
  });

  it("il riepilogo del pannello non nomina la carta comune", () => {
    expect(panelSummary("3 pagine · a colori · A4 · carta comune")).toBe("3 pagine, a colori, A4");
    expect(panelSummary("1 pagina · a colori · Foto 10 × 15 cm · senza bordi · carta fotografica")).toBe("1 pagina, a colori, Foto 10 × 15 cm, senza bordi, carta fotografica");
  });
});
