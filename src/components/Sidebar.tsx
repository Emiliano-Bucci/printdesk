// La barra laterale sul blu di Prussia: tre voci in alto e lo stato della
// stampante in fondo. Piena (256 px) o a icone (84 px), quando un documento è
// aperto e all'editor serve spazio.
import type { ReactNode } from "react";
import { Folder, House, Printer, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";
import { Rings } from "./Rings";

/** Le tre voci della barra */
export type Place = "scrivania" | "documenti" | "stampante";

interface Props {
  /** La voce della pagina aperta */
  current: Place;
  /** Aperta una sua sottopagina (Stampa, Scansione): aria-current="true" invece di "page" */
  sub?: boolean;
  go: (place: Place) => void;
  /** Quanti documenti ci sono, accanto alla voce */
  documents: number;
  narrow?: boolean;
  /** Il blocco di stato, in fondo */
  children: ReactNode;
}

const ITEMS: { id: Place; label: string; icon: LucideIcon }[] = [
  { id: "scrivania", label: "Scrivania", icon: House },
  { id: "documenti", label: "Documenti", icon: Folder },
  { id: "stampante", label: "Stampante", icon: Printer },
];

export function Sidebar({ current, sub, go, documents, narrow, children }: Props) {
  return (
    <aside
      className={css({
        position: "relative",
        overflow: "hidden",
        bg: "prussian",
        // Al buio la barra è piena, senza la sfumatura del modo chiaro
        backgroundImage: { base: "token(gradients.printerZone)", _dark: "none" },
        color: "onPrussian",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        minH: 0,
      })}
      // In alto lo spazio per i pulsanti rosso/giallo/verde della finestra
      style={{ padding: narrow ? "58px 8px 16px" : "58px 16px 20px" }}
    >
      <Rings />
      <nav aria-label="Sezioni" className={css({ display: "flex", flexDirection: "column", gap: "4px", position: "relative" })}>
        {ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={id === current ? (sub ? "true" : "page") : undefined}
            aria-label={id === "documenti" && documents > 0 ? `${label}, ${documents}` : undefined}
            onClick={() => go(id)}
            className={narrow ? railItem : item}
          >
            <Icon size={narrow ? 20 : 18} strokeWidth={2} aria-hidden="true" />
            {label}
            {id === "documenti" && documents > 0 && !narrow && (
              <em className={css({ ml: "auto", fontStyle: "normal", fontSize: "12px", color: "onPrussian.muted" })}>
                {documents}
              </em>
            )}
          </button>
        ))}
      </nav>
      <div className={css({ position: "relative" })}>{children}</div>
    </aside>
  );
}

const itemBase = {
  display: "flex",
  alignItems: "center",
  border: 0,
  borderRadius: "12px",
  color: "onPrussian.soft",
  bg: "transparent",
  transition: "background .15s, color .15s",
  _hover: { bg: "onPrussian.hover", color: "onPrussian" },
  _focusVisible: { outline: "2px solid", outlineColor: "onPrussian.sky", outlineOffset: "2px" },
  "&[aria-current]": { bg: "onPrussian.track", color: "onPrussian", fontWeight: "semibold" },
} as const;

const item = css(itemBase, {
  minH: "touch",
  gap: "11px",
  px: "12px",
  fontSize: "15px",
  fontWeight: "medium",
  textAlign: "left",
});

const railItem = css(itemBase, {
  flexDirection: "column",
  justifyContent: "center",
  gap: "3px",
  py: "8px",
  minH: "58px",
  fontSize: "11px",
  fontWeight: "medium",
});
