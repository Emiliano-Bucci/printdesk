// La ricerca dei bordi di un foglio o di una foto in una scansione, su pixel RGBA e senza DOM.
// Lo sfondo si stima dalla cornice dell'immagine; i pixel che se ne staccano sono il foglio.
// Su ogni lato si prende il primo pixel del foglio riga per riga (o colonna per colonna), si adatta una retta
// scartando i punti fuori, e gli angoli sono le intersezioni delle quattro rette. Se le rette non sono
// affidabili (pochi punti, lati non paralleli, area troppo piccola o poco piena) il foglio non è trovato.

export interface Point {
  x: number;
  y: number;
}

export interface RgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 byte per pixel, riga per riga */
  data: Uint8ClampedArray;
}

/** Gli angoli sono in alto a sinistra, alto a destra, basso a destra, basso a sinistra; l'angolo in gradi, positivo in senso orario */
export type Edges = { found: true; corners: [Point, Point, Point, Point]; angle: number } | { found: false };

/** Il lato lungo dell'immagine su cui lavora la ricerca */
export const EDGE_SIZE = 800;

/** Lo scarto minimo dallo sfondo, in livelli su 255, perché un pixel sia del foglio */
const MIN_CONTRAST = 28;
/** Quanti pixel di fila servono per dire che una riga entra nel foglio (scarta polvere e rumore) */
const RUN = 3;
/** La parte di ogni lato che si lascia agli angoli, da una parte e dall'altra */
const CORNER_MARGIN = 0.15;
/** Quanta parte delle righe di un lato deve stare sulla retta */
const MIN_COVERAGE = 0.6;
/** Di quanti gradi possono differire le pendenze dei quattro lati */
const MAX_SKEW_DEG = 2;
/** L'inclinazione massima che si riconosce */
const MAX_ANGLE_DEG = 20;
/** L'area minima del foglio, rispetto all'immagine */
const MIN_AREA = 0.03;
/** Quanta parte del foglio trovato deve staccarsi dallo sfondo */
const MIN_FILL = 0.8;

const NOT_FOUND: Edges = { found: false };

/** La mediana di un istogramma di 256 livelli */
function median(hist: Uint32Array, count: number): number {
  let seen = 0;
  for (let v = 0; v < hist.length; v++) {
    seen += hist[v];
    if (seen * 2 >= count) return v;
  }
  return hist.length - 1;
}

/** Il colore dello sfondo (mediana della cornice) e la soglia di stacco, che tiene conto del suo rumore */
function background(img: RgbaImage): { color: [number, number, number]; threshold: number } {
  const { width, height, data } = img;
  const band = Math.max(2, Math.round(Math.min(width, height) * 0.01));
  const inFrame = (x: number, y: number) => x < band || y < band || x >= width - band || y >= height - band;
  const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let count = 0;
  const each = (visit: (i: number) => void) => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!inFrame(x, y)) {
          x = width - band - 1;
          continue;
        }
        visit((y * width + x) * 4);
      }
    }
  };
  each((i) => {
    for (let k = 0; k < 3; k++) hists[k][data[i + k]]++;
    count++;
  });
  const color = hists.map((h) => median(h, count)) as [number, number, number];
  // il rumore della cornice: il 90° percentile dello scarto dal colore di sfondo
  const spread = new Uint32Array(256);
  each((i) => {
    spread[distance(data, i, color)]++;
  });
  let seen = 0;
  let p90 = 0;
  for (let v = 0; v < 256; v++) {
    seen += spread[v];
    if (seen >= count * 0.9) {
      p90 = v;
      break;
    }
  }
  return { color, threshold: Math.max(MIN_CONTRAST, 3 * p90) };
}

/** Lo scarto massimo, tra i tre canali, dal colore dato */
function distance(data: Uint8ClampedArray, i: number, color: [number, number, number]): number {
  return Math.max(Math.abs(data[i] - color[0]), Math.abs(data[i + 1] - color[1]), Math.abs(data[i + 2] - color[2]));
}

