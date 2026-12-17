// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe as suite, expect, it, vi } from "vitest";
import type { ArchiveEntry, Endpoint, ScannerCapabilities, ScanOutcome } from "../api";
import * as api from "../api";
import type { SavedPrinter } from "./storage";
import { useArchive } from "./useArchive";
import { useScanner } from "./useScanner";

vi.mock("../api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api")>();
  return {
    // asCommandError, i confronti degli indirizzi e i tipi restano veri; i comandi Tauri sono finti
    asCommandError: real.asCommandError,
    ESCL: real.ESCL,
    sameEndpoint: real.sameEndpoint,
    cancelScan: vi.fn(),
    deleteScan: vi.fn(),
    findScanner: vi.fn(),
    // L'archivio legge scansioni e stampe insieme (list_documents, T3)
    listDocuments: vi.fn(),
    listScans: vi.fn(),
    openScan: vi.fn(),
    revealScan: vi.fn(),
    scannerCapabilities: vi.fn(),
    startScan: vi.fn(),
  };
});

const mocked = vi.mocked(api);

const caps: ScannerCapabilities = {
  platen: { colorModes: ["Grayscale8", "RGB24"], resolutions: [200, 300, 600] },
  adf: null,
};
const printerAt = (host: string): SavedPrinter => ({ target: { host }, label: "OfficeJet 3833", uuid: "u1" });
const escl = (host: string): Endpoint => ({ host, port: 8080, path: "/eSCL" });
const entry: ArchiveEntry = {
  id: "a1",
  name: "Scansione",
  files: ["Scansione.pdf"],
  format: "pdf",
  pages: 1,
  resolution: 300,
  color: "color",
  createdAt: 0,
  bytes: 1000,
};

/** Una promessa da risolvere o rifiutare a mano, per controllare l'ordine */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(host = "192.168.1.20") {
  const onSaved = vi.fn();
  const hook = renderHook(({ printer }) => useScanner(printer, onSaved), {
    initialProps: { printer: printerAt(host) },
  });
  return { ...hook, onSaved };
}

/** Scanner trovato e capacità lette: si può scansionare */
async function ready(host = "192.168.1.20") {
  mocked.findScanner.mockResolvedValue({ target: escl(host) });
  mocked.scannerCapabilities.mockResolvedValue(caps);
  const s = setup(host);
  act(() => s.result.current.ensureLoaded());
  await waitFor(() => expect(s.result.current.target).toEqual(escl(host)));
  return s;
}

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  mocked.cancelScan.mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

suite("scanner ricordato", () => {
  it("se sta all'indirizzo della stampante si usa senza cercarlo", async () => {
    localStorage.setItem("printdesk.scanner", JSON.stringify({ target: escl("192.168.1.20"), caps }));
    mocked.scannerCapabilities.mockResolvedValue(caps);
    const { result } = setup();
    expect(result.current.target).toEqual(escl("192.168.1.20"));

    await act(() => result.current.reload());
    expect(mocked.findScanner).not.toHaveBeenCalled();
  });

  it("se sta a un altro indirizzo si scarta e si cerca di nuovo", async () => {
    localStorage.setItem("printdesk.scanner", JSON.stringify({ target: escl("192.168.1.99"), caps }));
    mocked.findScanner.mockResolvedValue({ target: escl("192.168.1.20") });
    mocked.scannerCapabilities.mockResolvedValue(caps);
    const { result } = setup();
    expect(result.current.target).toBeNull();
    expect(result.current.caps).toBeNull();

    await act(() => result.current.reload());
    expect(mocked.scannerCapabilities).not.toHaveBeenCalledWith(escl("192.168.1.99"));
    expect(result.current.target).toEqual(escl("192.168.1.20"));
  });
});

