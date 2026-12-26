// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrinterDetails, PrinterStatus } from "../api";
import * as api from "../api";
import { loadCartridges, type SavedPrinter } from "./storage";
import { useCartridges } from "./useCartridges";
import type { PrinterStatusState } from "./usePrinterStatus";

vi.mock("../api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../api")>()), printerDetails: vi.fn() }));
const mocked = vi.mocked(api);

const casa: SavedPrinter = { target: { host: "192.168.1.20" }, label: "Casa", uuid: "a" };
const marta: SavedPrinter = { target: { host: "192.168.1.40" }, label: "Marta", uuid: "b" };
const status = { markers: [{ kind: "black", level: 80 }, { kind: "color", level: 70 }] } as unknown as PrinterStatus;
const answering = { status, lastGood: status } as PrinterStatusState;
const silent = { status: null, lastGood: status } as PrinterStatusState;
const details = (cartridges: PrinterDetails["cartridges"]) => ({ cartridges }) as PrinterDetails;
const all = (number: string) => details({ state: "ok", value: [{ kind: "black", number }, { kind: "color", number }] });

const mount = (printer = casa, state = answering, quiet = false) =>
  renderHook((p) => useCartridges(p.printer, p.state, p.quiet), { initialProps: { printer, state, quiet } });
const numbers = (r: { current: ReturnType<typeof useCartridges> }) => r.current.state.status?.markers.map((m) => m.number);

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  mocked.printerDetails.mockResolvedValue(all("302"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("cartucce: il numero", () => {
  it("si chiede una volta per stampante, e si ricorda", async () => {
    const { result, rerender, unmount } = mount();
    await waitFor(() => expect(numbers(result)).toEqual(["302", "302"]));
    rerender({ printer: casa, state: { ...answering, status: { ...status } }, quiet: false });
    unmount();
    expect(numbers(mount().result)).toEqual(["302", "302"]);
    expect(mocked.printerDetails).toHaveBeenCalledTimes(1);
  });

  it("niente a chi non ha risposto, né durante un lavoro", async () => {
    const { rerender } = mount(casa, silent);
    rerender({ printer: casa, state: answering, quiet: true });
    await act(async () => {});
    expect(mocked.printerDetails).not.toHaveBeenCalled();
    rerender({ printer: casa, state: answering, quiet: false });
    await waitFor(() => expect(mocked.printerDetails).toHaveBeenCalledTimes(1));
  });

  it("partito un lavoro mentre risponde, la risposta vale lo stesso", async () => {
    let answer = (_: PrinterDetails) => {};
    mocked.printerDetails.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const { result, rerender } = mount();
    await waitFor(() => expect(mocked.printerDetails).toHaveBeenCalledTimes(1));
    rerender({ printer: casa, state: answering, quiet: true });
    await act(async () => answer(all("302")));
    expect(numbers(result)).toEqual(["302", "302"]);
  });

  it("la risposta arrivata dopo un cambio non è della nuova", async () => {
    let answer = (_: PrinterDetails) => {};
    mocked.printerDetails.mockImplementationOnce(() => new Promise((r) => (answer = r))).mockResolvedValue(all("305"));
    const { result, rerender } = mount();
    await waitFor(() => expect(mocked.printerDetails).toHaveBeenCalledTimes(1));
    rerender({ printer: marta, state: answering, quiet: false });
    await act(async () => answer(all("302")));
    await waitFor(() => expect(numbers(result)).toEqual(["305", "305"]));
    expect(loadCartridges("b")).toEqual({ black: "305", color: "305" });
    expect(loadCartridges("a")).toBeNull();
  });

  it("non riuscita non si ricorda e si riprova; «non lo dice» si ricorda", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocked.printerDetails
      .mockRejectedValueOnce({ kind: "busy", message: "" })
      .mockResolvedValueOnce(details({ state: "failed" }))
      .mockResolvedValue(details({ state: "unavailable" }));
    mount();
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(mocked.printerDetails).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(300_000));
    expect(mocked.printerDetails).toHaveBeenCalledTimes(2);
    expect(loadCartridges("a")).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(900_000));
    expect(mocked.printerDetails).toHaveBeenCalledTimes(3);
    expect(loadCartridges("a")).toEqual({});
  });
});
