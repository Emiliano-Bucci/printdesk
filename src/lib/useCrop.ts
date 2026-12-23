// Il ritaglio di una pagina nell'editor (design/proposte-ux/cp/ritaglio.html):
// l'immagine della pagina alla sua misura vera, la ricerca dei bordi del foglio
// in un worker, e il rettangolo da tenere con le proporzioni, i quarti di giro e
// il raddrizzamento. La geometria è quella di crop.ts, in pixel della pagina.
import { useCallback, useEffect, useRef, useState } from "react";
import { applyRatio, MAX_STRAIGHTEN, measureMm, rotate90, straighten, type Ratio, type Rect, type Size, type Turn } from "./crop";
import type { Edges, EdgesRequest, EdgesResponse, Point } from "./edges";
import { cropImage, pageImage, shownTurns, type PageDocument, type PageSize } from "./pages";

const MM_PER_INCH = 25.4;
/** Il passo delle frecce sul cursore di Raddrizza, in gradi */
export const STRAIGHTEN_STEP = 0.1;

/** Come si ritaglia: quarti di giro, raddrizzamento e il rettangolo scelto (prima di farlo stare nella pagina) */
export interface Geometry {
  turns: number;
  /** Gradi in senso orario, entro ±MAX_STRAIGHTEN, a decimi */
  angle: number;
  /** Il rettangolo voluto, nella pagina girata: quello che si tiene è `fitted` */
  base: Rect;
  ratio: Ratio;
}

/** Un quarto di giro a destra dei punti di un'immagine larga `w` e alta `h` */
const turnPoint = (p: Point, h: number): Point => ({ x: h - p.y, y: p.x });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** A decimi di grado, senza lo zero negativo */
export const tenths = (deg: number) => Math.round(deg * 10) / 10 + 0;

/** La pagina girata di `turns` quarti */
export function turnedSize(source: Size, turns: number): Size {
  return turns % 2 ? { width: source.height, height: source.width } : source;
}

/** Il rettangolo che si tiene: quello voluto, raddrizzato e fatto stare nella pagina */
export function fitted(page: Size, g: Geometry): Rect {
  return straighten(page, g.base, g.angle).rect;
}

/** Tutta la pagina, dritta, senza proporzioni */
export function wholePage(source: Size, turns: number): Geometry {
  const page = turnedSize(source, turns);
  return { turns, angle: 0, base: { x: 0, y: 0, width: page.width, height: page.height }, ratio: "free" };
}

/**
 * Il ritaglio dai bordi trovati (in pixel dell'immagine non girata): il
 * rettangolo sul foglio, raddrizzato di quanto è storto, e A4 se il foglio è
 * quasi un A4. Senza bordi, la pagina intera.
 */
export function fromEdges(edges: Edges, source: Size, turns: number, dpi: number): Geometry {
  if (!edges.found) return wholePage(source, turns);
  let corners = edges.corners.map((p) => ({ ...p }));
  let size = source;
  for (let k = 0; k < turns; k++) {
    corners = corners.map((p) => turnPoint(p, size.height));
    size = { width: size.height, height: size.width };
  }
  const [tl, tr, br, bl] = edges.corners;
  const across = (distance(tl, tr) + distance(bl, br)) / 2;
  const down = (distance(tl, bl) + distance(tr, br)) / 2;
  const [width, height] = turns % 2 ? [down, across] : [across, down];
  const cx = corners.reduce((n, p) => n + p.x, 0) / 4;
  const cy = corners.reduce((n, p) => n + p.y, 0) / 4;
  const page = size;
  const straight = straighten(page, { x: cx - width / 2, y: cy - height / 2, width, height }, tenths(-edges.angle));
  const ratio: Ratio = measureMm(straight.rect, dpi).nearA4 ? "a4" : "free";
  return { turns, angle: straight.angle, base: applyRatio(page, straight.rect, ratio), ratio };
}

/** Il lato più corto che un ritaglio può avere, in pixel della pagina */
const minSide = (page: Size) => Math.max(16, Math.min(page.width, page.height) * 0.04);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/**
 * Il rettangolo dopo aver trascinato una maniglia di (dx, dy) pixel della
 * pagina: `sx`, `sy` dicono quale lato si muove (-1 sinistra/alto, 1
 * destra/basso, 0 nessuno; tutti e due 0 sposta il rettangolo). Con `aspect`
 * (larghezza / altezza) le proporzioni restano quelle. Sempre dentro la pagina.
 */