suite("cambio di stampante", () => {
  it("dopo la prima ricerca, un IP nuovo fa cercare di nuovo lo scanner", async () => {
    const { result, rerender } = await ready("192.168.1.20");
    mocked.findScanner.mockResolvedValue({ target: escl("192.168.1.30") });

    rerender({ printer: printerAt("192.168.1.30") });
    await waitFor(() => expect(result.current.target).toEqual(escl("192.168.1.30")));
    expect(mocked.findScanner).toHaveBeenLastCalledWith({ host: "192.168.1.30" });
    expect(result.current.finding).toBe(false);
  });

  it("la risposta della ricerca di prima arriva tardi e si scarta", async () => {
    const old = deferred<{ target: Endpoint }>();
    mocked.findScanner.mockReturnValueOnce(old.promise).mockResolvedValueOnce({ target: escl("192.168.1.30") });
    mocked.scannerCapabilities.mockResolvedValue(caps);
    const { result, rerender } = setup("192.168.1.20");
    act(() => result.current.ensureLoaded());

    rerender({ printer: printerAt("192.168.1.30") });
    await waitFor(() => expect(result.current.target).toEqual(escl("192.168.1.30")));
    await act(async () => old.resolve({ target: escl("192.168.1.20") }));
    expect(result.current.target).toEqual(escl("192.168.1.30"));
  });

  it("prima della schermata Scansione non cerca niente", () => {
    const { rerender } = setup("192.168.1.20");
    rerender({ printer: printerAt("192.168.1.30") });
    expect(mocked.findScanner).not.toHaveBeenCalled();
  });

  it("toglie l'esito di prima", async () => {
    const { result, rerender } = await ready();
    act(() => result.current.report("Non riesco ad aprire il file"));
    expect(result.current.message).not.toBeNull();

    rerender({ printer: printerAt("192.168.1.30") });
    expect(result.current.message).toBeNull();
  });
});

suite("annulla", () => {
  it("chiede di fermare la scansione e lo dice", async () => {
    const { result } = await ready();
    const scan = deferred<ScanOutcome>();
    mocked.startScan.mockReturnValue(scan.promise);
    act(() => void result.current.start());

    act(() => result.current.cancel());
    expect(result.current.cancelling).toBe(true);
    expect(mocked.cancelScan).toHaveBeenCalledTimes(1);

    await act(async () => scan.reject({ kind: "cancelled", message: "scansione annullata" }));
    expect(result.current.phase).toBeNull();
    expect(result.current.cancelling).toBe(false);
    expect(result.current.message).toEqual({ tone: "info", text: "Scansione annullata." });
  });

  it("senza scansione in corso non fa niente", async () => {
    const { result } = await ready();
    act(() => result.current.cancel());
    expect(mocked.cancelScan).not.toHaveBeenCalled();
    expect(result.current.cancelling).toBe(false);
  });

  it("chiudendo l'app a metà la scansione si ferma", async () => {
    const { result, unmount } = await ready();
    mocked.startScan.mockReturnValue(new Promise(() => {}));
    act(() => void result.current.start());
    unmount();
    expect(mocked.cancelScan).toHaveBeenCalledTimes(1);
  });
});

