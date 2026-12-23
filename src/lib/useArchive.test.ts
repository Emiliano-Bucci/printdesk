// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import type { ArchiveEntry } from "../api";
import * as api from "../api";
import { describe, expect, it } from "vitest";
import { MAX_NAME_BYTES, isValidDocumentName } from "./documents";
import { changedName, croppedName } from "./useArchive";
import { useArchive } from "./useArchive";

vi.mock("../api", async (importOriginal) => {
  const real = await importOriginal<typeof import("../api")>();
  return {
    // Errori e buste restano veri; i comandi Tauri dell'archivio sono finti
    ...real,
    listDocuments: vi.fn(),
    prunePrints: vi.fn(),
    deleteScan: vi.fn(),
    trashDocument: vi.fn(),
  };
});

const file = (name: string) => new File(["x"], name);

describe("changedName", () => {
  it("aggiunge «modificato» al nome del documento", () => {
    expect(changedName([file("x.pdf")], "Scansione 2026-12-15 09.40")).toBe("Scansione 2026-12-15 09.40 modificato");
    expect(changedName([file("relazione.pdf")])).toBe("relazione modificato");
  });
});

describe("croppedName", () => {
  it("toglie l'estensione e aggiunge ritagliato", () => {
    expect(croppedName([file("relazione.pdf")])).toBe("relazione ritagliato");
    expect(croppedName([file("foto.vacanze.jpeg")])).toBe("foto.vacanze ritagliato");
  });

  it("toglie i caratteri che un nome di file non può avere", () => {
    expect(croppedName([file("a:b*c?.pdf")])).toBe("a b c ritagliato");
    expect(croppedName([file("...")])).toBe("Documento ritagliato");
  });

  it("resta un nome valido anche da un nome lunghissimo", () => {
    const name = croppedName([file(`${"è".repeat(200)}.pdf`)]);
    expect(name.endsWith(" ritagliato")).toBe(true);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(MAX_NAME_BYTES);
    expect(isValidDocumentName(name)).toBe(true);
  });
});

// T18: Documenti nel Cestino del Mac, con Annulla. `trash(id)` toglie subito
// il documento da quello che useArchive restituisce e chiama trash_document
// (trashDocument) solo dopo 6 secondi; `undoTrash(id)` entro i 6 secondi lo
// rimette senza chiamare il backend.

const mocked = vi.mocked(api);

const TRASH_DELAY_MS = 6_000;

const entry = (id: string, name: string, createdAt: number): ArchiveEntry => ({
  id,
  name,
  files: [`${name}.pdf`],
  format: "pdf",
  pages: 1,
  resolution: 300,
  color: "color",
  createdAt,
  bytes: 1_000,
  kind: "scan",
});

const BOLLETTA = entry("s-3", "Bolletta", 3_000);
const CONTRATTO = entry("s-2", "Contratto", 2_000);
const RICETTA = entry("s-1", "Ricetta", 1_000);
const ALL = [BOLLETTA, CONTRATTO, RICETTA];

const ids = (entries: ArchiveEntry[] | null) => entries?.map((e) => e.id) ?? null;

