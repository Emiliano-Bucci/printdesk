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
import { usePrintRun, type PrintRun } from "./usePrintRun";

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

vi.mock("./pages", () => ({
  TEST_SHEET_PAGES: 4,
  blankPage: vi.fn(),
  openDocument: vi.fn(),
  testSheetDocument: vi.fn(),
}));

const mocked = vi.mocked(api);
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
    render: async (n: number, _sheet: unknown, look: { upsideDown?: boolean }) => new Blob([`p${n}${look.upsideDown ? "^" : ""}`]),
    release: () => {},
  };
  mockedPages.openDocument.mockResolvedValue(doc as unknown as pages.PageDocument);
  mockedPages.testSheetDocument.mockReturnValue(doc as unknown as pages.PageDocument);
  mockedPages.blankPage.mockResolvedValue(new Blob(["bianca"]));
});

afterEach(() => {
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

function startFile(run: PrintRun, order: number[], copies = 1, duplex = straight) {
  const settings = { ...defaultSettings(choices), copies, duplex: true };
  run.start({ file: new File(["x"], "Contratto.pdf"), pages: 4, order, settings, choices, duplex });
}

describe("usePrintRun", () => {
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
