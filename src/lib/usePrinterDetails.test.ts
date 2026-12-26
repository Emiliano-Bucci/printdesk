// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe as suite, expect, it, vi } from "vitest";
import type { PrinterDetails } from "../api";
import * as api from "../api";
import type { SavedPrinter } from "./storage";
import { usePrinterDetails } from "./usePrinterDetails";

vi.mock("../api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api")>();
  return { asCommandError: real.asCommandError, printerDetails: vi.fn(), runMaintenance: vi.fn() };
});

const mocked = vi.mocked(api);

const printer: SavedPrinter = { target: { host: "192.168.1.20" }, label: "OfficeJet 3833", uuid: "u1" };

const details: PrinterDetails = {
  cartridges: { state: "ok", value: [] },
  pages: { state: "ok", value: 1284 },
  network: { state: "unavailable" },
  firmware: { state: "unavailable" },
  power: { state: "unavailable" },
  commands: { state: "ok", value: ["clean"] },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocked.printerDetails.mockResolvedValue(details);
});
afterEach(() => vi.useRealTimers());

suite("un'altra stampante", () => {
  const other: SavedPrinter = { target: { host: "192.168.1.88" }, label: "Envy 6000", uuid: "u2" };
  const mount = () => renderHook(({ p }) => usePrinterDetails(p, true), { initialProps: { p: printer } });

  it("i dettagli di prima spariscono subito, e si leggono i suoi", async () => {
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.details).toEqual(details));
    const theirs = { ...details, pages: { state: "ok" as const, value: 7 } };
    mocked.printerDetails.mockResolvedValue(theirs);
    rerender({ p: other });
    expect(result.current.details).toBeNull();
    await waitFor(() => expect(result.current.details).toEqual(theirs));
    expect(mocked.printerDetails).toHaveBeenLastCalledWith(other.target, false);
  });

  it("una risposta di prima arrivata tardi non conta, né i dettagli né la pulizia", async () => {
    let late!: (d: PrinterDetails) => void;
    let cleaned!: (ms: number) => void;
    mocked.printerDetails.mockReturnValueOnce(new Promise((r) => (late = r))).mockReturnValue(new Promise(() => {}));
    mocked.runMaintenance.mockReturnValue(new Promise((r) => (cleaned = r)));
    const { result, rerender } = mount();
    act(() => void result.current.start("clean"));
    expect(result.current.starting).toBe("clean");
    rerender({ p: other });
    expect(result.current.starting).toBeNull();
    await act(async () => {
      late(details);
      cleaned(60_000);
    });
    expect(result.current.details).toBeNull();
    expect(result.current.run).toBeNull();
  });
});

suite("dettagli", () => {
  it("li legge solo con la pagina aperta", async () => {
    const { result, rerender } = renderHook(({ active }) => usePrinterDetails(printer, active), { initialProps: { active: false } });
    await Promise.resolve();
    expect(mocked.printerDetails).not.toHaveBeenCalled();
    rerender({ active: true });
    await waitFor(() => expect(result.current.details).toEqual(details));
    expect(mocked.printerDetails).toHaveBeenCalledWith(printer.target, false);
  });

  it("un errore lascia quelli di prima", async () => {
    const { result } = renderHook(() => usePrinterDetails(printer, true));
    await waitFor(() => expect(result.current.details).toEqual(details));
    mocked.printerDetails.mockRejectedValue({ kind: "unreachable", message: "non risponde", retryInMs: 15_000 });
    act(() => result.current.refresh());
    await waitFor(() => expect(mocked.printerDetails).toHaveBeenLastCalledWith(printer.target, true));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.details).toEqual(details);
  });

  it("la prima lettura non riuscita si vede, e la successiva la cancella", async () => {
    mocked.printerDetails.mockRejectedValueOnce({ kind: "unreachable", message: "non risponde" });
    const { result } = renderHook(() => usePrinterDetails(printer, true));
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.details).toBeNull();
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.details).toEqual(details));
    expect(result.current.failed).toBe(false);
  });
});

suite("comandi", () => {
  it("partito, resta in corso per il tempo che dice la stampante, poi finito", async () => {
    mocked.runMaintenance.mockResolvedValue(150_000);
    const { result } = renderHook(() => usePrinterDetails(printer, false));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => result.current.start("clean"));
    expect(mocked.runMaintenance).toHaveBeenCalledWith(printer.target, "clean");
    expect(result.current.run?.phase).toBe("running");
    expect(result.current.starting).toBeNull();
    await act(async () => vi.advanceTimersByTime(149_000));
    expect(result.current.run?.phase).toBe("running");
    await act(async () => vi.advanceTimersByTime(2_000));
    expect(result.current.run?.phase).toBe("done");
    act(() => result.current.dismiss());
    expect(result.current.run).toBeNull();
  });

  it("senza risposta: forse partito, si aspetta il suo tempo", async () => {
    mocked.runMaintenance.mockRejectedValue({ kind: "unsure", message: "non ha risposto", retryInMs: 60_000 });
    const { result } = renderHook(() => usePrinterDetails(printer, false));
    await act(async () => result.current.start("test-page"));
    expect(result.current.run).toMatchObject({ command: "test-page", phase: "unsure" });
    expect(result.current.run!.until).toBeGreaterThan(Date.now() + 50_000);
  });

  it("senza risposta, passato il tempo: finito, e ricorda che non era sicuro", async () => {
    mocked.runMaintenance.mockRejectedValue({ kind: "unsure", message: "non ha risposto", retryInMs: 60_000 });
    const { result } = renderHook(() => usePrinterDetails(printer, false));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => result.current.start("clean"));
    await act(async () => vi.advanceTimersByTime(61_000));
    expect(result.current.run).toMatchObject({ phase: "done", error: { kind: "unsure" } });
  });

  it("rifiutato: non partito, con l'errore", async () => {
    mocked.runMaintenance.mockRejectedValue({ kind: "refused", message: "400" });
    const { result } = renderHook(() => usePrinterDetails(printer, false));
    await act(async () => result.current.start("align"));
    expect(result.current.run).toMatchObject({ command: "align", phase: "failed", error: { kind: "refused" } });
  });

  it("un comando alla volta", async () => {
    let finish = (_: number) => {};
    mocked.runMaintenance.mockImplementation(() => new Promise((r) => (finish = r)));
    const { result } = renderHook(() => usePrinterDetails(printer, false));
    // Due clic nello stesso giro, prima che lo stato arrivi
    act(() => {
      result.current.start("clean");
      result.current.start("align");
    });
    await waitFor(() => expect(result.current.starting).toBe("clean"));
    act(() => result.current.start("align"));
    expect(mocked.runMaintenance).toHaveBeenCalledTimes(1);
    await act(async () => finish(1000));
    expect(result.current.starting).toBeNull();
  });
});
