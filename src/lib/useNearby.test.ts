// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundPrinter, PrinterStatus } from "../api";
import * as api from "../api";
import { saveLastStatus, type SavedPrinter } from "./storage";
import { nextPrinter, suggestPrinter, useNearby } from "./useNearby";

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  discoverPrinters: vi.fn(),
  printerStatus: vi.fn(),
}));
const mocked = vi.mocked(api);

const saved = (host: string, uuid: string | null, label = host): SavedPrinter => ({ target: { host }, label, uuid });
const casa = saved("192.168.1.20", "a", "Casa");
const studio = saved("192.168.1.30", "b", "Studio");
const marta = saved("192.168.1.40", "c", "Marta");
const inNet = (address: string, uuid: string): FoundPrinter => ({
  name: `HP ${uuid}`,
  model: `HP ${uuid}`,
  hostname: `${uuid}.local.`,
  address,
  port: 631,
  path: "ipp/print",
  uuid: `urn:uuid:${uuid}`,
  adminUrl: null,
  canScan: true,
});
const idle = (uuid: string, patch: Partial<PrinterStatus> = {}) =>
  ({ state: "idle", reasons: [], markers: [], defaultMedia: "A4", uuid, powerSave: false, checkedAt: 0, ...patch }) as unknown as PrinterStatus;

const words = (r: { current: ReturnType<typeof useNearby> }) => r.current.map((n) => `${n.printer.label}: ${n.word}`);
const mount = (all = [casa, studio, marta], active = casa, open = true) =>
  renderHook((p) => useNearby(p.all, p.active, p.open), { initialProps: { all, active, open } });

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  mocked.discoverPrinters.mockResolvedValue([]);
  mocked.printerStatus.mockImplementation(async (t) => idle(t.host === "192.168.1.30" ? "b" : "c"));
});
// Un elenco rimasto montato continuerebbe a cercare nella prova dopo
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("vicine: poche richieste", () => {
  it("a elenco chiuso, o senza altre stampanti, non chiede niente", async () => {
    mount(undefined, casa, false);
    mount([casa], casa, true);
    await Promise.resolve();
    expect(mocked.discoverPrinters).not.toHaveBeenCalled();
  });

  it("aprendolo una ricerca, e uno stato al minuto solo per quelle trovate", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mocked.discoverPrinters.mockResolvedValue([inNet("192.168.1.20", "a"), inNet("192.168.1.30", "b")]);
    const { result, rerender } = mount();
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta", "Marta: non trovata"]));
    expect(mocked.discoverPrinters).toHaveBeenCalledTimes(1);
    expect(mocked.printerStatus).toHaveBeenCalledTimes(1);
    const props = { all: [casa, studio, marta], active: casa };
    rerender({ ...props, open: false });
    rerender({ ...props, open: true });
    await waitFor(() => expect(mocked.discoverPrinters).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    expect(mocked.printerStatus).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 61_000);
    rerender({ ...props, open: false });
    rerender({ ...props, open: true });
    // Passato il minuto non si mostra lo stato di prima
    expect(words(result)).toEqual(["Studio: la cerco", "Marta: la cerco"]);
    await waitFor(() => expect(mocked.printerStatus).toHaveBeenCalledTimes(2));
  });

  it("chiuso durante la ricerca, non legge nessuno stato", async () => {
    let done!: (f: FoundPrinter[]) => void;
    mocked.discoverPrinters.mockReturnValue(new Promise((r) => (done = r)));
    const { result, rerender } = mount();
    expect(words(result)).toEqual(["Studio: la cerco", "Marta: la cerco"]);
    rerender({ all: [casa, studio, marta], active: casa, open: false });
    done([inNet("192.168.1.30", "b")]);
    await Promise.resolve();
    expect(mocked.printerStatus).not.toHaveBeenCalled();
  });
});

