// La stampa archiviata riaperta nell'editor (T5): la busta di document_file e
// la colonna delle pagine dal record.
import { describe, expect, it } from "vitest";
import { unframeDocumentFile } from "../api/archive";
import type { PrintSettings } from "./printOptions";
import { reopenedPages } from "./usePrintDraft";

const SETTINGS: PrintSettings = {
  media: "iso_a4_210x297mm",
  mediaType: "stationery",
  quality: "normal",
  color: true,
  copies: 1,
  borderless: false,
  duplex: false,
};

function frame(header: object, bytes: number[]): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify(header));
  const body = new Uint8Array(4 + head.length + bytes.length);
  new DataView(body.buffer).setUint32(0, head.length, true);
  body.set(head, 4);
  body.set(bytes, 4 + head.length);
  return body.buffer;
}

describe("unframeDocumentFile", () => {
  it("dà il file con il nome e il tipo dell'intestazione", async () => {
    const file = unframeDocumentFile(frame({ fileName: "relazione.pdf", mime: "application/pdf" }, [1, 2, 3]));
    expect(file.name).toBe("relazione.pdf");
    expect(file.type).toBe("application/pdf");
    expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2, 3]);
  });

  it("rifiuta una busta corta, un'intestazione più lunga della busta o un tipo sconosciuto", () => {
    expect(() => unframeDocumentFile(new ArrayBuffer(2))).toThrow();
    const long = new Uint8Array(frame({ fileName: "a.pdf", mime: "application/pdf" }, []));
    new DataView(long.buffer).setUint32(0, 999, true);
    expect(() => unframeDocumentFile(long.buffer)).toThrow();
    expect(() => unframeDocumentFile(frame({ fileName: "a.exe", mime: "application/x-msdownload" }, [1]))).toThrow();
    expect(() => unframeDocumentFile(frame({ mime: "image/jpeg" }, [1]))).toThrow();
  });
});

describe("reopenedPages", () => {
  it("rimette ordine, pagine escluse e rotazioni del record", () => {
    const { list, turns, same } = reopenedPages({ settings: SETTINGS, pages: 3, order: [3, 1], fit: "fill", turns: { "3": 1 } }, 3);
    expect(list.order).toEqual([3, 1, 2]);
    expect([...list.off]).toEqual([2]);
    expect(turns).toEqual({ 3: 1 });
    expect(same).toBe(true);
  });

  it("scarta le pagine fuori dal documento, e allora la stampa non è più la stessa", () => {
    const { list, turns, same } = reopenedPages({ settings: SETTINGS, pages: 5, order: [5, 2], fit: "fit", turns: { "5": 2 } }, 3);
    expect(list.order).toEqual([1, 2, 3]);
    expect([...list.off]).toEqual([1, 3]);
    expect(turns).toEqual({});
    expect(same).toBe(false);
  });

  it("senza pagine valide le stampa tutte; un record senza impostazioni non è la stessa stampa", () => {
    const { list, same } = reopenedPages({ pages: 2, order: [9], fit: "fit", turns: {} }, 2);
    expect(list.order).toEqual([1, 2]);
    expect(list.off.size).toBe(0);
    expect(same).toBe(false);
  });
});
