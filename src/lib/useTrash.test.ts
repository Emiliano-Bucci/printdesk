// @vitest-environment happy-dom
// L'avviso del Cestino: uno per tutti i documenti eliminati da poco, ognuno con i suoi 6 secondi.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TRASH_DELAY_MS, type ArchiveState } from "./useArchive";
import { useTrash } from "./useTrash";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("due eliminazioni di fila: si annullano insieme, e chi è già nel Cestino non torna", () => {
  const archive = { trash: vi.fn(), undoTrash: vi.fn() };
  const { result } = renderHook(() => useTrash(archive as unknown as ArchiveState, "stampa"));
  expect(result.current.off("stampa")).toBe("Non durante una stampa");
  expect(result.current.off("a")).toBeUndefined();
  act(() => result.current.move({ id: "a", name: "Uno" }));
  expect(result.current.notice).toBe("Uno è nel Cestino");
  act(() => void vi.advanceTimersByTime(TRASH_DELAY_MS - 1000));
  act(() => result.current.move({ id: "b", name: "Due" }));
  act(() => result.current.move({ id: "c", name: "Tre" }));
  expect(result.current.notice).toBe("3 documenti sono nel Cestino");
  act(() => void vi.advanceTimersByTime(1000));
  expect(result.current.notice).toBe("2 documenti sono nel Cestino");
  act(() => result.current.undo());
  expect(archive.undoTrash.mock.calls).toEqual([["b"], ["c"]]);
  expect(result.current.notice).toBeNull();
});
