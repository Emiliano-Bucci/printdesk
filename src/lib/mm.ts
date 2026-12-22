// I millimetri come si leggono e si scrivono: un decimale, con la virgola.
export const TENTH = 0.1;

/** 62, 61,5: al decimo di millimetro */
export const formatTenths = (n: number): string => (Math.round(n / TENTH) / 10 + 0).toLocaleString("it-IT", { maximumFractionDigits: 1, useGrouping: false });

/** Il numero scritto in un campo, con la virgola o con il punto; null se non è un numero */
export function parseNumber(text: string): number | null {
  const plain = text.trim().replace(",", ".").replace(/\s*(mm|gradi|°)$/i, "");
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
}
