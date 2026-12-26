// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../api";
import type { Capabilities } from "../api";
import { loadCapabilities, saveCapabilities, type SavedPrinter } from "./storage";
import { useCapabilities, type Answering } from "./useCapabilities";

vi.mock("../api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../api")>()), printerCapabilities: vi.fn() }));
const mocked = vi.mocked(api.printerCapabilities);
const a: SavedPrinter = { target: { host: "192.168.1.20" }, label: "A", uuid: "a" };
const b: SavedPrinter = { target: { host: "192.168.1.30" }, label: "B", uuid: "b" };
const caps = (defaultMedia: string) => ({ jpeg: true, defaultMedia }) as Capabilities;

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
});

describe("useCapabilities, cambio stampante", () => {
  it("subito quelle salvate della nuova; la risposta della vecchia arrivata dopo si scarta", async () => {
    saveCapabilities("b", caps("b-salvate"));
    let answer = (_: Capabilities) => {};
    mocked.mockImplementation((t) => (t.host === a.target.host ? new Promise((r) => (answer = r)) : Promise.resolve(caps("b-lette"))));
    const { result, rerender } = renderHook(({ p }) => useCapabilities(p), { initialProps: { p: a } });
    act(() => result.current.ensure());
    expect(result.current.loading).toBe(true);
    rerender({ p: b });
    expect(result.current).toMatchObject({ caps: caps("b-salvate"), loading: false });
    await act(async () => answer(caps("a-lette")));
    expect(result.current.caps).toEqual(caps("b-salvate"));
    expect(loadCapabilities("a")).toBeNull();
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.caps).toEqual(caps("b-lette")));
  });

  it("si ricordano solo quando si sa che ha risposto lei", async () => {
    mocked.mockResolvedValue(caps("lette"));
    const { result, rerender } = renderHook(({ who }) => useCapabilities(a, who), { initialProps: { who: "unknown" as Answering } });
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.caps).toEqual(caps("lette")));
    expect(loadCapabilities("a")).toBeNull();
    rerender({ who: "here" });
    expect(loadCapabilities("a")).toEqual(caps("lette"));
  });

  it("quelle di un'estranea allo stesso indirizzo si scartano, e poi si rileggono", async () => {
    saveCapabilities("a", caps("a-salvate"));
    mocked.mockResolvedValueOnce(caps("estranea"));
    const { result, rerender } = renderHook(({ who }) => useCapabilities(a, who), { initialProps: { who: "unknown" as Answering } });
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.caps).toEqual(caps("estranea")));
    rerender({ who: "stranger" });
    expect(result.current.caps).toEqual(caps("a-salvate"));
    act(() => result.current.ensure());
    expect(mocked).toHaveBeenCalledTimes(1);
    mocked.mockResolvedValue(caps("a-lette"));
    rerender({ who: "here" });
    expect(loadCapabilities("a")).toEqual(caps("a-salvate"));
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.caps).toEqual(caps("a-lette")));
    expect(loadCapabilities("a")).toEqual(caps("a-lette"));
  });

  it("un'estranea e niente di ricordato: lo dice; e dopo l'uscita non si scrive più niente", async () => {
    let answer = (_: Capabilities) => {};
    mocked.mockImplementation(() => new Promise((r) => (answer = r)));
    const { result, rerender, unmount } = renderHook(({ who }) => useCapabilities(a, who), { initialProps: { who: "stranger" as Answering } });
    expect(result.current).toMatchObject({ caps: null, error: { message: "A questo indirizzo c'è un'altra stampante." } });
    rerender({ who: "here" });
    act(() => result.current.ensure());
    unmount();
    await act(async () => answer(caps("tardi")));
    expect(loadCapabilities("a")).toBeNull();
  });
});
