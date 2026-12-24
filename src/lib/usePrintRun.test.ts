// @vitest-environment happy-dom
// Il giro di stampa del hook, con la stampante e i documenti finti: fogli
// girati, ripresa dopo un retro, foglio di prova ristampato, annullamento.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Capabilities, FramedPage, JobStatus, PrintOptions } from "../api";
import * as api from "../api";
import * as pages from "./pages";
import { choicesFor, defaultSettings } from "./printOptions";
import { JOB_POLL_MS } from "./printRun";
import type { SavedPrinter } from "./storage";
import { documentName, usePrintRun, type PrintRequest, type PrintRun } from "./usePrintRun";

vi.mock("../api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api")>();
  return {
    asCommandError: real.asCommandError,
    FramedPage: { from: vi.fn() },
    printPage: vi.fn(),
    printJobStatus: vi.fn(),
    cancelPrintJob: vi.fn(),
    findPrintJob: vi.fn(),
    printerStatus: vi.fn(),
  };
});

vi.mock("./pages", async (importOriginal) => ({
  effectiveFit: (await importOriginal<typeof import("./pages")>()).effectiveFit,
  // Chi archivia guarda se il file è un PDF (isArchivable)
  isPdf: (await importOriginal<typeof import("./pages")>()).isPdf,
  TEST_SHEET_PAGES: 4,
  blankPage: vi.fn(),
  openDocuments: vi.fn(),
  testSheetDocument: vi.fn(),
}));

const mocked = vi.mocked(api);
/** Come è stata chiesta ogni pagina */
const looks: pages.PageLook[] = [];
const mockedPages = vi.mocked(pages);
const framedFrom = vi.mocked(api.FramedPage.from);

const caps: Capabilities = {
  jpeg: true,
  media: [{ keyword: "iso_a4_210x297mm", widthHmm: 21000, heightHmm: 29700 }],
  defaultMedia: "iso_a4_210x297mm",
  mediaTypes: ["stationery"],
  defaultMediaType: "stationery",
  qualities: ["normal"],
  defaultQuality: "normal",
  color: true,
  monochrome: true,
};
const choices = choicesFor(caps);
const printer: SavedPrinter = { target: { host: "192.0.2.10" }, label: "OfficeJet 3833", uuid: "u1" };
const straight = { reverse: false, upsideDown: false };

/** Quello che arriva alla stampante: la pagina di ogni lavoro, e le opzioni */
let sent: { page: string; options: PrintOptions }[];
/** Lavori che la stampante interrompe */
let aborted: Set<number>;

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  aborted = new Set();
  // La busta porta il nome della pagina, per vedere cosa parte
  framedFrom.mockImplementation(async (jpeg: Blob) => ({ page: await jpeg.text() }) as unknown as FramedPage);
  mocked.printPage.mockImplementation(async (_target, options, framed) => {
    sent.push({ page: (framed as unknown as { page: string }).page, options });
    return 100 + sent.length - 1;
  });
  mocked.printJobStatus.mockImplementation(
    async (_target, id): Promise<JobStatus> => ({
      state: aborted.has(id) ? "aborted" : "completed",
      message: null,
      finished: true,
      reasons: [],
    }),
  );
  mocked.cancelPrintJob.mockResolvedValue(undefined);
  mocked.findPrintJob.mockResolvedValue(null);
  mocked.printerStatus.mockResolvedValue({ state: "idle" } as api.PrinterStatus);
  const doc = {
    pages: 4,
    render: async (n: number, _sheet: unknown, look: pages.PageLook) => {
      looks.push(look);
      return new Blob([`p${n}${look.upsideDown ? "^" : ""}`]);
    },
    release: () => {},
  };
  mockedPages.openDocuments.mockResolvedValue(doc as unknown as pages.PageDocument);
  mockedPages.testSheetDocument.mockReturnValue(doc as unknown as pages.PageDocument);
  mockedPages.blankPage.mockResolvedValue(new Blob(["bianca"]));
});

afterEach(() => {
  looks.length = 0;
  vi.useRealTimers();
  vi.clearAllMocks();
});

/** Fa scorrere il tempo finto finché il giro arriva dove si aspetta */
async function until(result: { current: PrintRun }, done: (r: PrintRun) => boolean) {
  for (let i = 0; i < 50 && !done(result.current); i++) {
    await act(() => vi.advanceTimersByTimeAsync(JOB_POLL_MS));
  }
  expect(done(result.current)).toBe(true);
}

