// Il finto backend tiene le composizioni come archive/compositions.rs: le buste vere di api/archive.ts, con un PDF e un PNG
// veri, nel browser (dove TextDecoder e Blob non sono quelli di Node).
import { expect, makePdf, openApp, pillWord, test } from "./fixtures";

test("componi: il finto archivio salva, risalva, rinomina e riapre", async ({ page }) => {
  await openApp(page);
  // Il finto backend si installa mentre l'app si avvia: prima non c'è nessuno a rispondere
  await expect(pillWord(page)).toHaveText("Pronta");
  const pdf = Array.from(makePdf(1));
  const out = await page.evaluate(async (pdf) => {
    const api = await import("/src/api/index.ts" as string);
    const canvas = new OffscreenCanvas(10, 10);
    canvas.getContext("2d")!.fillRect(0, 0, 10, 10);
    const thumbnail = await canvas.convertToBlob({ type: "image/jpeg" });
    const png = await canvas.convertToBlob({ type: "image/png" });
    const el = (source: string) => ({ id: source, kind: "page", source, page: 1, cx: 1, cy: 0.1 + 0.2, width: 3, height: 4, angle: 5 });
    const comp = (...s: string[]) => ({ paper: { media: "a4", width: 210, height: 297 }, landscape: false, sheets: s.map((x) => ({ id: x, elements: [el(x)] })) });
    const a = { id: "a", file: new File([new Uint8Array(pdf)], "A.pdf", { type: "application/pdf" }) };
    const b = { id: "b", file: new File([png], "b.png", { type: "image/png" }) };
    const first = await api.saveComposition({ name: "Biglietti", composition: comp("a"), sources: [a], thumbnail });
    const second = await api.saveComposition({ id: first.id, name: "", composition: comp("b", "a"), sources: [b, a], thumbnail }, new Set(["a"]));
    const renamed = await api.renameDocument(first.id, "Inviti");
    const read = await api.readComposition(first.id);
    const missing = await api.saveComposition({ id: first.id, name: "", composition: comp("z"), sources: [a], thumbnail }).catch((e: { kind: string }) => e.kind);
    const listed = (await api.listDocuments()).filter((e: { kind: string }) => e.kind === "composition").length;
    const scans = (await api.listScans()).some((e: { id: string }) => e.id === first.id);
    return { same: first.id === second.id, pages: second.pages, name: read.name, files: renamed.files, first: first.files, composition: read.composition, want: comp("b", "a"),
      sources: read.sources.map((s: { id: string; file: File }) => [s.id, s.file.name, s.file.type, s.file.size]), size: [png.size, pdf.length], missing, listed, scans };
  }, pdf);
  expect(out).toMatchObject({ same: true, pages: 2, name: "Inviti", missing: "invalid-composition", listed: 1, scans: false });
  expect(out.files).toEqual(out.first);
  expect(out.composition).toEqual(out.want);
  expect(out.sources).toEqual([["b", "b.png", "image/png", out.size[0]], ["a", "A.pdf", "application/pdf", out.size[1]]]);
});
