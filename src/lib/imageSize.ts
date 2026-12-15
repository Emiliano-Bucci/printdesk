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