const phase = (p: string) => (r: PrintRun) => r.state?.phase === p;
const pagesSent = () => sent.map((s) => s.page);

/** `duplex` null: solo fronte */
function startFile(run: PrintRun, order: number[], copies = 1, duplex: typeof straight | null = straight, more: Partial<PrintRequest> = {}) {
  const settings = { ...defaultSettings(choices), copies, duplex: duplex !== null };
  run.start({ files: [new File(["x"], "Contratto.pdf")], pages: 4, order, settings, choices, duplex: duplex ?? straight, ...more });
}

describe("usePrintRun", () => {
  it("i fogli composti escono nell'ordine del fronte/retro, capovolti se serve, e non vanno in archivio", async () => {
    const onDone = vi.fn();
    const { result } = renderHook(() => usePrintRun(printer, onDone));
    const release = vi.fn();
    const open = vi.fn(async () => ({ ...(await pages.openDocuments([])), release }));
    const settings = { ...defaultSettings(choices), copies: 2, duplex: true };
    act(() => result.current.startSheets({ name: "Foglio", sheets: 3, open, settings, choices, duplex: { reverse: true, upsideDown: true } }));
    expect(result.current.info).toMatchObject({ composed: true, fileName: "Foglio", order: [1, 2, 3], testSheet: null });
    expect(result.current.info?.summary).toMatch(/^3 pagine · 2 copie · fronte\/retro/);
    await until(result, phase("turn"));
    expect(pagesSent()).toEqual(["p1", "p3", "p1", "p3"]);
    act(() => result.current.turned());
    await until(result, phase("done"));
    expect(pagesSent().slice(4)).toEqual(["bianca", "p2^", "bianca", "p2^"]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
    expect(result.current.state?.archive).toBeUndefined();
  });

  it("stampa le pagine scelte nell'ordine scelto, girate e adattate come nell'anteprima", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    act(() => startFile(result.current, [3, 1], 1, null, { fit: "actual", turns: { 3: 1 } }));
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p3", "p1"]);
    expect(looks.map(({ fit, turns }) => ({ fit, turns }))).toEqual([
      { fit: "actual", turns: 1 },
      { fit: "actual", turns: undefined },
    ]);
  });

  it("senza bordi Adatta diventa Riempi, Reale resta; salvato ma non permesso dalla carta resta Adatta", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    // Una stampante che fa l'A4 senza bordi
    const photo = choicesFor(caps, [{ keyword: "iso_a4_210x297mm", widthHmm: 21000, heightHmm: 29700, mediaTypes: null }]);
    const borderless = { ...defaultSettings(photo), borderless: true };
    const file = () => [new File(["x"], "foto.jpg")];
    act(() => result.current.start({ files: file(), pages: 4, order: [1], settings: borderless, choices: photo, duplex: null }));
    await until(result, phase("done"));
    act(() => result.current.dismiss());
    act(() => result.current.start({ files: file(), pages: 4, order: [1], fit: "actual", settings: borderless, choices: photo, duplex: null }));
    await until(result, phase("done"));
    act(() => result.current.dismiss());
    // La preferenza salvata, ma questa stampante non lo permette: i bordi non si tagliano
    act(() => result.current.start({ files: file(), pages: 4, order: [1], settings: { ...defaultSettings(choices), borderless: true }, choices, duplex: null }));
    await until(result, phase("done"));
    expect(looks.map((l) => l.fit)).toEqual(["fill", "actual", "fit"]);
    expect(sent.map((s) => s.options.borderless)).toEqual([true, true, false]);
  });

  it("più file aperti insieme: il nome della stampa li conta", () => {
    expect(documentName([new File([""], "a.pdf")])).toBe("a.pdf");
    expect(documentName([new File([""], "a.pdf"), new File([""], "b.jpg")])).toBe("a.pdf e un altro");
    expect(documentName([new File([""], "a.pdf"), new File([""], "b.jpg"), new File([""], "c.png")])).toBe("a.pdf e altri 2");
    // I caratteri che girano il testo spariscono; un primo nome lungo si accorcia, il conteggio resta
    const rlo = new File([""], "fattura\u202Efdp.exe");
    expect(documentName([rlo, rlo, rlo])).toBe("fatturafdp.exe e altri 2");
    const long = new File([""], `${"x".repeat(60)}.pdf`);
    expect(documentName([long, rlo])).toMatch(/^x{39}… e un altro$/);
    expect(documentName([long])).toBe(long.name);
    // Un'emoji al taglio resta intera; anche il segno arabo (U+061C) sparisce
    const emoji = new File([""], `${"x".repeat(37)}😀😀😀.pdf`);
    expect(documentName([emoji, rlo])).toBe(`${"x".repeat(37)}😀😀… e un altro`);
    expect(documentName([new File([""], "a\u061Cb.pdf")])).toBe("ab.pdf");
  });

  it("stampa i fronti, aspetta i fogli girati, poi i retro", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    act(() => startFile(result.current, [1, 2, 3]));
    await until(result, phase("turn"));
    expect(pagesSent()).toEqual(["p1", "p3"]);
    act(() => result.current.turned());
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p1", "p3", "p2", "bianca"]);
  });

  it("dopo un errore su un retro riprende da quel retro, o dal successivo", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    // 4 pagine, 2 copie: fronti 1, 3, 1, 3; retro 2, 4, 2, 4. Si ferma al secondo retro.
    aborted.add(105);
    act(() => startFile(result.current, [1, 2, 3, 4], 2));
    await until(result, phase("turn"));
    act(() => result.current.turned());
    await until(result, phase("failed"));
    expect(result.current.state?.resumeFrom).toBe(5);
    expect(result.current.resumeSheet).toEqual({ page: 4, copy: 1, front: 3 });

    // Il foglio è uscito: si salta il suo retro, e non si chiede di girare i fogli
    sent = [];
    aborted.clear();
    act(() => result.current.resume(true));
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p2", "p4"]);
    // Il retro saltato è contato fra i fogli, e lo si dice
    expect(result.current.state).toMatchObject({ printed: 8, skipped: 1 });
  });

  it("riprendendo dal retro fermato lo rifà", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    aborted.add(103);
    act(() => startFile(result.current, [1, 2, 3, 4]));
    await until(result, phase("turn"));
    act(() => result.current.turned());
    await until(result, phase("failed"));
    sent = [];
    aborted.clear();
    act(() => result.current.resume());
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p4"]);
    expect(result.current.state?.skipped).toBe(0);
  });

  it("il foglio di prova si ristampa con la stessa carta e lo stesso colore", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    act(() => result.current.startTestSheet({ choices, color: false, duplex: straight }));
    await until(result, phase("turn"));
    act(() => result.current.turned());
    await until(result, phase("done"));
    const tried = result.current.info?.testSheet;
    expect(tried).toEqual({ choices, color: false, duplex: straight });
    expect(sent.every((s) => s.options.color === false && !s.options.borderless)).toBe(true);

    // Le risposte dicono che i retro vanno capovolti: la prova si rifà così
    sent = [];
    act(() => {
      result.current.dismiss();
      result.current.startTestSheet({ ...tried!, duplex: { reverse: false, upsideDown: true } });
    });
    await until(result, phase("turn"));
    act(() => result.current.turned());
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p1", "p3", "p2^", "p4^"]);
    expect(sent.every((s) => s.options.color === false)).toBe(true);
  });

  it("un secondo Stampa con un giro attivo non ne fa partire un altro", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    act(() => {
      startFile(result.current, [1], 1, null);
      startFile(result.current, [2], 1, null);
    });
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p1"]);
    // Finito il giro, si riparte
    act(() => result.current.dismiss());
    act(() => startFile(result.current, [3], 1, null));
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p1", "p3"]);
  });

  it("un secondo Riprendi con la ripresa già partita non manda le pagine due volte", async () => {
    const { result } = renderHook(() => usePrintRun(printer));
    aborted.add(101);
    act(() => startFile(result.current, [1, 2, 3], 1, null));
    await until(result, phase("failed"));
    sent = [];
    aborted.clear();
    act(() => {
      result.current.resume();
      result.current.resume();
    });
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p2", "p3"]);
  });

  it("annullando mentre si prepara la busta non parte nessun lavoro", async () => {
    let framed!: () => void;
    framedFrom.mockImplementation(
      (jpeg: Blob) =>
        new Promise((resolve) => {
          framed = () => void jpeg.text().then((page) => resolve({ page } as unknown as FramedPage));
        }),
    );
    const { result } = renderHook(() => usePrintRun(printer));
    act(() => startFile(result.current, [1]));
    await until(result, () => framed !== undefined);
    act(() => result.current.cancel());
    await act(async () => framed());
    await until(result, phase("canceled"));
    expect(mocked.printPage).not.toHaveBeenCalled();
    expect(mocked.cancelPrintJob).not.toHaveBeenCalled();
  });
});

