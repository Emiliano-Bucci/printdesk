// La struttura di una tavola HTML senza i suoi dati: elementi, nomi degli
// attributi e classi, più il CSS dei blocchi <style>. I nodi di testo e i
// valori degli attributi (tranne class) restano fuori, così si possono cambiare
// i dati di esempio (testi, date, percentuali negli stili in linea) senza
// cambiare la struttura. La usano src/lib/tavole.test.ts e il fixture
// tavole-struttura.json, generato con la stessa funzione.

const RAW = /<(style|script)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
const TAG = /<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function tagOf(close: string, name: string, attrs: string): string {
  const tag = name.toLowerCase();
  if (close) return `</${tag}>`;
  const parts: string[] = [];
  for (const a of attrs.matchAll(ATTR)) {
    const attr = a[1].toLowerCase();
    const value = a[2] ?? a[3] ?? a[4] ?? "";
    parts.push(attr === "class" ? `class=${value.trim().split(/\s+/).filter(Boolean).sort().join(".")}` : attr);
  }
  return `<${[tag, ...parts.sort()].join(" ")}>`;
}

function tags(html: string, out: string[]) {
  for (const m of html.matchAll(TAG)) out.push(tagOf(m[1], m[2], m[3]));
}

/** Una riga per elemento (apertura e chiusura) e una per il contenuto di ogni <style> */
export function strutturaTavola(html: string): string {
  const source = html.replace(/<!--[\s\S]*?-->/g, "");
  const out: string[] = [];
  let at = 0;
  for (const m of source.matchAll(RAW)) {
    tags(source.slice(at, m.index), out);
    const tag = m[1].toLowerCase();
    out.push(tagOf("", tag, m[2]), `${tag}: ${m[3].replace(/\s+/g, " ").trim()}`, `</${tag}>`);
    at = (m.index ?? 0) + m[0].length;
  }
  tags(source.slice(at), out);
  return out.join("\n");
}

/** Impronta corta e stabile di un testo (cyrb53, senza API di Node) */
export function impronta(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}
