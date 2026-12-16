// @vitest-environment happy-dom
// Le immagini delle pagine: un disegno che non serve più si ferma, e ogni
// indirizzo creato si libera (quando arriva il nuovo, o allo smontaggio).
import { act, renderHook } from "@testing-library/react";
import { StrictMode, createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageDocument } from "./pages";
import { usePageImage, type PageImageRequest } from "./usePageImage";

const sheet = { widthHmm: 21000, heightHmm: 29700 };
let made: string[];
let revoked: string[];
let signals: AbortSignal[];

beforeEach(() => {
  made = [];
  revoked = [];
  signals = [];
  let n = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    const url = `blob:pagina-${++n}`;
    made.push(url);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void revoked.push(url));
});
afterEach(() => vi.restoreAllMocks());

/** Un documento che disegna subito, e tiene i segnali di ogni disegno */
const doc: PageDocument = {
  pages: 3,
  render: async (_n, _sheet, _look, signal) => {
    if (signal) signals.push(signal);
    return new Blob(["x"]);
  },
  measure: async () => sheet,
  release: () => {},
};

const strict = ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children);
const flush = () => act(async () => {});

describe("usePageImage", () => {
  it("la pagina nuova libera la vecchia quando arriva; smontando si libera l'ultima", async () => {
    const { result, rerender, unmount } = renderHook((p: PageImageRequest) => usePageImage(p), {
      initialProps: { doc, page: 1, sheet, look: {}, dpi: 72 },
    });
    await flush();
    expect(result.current).toBe("blob:pagina-1");
    rerender({ doc, page: 2, sheet, look: {}, dpi: 72 });
    await flush();
    expect(result.current).toBe("blob:pagina-2");
    expect(revoked).toEqual(["blob:pagina-1"]);
    unmount();
    expect(revoked).toEqual(["blob:pagina-1", "blob:pagina-2"]);
  });

  it("in StrictMode il primo disegno si ferma, e nessun indirizzo resta appeso", async () => {
    const { result, unmount } = renderHook(() => usePageImage({ doc, page: 1, sheet, look: {}, dpi: 72 }), { wrapper: strict });
    await flush();
    // Solo l'ultimo disegno è ancora vivo
    expect(signals[signals.length - 1]?.aborted).toBe(false);
    expect(signals.slice(0, -1).every((sig) => sig.aborted)).toBe(true);
    expect(result.current).toBe(made[made.length - 1]);
    unmount();
    expect([...revoked].sort()).toEqual([...made].sort());
  });

  it("il documento chiuso toglie l'immagine e la libera", async () => {
    const { result, rerender } = renderHook((p: PageImageRequest) => usePageImage(p), {
      initialProps: { doc, page: 1, sheet, look: {}, dpi: 72 } as PageImageRequest,
    });
    await flush();
    rerender({ doc: null, page: 1, sheet, look: {}, dpi: 72 });
    await flush();
    expect(result.current).toBeNull();
    expect(revoked).toEqual(made);
  });
});