describe("un'altra stampante", () => {
  const other: SavedPrinter = { target: { host: "192.0.2.20" }, label: "Envy 6000", uuid: "u2" };

  it("riprende sulla sua stampante, e solo quando si torna a lei", async () => {
    aborted = new Set([101]);
    const { result, rerender } = renderHook(({ p }) => usePrintRun(p), { initialProps: { p: printer } });
    act(() => startFile(result.current, [1, 2, 3], 1, null));
    await until(result, phase("failed"));
    const before = sent.length;
    expect(result.current.elsewhere).toBeNull();
    rerender({ p: other });
    expect(result.current.elsewhere).toEqual(printer);
    act(() => result.current.resume());
    await act(() => vi.advanceTimersByTimeAsync(JOB_POLL_MS * 5));
    expect(sent).toHaveLength(before);
    // La stessa, con un indirizzo nuovo: riprende lì
    aborted = new Set();
    rerender({ p: { ...printer, target: { host: "192.0.2.11" } } });
    expect(result.current.elsewhere).toBeNull();
    act(() => result.current.resume());
    await until(result, phase("done"));
    expect(mocked.printPage.mock.calls.slice(before).map(([to]) => to.host)).toEqual(["192.0.2.11", "192.0.2.11"]);
  });

  it("se all'indirizzo c'è un'altra stampante non parte niente", async () => {
    mocked.printerStatus.mockResolvedValue({ state: "idle", uuid: "urn:uuid:U9" } as api.PrinterStatus);
    const { result } = renderHook(() => usePrintRun(printer, undefined, () => false));
    act(() => startFile(result.current, [1], 1, null));
    await until(result, phase("failed"));
    expect(sent).toHaveLength(0);
    expect(result.current.state).toMatchObject({ error: "A questo indirizzo c'è un'altra stampante. Non ho mandato niente.", resumeFrom: 0 });
    // Tornata la sua, si riprova da capo
    mocked.printerStatus.mockResolvedValue({ state: "idle", uuid: "urn:uuid:U1" } as api.PrinterStatus);
    act(() => result.current.resume());
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p1"]);
  });

  it("mentre si controlla la stampante la stampa è già in corso, e si annulla", async () => {
    mocked.printerStatus.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => usePrintRun(printer, undefined, () => false));
    act(() => startFile(result.current, [1], 1, null));
    expect(result.current.state?.phase).toBe("preparing");
    act(() => result.current.cancel());
    await until(result, phase("canceled"));
    expect(sent).toHaveLength(0);
  });

  it("se la domanda non ha risposta si prova a stampare: lo dirà la stampa", async () => {
    mocked.printerStatus.mockRejectedValue({ kind: "unreachable", message: "" });
    const { result } = renderHook(() => usePrintRun(printer, undefined, () => false));
    act(() => startFile(result.current, [1], 1, null));
    await until(result, phase("done"));
    expect(pagesSent()).toEqual(["p1"]);
  });
});

