// Piccole parole dei testi per l'utente, in comune fra stampa e pagine.

/** "1 pagina", "3 pagine" */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "pagina 2", o "pagina bianca" per il retro vuoto dell'ultimo foglio */
export const pageLabel = (sheet: { page: number | null }) => (sheet.page === null ? "pagina bianca" : `pagina ${sheet.page}`);

/** "la pagina 3", o la pagina bianca di un retro */
export const pageWords = (sheet: { page: number | null }) => `la ${pageLabel(sheet)}`;
