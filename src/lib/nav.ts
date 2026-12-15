// Navigazione minima tra le sezioni (tappa 4). La tappa 2 aggiunge Stampa:
// al merge si riconcilia qui, e PrinterZone legge da questo contesto.
import { createContext, useContext } from "react";

export type Section = "status" | "scan" | "archive";

export interface Nav {
  section: Section;
  go: (section: Section) => void;
}

export const NavContext = createContext<Nav | null>(null);

/** null fuori da una schermata con le sezioni (per esempio la ricerca) */
export const useNav = () => useContext(NavContext);