// `PrintRequest.archive: false` (la fotocopia, lotto 4 T2): niente Documenti e niente miniatura
describe("stampa senza archivio", () => {
  it("stampa con archive false non va in Documenti", async () => {
    const onDone = vi.fn(async () => {});
    const { result } = renderHook(() => usePrintRun(printer, onDone));
    const jpeg = () => [new File(["x"], "Fotocopia.jpg", { type: "image/jpeg" })];
    const settings = { ...defaultSettings(choices), copies: 2, color: false };
    const copy = { files: jpeg(), name: "Fotocopia", pages: 1, order: [1], settings, choices, duplex: null };

    act(() => result.current.start({ ...copy, archive: false }));
    await until(result, phase("done"));
    // Il giro si chiude del tutto: anche dopo la fine nessuno archivia
    for (let i = 0; i < 5; i++) await act(() => vi.advanceTimersByTimeAsync(JOB_POLL_MS));
    expect(pagesSent()).toEqual(["p1", "p1"]);
    expect(sent.every((s) => s.options.color === false)).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    expect(result.current.state?.archive).not.toBe("saved");

    // La stessa stampa senza `archive: false` va in Documenti come sempre
    act(() => result.current.dismiss());
    act(() => result.current.start(copy));
    await until(result, phase("done"));
    await until(result, () => onDone.mock.calls.length > 0);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
