// Le dimensioni di un'immagine lette dall'intestazione, senza decodificarla:
// una foto da 30000 × 30000 si rifiuta prima che occupi gigabyte di memoria.

export interface Size {
  width: number;
  height: number;
}

/** Quanto leggere dall'inizio del file: basta per le intestazioni di PNG e WebP. */
export const HEADER_BYTES = 64 * 1024;

/** Il box "meta" di un HEIC più grande di così non si legge: il file si rifiuta. */
export const MAX_HEIC_META_BYTES = 8 * 1024 * 1024;

/** I formati che PrintDesk sa misurare prima di decodificare, e quindi accetta. */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
export const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|heic|heif)$/i;
/** Per l'attributo accept del selettore di file */
export const IMAGE_ACCEPT = [...IMAGE_TYPES, ".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"].join(",");
/** Tutto quello che PrintDesk apre: PDF e foto */
export const FILE_ACCEPT = `application/pdf,.pdf,${IMAGE_ACCEPT}`;

const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** PNG: il blocco IHDR viene subito dopo la firma. */
export function pngSize(b: Uint8Array): Size | null {
  if (b.length < 24 || u32(b, 0) !== 0x89504e47 || ascii(b, 12, 4) !== "IHDR") return null;
  return { width: u32(b, 16), height: u32(b, 20) };
}