describe("vicine: stati", () => {
  it("pronta, con un problema, in rete e non trovata si distinguono", async () => {
    const quarta = saved("192.168.1.50", "d", "Quarta");
    const quinta = saved("192.168.1.60", "e", "Quinta");
    mocked.discoverPrinters.mockResolvedValue(["b", "c", "d"].map((u, i) => inNet(`192.168.1.${30 + i * 10}`, u)));
    mocked.printerStatus.mockImplementation(async (t) => {
      if (t.host === "192.168.1.30") return idle("b");
      if (t.host === "192.168.1.40") return idle("c", { state: "stopped", reasons: [{ keyword: "media-empty", severity: "error" }] });
      throw { kind: "unreachable", message: "" };
    });
    const { result } = mount([casa, studio, marta, quarta, quinta]);
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta", "Marta: carta finita", "Quarta: in rete", "Quinta: non trovata"]));
    expect(result.current.map((n) => n.state)).toEqual(["ready", "trouble", "online", "missing"]);
  });

  it("trovata a un altro indirizzo, si userà quello", async () => {
    mocked.discoverPrinters.mockResolvedValue([inNet("192.168.1.99", "b")]);
    mocked.printerStatus.mockResolvedValue(idle("b"));
    const { result } = mount([casa, studio]);
    await waitFor(() => expect(result.current[0].printer.target.host).toBe("192.168.1.99"));
  });

  it("allo stesso indirizzo un'altra stampante: non è lei", async () => {
    mocked.discoverPrinters.mockResolvedValue([inNet("192.168.1.30", "z")]);
    const { result } = mount([casa, studio]);
    await waitFor(() => expect(words(result)).toEqual(["Studio: non trovata"]));
    expect(mocked.printerStatus).not.toHaveBeenCalled();
  });
});

describe("vicine: identità", () => {
  it("la rete non dice chi è, ma lo stato sì: un'altra vale come non trovata", async () => {
    mocked.discoverPrinters.mockResolvedValue([{ ...inNet("192.168.1.30", "b"), uuid: null }]);
    mocked.printerStatus.mockResolvedValue(idle("z"));
    const { result } = mount([casa, studio]);
    await waitFor(() => expect(mocked.printerStatus).toHaveBeenCalled());
    await waitFor(() => expect(words(result)).toEqual(["Studio: non trovata"]));
  });
});

describe("vicine: proposta", () => {
  it("prima una già conosciuta, se no la prima nuova, mai quella in uso", () => {
    const nuova = inNet("192.168.1.70", "n");
    const known = suggestPrinter([casa, studio], casa, [nuova, inNet("192.168.1.31", "b")]);
    expect(known).toMatchObject({ uuid: "b", label: "Studio", target: { host: "192.168.1.31" } });
    expect(suggestPrinter([casa, studio], casa, [nuova])).toMatchObject({ uuid: "n", target: { host: "192.168.1.70" } });
    expect(suggestPrinter([casa, studio], casa, [inNet("192.168.1.55", "a")])).toBeNull();
    expect(suggestPrinter([casa], casa, [])).toBeNull();
  });
});

describe("vicine: restando aperto", () => {
  it("una aggiunta si cerca subito, e appena letta a mano non è «non trovata»", async () => {
    mocked.discoverPrinters.mockResolvedValue([inNet("192.168.1.30", "b")]);
    const { result, rerender } = mount([casa, studio]);
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta"]));
    saveLastStatus("c", idle("c", { checkedAt: Date.now() }));
    rerender({ all: [casa, studio, marta], active: casa, open: true });
    await waitFor(() => expect(mocked.discoverPrinters).toHaveBeenCalledTimes(2));
    expect(words(result)).toEqual(["Studio: pronta", "Marta: pronta"]);
    // Lo stato di Marta si sapeva già: una sola lettura, quella dello Studio
    expect(mocked.printerStatus).toHaveBeenCalledTimes(1);
  });

  it("ogni minuto si guarda di nuovo, e chiuso l'elenco si smette", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { result, unmount } = mount([casa, studio]);
    await waitFor(() => expect(words(result)).toEqual(["Studio: non trovata"]));
    mocked.discoverPrinters.mockResolvedValue([inNet("192.168.1.30", "b")]);
    await act(() => vi.advanceTimersByTimeAsync(60_500));
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta"]));
    unmount();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(mocked.discoverPrinters).toHaveBeenCalledTimes(2);
  });
});