suite("messaggi", () => {
  it("scansione salvata: va nell'archivio e lo dice", async () => {
    const { result, onSaved } = await ready();
    mocked.startScan.mockResolvedValue({ entry, incomplete: null });
    await act(() => result.current.start());
    expect(onSaved).toHaveBeenCalledWith(entry);
    expect(result.current.message).toEqual({ tone: "info", text: "Salvata nell'archivio: Scansione.pdf." });
  });

  it("scansione incompleta: le pagine arrivate vanno nell'archivio, con un avviso", async () => {
    const { result, onSaved } = await ready();
    mocked.startScan.mockResolvedValue({
      entry,
      incomplete: { pages: 1, reason: "foglio inceppato nell'alimentatore" },
    });
    await act(() => result.current.start());
    expect(onSaved).toHaveBeenCalledWith(entry);
    expect(result.current.message).toEqual({
      tone: "error",
      text: "Scansione incompleta: foglio inceppato nell'alimentatore. Ho salvato 1 pagina.",
    });
  });

  it("scansione incompleta con più pagine: plurale", async () => {
    const { result, onSaved } = await ready();
    mocked.startScan.mockResolvedValue({
      entry,
      incomplete: { pages: 3, reason: "lo scanner si è fermato." },
    });
    await act(() => result.current.start());
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(result.current.message?.text).toBe("Scansione incompleta: lo scanner si è fermato. Ho salvato 3 pagine.");
  });

  it("un errore della scansione è un messaggio d'errore", async () => {
    const { result } = await ready();
    mocked.startScan.mockRejectedValue({ kind: "busy", message: "occupata" });
    await act(() => result.current.start());
    expect(result.current.message?.tone).toBe("error");
    expect(result.current.message?.text).toContain("occupata");
  });

  it("cambiare un'impostazione toglie l'esito di prima", async () => {
    const { result } = await ready();
    mocked.startScan.mockRejectedValue({ kind: "busy", message: "occupata" });
    await act(() => result.current.start());

    act(() => result.current.change({ color: "gray" }));
    expect(result.current.message).toBeNull();
    expect(result.current.settings.color).toBe("gray");
  });

  it("report mette e toglie un errore", async () => {
    const { result } = await ready();
    act(() => result.current.report("Non riesco ad aprire il file: sparito."));
    expect(result.current.message).toEqual({ tone: "error", text: "Non riesco ad aprire il file: sparito." });
    act(() => result.current.report(null));
    expect(result.current.message).toBeNull();
  });

  it("gli errori dell'archivio restano nell'archivio", async () => {
    mocked.listDocuments.mockRejectedValueOnce({ kind: "archive", message: "cartella illeggibile" });
    const archive = renderHook(() => useArchive());
    await waitFor(() => expect(archive.result.current.message).toBe("Non riesco a leggere l'archivio: cartella illeggibile."));
    expect(archive.result.current.entries).toEqual([]);

    // Riaprendo l'Archivio si rilegge e l'errore sparisce
    mocked.listDocuments.mockResolvedValueOnce([entry]);
    await act(() => archive.result.current.refresh());
    expect(archive.result.current.message).toBeNull();
    expect(archive.result.current.entries).toEqual([entry]);
  });
});

// Contratto di scanTemp (lo fissa questo test): `scanTemp(settings)` fa una scansione temporanea con `startScan(...,
// { ..., keep: "temp" }, ...)` e si risolve con il suo ScanOutcome (o rifiuta con il CommandError), senza archiviarla.
suite("scansione temporanea", () => {
  it("scansione temporanea non va in archivio", async () => {
    mocked.findScanner.mockResolvedValue({ target: escl("192.168.1.20") });
    mocked.scannerCapabilities.mockResolvedValue(caps);
    const onSaved = vi.fn();
    const onScanned = vi.fn();
    const { result } = renderHook(() => useScanner(printerAt("192.168.1.20"), onSaved, onScanned));
    act(() => result.current.ensureLoaded());
    await waitFor(() => expect(result.current.target).toEqual(escl("192.168.1.20")));

    const temp: ArchiveEntry = { ...entry, id: "temp-1a2b", files: ["pagina-1.jpg"], format: "jpeg", color: "gray" };
    const outcome: ScanOutcome = { entry: temp, incomplete: null };
    const scan = deferred<ScanOutcome>();
    mocked.startScan.mockReturnValue(scan.promise);
    const settings = { source: "platen" as const, resolution: 300, color: "gray" as const };

    let done!: Promise<ScanOutcome>;
    act(() => {
      done = result.current.scanTemp(settings);
    });
    expect(mocked.startScan).toHaveBeenCalledTimes(1);
    expect(mocked.startScan).toHaveBeenCalledWith(
      escl("192.168.1.20"),
      expect.objectContaining({ settings, keep: "temp" }),
      expect.any(Function),
    );
    // Durante la scansione la fase c'è, e segue gli eventi
    expect(result.current.phase).not.toBeNull();
    const onEvent = mocked.startScan.mock.calls[0][2];
    act(() => onEvent({ event: "scanning", page: 1 }));
    expect(result.current.phase).not.toBeNull();

    await act(async () => scan.resolve(outcome));
    await expect(done).resolves.toEqual(outcome);
    expect(result.current.phase).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(onScanned).not.toHaveBeenCalled();
  });
});
