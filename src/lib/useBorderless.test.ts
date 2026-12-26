// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../api";
import type { SavedPrinter } from "./storage";
import { useBorderless } from "./useBorderless";

vi.mock("../api", async (original) => ({ ...(await original<typeof api>()), printerBorderless: vi.fn() }));
const ask = vi.mocked(api.printerBorderless);

const photo: api.BorderlessMedia = { keyword: "om_small-photo_100x150mm", widthHmm: 10000, heightHmm: 15000, mediaTypes: null };

const at = (host: string, uuid = "u1"): SavedPrinter => ({ target: { host }, label: "OfficeJet 3833", uuid });

beforeEach(() => {
  ask.mockReset();
  ask.mockResolvedValue([photo]);
});

describe("useBorderless", () => {
  it("chiede una volta sola per indirizzo, e di nuovo a un indirizzo nuovo", async () => {
    const { result, rerender } = renderHook(({ host }) => useBorderless(at(host)), { initialProps: { host: "192.0.2.10" } });
    expect(result.current).toMatchObject({ media: [], loading: false });
    act(() => result.current.ensure());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.media).toEqual([photo]));
    act(() => result.current.ensure());
    // Lo stesso indirizzo scritto in un altro modo
    rerender({ host: "192.0.2.10 " });
    act(() => result.current.ensure());
    expect(ask).toHaveBeenCalledTimes(1);

    // La stampante ritrovata altrove: le carte di prima non valgono più
    rerender({ host: "192.0.2.11" });
    expect(result.current.media).toEqual([]);
    act(() => result.current.ensure());
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask).toHaveBeenLastCalledWith({ host: "192.0.2.11" });
    await waitFor(() => expect(result.current).toMatchObject({ media: [photo], loading: false }));
  });

  it("se la richiesta fallisce resta spento, e si può chiedere di nuovo", async () => {
    ask.mockRejectedValueOnce(new Error("tempo scaduto"));
    const { result } = renderHook(() => useBorderless(at("192.0.2.10")));
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ media: [], failed: true });
    // Il fallimento non resta qui per sempre (Rust lo ricorda per qualche minuto)
    act(() => result.current.ensure());
    expect(ask).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(result.current).toMatchObject({ media: [photo], loading: false, failed: false }));
  });

  it("una risposta del vecchio indirizzo arrivata tardi si ignora", async () => {
    let answer: (m: api.BorderlessMedia[]) => void = () => {};
    ask.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const { result, rerender } = renderHook(({ host }) => useBorderless(at(host)), { initialProps: { host: "192.0.2.10" } });
    act(() => result.current.ensure());
    rerender({ host: "192.0.2.11" });
    ask.mockReturnValueOnce(new Promise(() => {}));
    act(() => result.current.ensure());
    await act(async () => answer([photo]));
    expect(result.current).toMatchObject({ media: [], loading: true });
  });

  it("cambio stampante: allo stesso indirizzo, le carte di una non valgono per l'altra", async () => {
    const { result, rerender } = renderHook(({ p }) => useBorderless(p), { initialProps: { p: at("192.0.2.10") } });
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.media).toEqual([photo]));
    ask.mockResolvedValue([]);
    rerender({ p: at("192.0.2.10", "u2") });
    expect(result.current).toMatchObject({ media: [], printer: "u2" });
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current).toMatchObject({ media: [], loading: false }));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("a un'estranea non si chiede, e tornata la sua si rilegge", async () => {
    const { result, rerender } = renderHook(({ stranger }) => useBorderless(at("192.0.2.10"), stranger), { initialProps: { stranger: false } });
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.media).toEqual([photo]));
    rerender({ stranger: true });
    expect(result.current).toMatchObject({ media: [], read: true, failed: true });
    act(() => result.current.ensure());
    expect(ask).toHaveBeenCalledTimes(1);
    rerender({ stranger: false });
    act(() => result.current.ensure());
    await waitFor(() => expect(result.current.media).toEqual([photo]));
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