/** WebP: VP8 (con perdita), VP8L (senza perdita) o VP8X (esteso). */
export function webpSize(b: Uint8Array): Size | null {
  if (b.length < 30 || ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") return null;
  const kind = ascii(b, 12, 4);
  if (kind === "VP8 ") return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  if (kind === "VP8L") {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === "VP8X") return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  return null;
}

/**
 * HEIC/HEIF: le proprietà "ispe" dicono la misura di ogni immagine del file
 * (la foto, le tessere, l'anteprima). Conta la più grande: è quella che il
 * decoder dovrà comporre.
 */
export function heicSize(b: Uint8Array): Size | null {
  let best: Size | null = null;
  for (let i = 4; i + 16 <= b.length; i++) {
    // Box "ispe": dimensione (4), "ispe", versione e flag (4), larghezza, altezza
    if (b[i] !== 0x69 || ascii(b, i, 4) !== "ispe") continue;
    const width = u32(b, i + 8);
    const height = u32(b, i + 12);
    if (!best || width * height > best.width * best.height) best = { width, height };
  }
  return best;
}

const bytesOf = async (file: Blob, from: number, length: number) =>
  new Uint8Array(await file.slice(from, from + length).arrayBuffer());

/** Oltre questi passi (segmenti, box, riempitivi) la misura non si cerca più */
export const MAX_SCAN_STEPS = 4096;
/** Il SOF di un JPEG deve stare entro questi byte, o la misura non si cerca più */
export const MAX_JPEG_SCAN_BYTES = 16 * 1024 * 1024;
const CHUNK_BYTES = 64 * 1024;

/**
 * Legge il file a blocchi da 64 KB: le intestazioni vicine si leggono dalla
 * memoria, non con una lettura del file ciascuna (un file fatto apposta con
 * milioni di riempitivi terrebbe appesa l'apertura per minuti).
 */
class ChunkReader {
  private start = 0;
  private chunk = new Uint8Array(0);
  constructor(private readonly file: Blob) {}

  /** `length` byte da `at` (meno, in fondo al file); al massimo un blocco */
  async read(at: number, length: number): Promise<Uint8Array> {
    if (at < this.start || at + length > this.start + this.chunk.length) {
      this.start = at;
      this.chunk = await bytesOf(this.file, at, Math.max(length, CHUNK_BYTES));
    }
    return this.chunk.subarray(at - this.start, at - this.start + length);
  }
}

/**
 * JPEG: scorre i segmenti fino al SOF leggendo solo le loro intestazioni,
 * ovunque si trovino nel file (i metadati APP1 possono essere tanti e grandi),
 * entro `MAX_SCAN_STEPS` passi e `MAX_JPEG_SCAN_BYTES` byte.
 */
async function jpegFileSize(file: Blob): Promise<Size | null> {
  const reader = new ChunkReader(file);
  let i = 2;
  for (let step = 0; step < MAX_SCAN_STEPS && i + 9 <= Math.min(file.size, MAX_JPEG_SCAN_BYTES); step++) {
    const b = await reader.read(i, 9);
    if (b[0] !== 0xff) return null;
    const marker = b[1];
    // Riempitivi 0xFF fra un segmento e l'altro
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    // SOF0..SOF15 tranne DHT (C4), JPG (C8) e DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: u16(b, 5), width: u16(b, 7) };
    }
    // Fine dell'immagine o inizio dei dati compressi prima di un SOF: niente misura
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = u16(b, 2);
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}

/**
 * HEIC/HEIF: le proprietà "ispe" stanno nel box "meta" in cima al file. Si
 * scorrono i box di primo livello (al massimo `MAX_SCAN_STEPS`) e si legge
 * solo "meta", con un tetto.
 */
async function heicFileSize(file: Blob): Promise<Size | null> {
  const reader = new ChunkReader(file);
  let i = 0;
  for (let step = 0; step < MAX_SCAN_STEPS && i + 8 <= file.size; step++) {
    const head = await reader.read(i, 16);
    let size = u32(head, 0);
    let headerBytes = 8;
    if (size === 1) {
      // Dimensione a 64 bit: oltre 4 GB non serve, sopra i 2^53 non si rappresenta
      if (head.length < 16) return null;
      size = u32(head, 8) * 2 ** 32 + u32(head, 12);
      headerBytes = 16;
    } else if (size === 0) {
      size = file.size - i;
    }
    if (size < headerBytes) return null;
    if (ascii(head, 4, 4) === "meta") {
      if (size > MAX_HEIC_META_BYTES) return null;
      return heicSize(await bytesOf(file, i, size));
    }
    i += size;
  }
  return null;
}

/**
 * Le dimensioni dell'immagine senza decodificarla, o null se il formato non
 * si riconosce o la misura non si trova: chi chiama allora rifiuta il file.
 */
export async function readImageSize(file: Blob): Promise<Size | null> {
  const header = await bytesOf(file, 0, HEADER_BYTES);
  if (header.length >= 2 && header[0] === 0xff && header[1] === 0xd8) return jpegFileSize(file);
  if (header.length >= 12 && ascii(header, 4, 4) === "ftyp") return heicFileSize(file);
  return pngSize(header) ?? webpSize(header);
}

const MIN_DPI = 50;
const MAX_DPI = 2400;

/**
 * I punti per pollice scritti nel file, se dicono qualcosa: il blocco pHYs del
 * PNG, la densità JFIF o la risoluzione EXIF del JPEG. 72 è il valore che le
 * fotocamere scrivono sempre (nessuna scelta), e sotto i 50 dpi il valore non
 * ha senso: in quei casi null, e chi chiama usa il suo. Oltre i 2400 dpi si
 * tiene 2400.
 */
export async function readImageDpi(file: Blob): Promise<number | null> {
  const b = await bytesOf(file, 0, HEADER_BYTES);
  const raw = pngSize(b) ? pngDpi(b) : b[0] === 0xff && b[1] === 0xd8 ? jpegDpi(b) : null;
  if (raw === null) return null;
  // Arrotondati: 2835 pixel per metro sono 72,009 dpi
  const dpi = Math.round(raw);
  return dpi !== 72 && dpi >= MIN_DPI ? Math.min(dpi, MAX_DPI) : null;
}

const INCH_PER_METRE = 39.3701;

/** PNG: il blocco pHYs (pixel per metro), fra IHDR e il primo IDAT */
export function pngDpi(b: Uint8Array): number | null {
  for (let i = 8, step = 0; i + 12 <= b.length && step < MAX_SCAN_STEPS; step++) {
    const length = u32(b, i);
    const type = ascii(b, i + 4, 4);
    if (type === "IDAT" || type === "IEND") return null;
    if (type === "pHYs" && length >= 9 && i + 17 <= b.length) {
      const x = u32(b, i + 8);
      // Unità 1: metri. 0: solo le proporzioni, niente misura
      return b[i + 16] === 1 && x > 0 ? x / INCH_PER_METRE : null;
    }
    i += 12 + length;
  }
  return null;
}

/** JPEG: la risoluzione EXIF (APP1) se c'è, altrimenti la densità JFIF (APP0) */
export function jpegDpi(b: Uint8Array): number | null {
  let jfif: number | null = null;
  for (let i = 2, step = 0; i + 4 <= b.length && step < MAX_SCAN_STEPS; step++) {
    if (b[i] !== 0xff) return jfif;
    const marker = b[i + 1];
    if (marker === 0xda || marker === 0xd9 || (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)) return jfif;
    const length = u16(b, i + 2);
    if (length < 2) return jfif;
    const body = i + 4;
    if (marker === 0xe0 && ascii(b, body, 5) === "JFIF\0" && body + 12 <= b.length) {
      const unit = b[body + 7];
      const x = u16(b, body + 8);
      if (x > 0 && unit === 1) jfif = x;
      else if (x > 0 && unit === 2) jfif = x * 2.54;
    }
    if (marker === 0xe1 && ascii(b, body, 6) === "Exif\0\0") {
      const dpi = exifDpi(b.subarray(body + 6, Math.min(b.length, i + 2 + length)));
      if (dpi !== null) return dpi;
    }
    i += 2 + length;
  }
  return jfif;
}

/** EXIF: XResolution (0x011A) e ResolutionUnit (0x0128) della prima IFD */
function exifDpi(t: Uint8Array): number | null {
  if (t.length < 8) return null;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const r16 = (i: number) => (le ? u16le(t, i) : u16(t, i));
  const r32 = (i: number) => (le ? (u16le(t, i) + u16le(t, i + 2) * 65536) : u32(t, i));
  const ifd = r32(4);
  if (ifd + 2 > t.length) return null;
  const count = r16(ifd);
  let x: number | null = null;
  let unit = 2;
  for (let k = 0; k < count; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > t.length) break;
    const tag = r16(e);
    if (tag === 0x0128) unit = r16(e + 8);
    if (tag === 0x011a) {
      const at = r32(e + 8);
      if (at + 8 > t.length) continue;
      const den = r32(at + 4);
      if (den > 0) x = r32(at) / den;
    }
  }
  if (x === null || x <= 0) return null;
  return unit === 3 ? x * 2.54 : unit === 2 ? x : null;
}
