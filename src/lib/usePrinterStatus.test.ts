// @vitest-environment happy-dom
import { renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe as suite, expect, it, vi } from "vitest";
import type { PrinterStatus } from "../api";
import * as api from "../api";
import { clearLastStatus, loadLastStatus, saveLastStatus, type SavedPrinter } from "./storage";
import { usePrinterStatus } from "./usePrinterStatus";

vi.mock("../api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api")>();
  return {
    // Confronti degli indirizzi ed errori restano veri; i comandi Tauri sono finti
    asCommandError: real.asCommandError,
    endpointKey: real.endpointKey,
    endpointOf: real.endpointOf,
    sameEndpoint: real.sameEndpoint,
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
    saveLastStatus(status(true));
    mocked.printerStatus.mockResolvedValue(status(null));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBe(true);
    expect(loadLastStatus()!.powerSave).toBe(true);
  });

  it("una lettura vera lo cambia, anche in no", async () => {
    saveLastStatus(status(true));
    mocked.printerStatus.mockResolvedValue(status(false));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBe(false);
    expect(loadLastStatus()!.powerSave).toBe(false);
  });

  it("senza niente di salvato resta da leggere, non diventa un no", async () => {
    mocked.printerStatus.mockResolvedValue(status(null));
    const { result } = setup();
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBeNull();
    expect(loadLastStatus()!.powerSave).toBeNull();
  });

  it("un'altra stampante non si porta dietro quello della prima", async () => {
    saveLastStatus(status(true));
    mocked.printerStatus.mockResolvedValue(status(null));
    const { result, rerender } = renderHook(({ p }) => usePrinterStatus(p, vi.fn()), { initialProps: { p: printer } });
    await waitFor(() => expect(result.current.status?.powerSave).toBe(true));
    // Come fa App quando si sceglie un'altra stampante
    clearLastStatus();
    rerender({ p: { ...printer, target: { host: "192.168.1.21" }, uuid: "u2" } });
    await waitFor(() => expect(mocked.printerStatus).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.status).not.toBeNull());
    expect(result.current.status!.powerSave).toBeNull();
  });

  it("uno stato salvato da una versione senza risparmio vale da leggere", () => {
    const { powerSave: _, ...old } = status(true);
    localStorage.setItem("printdesk.lastStatus", JSON.stringify(old));
    expect(loadLastStatus()!.powerSave).toBeNull();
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
