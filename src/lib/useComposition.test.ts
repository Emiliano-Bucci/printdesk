// @vitest-environment happy-dom
// I file aperti per il foglio da comporre: si chiudono quando non servono più, una volta sola.
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe as suite, expect, it, vi } from "vitest";
import * as pages from "./pages";
import { useComposition } from "./useComposition";

vi.mock("./pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("./pages")>()), openFiles: vi.fn() }));
const openFiles = vi.mocked(pages.openFiles);

const AREA = () => ({ x: 3, y: 3, width: 204, height: 291 });
/** Quante volte si è chiuso ogni file, per nome */
let closed: Record<string, number>;
/** "tre.pdf" ha 3 pagine, gli altri una */
const docOf = (f: File) =>
  ({
    pages: f.name === "tre.pdf" ? 3 : 1,
    measure: async () => ({ widthHmm: 21000, heightHmm: 29700 }),
    release: () => (closed[f.name] = (closed[f.name] ?? 0) + 1),
  }) as unknown as pages.FileDocument;
const file = (name: string) => new File(["x"], name);

beforeEach(() => {
  closed = {};
  openFiles.mockReset();
  openFiles.mockImplementation(async (files) => files.map(docOf));
});

async function asked(names: string[]) {
  const hook = renderHook(() => useComposition());
  act(() => hook.result.current.addFiles(names.map(file), AREA));
  await waitFor(() => expect(hook.result.current.asking).not.toBeNull());
  return hook;
}

suite("composizione: i file aperti", () => {
  it("annullata la scelta delle pagine si chiudono, e si può riaprire", async () => {
    const { result, unmount } = await asked(["tre.pdf", "una.png"]);
    act(() => result.current.cancelAsked());
    expect(closed).toEqual({ "tre.pdf": 1, "una.png": 1 });
    expect(result.current.sheet.elements).toHaveLength(0);
    act(() => result.current.addFiles([file("altra.png")], AREA));
    await waitFor(() => expect(result.current.sheet.elements).toHaveLength(1));
    unmount();
    expect(closed).toEqual({ "tre.pdf": 1, "una.png": 1, "altra.png": 1 });
  });

  it("si chiude solo il file di cui non si usa nessuna pagina", async () => {
    const { result, unmount } = await asked(["tre.pdf", "una.png"]);
    act(() => result.current.placeAsked([0, 2], "together", AREA));
    expect(closed).toEqual({ "una.png": 1 });
    expect(result.current.sheet.elements.map((e) => e.page)).toEqual([1, 3]);
    unmount();
    expect(closed).toEqual({ "tre.pdf": 1, "una.png": 1 });
  });

  it("lasciato il foglio si chiudono tutti, e ne resta uno vuoto senza storia", async () => {
    const { result, unmount } = await asked(["tre.pdf", "una.png"]);
    act(() => result.current.placeAsked([0, 3], "each", AREA));
    expect(result.current.composition.sheets).toHaveLength(2);
    act(() => result.current.addFiles([file("tre.pdf")], AREA));
    await waitFor(() => expect(result.current.asking).not.toBeNull());
    act(() => result.current.clear());
    expect(closed).toEqual({ "tre.pdf": 2, "una.png": 1 });
    expect(result.current).toMatchObject({ asking: null, opening: false, undo: null, redo: null, chosen: null });
    expect(result.current.composition.sheets).toHaveLength(1);
    expect(result.current.sheet.elements).toHaveLength(0);
    // Si ricomincia: il foglio vuoto prende un file come il primo
    act(() => result.current.addFiles([file("altra.png")], AREA));
    await waitFor(() => expect(result.current.sheet.elements).toHaveLength(1));
    unmount();
    expect(closed).toEqual({ "tre.pdf": 2, "una.png": 1, "altra.png": 1 });
  });

  it("chiusa la schermata con la scelta aperta, si chiudono", async () => {
    const { unmount } = await asked(["tre.pdf"]);
    unmount();
    expect(closed).toEqual({ "tre.pdf": 1 });
  });

  it("chiusa la schermata mentre si aprono, si chiudono appena aperti", async () => {
    let ready = () => {};
    openFiles.mockImplementation((files) => new Promise((resolve) => (ready = () => resolve(files.map(docOf)))));
    const { result, unmount } = renderHook(() => useComposition());
    act(() => result.current.addFiles([file("una.png")], AREA));
    await waitFor(() => expect(openFiles).toHaveBeenCalled());
    unmount();
    ready();
    await waitFor(() => expect(closed).toEqual({ "una.png": 1 }));
  });

  it("se i fogli diventano troppi si dice, il foglio resta com'era e i file si chiudono", async () => {
    const { result } = await asked(["tre.pdf"]);
    act(() => {
      for (let i = 0; i < 98; i++) result.current.addSheet();
    });
    act(() => result.current.placeAsked([0, 1, 2], "each", AREA));
    expect(result.current.error).toContain("troppi fogli");
    expect(result.current.composition.sheets).toHaveLength(99);
    expect(closed).toEqual({ "tre.pdf": 1 });
  });
});
