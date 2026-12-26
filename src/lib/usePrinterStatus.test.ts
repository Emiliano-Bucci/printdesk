// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe as suite, expect, it, vi } from "vitest";
import type { PrinterStatus } from "../api";
import * as api from "../api";
import { loadLastStatus, migratePrinters, saveLastStatus, type SavedPrinter } from "./storage";
import { usePrinterStatus } from "./usePrinterStatus";

vi.mock("../api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api")>();
  return {
    // Confronti degli indirizzi ed errori restano veri; i comandi Tauri sono finti
    asCommandError: real.asCommandError,
    endpointKey: real.endpointKey,
    endpointOf: real.endpointOf,
    sameEndpoint: real.sameEndpoint,
    isLinkLocalHost: real.isLinkLocalHost,
    discoverPrinters: vi.fn(),
    printerStatus: vi.fn(),
  };
});

const mocked = vi.mocked(api);

const printer: SavedPrinter = { target: { host: "192.168.1.20" }, label: "OfficeJet 3833", uuid: "u1" };

const status = (powerSave: boolean | null): PrinterStatus => ({
  state: "idle",
  reasons: [],
  message: null,
  markers: [],
  mediaReady: [],
  defaultMedia: "A4",
  name: "HP OfficeJet 3830 series",
  model: "HP OfficeJet 3830 series",
  moreInfoUrl: null,
  uuid: null,
  uri: "ipp://192.168.1.20:631/ipp/print",
  powerSave,
  checkedAt: 0,
});

const setup = () => renderHook(() => usePrinterStatus(printer, vi.fn()));

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
});
afterEach(() => vi.useRealTimers());

suite("risparmio energetico ancora da leggere", () => {
  it("tiene quello dello stato salvato, e non lo sovrascrive", async () => {
    saveLastStatus("u1", status(true));
    mocked.printerStatus.mockResolvedValue(status(null));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBe(true);
    expect(loadLastStatus("u1")!.powerSave).toBe(true);
  });

  it("una lettura vera lo cambia, anche in no", async () => {
    saveLastStatus("u1", status(true));
    mocked.printerStatus.mockResolvedValue(status(false));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBe(false);
    expect(loadLastStatus("u1")!.powerSave).toBe(false);
  });

  it("senza niente di salvato resta da leggere, non diventa un no", async () => {
    mocked.printerStatus.mockResolvedValue(status(null));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBeNull();
    expect(loadLastStatus("u1")!.powerSave).toBeNull();
  });

  it("un'altra stampante non si porta dietro quello della prima", async () => {
    saveLastStatus("u1", status(true));
    mocked.printerStatus.mockResolvedValue(status(null));
    const { result, rerender } = renderHook(({ p }) => usePrinterStatus(p, vi.fn()), { initialProps: { p: printer } });
    await waitFor(() => expect(result.current.status?.powerSave).toBe(true));
    rerender({ p: { ...printer, target: { host: "192.168.1.21" }, uuid: "u2" } });
    await waitFor(() => expect(mocked.printerStatus).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBeNull();
  });

  it("uno stato salvato da una versione senza risparmio vale da leggere", () => {
    const { powerSave: _, ...old } = status(true);
    localStorage.setItem("printdesk.printer", JSON.stringify(printer));
    localStorage.setItem("printdesk.lastStatus", JSON.stringify(old));
    migratePrinters();
    expect(loadLastStatus("u1")!.powerSave).toBeNull();
  });
});

suite("non risponde", () => {
  it("le stampanti viste in rete restano finché non risponde, anche senza uuid", async () => {
    const other = { host: "192.168.1.30", port: 631, name: "HP LaserJet", model: "HP LaserJet", uuid: "u9" } as unknown as api.FoundPrinter;
    mocked.discoverPrinters.mockResolvedValue([other]);
    mocked.printerStatus.mockRejectedValue({ kind: "unreachable", message: "" });
    const { result } = renderHook(() => usePrinterStatus({ ...printer, uuid: null }, vi.fn()));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.found).toEqual([]);
    result.current.refresh();
    await waitFor(() => expect(result.current.found).toEqual([other]));
    expect(result.current.moved).toBeNull();
    mocked.printerStatus.mockResolvedValue(status(null));
    result.current.refresh();
    await waitFor(() => expect(result.current.found).toEqual([]));
  });

  it("risponde mentre la si cerca: la ricerca finita dopo non propone niente", async () => {
    let done!: (f: api.FoundPrinter[]) => void;
    mocked.discoverPrinters.mockReturnValue(new Promise((r) => (done = r)));
    mocked.printerStatus.mockRejectedValue({ kind: "unreachable", message: "" });
    const { result } = renderHook(() => usePrinterStatus(printer, vi.fn()));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    result.current.refresh();
    await waitFor(() => expect(mocked.discoverPrinters).toHaveBeenCalled());
    mocked.printerStatus.mockResolvedValue(status(null));
    result.current.refresh();
    await waitFor(() => expect(result.current.status).not.toBeNull());
    await act(async () => done([{ host: "192.168.1.30", uuid: "u9" } as unknown as api.FoundPrinter]));
    expect(result.current.found).toEqual([]);
  });

  it("si accende ma la stampa è bloccata: è lei, non se ne propone un'altra", async () => {
    const other = { host: "192.168.1.30", port: 631, name: "HP LaserJet", model: "HP LaserJet", uuid: "u9" } as unknown as api.FoundPrinter;
    mocked.discoverPrinters.mockResolvedValue([other]);
    mocked.printerStatus.mockRejectedValue({ kind: "unreachable", message: "" });
    const { result } = renderHook(() => usePrinterStatus(printer, vi.fn()));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    result.current.refresh();
    await waitFor(() => expect(result.current.found).toEqual([other]));
    mocked.printerStatus.mockRejectedValue({ kind: "stalled", message: "" });
    result.current.refresh();
    await waitFor(() => expect(result.current.error?.kind).toBe("stalled"));
    expect(result.current.found).toEqual([]);
  });
});

