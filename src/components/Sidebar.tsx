// La barra laterale (tavole cp/scrivania-stato.html e le altre della
// contro-proposta): solo le tre voci, larga 220 px. Lo stato della stampante è
// nella pillola della barra del titolo; nell'editor, a finestra intera, la
// barra non c'è.
import { FolderOpen, House, Printer, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";

/** Le tre voci della barra */
export type Place = "scrivania" | "documenti" | "stampante";

interface Props {
  /** La voce della pagina aperta */
  current: Place;
  go: (place: Place) => void;
  /** Quanti documenti ci sono, accanto alla voce */
  documents: number;
}

const ITEMS: { id: Place; label: string; icon: LucideIcon }[] = [
  { id: "scrivania", label: "Scrivania", icon: House },
  { id: "documenti", label: "Documenti", icon: FolderOpen },
  { id: "stampante", label: "Stampante", icon: Printer },
];

export function Sidebar({ current, go, documents }: Props) {
  return (
    <aside
      className={css({
        position: "relative",
        bg: "prussian",
        // Il filo che la separa dal tavolo
        boxShadow: "inset -1px 0 0 {colors.onPrussian.edge}",
        color: "onPrussian",
        minH: 0,
        // In alto lo spazio per i pulsanti rosso/giallo/verde della finestra
        p: "58px 12px 16px",
      })}
    >
      {/* Da qui si trascina la finestra, come dalla barra del titolo accanto */}
      <div data-tauri-drag-region className={css({ position: "absolute", top: 0, left: 0, right: 0, h: "titleBar" })} />
      <nav aria-label="Sezioni" className={css({ display: "flex", flexDirection: "column", gap: "2px", position: "relative" })}>
        {ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={id === current ? "page" : undefined}
            aria-label={id === "documenti" && documents > 0 ? `${label}, ${documents}` : undefined}
            onClick={() => go(id)}
            className={item}
          >
            <Icon size={18} strokeWidth={2} aria-hidden="true" />
            {label}
            {id === "documenti" && documents > 0 && <em className={count}>{documents}</em>}
          </button>
        ))}
      </nav>
    </aside>
  );
}

const item = css({
  display: "flex",
  alignItems: "center",
  gap: "12px",
  h: "40px",
  px: "12px",
  border: 0,
  borderRadius: "8px",
  bg: "transparent",
  color: "onPrussian.soft",
  fontSize: "15px",
  fontWeight: "medium",
  textAlign: "left",
  transition: "background .15s, color .15s",
  _hover: { bg: "onPrussian.hover" },
  _focusVisible: { outline: "2px solid", outlineColor: "onPrussian.sky", outlineOffset: "-2px" },
  "&[aria-current]": { bg: "onPrussian.track", color: "onPrussian.current", fontWeight: "semibold" },
});

const count = css({
  ml: "auto",
  fontStyle: "normal",
  fontSize: "12.5px",
  color: "onPrussian.muted",
  "[aria-current] > &": { color: "onPrussian.current" },
});
