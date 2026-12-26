// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { PrinterStatus } from "../api";
import { loadLastStatus, type SavedPrinter } from "./storage";
import { usePrinters } from "./usePrinters";

const at = (host: string, uuid: string): SavedPrinter => ({ target: { host }, label: "OfficeJet", uuid });
beforeEach(() => localStorage.clear());

describe("usePrinters", () => {
  it("stampanti: elenco — quello che si fa si vede subito e resta al riavvio", () => {
    const { result } = renderHook(() => usePrinters());
    expect(result.current.active).toBeNull();
    act(() => result.current.use(at("192.168.1.20", "a"), { name: "hp" } as PrinterStatus));
    expect(loadLastStatus("a")?.name).toBe("hp");
    act(() => result.current.add(at("192.168.1.30", "b")));
    expect(result.current.active?.uuid).toBe("a");
    act(() => result.current.rename("b", "Studio"));
    act(() => result.current.use(at("192.168.1.30", "b")));
    expect(result.current.active).toMatchObject({ uuid: "b", name: "Studio" });
    const again = renderHook(() => usePrinters()).result.current;
    expect([again.all, again.active]).toEqual([result.current.all, result.current.active]);
    act(() => result.current.forget("b"));
    expect(result.current.active).toBeNull();
    expect(result.current.all.map((p) => p.uuid)).toEqual(["a"]);
  });
});
