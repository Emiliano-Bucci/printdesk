// @vitest-environment happy-dom
// Il salvataggio automatico del foglio: quando parte, uno alla volta, cosa manda e cosa succede se non riesce.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe as suite, expect, it, vi } from "vitest";
import * as api from "../api";
import { composeSheet } from "./composeSheet";
import type { Composition } from "./composition";
import type { CompositionState, OpenSource } from "./useComposition";
import { SAVE_DELAY_MS, UNTITLED, useSavedSheets } from "./useSavedSheets";

vi.mock("../api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../api")>()), saveComposition: vi.fn() }));
vi.mock("./composeSheet", () => ({ composeSheet: vi.fn(async () => new Blob(["jpeg"])) }));
const draw = vi.mocked(composeSheet);
const save = vi.mocked(api.saveComposition);

/** Un foglio con gli elementi che vengono da questi file */
const comp = (...from: string[]): Composition => ({
  paper: { media: "iso_a4_210x297mm", width: 210, height: 297 },
  landscape: false,
  sheets: [{ id: "f", elements: from.map((source, i) => ({ id: `e${i}`, kind: "page", source, page: 1, cx: 9, cy: 9, width: 9, height: 9, angle: 0 })) }],
});
const source = (name: string) => ({ file: new File(["x"], name), doc: { release: vi.fn() } }) as unknown as OpenSource;
const sources = new Map([["a", source("a.png")], ["b", source("b.png")]]);
const entry = (id: string, name = UNTITLED) => ({ id, name, kind: "composition", pages: 1 }) as api.ArchiveEntry;
const work = { sources, load: vi.fn(), clear: vi.fn(), adjust: vi.fn() };
const add = vi.fn();
const missing = { kind: "not-found", message: "non c'è" };

type Props = { composition: Composition; busy?: boolean; entries?: api.ArchiveEntry[] };
const open = (first: Props) =>
  renderHook(
    ({ composition, busy = false, entries = [] }: Props) => useSavedSheets({ ...work, composition, busy } as unknown as CompositionState, { entries, add }),
    { initialProps: first },
  );
const wait = (ms = SAVE_DELAY_MS) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Il salvataggio numero `n`: id, file e file già salvati */
const sent = (n: number) => {
  const [draft, saved] = save.mock.calls[n];
  return { id: draft.id, files: draft.sources.map((s) => s.id), saved: [...(saved ?? [])] };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  save.mockReset();
  save.mockImplementation(async (draft) => entry(draft.id ?? "1"));
});
afterEach(() => vi.useRealTimers());

