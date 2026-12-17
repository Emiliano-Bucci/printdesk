// Le immagini di prova del ritaglio (e2e/editor-crop.spec.ts, e2e/design/T3.spec.ts),
// rifatte con: node e2e/crop/make-images.mjs
//
// - foglio-storto.jpg: una scansione a 300 dpi di 230 × 315 mm, sfondo scuro, con
//   un foglio chiaro di 208 × 295 mm ruotato di 2,2° in senso antiorario (come
//   l'artboard 05-ritaglio: si raddrizza di +2,2°), con qualche riga di testo;
// - bianco-su-bianco.jpg: una scansione a 300 dpi di 200 × 260 mm, un foglio
//   bianco su un vetro quasi bianco: i bordi non si trovano.
//
// Le disegna il canvas di Chromium (lo stesso di Playwright) e scrive nel JPEG
// la densità JFIF di 300 dpi, che l'app legge (lib/imageSize.ts, readImageDpi).
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const DPI = 300;
const px = (mm) => Math.round((mm / 25.4) * DPI);

/** La densità JFIF (APP0) del JPEG portata a `dpi`, in punti per pollice */
function withDpi(jpeg, dpi) {
  const b = Buffer.from(jpeg);
  if (b[2] !== 0xff || b[3] !== 0xe0 || b.toString("latin1", 6, 11) !== "JFIF\0") {
    throw new Error("il JPEG del canvas non comincia con l'intestazione JFIF");
  }
  b[13] = 1; // unità: punti per pollice
  b.writeUInt16BE(dpi, 14);
  b.writeUInt16BE(dpi, 16);
  return b;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const draw = (spec) =>
    page.evaluate(async (s) => {
      const canvas = document.createElement("canvas");
      canvas.width = s.width;
      canvas.height = s.height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = s.background;
      ctx.fillRect(0, 0, s.width, s.height);
      ctx.translate(s.cx, s.cy);
      ctx.rotate((s.deg * Math.PI) / 180);
      ctx.fillStyle = s.paper;
      ctx.fillRect(-s.w / 2, -s.h / 2, s.w, s.h);
      // Righe di testo grigie, lontane dai bordi
      ctx.fillStyle = s.ink;
      for (let k = 0; k < s.lines; k++) {
        const y = -s.h / 2 + s.h * 0.12 + k * s.h * 0.055;
        const long = k % 4 === 3 ? 0.55 : 0.78;
        ctx.fillRect(-s.w / 2 + s.w * 0.11, y, s.w * long, s.h * 0.008);
      }
      const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.88));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    }, spec);

  const crooked = await draw({
    width: px(230),
    height: px(315),
    background: "#2b2f36",
    paper: "#f5f5f1",
    ink: "#c3c8d0",
    cx: px(230) / 2 + px(1),
    cy: px(315) / 2,
    w: (208 / 25.4) * DPI,
    h: (295 / 25.4) * DPI,
    deg: -2.2,
    lines: 11,
  });
  writeFileSync(fileURLToPath(new URL("./foglio-storto.jpg", import.meta.url)), withDpi(crooked, DPI));

  const white = await draw({
    width: px(200),
    height: px(260),
    background: "#fcfcfc",
    paper: "#ffffff",
    ink: "#ffffff",
    cx: px(200) / 2,
    cy: px(260) / 2,
    w: px(180),
    h: px(240),
    deg: 0,
    lines: 0,
  });
  writeFileSync(fileURLToPath(new URL("./bianco-su-bianco.jpg", import.meta.url)), withDpi(white, DPI));
} finally {
  await browser.close();
}