interface Line {
  /** v = a * s + b */
  a: number;
  b: number;
  /** quanta parte delle posizioni del lato ha un punto sulla retta */
  coverage: number;
}

/** La retta dei minimi quadrati, rifatta scartando i punti lontani; `null` se i punti sono troppo pochi */
function fitLine(s: number[], v: number[], positions: number): Line | null {
  let keep = s.map((_, i) => i);
  let a = 0;
  let b = 0;
  for (let round = 0; round < 6; round++) {
    if (keep.length < 2) return null;
    let ms = 0;
    let mv = 0;
    for (const i of keep) {
      ms += s[i];
      mv += v[i];
    }
    ms /= keep.length;
    mv /= keep.length;
    let ssv = 0;
    let sss = 0;
    for (const i of keep) {
      ssv += (s[i] - ms) * (v[i] - mv);
      sss += (s[i] - ms) ** 2;
    }
    if (sss === 0) return null;
    a = ssv / sss;
    b = mv - a * ms;
    const residuals = keep.map((i) => Math.abs(v[i] - (a * s[i] + b))).sort((p, q) => p - q);
    const limit = Math.max(1.5, 3 * residuals[Math.floor(residuals.length / 2)]);
    const next = keep.filter((i) => Math.abs(v[i] - (a * s[i] + b)) <= limit);
    if (next.length === keep.length) break;
    keep = next;
  }
  const near = s.filter((_, i) => Math.abs(v[i] - (a * s[i] + b)) <= 2).length;
  return { a, b, coverage: positions > 0 ? near / positions : 0 };
}

/** Il bordo di un lato: per ogni riga (o colonna) dentro il margine degli angoli, dove entra il foglio */
function side(edge: Int32Array, from: number, to: number, offset: number): Line | null {
  const margin = Math.round((to - from) * CORNER_MARGIN);
  const s: number[] = [];
  const v: number[] = [];
  for (let k = from + margin; k <= to - margin; k++) {
    if (edge[k] < 0) continue;
    s.push(k + 0.5);
    v.push(edge[k] + offset);
  }
  return fitLine(s, v, to - from - 2 * margin + 1);
}

/** Dove si incontrano x = a·y + b (un lato verticale) e y = c·x + d (uno orizzontale) */
function meet(vertical: Line, horizontal: Line): Point {
  const x = (vertical.a * horizontal.b + vertical.b) / (1 - vertical.a * horizontal.a);
  return { x, y: horizontal.a * x + horizontal.b };
}

const cross = (o: Point, p: Point, q: Point) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);

/** Quanta parte dei pixel dentro il quadrilatero (convesso, in senso orario sullo schermo) si stacca dallo sfondo */
function fill(mask: Uint8Array, width: number, height: number, quad: Point[]): number {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(...ys)));
  let inside = 0;
  let solid = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const p = { x: x + 0.5, y: y + 0.5 };
      let ok = true;
      for (let k = 0; k < 4 && ok; k++) ok = cross(quad[k], quad[(k + 1) % 4], p) >= 0;
      if (!ok) continue;
      inside++;
      solid += mask[y * width + x];
    }
  }
  return inside > 0 ? solid / inside : 0;
}

