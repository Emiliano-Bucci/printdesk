// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe as suite, expect, it, vi } from "vitest";
import * as pages from "./pages";
import { usePrintDraft } from "./usePrintDraft";

vi.mock("./pages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./pages")>()),
  openDocuments: vi.fn(),
  pageImage: vi.fn(),
}));
const mocked = vi.mocked(pages);

beforeEach(() => {
  mocked.openDocuments.mockResolvedValue({ pages: 4, measure: async () => ({ widthHmm: 21000, heightHmm: 29700 }), release: () => {} } as unknown as pages.PageDocument);
  mocked.pageImage.mockReset();
  mocked.pageImage.mockImplementation(async (_doc, n) => ({ jpeg: new Blob([String(n)]) }) as unknown as Awaited<ReturnType<typeof pages.pageImage>>);
});

suite("pageJpegs", () => {
  async function opened() {
    const { result } = renderHook(() => usePrintDraft({ enabled: true }));
    act(() => result.current.choose(new File(["x"], "a.pdf")));
    await waitFor(() => expect(result.current.pages).toBe(4));
    return result;
  }
  const text = (blobs: Blob[]) => Promise.all(blobs.map((b) => b.text()));

  it("senza un elenco, tutte le pagine nell'ordine del documento", async () => {
    const draft = await opened();
    expect(await text(await draft.current.pageJpegs())).toEqual(["1", "2", "3", "4"]);
  });

  it("con un elenco disegna solo quelle, nel suo ordine: le pagine eliminate non si disegnano", async () => {
    const draft = await opened();
    expect(await text(await draft.current.pageJpegs({ only: [4, 1] }))).toEqual(["4", "1"]);
    expect(mocked.pageImage.mock.calls.map(([, n]) => n)).toEqual([4, 1]);
  });

  it("una pagina girata esce girata al suo posto nell'elenco; girata ed eliminata non si disegna", async () => {
    const draft = await opened();
    const sheet = { widthHmm: 21000, heightHmm: 29700 };
    await draft.current.pageJpegs({ only: [4, 1], turns: { 1: 2, 3: 1 }, sheet });
    expect(mocked.pageImage.mock.calls.map(([, n, , turn]) => [n, turn])).toEqual([[4, 0], [1, 2]]);
  });
});
