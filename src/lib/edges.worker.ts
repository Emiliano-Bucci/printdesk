// Il worker della ricerca dei bordi: riduce l'immagine della pagina a lato lungo 800 px, cerca i bordi
// con `findEdges` e riporta gli angoli alla misura vera. Si usa con
// `new Worker(new URL("./edges.worker.ts", import.meta.url), { type: "module" })`.

import { findEdges, fitLongSide, scaleEdges, type Edges, type EdgesRequest, type EdgesResponse } from "./edges";

function search(image: ImageBitmap): Edges {
  const small = fitLongSide(image.width, image.height);
  const canvas = new OffscreenCanvas(small.width, small.height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { found: false };
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, small.width, small.height);
  const { data } = ctx.getImageData(0, 0, small.width, small.height);
  const edges = findEdges({ width: small.width, height: small.height, data });
  return scaleEdges(edges, image.width / small.width, image.height / small.height);
}

self.onmessage = (event: MessageEvent<EdgesRequest>) => {
  const { id, image } = event.data;
  let edges: Edges;
  try {
    edges = search(image);
  } catch {
    edges = { found: false };
  } finally {
    image.close();
  }
  const response: EdgesResponse = { id, edges };
  self.postMessage(response);
};
