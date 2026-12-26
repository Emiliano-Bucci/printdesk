// La barra laterale (tavole cp/scrivania-stato.html e le altre della
// contro-proposta): le tre voci e in fondo il tema, larga 220 px. Lo stato della stampante è
// nella pillola della barra del titolo; nell'editor, a finestra intera, la
// barra non c'è.
import type { ButtonHTMLAttributes } from "react";
import { FolderOpen, House, Printer, type LucideIcon } from "lucide-react";
import { css } from "../../styled-system/css";
import { ThemePicker } from "./ThemePicker";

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
  { id: "stampante", label: "Stampanti", icon: Printer },
];

export function Sidebar({ current, go, documents }: Props) {
  return (
    <aside
      className={css({
        position: "relative",
        display: "flex",
        flexDirection: "column",
        bg: "prussian",
        // Il filo che la separa dal tavolo
        boxShadow: "inset -1px 0 0 {colors.onPrussian.edge}",
        color: "onPrussian",
        minH: 0,
        // In alto lo spazio per i pulsanti rosso/giallo/verde della finestra
        p: "var(--lights-top) 12px 16px",
      })}
    >
      {/* Da qui si trascina la finestra, come dalla barra del titolo accanto */}
      <div data-tauri-drag-region className={css({ position: "absolute", top: 0, left: 0, right: 0, h: "titleBar" })} />
      <nav aria-label="Sezioni" className={css({ display: "flex", flexDirection: "column", gap: "2px", position: "relative" })}>
        {ITEMS.map(({ id, label, icon }) => (
          <NavItem
            key={id}
            icon={icon}
            label={label}
            current={id === current}
            count={id === "documenti" && documents > 0 ? documents : undefined}
            onClick={() => go(id)}
          />
        ))}
      </nav>
      <ThemePicker />
    </aside>
  );
}

/**
 * Una voce della barra laterale (va su un fondo `prussian`). Sopra, premuta e
 * scelta cambiano il fondo come nella tavola Stati; l'anello del fuoco sta
 * dentro la voce (−2 px), dove la barra non lo taglia.
 */
export function NavItem({
  icon: Icon,
  label,
  current = false,
  count,
  disabled,
  onClick,
  ...rest
}: {
  icon: LucideIcon;
  label: string;
  current?: boolean;
  /** Il numero accanto alla voce (i documenti) */
  count?: number;
  disabled?: boolean;
  onClick: () => void;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "children">) {
  return (
    <button
      {...rest}
      type="button"
      // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
      tabIndex={0}
      aria-current={current ? "page" : undefined}
      aria-label={count !== undefined ? `${label}, ${count}` : undefined}
      disabled={disabled}
      onClick={onClick}
      className={item}
    >
      <Icon size={18} strokeWidth={2} aria-hidden="true" />
      {label}
      {count !== undefined && <em className={countStyle}>{count}</em>}
    </button>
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
  transition: "background {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "onPrussian.hover" },
  "&:active:enabled, &:active:hover:enabled": { bg: "onPrussian.pressed" },
  _focusVisible: { outline: "2px solid", outlineColor: "focusRing", outlineOffset: "-2px" },
  "&[aria-current], &[aria-current]:hover:enabled, &[aria-current]:active:hover:enabled": {
    bg: "onPrussian.track",
    color: "onPrussian.current",
    fontWeight: "semibold",
  },
  // Sulla voce scelta l'anello prende il colore del testo e sta 2 px dentro il
  // bordo: attaccato alla barra, al buio, si confonderebbe con il suo fondo
  "&[aria-current]:focus-visible": { outlineColor: "onPrussian.current", outlineOffset: "-4px" },
  _disabled: { color: "onPrussian.muted", cursor: "not-allowed" },
});

const countStyle = css({
  ml: "auto",
  fontStyle: "normal",
  fontSize: "12.5px",
  color: "onPrussian.muted",
  "[aria-current] > &": { color: "onPrussian.current" },
});
