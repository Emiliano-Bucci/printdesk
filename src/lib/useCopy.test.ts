// La fotocopia senza React: scansione temporanea, lettura, stampa.
import { describe, expect, it, vi } from "vitest";
import type { ArchiveEntry, DocumentFiles, ScannerCapabilities, ScanOutcome } from "../api";
import { scanErrorText } from "./scan";
import { runCopy } from "./useCopy";

// Contratto di runCopy (lo fissano questi test):
// - `runCopy(request, deps)` → Promise dell'esito;
// - `request`: { source: "platen" | "feeder", copies, color (true a colori, false in bianco e nero), preview };
// - `deps`: { caps, scan, read, print, open }:
//   - `caps`: le capacità dello scanner (ScannerCapabilities), da cui si sceglie la risoluzione: 300 dpi, o la più
//     vicina a 300 tra quelle della sorgente scelta, e a pari distanza la più alta;
//   - `scan(settings)`: ScanSettings { source, resolution, color: "color" | "gray" } → ScanOutcome, o rifiuta con il
//     CommandError;
//   - `read(id)`: come readEntry, { files, name } o il testo dell'errore;
//   - `print({ files, copies, color })`;
//   - `open(id, source)`: apre la scansione nell'editor ("Fammela vedere prima");
// - esito: { kind: "printed" } | { kind: "opened" } | { kind: "cancelled" } | { kind: "error"; text }.

type Request = Parameters<typeof runCopy>[0];
type Deps = Parameters<typeof runCopy>[1];

/** Lo scanner di prova: 300 dpi dal vetro e dall'alimentatore, a colori e in grigi */
const caps: ScannerCapabilities = {
  platen: { colorModes: ["Grayscale8", "RGB24"], resolutions: [200, 300, 600] },
  adf: { colorModes: ["Grayscale8", "RGB24"], resolutions: [200, 300] },
};

const entry = (pages: number): ArchiveEntry => ({
  id: "temp-1a2b",
  name: "Scansione",
  files: Array.from({ length: pages }, (_, i) => `pagina-${i + 1}.jpg`),
  format: "jpeg",
  pages,
  resolution: 300,
  color: "gray",
  createdAt: 0,
  bytes: 1000,
});

const jpegs = (pages: number) =>
  Array.from({ length: pages }, (_, i) => new File([`p${i + 1}`], `pagina-${i + 1}.jpg`, { type: "image/jpeg" }));

/** Dipendenze finte: la scansione dà `outcome` (o rifiuta), la lettura i file */
function fakes(outcome: ScanOutcome | { reject: unknown }, files: File[] = jpegs(outcome && "entry" in outcome ? outcome.entry.pages : 1), more: Partial<Deps> = {}) {
  const scan = vi.fn(async () => {
    if ("reject" in outcome) throw outcome.reject;
    return outcome;
  });
  const read = vi.fn(async (): Promise<DocumentFiles | string> => ({ files, name: "Scansione" }));
  const print = vi.fn();
  const open = vi.fn();
  const deps = { caps, scan, read, print, open, ...more } as unknown as Deps;
  return { deps, scan, read, print, open, files };
}

const request = (patch: Partial<Request> = {}): Request =>
  ({ source: "platen", copies: 1, color: true, preview: false, ...patch }) as Request;