export function dragRect(page: Size, start: Rect, sx: number, sy: number, dx: number, dy: number, aspect: number | null): Rect {
  if (!sx && !sy) {
    return { ...start, x: clamp(start.x + dx, 0, page.width - start.width), y: clamp(start.y + dy, 0, page.height - start.height) };
  }
  const min = minSide(page);
  let x0 = start.x;
  let y0 = start.y;
  let x1 = start.x + start.width;
  let y1 = start.y + start.height;
  if (sx < 0) x0 = clamp(x0 + dx, 0, x1 - min);
  if (sx > 0) x1 = clamp(x1 + dx, x0 + min, page.width);
  if (sy < 0) y0 = clamp(y0 + dy, 0, y1 - min);
  if (sy > 0) y1 = clamp(y1 + dy, y0 + min, page.height);
  if (!aspect) return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };

  let w = x1 - x0;
  let h = y1 - y0;
  if (sx && sy) {
    if (w / h > aspect) w = h * aspect;
    else h = w / aspect;
  } else if (sx) h = w / aspect;
  else w = h * aspect;
  // Il lato (o l'angolo) opposto resta fermo; sull'altro asse si resta centrati
  const cx = start.x + start.width / 2;
  const cy = start.y + start.height / 2;
  const ax = sx < 0 ? start.x + start.width : start.x;
  const ay = sy < 0 ? start.y + start.height : start.y;
  const roomX = sx < 0 ? ax : sx > 0 ? page.width - ax : 2 * Math.min(cx, page.width - cx);
  const roomY = sy < 0 ? ay : sy > 0 ? page.height - ay : 2 * Math.min(cy, page.height - cy);
  const k = Math.min(1, roomX / w, roomY / h);
  w *= k;
  h *= k;
  const x = sx < 0 ? ax - w : sx > 0 ? ax : cx - w / 2;
  const y = sy < 0 ? ay - h : sy > 0 ? ay : cy - h / 2;
  return { x, y, width: w, height: h };
}

/** Il rettangolo con una misura nuova, attorno al suo centro, dentro la pagina */
function resized(page: Size, rect: Rect, width: number, height: number): Rect {
  const k = Math.min(1, page.width / width, page.height / height);
  const w = Math.max(minSide(page), width * k);
  const h = Math.max(minSide(page), height * k);
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return { x: clamp(cx - w / 2, 0, page.width - w), y: clamp(cy - h / 2, 0, page.height - h), width: Math.min(w, page.width), height: Math.min(h, page.height) };
}

/**
 * Com'è andata la ricerca dei bordi, e se la pagina è raddrizzata su di loro
 * (found) o no (available: li si è trovati, ma si è scelto altro). null prima
 * della ricerca
 */
export type CropNotice = { kind: "searching" } | { kind: "found"; angle: number } | { kind: "available" } | { kind: "not-found" } | null;

/** I bordi trovati, in pixel dell'immagine non girata, e di quanto raddrizzano la pagina */
interface Sheet {
  edges: Edges;
  angle: number;
}

export interface CropSource {
  /** L'immagine della pagina, non girata */
  url: string;
  width: number;
  height: number;
  dpi: number;
}

export interface CropView {
  /** loading: si disegna la pagina; failed: non si è potuta disegnare */
  phase: "loading" | "ready" | "failed";
  error: string | null;
  source: CropSource | null;
  /** La pagina girata */
  page: Size | null;
  geometry: Geometry | null;
  /** Il rettangolo che si tiene, nella pagina girata */
  rect: Rect | null;
  mm: { width: number; height: number; nearA4: boolean } | null;
  notice: CropNotice;
  /** I bordi del foglio sono stati trovati: ci si può tornare */
  found: boolean;
  setRatio: (ratio: Ratio) => void;
  turn: (turn: Turn) => void;
  setAngle: (angle: number) => void;
  /** Il rettangolo trascinato (dragRect) */
  setRect: (rect: Rect) => void;
  /** Larghezza o altezza scritte in millimetri */
  setSize: (side: "width" | "height", mm: number) => void;
  /** Rimette il rettangolo sui bordi trovati, raddrizzato */
  backToEdges: () => void;
  /** La pagina intera, dritta e girata come nell'anteprima */
  reset: () => void;
  /** Il JPEG della pagina ritagliata */
  crop: (name: string) => Promise<File>;
}

