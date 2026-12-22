// Il tema scelto nella barra laterale: chiaro, scuro o quello del Mac. La
// pagina lo legge da `data-theme` su <html> (condizione `dark` di
// panda.config.ts); al primo disegno lo mette public/tema.js.
import { loadThemeChoice, saveThemeChoice, type ThemeChoice } from "./storage";

const macDark = () => matchMedia("(prefers-color-scheme: dark)");

/** Il tema da mostrare per una scelta: «Sistema» segue il Mac */
export const themeFor = (choice: ThemeChoice, dark = macDark().matches): "light" | "dark" =>
  choice === "system" ? (dark ? "dark" : "light") : choice;

function show(choice: ThemeChoice) {
  document.documentElement.dataset.theme = themeFor(choice);
}

/** Salva la scelta e la mostra subito */
export function chooseTheme(choice: ThemeChoice) {
  saveThemeChoice(choice);
  show(choice);
}

/** All'avvio: con «Sistema» la pagina cambia quando cambia il Mac, anche ad app aperta */
export function followMacTheme() {
  show(loadThemeChoice());
  macDark().addEventListener("change", () => show(loadThemeChoice()));
}