/** I bordi del foglio nell'immagine, o `found: false` se non sono affidabili */
export function findEdges(img: RgbaImage): Edges {
  const { width, height, data } = img;
  if (width < 16 || height < 16 || data.length < width * height * 4) return NOT_FOUND;

  const { color, threshold } = background(img);
  const mask = new Uint8Array(width * height);
  for (let p = 0; p < width * height; p++) mask[p] = distance(data, p * 4, color) > threshold ? 1 : 0;

  // dove entra il foglio, riga per riga e colonna per colonna (-1 se non c'è)
  const left = new Int32Array(height).fill(-1);
  const right = new Int32Array(height).fill(-1);
  const top = new Int32Array(width).fill(-1);
  const bottom = new Int32Array(width).fill(-1);
  const colRun = new Int32Array(width);
  for (let y = 0; y < height; y++) {
    let run = 0;
    for (let x = 0; x < width; x++) {
      const on = mask[y * width + x];
      run = on ? run + 1 : 0;
      colRun[x] = on ? colRun[x] + 1 : 0;
      if (run === RUN) {
        if (left[y] < 0) left[y] = x - RUN + 1;
        right[y] = x;
      } else if (run > RUN) right[y] = x;
      if (colRun[x] === RUN) {
        if (top[x] < 0) top[x] = y - RUN + 1;
        bottom[x] = y;
      } else if (colRun[x] > RUN) bottom[x] = y;
    }
  }

  const span = (edge: Int32Array): [number, number] | null => {
    let first = -1;
    let last = -1;
    edge.forEach((v, k) => {
      if (v < 0) return;
      if (first < 0) first = k;
      last = k;
    });
    return first < 0 || last - first < 8 ? null : [first, last];
  };
  const rows = span(left);
  const cols = span(top);
  if (!rows || !cols) return NOT_FOUND;

  const leftLine = side(left, rows[0], rows[1], 0);
  const rightLine = side(right, rows[0], rows[1], 1);
  const topLine = side(top, cols[0], cols[1], 0);
  const bottomLine = side(bottom, cols[0], cols[1], 1);
  if (!leftLine || !rightLine || !topLine || !bottomLine) return NOT_FOUND;
  if ([leftLine, rightLine, topLine, bottomLine].some((l) => l.coverage < MIN_COVERAGE)) return NOT_FOUND;

  // i lati verticali x = a·y + b: ruotati in senso orario hanno a negativo
  const deg = (r: number) => (r * 180) / Math.PI;
  const angles = [deg(Math.atan(topLine.a)), deg(Math.atan(bottomLine.a)), -deg(Math.atan(leftLine.a)), -deg(Math.atan(rightLine.a))];
  if (Math.max(...angles) - Math.min(...angles) > MAX_SKEW_DEG) return NOT_FOUND;
  const angle = angles.reduce((sum, a) => sum + a, 0) / angles.length;
  if (Math.abs(angle) > MAX_ANGLE_DEG) return NOT_FOUND;

  const corners: [Point, Point, Point, Point] = [
    meet(leftLine, topLine),
    meet(rightLine, topLine),
    meet(rightLine, bottomLine),
    meet(leftLine, bottomLine),
  ];
  const slack = 2;
  if (corners.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return NOT_FOUND;
  if (corners.some((p) => p.x < -slack || p.y < -slack || p.x > width + slack || p.y > height + slack)) return NOT_FOUND;

  const area =
    Math.abs(corners.reduce((sum, p, k) => sum + p.x * corners[(k + 1) % 4].y - corners[(k + 1) % 4].x * p.y, 0)) / 2;
  if (area < MIN_AREA * width * height) return NOT_FOUND;
  if (fill(mask, width, height, corners) < MIN_FILL) return NOT_FOUND;

  return { found: true, corners, angle };
}

/** La misura su cui lavora la ricerca: il lato lungo ridotto a `long` pixel, mai ingrandito */
export function fitLongSide(width: number, height: number, long = EDGE_SIZE): { width: number; height: number } {
  const scale = Math.min(1, long / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** I bordi trovati su un'immagine ridotta, riportati alla misura vera (`sx`, `sy` = misura vera / misura ridotta) */
export function scaleEdges(edges: Edges, sx: number, sy: number): Edges {
  if (!edges.found) return edges;
  const corners = edges.corners.map((p) => ({ x: p.x * sx, y: p.y * sy })) as [Point, Point, Point, Point];
  return { found: true, corners, angle: edges.angle };
}

/** Il messaggio per `edges.worker.ts`: l'immagine della pagina, che il worker riduce e poi chiude */
export interface EdgesRequest {
  id: number;
  image: ImageBitmap;
}

/** La risposta del worker, con gli angoli nella misura vera dell'immagine */
export interface EdgesResponse {
  id: number;
  edges: Edges;
}