/** Un worker solo per la ricerca dei bordi, riusato dai ritagli che seguono */
let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, (edges: Edges) => void>();

function edgesWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("./edges.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent<EdgesResponse>) => {
    const done = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    done?.(e.data.edges);
  };
  // Un worker che non parte: i bordi non si trovano, e la prossima volta si riprova
  w.onerror = () => {
    for (const done of waiting.values()) done({ found: false });
    waiting.clear();
    w.terminate();
    if (worker === w) worker = null;
  };
  worker = w;
  return w;
}

/** I bordi del foglio nell'immagine (una copia va al worker, che la chiude) */
async function findSheet(image: ImageBitmap): Promise<Edges> {
  const copy = await createImageBitmap(image);
  const id = ++nextId;
  return new Promise<Edges>((resolve) => {
    waiting.set(id, resolve);
    try {
      const request: EdgesRequest = { id, image: copy };
      edgesWorker().postMessage(request, [copy]);
    } catch {
      waiting.delete(id);
      copy.close();
      resolve({ found: false });
    }
  });
}

/**
 * Il ritaglio della pagina `page` di `doc`, che parte girata di `turns` quarti
 * come nell'anteprima sul foglio `paper`: una pagina orizzontale raddrizzata lì
 * parte dritta (shownTurns). Appena la pagina è pronta si cercano i bordi del foglio.
 */