suite("giro delle letture", () => {
  it("in StrictMode il doppio montaggio non fa una seconda lettura subito", async () => {
    mocked.printerStatus.mockResolvedValue(status(false));
    const { result } = renderHook(() => usePrinterStatus(printer, vi.fn()), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.status).not.toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(mocked.printerStatus).toHaveBeenCalledTimes(1);
  });
});

suite("cambio stampante", () => {
  const other: SavedPrinter = { target: { host: "192.168.1.21" }, label: "Envy 6000", uuid: "u2" };

  it("riparte da quello che si sa della nuova, già nel primo disegno", async () => {
    saveLastStatus("u2", { ...status(false), state: "stopped" });
    mocked.printerStatus.mockResolvedValue(status(true));
    const seen: (string | undefined)[] = [];
    const { result, rerender } = renderHook(
      ({ p }) => {
        const s = usePrinterStatus(p, vi.fn());
        seen.push(`${p.uuid} ${s.status?.state ?? "-"} ${s.lastGood?.state ?? "-"}`);
        return s;
      },
      { initialProps: { p: printer } },
    );
    await waitFor(() => expect(result.current.status).not.toBeNull());
    seen.length = 0;
    mocked.printerStatus.mockReturnValue(new Promise(() => {}));
    rerender({ p: other });
    // renderHook annota anche il disegno scartato: quello che resta è l'ultimo
    expect(seen[seen.length - 1]).toBe("u2 - stopped");
    expect(result.current.loading).toBe(true);
  });

  it("la risposta della vecchia, arrivata dopo, non tocca la nuova", async () => {
    let answerOld = (_: PrinterStatus) => {};
    mocked.printerStatus.mockImplementation((target) =>
      target.host === "192.168.1.20" ? new Promise((r) => (answerOld = r)) : Promise.resolve({ ...status(false), name: "nuova" }),
    );
    const { result, rerender } = renderHook(({ p }) => usePrinterStatus(p, vi.fn()), { initialProps: { p: printer } });
    await waitFor(() => expect(mocked.printerStatus).toHaveBeenCalledTimes(1));
    rerender({ p: other });
    answerOld({ ...status(true), name: "vecchia" });
    await waitFor(() => expect(result.current.status?.name).toBe("nuova"));
    expect(loadLastStatus("u1")).toBeNull();
    expect(loadLastStatus("u2")?.name).toBe("nuova");
  });

  it("rinominarla non fa ripartire niente", async () => {
    mocked.printerStatus.mockResolvedValue(status(false));
    const { result, rerender } = renderHook(({ p }) => usePrinterStatus(p, vi.fn()), { initialProps: { p: printer } });
    await waitFor(() => expect(result.current.status).not.toBeNull());
    rerender({ p: { ...printer, name: "Casa" } });
    expect(result.current.status).not.toBeNull();
    expect(mocked.printerStatus).toHaveBeenCalledTimes(1);
  });

  it("un'altra allo stesso indirizzo vale come se non rispondesse, e il suo stato non si salva", async () => {
    mocked.printerStatus.mockResolvedValue({ ...status(false), uuid: "urn:uuid:U9" });
    const { result } = setup();
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error).toMatchObject({ kind: "unreachable", message: "A questo indirizzo c'è un'altra stampante." });
    expect(result.current.status).toBeNull();
    expect(loadLastStatus("u1")).toBeNull();
    expect(result.current.stranger).toBe(true);
  });
});