describe("runCopy", () => {
  it("copia passa copie e colore alla stampa", async () => {
    const f = fakes({ entry: entry(1), incomplete: null });
    const result = await runCopy(request({ source: "platen", copies: 2, color: false }), f.deps);

    expect(f.scan).toHaveBeenCalledTimes(1);
    expect(f.scan).toHaveBeenCalledWith(expect.objectContaining({ source: "platen", color: "gray", resolution: 300 }));
    expect(f.read).toHaveBeenCalledTimes(1);
    expect(f.read).toHaveBeenCalledWith("temp-1a2b");
    expect(f.print).toHaveBeenCalledTimes(1);
    expect(f.print).toHaveBeenCalledWith(expect.objectContaining({ files: f.files, copies: 2, color: false }));
    // Prima la scansione, poi la lettura, poi la stampa
    expect(f.scan.mock.invocationCallOrder[0]).toBeLessThan(f.read.mock.invocationCallOrder[0]);
    expect(f.read.mock.invocationCallOrder[0]).toBeLessThan(f.print.mock.invocationCallOrder[0]);
    expect(f.open).not.toHaveBeenCalled();
    expect(result).toEqual({ kind: "printed" });
  });

  it("copia alimentatore tre pagine", async () => {
    const f = fakes({ entry: entry(3), incomplete: null });
    const result = await runCopy(request({ source: "feeder", copies: 1, color: true }), f.deps);

    expect(f.scan).toHaveBeenCalledTimes(1);
    expect(f.scan).toHaveBeenCalledWith(expect.objectContaining({ source: "feeder", color: "color", resolution: 300 }));
    expect(f.print).toHaveBeenCalledTimes(1);
    const sent = (f.print.mock.calls[0] as unknown as [{ files: File[] }])[0].files;
    expect(sent.map((file) => file.name)).toEqual(["pagina-1.jpg", "pagina-2.jpg", "pagina-3.jpg"]);
    expect(sent).toEqual(f.files);
    expect(f.print).toHaveBeenCalledWith(expect.objectContaining({ copies: 1, color: true }));
    expect(result).toEqual({ kind: "printed" });
  });

  it("copia errore di scansione non stampa", async () => {
    const error = { kind: "busy", message: "occupata" };
    const f = fakes({ reject: error });
    const result = await runCopy(request({ copies: 2 }), f.deps);

    expect(f.scan).toHaveBeenCalledTimes(1);
    expect(f.read).not.toHaveBeenCalled();
    expect(f.print).not.toHaveBeenCalled();
    expect(f.open).not.toHaveBeenCalled();
    const text = scanErrorText(error as Parameters<typeof scanErrorText>[0]);
    expect(text).toBeTruthy();
    expect(result).toEqual({ kind: "error", text });
  });

  it("copia scansione incompleta non stampa", async () => {
    const f = fakes({
      entry: entry(2),
      incomplete: { pages: 2, reason: "un foglio si è inceppato nell'alimentatore" },
    });
    const result = await runCopy(request({ source: "feeder", copies: 1 }), f.deps);

    expect(f.print).not.toHaveBeenCalled();
    expect(f.open).not.toHaveBeenCalled();
    expect(result).toMatchObject({ kind: "error" });
    const text = (result as { text?: unknown }).text;
    expect(typeof text).toBe("string");
    expect(text as string).toMatch(/^Scansione incompleta: /);
  });

  it("copia fammela vedere prima non stampa", async () => {
    const f = fakes({ entry: entry(1), incomplete: null });
    const result = await runCopy(request({ source: "platen", copies: 1, preview: true }), f.deps);

    expect(f.scan).toHaveBeenCalledTimes(1);
    expect(f.open).toHaveBeenCalledTimes(1);
    expect(f.open).toHaveBeenCalledWith("temp-1a2b", "platen");
    expect(f.read).not.toHaveBeenCalled();
    expect(f.print).not.toHaveBeenCalled();
    expect(result).toEqual({ kind: "opened" });
  });

  it("copia annullata non stampa", async () => {
    const f = fakes({ reject: { kind: "cancelled", message: "scansione annullata" } });
    const result = await runCopy(request({ copies: 2 }), f.deps);

    expect(f.read).not.toHaveBeenCalled();
    expect(f.print).not.toHaveBeenCalled();
    expect(f.open).not.toHaveBeenCalled();
    // Niente testo d'errore: chi ha annullato lo sa già
    expect(result).toEqual({ kind: "cancelled" });
  });

  it("copia risoluzione vicina a 300 dpi", async () => {
    const resolutionFor = async (source: "platen" | "feeder", scanner: ScannerCapabilities) => {
      const f = fakes({ entry: entry(1), incomplete: null }, jpegs(1), { caps: scanner } as Partial<Deps>);
      await runCopy(request({ source }), f.deps);
      expect(f.scan).toHaveBeenCalledTimes(1);
      return (f.scan.mock.calls[0] as unknown as [{ resolution: number }])[0].resolution;
    };
    const input = (resolutions: number[]) => ({ colorModes: ["Grayscale8", "RGB24"], resolutions });

    // 250 è a 50 da 300, 600 a 300: la più vicina
    expect(await resolutionFor("platen", { platen: input([250, 600]), adf: null })).toBe(250);
    // 200 e 400 sono tutte e due a 100: a pari distanza la più alta
    expect(await resolutionFor("platen", { platen: input([200, 400]), adf: null })).toBe(400);
    // Conta la sorgente scelta: il vetro ha 300, l'alimentatore no
    expect(await resolutionFor("feeder", { platen: input([300]), adf: input([250, 600]) })).toBe(250);
    expect(await resolutionFor("feeder", { platen: input([300]), adf: input([200, 400]) })).toBe(400);
    // Con 300 dpi si usa 300
    expect(await resolutionFor("feeder", { platen: input([200]), adf: input([100, 300, 1200]) })).toBe(300);
  });
});