describe("vicine: quello che si sapeva", () => {
  it("riaperto entro il minuto, una che la rete non mostra più è «non trovata»", async () => {
    mocked.discoverPrinters.mockResolvedValue([inNet("192.168.1.30", "b")]);
    const { result, rerender } = mount([casa, studio]);
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta"]));
    rerender({ all: [casa, studio], active: casa, open: false });
    mocked.discoverPrinters.mockResolvedValue([]);
    rerender({ all: [casa, studio], active: casa, open: true });
    await waitFor(() => expect(words(result)).toEqual(["Studio: non trovata"]));
  });

  it("quella appena lasciata, che non risponde, non resta «pronta»", async () => {
    saveLastStatus("a", idle("a", { checkedAt: Date.now() }));
    const { result, rerender } = mount([casa, studio]);
    rerender({ all: [casa, studio], active: studio, open: true });
    await waitFor(() => expect(words(result)).toEqual(["Casa: non trovata"]));
  });

  it("aggiunta e subito usata, poi lasciata spenta, non resta «pronta»", async () => {
    const { result, rerender } = mount([casa]);
    saveLastStatus("b", idle("b", { checkedAt: Date.now() }));
    rerender({ all: [casa, studio], active: studio, open: false });
    rerender({ all: [casa, studio], active: casa, open: true });
    await waitFor(() => expect(words(result)).toEqual(["Studio: non trovata"]));
  });

  it("tolta e riaggiunta con l'indirizzo, è di nuovo appena collegata", async () => {
    const { result, rerender } = mount([casa, studio]);
    rerender({ all: [casa], active: casa, open: true });
    saveLastStatus("b", idle("b", { checkedAt: Date.now() }));
    rerender({ all: [casa, studio], active: casa, open: true });
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta"]));
  });

  it("vale la lettura più nuova, anche se fatta mentre era in uso", async () => {
    mocked.discoverPrinters.mockResolvedValue([inNet("192.168.1.30", "b")]);
    mocked.printerStatus.mockResolvedValue(idle("b", { state: "stopped", reasons: [{ keyword: "media-empty", severity: "error" }] }));
    const { result, rerender } = mount([casa, studio]);
    await waitFor(() => expect(words(result)).toEqual(["Studio: carta finita"]));
    rerender({ all: [casa, studio], active: studio, open: true });
    saveLastStatus("b", idle("b", { checkedAt: Date.now() + 5 }));
    rerender({ all: [casa, studio], active: casa, open: true });
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta"]));
  });

  it("restando aperto lo stato si chiede una volta sola, e di nuovo se ricompare", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const net = [inNet("192.168.1.30", "b")];
    mocked.discoverPrinters.mockResolvedValue(net);
    const { result, unmount } = mount([casa, studio]);
    await waitFor(() => expect(words(result)).toEqual(["Studio: pronta"]));
    await act(() => vi.advanceTimersByTimeAsync(125_000));
    expect(mocked.discoverPrinters.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(mocked.printerStatus).toHaveBeenCalledTimes(1);
    expect(words(result)).toEqual(["Studio: pronta"]);
    mocked.discoverPrinters.mockResolvedValue([]);
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(words(result)).toEqual(["Studio: non trovata"]);
    mocked.discoverPrinters.mockResolvedValue(net);
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(words(result)).toEqual(["Studio: pronta"]);
    expect(mocked.printerStatus).toHaveBeenCalledTimes(2);
    unmount();
  });
});

describe("vicine: la prossima", () => {
  it("prima una pronta, poi una in rete, per ultima una non trovata", () => {
    const n = (printer: SavedPrinter, state: "ready" | "online" | "missing") => ({ printer, state, word: "" });
    expect(nextPrinter([n(casa, "missing"), n(studio, "online"), n(marta, "ready")])).toBe(marta);
    expect(nextPrinter([n(casa, "missing"), n(studio, "online")])).toBe(studio);
    expect(nextPrinter([])).toBeNull();
  });
});