/** L'archivio letto (con i timer veri), poi i timer finti per i 6 secondi */
async function setup() {
  mocked.listDocuments.mockResolvedValue([...ALL]);
  mocked.trashDocument.mockResolvedValue(undefined);
  const hook = renderHook(() => useArchive());
  await waitFor(() => expect(ids(hook.result.current.entries)).toEqual(ids(ALL)));
  vi.useFakeTimers();
  return hook;
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("eliminazione nel Cestino, con Annulla", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
  });
  afterEach(() => vi.useRealTimers());

  it("eliminazione rimandata di 6 secondi", async () => {
    const { result } = await setup();
    act(() => result.current.trash(CONTRATTO.id));
    // Subito fuori dall'elenco, ma il backend non è ancora chiamato
    expect(ids(result.current.entries)).toEqual([BOLLETTA.id, RICETTA.id]);
    expect(mocked.trashDocument).not.toHaveBeenCalled();
    await advance(TRASH_DELAY_MS - 1);
    expect(mocked.trashDocument).not.toHaveBeenCalled();
    expect(ids(result.current.entries)).toEqual([BOLLETTA.id, RICETTA.id]);
    // Allo scadere dei 6 secondi, una volta sola
    await advance(1);
    expect(mocked.trashDocument).toHaveBeenCalledTimes(1);
    expect(mocked.trashDocument).toHaveBeenCalledWith(CONTRATTO.id);
    await advance(TRASH_DELAY_MS * 2);
    expect(mocked.trashDocument).toHaveBeenCalledTimes(1);
    expect(ids(result.current.entries)).toEqual([BOLLETTA.id, RICETTA.id]);
    // Il comando di oggi non si usa
    expect(mocked.deleteScan).not.toHaveBeenCalled();
  });

  it("annulla l'eliminazione", async () => {
    const { result } = await setup();
    act(() => result.current.trash(CONTRATTO.id));
    expect(ids(result.current.entries)).toEqual([BOLLETTA.id, RICETTA.id]);
    await advance(TRASH_DELAY_MS - 1_000);
    act(() => result.current.undoTrash(CONTRATTO.id));
    // Torna al suo posto, e il backend non sa niente
    expect(ids(result.current.entries)).toEqual(ids(ALL));
    await advance(TRASH_DELAY_MS * 2);
    expect(mocked.trashDocument).not.toHaveBeenCalled();
    expect(mocked.deleteScan).not.toHaveBeenCalled();
    expect(ids(result.current.entries)).toEqual(ids(ALL));
  });

  it("due eliminazioni ravvicinate", async () => {
    const { result } = await setup();
    act(() => result.current.trash(BOLLETTA.id));
    await advance(3_000);
    act(() => result.current.trash(RICETTA.id));
    expect(ids(result.current.entries)).toEqual([CONTRATTO.id]);
    // A 6 secondi dalla prima: solo la prima
    await advance(3_000);
    expect(mocked.trashDocument).toHaveBeenCalledTimes(1);
    expect(mocked.trashDocument).toHaveBeenLastCalledWith(BOLLETTA.id);
    expect(ids(result.current.entries)).toEqual([CONTRATTO.id]);
    // A 6 secondi dalla seconda: anche la seconda, la prima non si ripete
    await advance(3_000);
    expect(mocked.trashDocument).toHaveBeenCalledTimes(2);
    expect(mocked.trashDocument).toHaveBeenLastCalledWith(RICETTA.id);
    await advance(TRASH_DELAY_MS * 2);
    expect(mocked.trashDocument).toHaveBeenCalledTimes(2);
    expect(ids(result.current.entries)).toEqual([CONTRATTO.id]);
  });

  it("chiusura prima del Cestino", async () => {
    const { result, unmount } = await setup();
    act(() => result.current.trash(CONTRATTO.id));
    await advance(TRASH_DELAY_MS - 1_000);
    unmount();
    await advance(TRASH_DELAY_MS * 2);
    // Il documento resta sul disco: al riavvio ricompare
    expect(mocked.trashDocument).not.toHaveBeenCalled();
    expect(mocked.deleteScan).not.toHaveBeenCalled();
  });

  it("eliminazione in attesa esclusa ovunque", async () => {
    const { result } = await setup();
    act(() => result.current.trash(CONTRATTO.id));
    expect(ids(result.current.entries)).toEqual([BOLLETTA.id, RICETTA.id]);
    // L'archivio riletto dal disco ha ancora il documento: resta escluso
    await act(() => result.current.refresh());
    expect(mocked.listDocuments).toHaveBeenCalledTimes(2);
    expect(ids(result.current.entries)).toEqual([BOLLETTA.id, RICETTA.id]);
    // Annullando ricompare, una volta sola
    act(() => result.current.undoTrash(CONTRATTO.id));
    expect(ids(result.current.entries)?.filter((id) => id === CONTRATTO.id)).toEqual([CONTRATTO.id]);
    expect(mocked.trashDocument).not.toHaveBeenCalled();
  });
});