suite("foglio: salvataggio automatico", () => {
  it("un foglio mai riempito non si salva, nemmeno chiudendo", async () => {
    const { result, rerender } = open({ composition: comp() });
    rerender({ composition: comp() });
    await wait();
    expect(await act(() => result.current.flush())).toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(result.current.status).toBe("new");
  });

  it("le modifiche di fila si salvano insieme, poi con l'id e senza rimandare i file", async () => {
    const { result, rerender } = open({ composition: comp("a") });
    await wait(SAVE_DELAY_MS - 100);
    rerender({ composition: comp("a", "a") });
    expect(result.current.status).toBe("pending");
    await wait(100);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe("saved");
    rerender({ composition: comp("a", "b") });
    await wait();
    expect([sent(0), sent(1)]).toEqual([
      { id: undefined, files: ["a"], saved: [] },
      { id: "1", files: ["a", "b"], saved: ["a"] },
    ]);
    // Svuotato dopo averlo salvato: vale anche quello
    rerender({ composition: comp() });
    await wait();
    expect(sent(2)).toEqual({ id: "1", files: [], saved: ["a", "b"] });
    expect(add).toHaveBeenCalledTimes(3);
  });

  it("durante un gesto aspetta la fine", async () => {
    const { rerender } = open({ composition: comp("a"), busy: true });
    await wait(5000);
    expect(save).not.toHaveBeenCalled();
    rerender({ composition: comp("a"), busy: false });
    await wait();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("uno alla volta: quello che cambia intanto si salva dopo, con lo stesso id", async () => {
    let finish = () => {};
    save.mockImplementationOnce(() => new Promise((done) => (finish = () => done(entry("1")))));
    const { result, rerender } = open({ composition: comp("a") });
    await wait();
    rerender({ composition: comp("b") });
    await wait(3000);
    expect(save).toHaveBeenCalledTimes(1);
    let flushed: Promise<boolean>;
    act(() => void (flushed = result.current.flush()));
    await act(async () => finish());
    expect(await act(() => flushed)).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
    expect(sent(1)).toEqual({ id: "1", files: ["b"], saved: ["a"] });
    expect(result.current.status).toBe("saved");
  });

  it("non riuscito: lo dice, e riprova alla modifica dopo", async () => {
    save.mockRejectedValueOnce({ kind: "archive", message: "disco pieno" });
    const { result, rerender } = open({ composition: comp("a") });
    await wait();
    expect(result.current).toMatchObject({ status: "failed", error: "Il motivo: disco pieno." });
    await wait(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    rerender({ composition: comp("a", "b") });
    await wait();
    expect(result.current).toMatchObject({ status: "saved", error: null });
  });

  it("eliminato da Documenti mentre era aperto, si salva come nuovo con tutti i file", async () => {
    const { rerender } = open({ composition: comp("a") });
    await wait();
    save.mockRejectedValueOnce(missing).mockResolvedValueOnce(entry("2"));
    rerender({ composition: comp("a", "b") });
    await wait();
    expect(sent(2)).toEqual({ id: undefined, files: ["a", "b"], saved: [] });
    rerender({ composition: comp("a") });
    await wait();
    expect(sent(3).id).toBe("2");
  });

  it("lasciandolo salva subito, senza aspettare; se non riesce dice di no", async () => {
    const { result, rerender } = open({ composition: comp("a") });
    expect(await act(() => result.current.flush())).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    save.mockRejectedValueOnce({ kind: "archive", message: "disco pieno" });
    rerender({ composition: comp("b") });
    expect(await act(() => result.current.flush())).toBe(false);
    expect(result.current.status).toBe("failed");
    expect(await act(() => result.current.flush())).toBe(true);
    // Il timer della modifica non salva una seconda volta
    await wait(5000);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("chiuso con un salvataggio in corso, il foglio dopo è un documento suo", async () => {
    let finish = () => {};
    save.mockImplementationOnce(() => new Promise((done) => (finish = () => done(entry("1")))));
    const { result, rerender } = open({ composition: comp("a") });
    await wait();
    act(() => result.current.close());
    rerender({ composition: comp("b") });
    await act(async () => finish());
    expect(result.current.status).toBe("pending");
    await wait();
    expect(sent(1)).toEqual({ id: undefined, files: ["b"], saved: [] });
    expect(add).toHaveBeenCalledTimes(2);
  });

  it("la carta adattata aprendolo non si salva da sola, ma con la prima modifica sì", async () => {
    const opened = comp("a");
    const { result, rerender } = open({ composition: comp() });
    act(() => result.current.load({ id: "7", name: "Inviti", composition: opened, sources: new Map([["a", sources.get("a")!]]) }));
    rerender({ composition: opened });
    act(() => result.current.adapt((c) => ({ ...c, landscape: true })));
    const adapted = work.adjust.mock.calls[0][0](opened);
    expect(adapted.landscape).toBe(true);
    rerender({ composition: adapted });
    await wait();
    expect(result.current.status).toBe("saved");
    expect(save).not.toHaveBeenCalled();
    rerender({ composition: { ...adapted, sheets: comp("a", "a").sheets } });
    await wait();
    expect(save.mock.calls[0][0].composition.landscape).toBe(true);
  });

  it("la miniatura si ridisegna solo se cambia il primo foglio, o se non era venuta", async () => {
    const first = comp("a");
    draw.mockRejectedValueOnce(new Error("foto illeggibile"));
    const { rerender } = open({ composition: first });
    await wait();
    // Quella vera e il foglio bianco al suo posto
    expect(draw).toHaveBeenCalledTimes(2);
    rerender({ composition: { ...first, sheets: [first.sheets[0], comp("b").sheets[0]] } });
    await wait();
    expect(draw).toHaveBeenCalledTimes(3);
    rerender({ composition: { ...first, sheets: [first.sheets[0], comp().sheets[0]] } });
    await wait();
    expect(draw).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("riaperto non si risalva finché non cambia, e il nome è quello di Documenti", async () => {
    const opened = comp("a");
    const { result, rerender } = open({ composition: comp() });
    act(() => result.current.load({ id: "7", name: "Inviti", composition: opened, sources: new Map([["a", sources.get("a")!]]) }));
    expect(work.load).toHaveBeenCalledOnce();
    rerender({ composition: opened });
    await wait();
    expect(save).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ status: "saved", name: "Inviti" });
    rerender({ composition: comp("a", "b"), entries: [entry("7", "Biglietti")] });
    expect(result.current.name).toBe("Biglietti");
    await wait();
    expect(sent(0)).toEqual({ id: "7", files: ["a", "b"], saved: ["a"] });
    // Lasciato, il prossimo è un documento nuovo
    act(() => result.current.close());
    rerender({ composition: comp("b") });
    await wait();
    expect(sent(1).id).toBeUndefined();
    expect(work.clear).toHaveBeenCalledOnce();
  });

  it("eliminato: finisce il salvataggio in corso, dà il suo id e non si risalva", async () => {
    let answer = (_: api.ArchiveEntry) => {};
    save.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const { result, rerender } = open({ composition: comp("a") });
    await wait();
    expect(save).toHaveBeenCalledTimes(1);
    let doc: unknown;
    await act(async () => {
      const discarded = result.current.discard(() => true).then((d) => (doc = d));
      answer(entry("1", "Foglio 1"));
      await discarded;
    });
    expect(doc).toEqual({ id: "1", name: "Foglio 1" });
    expect(work.clear).toHaveBeenCalledTimes(1);
    rerender({ composition: comp() });
    await wait(SAVE_DELAY_MS * 5);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("eliminato: se le ultime modifiche non si salvano, o intanto non si può più, il foglio resta aperto", async () => {
    const { result, rerender } = open({ composition: comp("a") });
    await wait();
    expect(await act(() => result.current.discard(() => false))).toBeNull();
    expect(work.clear).not.toHaveBeenCalled();
    save.mockRejectedValue({ kind: "internal", message: "disco pieno" });
    rerender({ composition: comp("a", "b") });
    expect(await act(() => result.current.discard(() => true))).toBeNull();
    expect(work.clear).not.toHaveBeenCalled();
    expect(result.current.status).toBe("failed");
  });

  it("eliminato: mai salvato e non ci si riesce, il foglio resta aperto", async () => {
    save.mockRejectedValue({ kind: "internal", message: "disco pieno" });
    const { result } = open({ composition: comp("a") });
    expect(await act(() => result.current.discard(() => true))).toBeNull();
    expect(work.clear).not.toHaveBeenCalled();
    expect(result.current.status).toBe("failed");
  });
});
