// Il tema in fondo alla barra laterale (tavola cp/tema.html): sole, luna e
// schermo per Chiaro, Scuro e Sistema. Solo icone: il nome sta
// nell'etichetta per gli screen reader e al passaggio del mouse.
import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useId, useState } from "react";
import { css } from "../../styled-system/css";
import { loadThemeChoice, type ThemeChoice } from "../lib/storage";
import { chooseTheme } from "../lib/themeChoice";

const CHOICES: { id: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { id: "light", label: "Chiaro", icon: Sun },
  { id: "dark", label: "Scuro", icon: Moon },
  { id: "system", label: "Sistema", icon: Monitor },
];

export function ThemePicker() {
  const id = useId();
  const [chosen, setChosen] = useState(loadThemeChoice);
  return (
    <div role="group" aria-labelledby={id} className={css({ mt: "auto", position: "relative" })}>
      <span id={id} className={css({ display: "block", px: "12px", mb: "6px", fontSize: "12.5px", fontWeight: "medium", color: "onPrussian.muted" })}>
        Tema
      </span>
      <div className={css({ display: "flex", p: "2px", borderRadius: "8px", bg: "onPrussian.hover" })}>
        {CHOICES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
            tabIndex={0}
            aria-label={label}
            aria-pressed={id === chosen}
            title={label}
            onClick={() => {
              setChosen(id);
              chooseTheme(id);
            }}
            className={option}
          >
            <Icon size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

const option = css({
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  minW: 0,
  h: "32px",
  p: 0,
  border: 0,
  borderRadius: "6px",
  bg: "transparent",
  color: "onPrussian.soft",
  transition: "background .15s, color .15s",
  "&:hover": { bg: { base: "onPrussian.track", _dark: "onPrussian.pressed" } },
  "&:active, &:active:hover": { bg: { base: "onPrussian.pressed", _dark: "onPrussian.track" } },
  _focusVisible: { outline: "2px solid", outlineColor: "focusRing", outlineOffset: "-2px" },
  "&[aria-pressed=true], &[aria-pressed=true]:hover, &[aria-pressed=true]:active:hover": {
    bg: { base: "card", _dark: "onPrussian.track" },
    color: "onPrussian.current",
    boxShadow: { base: "0 1px 2px rgba(33,35,40,.16)", _dark: "0 1px 2px rgba(0,0,0,.4)" },
  },
});
