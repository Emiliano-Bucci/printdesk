// Documenti e Scrivania aprono l'editor (lotto 3, T5): la busta di
// read_document e il nome del ritaglio di un documento dell'archivio.
import { describe, expect, it } from "vitest";
import { unframeDocument } from "../api/archive";
import { croppedName } from "./useArchive";

function frame(header: object, bytes: number[]): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify(header));
  const body = new Uint8Array(4 + head.length + bytes.length);
  new DataView(body.buffer).setUint32(0, head.length, true);
  body.set(head, 4);
  body.set(bytes, 4 + head.length);
  return body.buffer;
}

const jpg = (fileName: string, bytes: number) => ({ fileName, mime: "image/jpeg", bytes });

describe("unframeDocument", () => {
  it("dà il nome del documento e i suoi file nell'ordine, ognuno con i suoi byte", async () => {
    const doc = unframeDocument(frame({ name: "Ricetta nonna", files: [jpg("Ricetta nonna – 1.jpg", 2), jpg("Ricetta nonna – 2.jpg", 1)] }, [1, 2, 3]));
    expect(doc.name).toBe("Ricetta nonna");
    expect(doc.files.map((f) => [f.name, f.type])).toEqual([
      ["Ricetta nonna – 1.jpg", "image/jpeg"],
      ["Ricetta nonna – 2.jpg", "image/jpeg"],
    ]);
    expect([...new Uint8Array(await doc.files[0].arrayBuffer())]).toEqual([1, 2]);
    expect([...new Uint8Array(await doc.files[1].arrayBuffer())]).toEqual([3]);
  });

  it("rifiuta buste corte, lunghezze che non tornano, tipi sconosciuti e documenti senza file", () => {
    expect(() => unframeDocument(new ArrayBuffer(2))).toThrow();
    const long = new Uint8Array(frame({ name: "a", files: [jpg("a.jpg", 1)] }, [1]));
    new DataView(long.buffer).setUint32(0, 999, true);
    expect(() => unframeDocument(long.buffer)).toThrow();
    expect(() => unframeDocument(frame({ name: "a", files: [jpg("a.jpg", 5)] }, [1]))).toThrow();
    expect(() => unframeDocument(frame({ name: "a", files: [jpg("a.jpg", 1)] }, [1, 2]))).toThrow();
    expect(() => unframeDocument(frame({ name: "a", files: [{ fileName: "a.exe", mime: "application/x-msdownload", bytes: 1 }] }, [1]))).toThrow();
    expect(() => unframeDocument(frame({ name: "a", files: [] }, []))).toThrow();
    expect(() => unframeDocument(frame({ files: [jpg("a.jpg", 1)] }, [1]))).toThrow();
  });

  it("con incoming (take_opened_documents) accetta la coda vuota e il tipo dell'estensione, con le stesse lunghezze", async () => {
    expect(unframeDocument(frame({ name: "", files: [] }, []), { incoming: true }).files).toEqual([]);
    const doc = unframeDocument(
      frame({ name: "", files: [{ fileName: "Ricevuta è pronta.pdf", mime: "application/pdf", bytes: 2 }, { fileName: "foto.png", mime: "image/png", bytes: 1 }] }, [7, 8, 9]),
      { incoming: true },
    );
    expect(doc.files.map((f) => [f.name, f.type])).toEqual([
      ["Ricevuta è pronta.pdf", "application/pdf"],
      ["foto.png", "image/png"],
    ]);
    expect([...new Uint8Array(await doc.files[0].arrayBuffer())]).toEqual([7, 8]);
    expect(() => unframeDocument(frame({ name: "", files: [{ fileName: "a.pdf", mime: "application/pdf", bytes: 5 }] }, [1]), { incoming: true })).toThrow();
    expect(() => unframeDocument(frame({ name: "", files: [{ fileName: "", mime: "application/pdf", bytes: 1 }] }, [1]), { incoming: true })).toThrow();
  });
});

describe("croppedName con il nome dell'archivio", () => {
  const file = (name: string) => new File([new Uint8Array(1)], name, { type: "image/jpeg" });

  it("usa il nome del documento, intero, al posto di quello dei file", () => {
    const files = [file("Ricetta nonna – 1.jpg"), file("Ricetta nonna – 2.jpg")];
    expect(croppedName(files, "Ricetta nonna")).toBe("Ricetta nonna ritagliato");
    expect(croppedName([file("x.pdf")], "Scansione 2026-12-15 09.40")).toBe("Scansione 2026-12-15 09.40 ritagliato");
    expect(croppedName([file("relazione.pdf")], null)).toBe("relazione ritagliato");
  });
});
