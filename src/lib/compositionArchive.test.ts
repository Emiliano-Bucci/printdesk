// Le buste di save_composition e read_composition (archive/compositions.rs).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { readComposition, saveComposition } from "../api/archive";
import type { Composition } from "./composition";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const call = vi.mocked(invoke);

const composition: Composition = {
  paper: { media: "iso_a4_210x297mm", width: 210, height: 297 },
  landscape: false,
  sheets: [{ id: "f1", elements: [{ id: "e1", kind: "page", source: "a", page: 1, cx: 0.1 + 0.2, cy: 60, width: 88, height: 60, angle: -12.3 }] }],
};
const file = (name: string, type: string, ...bytes: number[]) => new File([new Uint8Array(bytes)], name, { type });
const sources = [
  { id: "a", file: file("è.pdf", "application/pdf", 1, 2) },
  { id: "b", file: file("b.png", "image/png", 3) },
];
const thumbnail = new Blob([new Uint8Array([9])]);

function open(body: ArrayBuffer) {
  const length = new DataView(body).getUint32(0, true);
  return {
    header: JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, length))),
    bytes: [...new Uint8Array(body, 4 + length)],
  };
}

function frame(header: object, bytes: number[]): ArrayBuffer {
  const head = new TextEncoder().encode(JSON.stringify(header));
  const body = new Uint8Array(4 + head.length + bytes.length);
  new DataView(body.buffer).setUint32(0, head.length, true);
  body.set(head, 4);
  body.set(bytes, 4 + head.length);
  return body.buffer;
}

beforeEach(() => {
  call.mockReset();
});

describe("saveComposition", () => {
  it("la prima volta manda i dati, tutti i file e la miniatura", async () => {
    await saveComposition({ name: "Biglietti", composition, sources, thumbnail });
    const [command, body] = call.mock.calls[0];
    const { header, bytes } = open(body as ArrayBuffer);
    expect(command).toBe("save_composition");
    expect(header).toEqual({
      name: "Biglietti",
      composition,
      sources: [
        { id: "a", fileName: "è.pdf", bytes: 2 },
        { id: "b", fileName: "b.png", bytes: 1 },
      ],
      thumbnailBytes: 1,
    });
    expect(bytes).toEqual([1, 2, 3, 9]);
  });

  it("dopo, i file già salvati viaggiano con il solo id", async () => {
    await saveComposition({ id: "1-0", name: "", composition, sources, thumbnail }, new Set(["a"]));
    const { header, bytes } = open(call.mock.calls[0][1] as ArrayBuffer);
    expect(header.id).toBe("1-0");
    expect(header.sources).toEqual([{ id: "a" }, { id: "b", fileName: "b.png", bytes: 1 }]);
    expect(bytes).toEqual([3, 9]);
  });

  it("se un file già salvato non c'è più li rimanda tutti, una volta sola", async () => {
    const missing = { kind: "missing-source", message: "" };
    call.mockRejectedValueOnce(missing).mockResolvedValueOnce({ id: "1-0" });
    const draft = { id: "1-0", name: "", composition, sources, thumbnail };
    expect(await saveComposition(draft, new Set(["a", "b"]))).toEqual({ id: "1-0" });
    expect(open(call.mock.calls[1][1] as ArrayBuffer).bytes).toEqual([1, 2, 3, 9]);

    call.mockReset().mockRejectedValue(missing);
    await expect(saveComposition(draft, new Set(["a"]))).rejects.toBe(missing);
    expect(call).toHaveBeenCalledTimes(2);
  });
});

describe("readComposition", () => {
  const header = {
    name: "Biglietti",
    composition,
    sources: [
      { id: "a", fileName: "è.pdf", mime: "application/pdf", bytes: 2 },
      { id: "b", fileName: "b.png", mime: "image/png", bytes: 1 },
    ],
  };

  it("dà gli stessi dati e i file con nome, tipo e byte", async () => {
    call.mockResolvedValue(frame(header, [1, 2, 3]));
    const read = await readComposition("1-0");
    expect(call).toHaveBeenCalledWith("read_composition", { id: "1-0" });
    expect([read.name, read.composition]).toEqual(["Biglietti", composition]);
    expect(read.sources.map((s) => [s.id, s.file.name, s.file.type])).toEqual([
      ["a", "è.pdf", "application/pdf"],
      ["b", "b.png", "image/png"],
    ]);
    expect(await Promise.all(read.sources.map(async (s) => [...new Uint8Array(await s.file.arrayBuffer())]))).toEqual([[1, 2], [3]]);
  });

  it.each([
    ["corta", new ArrayBuffer(2)],
    ["con byte in meno", frame(header, [1, 2])],
    ["con byte in più", frame(header, [1, 2, 3, 4])],
  ])("rifiuta una busta %s", async (_, body) => {
    call.mockResolvedValue(body);
    await expect(readComposition("1-0")).rejects.toThrow("incompleta");
  });
});