export function useCrop(doc: PageDocument | null, page: number | null, turns: number, paper: PageSize | null = null): CropView {
  const [phase, setPhase] = useState<CropView["phase"]>("loading");
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<CropSource | null>(null);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [searched, setSearched] = useState<"no" | "searching" | "done">("no");
  const bitmap = useRef<ImageBitmap | null>(null);
  const sourceRef = useRef<CropSource | null>(null);
  const geometryRef = useRef<Geometry | null>(null);
  geometryRef.current = geometry;
  // Come si vede nell'anteprima quando il ritaglio si apre; reset() ci torna
  const startTurns = useRef(0);
  const shown = useRef({ turns, paper });
  shown.current = { turns, paper };
  // I bordi trovati: ci si torna senza cercarli di nuovo
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // Si è già scelto qualcosa: la ricerca che finisce non lo cambia
  const touched = useRef(false);
  // Solo l'ultima ricerca conta
  const search = useRef(0);

  const detect = useCallback(() => {
    const image = bitmap.current;
    const src = sourceRef.current;
    if (!image || !src) return;
    const mine = ++search.current;
    touched.current = false;
    setSearched("searching");
    // Una ricerca che non riesce (la pagina chiusa nel frattempo) non trova niente
    void findSheet(image).catch((): Edges => ({ found: false })).then((edges) => {
      if (search.current !== mine || bitmap.current !== image) return;
      const g = fromEdges(edges, src, geometryRef.current?.turns ?? 0, src.dpi);
      setSheet(edges.found ? { edges, angle: g.angle } : null);
      setSearched("done");
      if (touched.current) return;
      geometryRef.current = g;
      setGeometry(g);
    });
  }, []);

  useEffect(() => {
    if (!doc || page === null) return;
    const ctrl = new AbortController();
    let url: string | null = null;
    let image: ImageBitmap | null = null;
    setPhase("loading");
    setError(null);
    setSource(null);
    setGeometry(null);
    setSheet(null);
    setSearched("no");
    void (async () => {
      const drawn = await pageImage(doc, page, ctrl.signal);
      const start = await shownTurns(doc, { [page]: shown.current.turns }, shown.current.paper);
      const decoded = await createImageBitmap(drawn.jpeg);
      if (ctrl.signal.aborted) {
        decoded.close();
        return;
      }
      image = decoded;
      url = URL.createObjectURL(drawn.jpeg);
      const src: CropSource = { url, width: decoded.width, height: decoded.height, dpi: drawn.dpi };
      bitmap.current = decoded;
      sourceRef.current = src;
      startTurns.current = start[page] ?? 0;
      const g = wholePage(src, startTurns.current);
      geometryRef.current = g;
      setSource(src);
      setGeometry(g);
      setPhase("ready");
      detect();
    })().catch((e: unknown) => {
      if (ctrl.signal.aborted) return;
      setError(e instanceof Error && e.message ? e.message : String(e));
      setPhase("failed");
    });
    return () => {
      ctrl.abort(new DOMException("Non serve più", "AbortError"));
      search.current++;
      if (bitmap.current === image) {
        bitmap.current = null;
        sourceRef.current = null;
      }
      image?.close();
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc, page, detect]);

  const size = source ? turnedSize(source, geometry?.turns ?? 0) : null;
  const rect = size && geometry ? fitted(size, geometry) : null;

  /** Cambia la geometria a mano: una ricerca in corso continua, ma non la tocca più */
  const change = useCallback((next: (g: Geometry, page: Size) => Geometry) => {
    const src = sourceRef.current;
    const g = geometryRef.current;
    if (!src || !g) return;
    touched.current = true;
    const updated = next(g, turnedSize(src, g.turns));
    geometryRef.current = updated;
    setGeometry(updated);
  }, []);

  const setRatio = useCallback(
    (ratio: Ratio) =>
      change((g, p) => {
        const base = applyRatio(p, fitted(p, g), ratio);
        return { ...g, ratio, base };
      }),
    [change],
  );

  const turn = useCallback(
    (dir: Turn) =>
      change((g, p) => {
        const { rect: base } = rotate90(p, fitted(p, g), dir);
        return { ...g, turns: (g.turns + (dir === "right" ? 1 : 3)) % 4, base };
      }),
    [change],
  );

  const setAngle = useCallback(
    (angle: number) => change((g) => ({ ...g, angle: tenths(Math.min(MAX_STRAIGHTEN, Math.max(-MAX_STRAIGHTEN, angle))) })),
    [change],
  );

  const setRect = useCallback((base: Rect) => change((g) => ({ ...g, base })), [change]);

  const setSize = useCallback(
    (side: "width" | "height", mm: number) =>
      change((g, p) => {
        const src = sourceRef.current;
        if (!src || !Number.isFinite(mm) || mm <= 0) return g;
        const px = (mm / MM_PER_INCH) * src.dpi;
        const now = fitted(p, g);
        // Con le proporzioni fisse cambia anche l'altra misura
        const aspect = g.ratio === "free" ? null : now.width / now.height;
        let { width, height } = now;
        if (side === "width") {
          width = px;
          if (aspect) height = px / aspect;
        } else {
          height = px;
          if (aspect) width = px * aspect;
        }
        return { ...g, base: resized(p, now, width, height) };
      }),
    [change],
  );

  const backToEdges = useCallback(() => {
    const src = sourceRef.current;
    if (!src || !sheet) return;
    const g = fromEdges(sheet.edges, src, geometryRef.current?.turns ?? 0, src.dpi);
    geometryRef.current = g;
    setGeometry(g);
  }, [sheet]);

  const reset = useCallback(() => {
    const src = sourceRef.current;
    if (!src) return;
    touched.current = true;
    const g = wholePage(src, startTurns.current);
    geometryRef.current = g;
    setGeometry(g);
  }, []);

  const crop = useCallback(async (name: string) => {
    const image = bitmap.current;
    const src = sourceRef.current;
    const g = geometryRef.current;
    if (!image || !src || !g) throw new Error("la pagina non è pronta");
    const jpeg = await cropImage(image, { turns: g.turns, angle: g.angle, rect: fitted(turnedSize(src, g.turns), g) }, src.dpi);
    return new File([jpeg], name, { type: "image/jpeg" });
  }, []);

  let notice: CropNotice = null;
  if (searched === "searching") notice = { kind: "searching" };
  else if (searched === "done" && !sheet) notice = { kind: "not-found" };
  else if (sheet) notice = geometry?.angle === sheet.angle ? { kind: "found", angle: sheet.angle } : { kind: "available" };

  return {
    phase,
    error,
    source,
    page: size,
    geometry,
    rect,
    mm: rect && source ? measureMm(rect, source.dpi) : null,
    notice,
    found: !!sheet,
    setRatio,
    turn,
    setAngle,
    setRect,
    setSize,
    backToEdges,
    reset,
    crop,
  };
}
