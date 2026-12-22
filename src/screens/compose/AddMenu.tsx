// Il menu di «Aggiungi» (componi/aggiungi.html): da dove prendere quello che va sul foglio.
import { ChevronDown, File, FolderOpen, Plus, ScanLine, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { css } from "../../../styled-system/css";
import { Popover } from "../../components/Reveal";
import { buttonSecondaryRaw, Spinner } from "../../ui";

/** Da dove si prende: un file del Mac, lo scanner, i documenti salvati */
export interface AddFrom {
  onFile: () => void;
  /** Arriva con la sua finestra (T10): finché manca la voce non fa niente */
  onScan?: () => void;
  onDocument: () => void;
}

/** Il menu sporge un poco a sinistra del pulsante */
const MENU_LEFT = -6;

export function AddMenu({ from, opening, button }: { from: AddFrom; opening: boolean; button: RefObject<HTMLButtonElement | null> }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // La barra è centrata e cade a frazioni di pixel: il menu si allinea a quelli interi, se no il testo sfuma
  const [left, setLeft] = useState(MENU_LEFT);
  const items: { icon: LucideIcon; title: string; text: string; keys?: string; run?: () => void }[] = [
    { icon: File, title: "Un file", text: "PDF o foto dal Mac", keys: "⌘O", run: from.onFile },
    { icon: ScanLine, title: "Una scansione", text: "Dal vetro o dall'alimentatore", run: from.onScan },
    { icon: FolderOpen, title: "Un documento", text: "Stampe e scansioni salvate", run: from.onDocument },
  ];
  const entries = () => Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);

  useEffect(() => {
    if (!open) return;
    entries()[0]?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Node && wrap.current?.contains(e.target))) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Un file lasciato sulla finestra a menu aperto: finché si apre non se ne aggiungono altri
  useEffect(() => {
    if (opening) setOpen(false);
  }, [opening]);

  const show = () => {
    const x = wrap.current?.getBoundingClientRect().x ?? 0;
    setLeft(Math.round(x + MENU_LEFT) - x);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    // ⌘O apre la scelta del file (Compose)
    if (e.key === "Tab" || (e.metaKey && e.key.toLowerCase() === "o")) return close();
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    all[(to + all.length) % all.length]?.focus({ preventScroll: true });
  };

  return (
    <div ref={wrap} className={css({ position: "relative", display: "flex" })}>
      <button
        ref={button}
        type="button"
        className={addButton}
        disabled={opening}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || open) return;
          e.preventDefault();
          show();
        }}
      >
        {opening ? <Spinner size={16} /> : <Plus size={16} strokeWidth={2} aria-hidden="true" />}
        Aggiungi
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      <div className={css({ position: "absolute", top: "38px", zIndex: 5 })} style={{ left }}>
        <Popover open={open} ref={menu} role="menu" aria-label="Aggiungi" className={list} onKeyDown={onKey}>
          {items.map(({ icon: Icon, title, text, keys, run }) => (
            <button
              key={title}
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-keyshortcuts={keys && "Meta+O"}
              className={item}
              // Una voce illuminata alla volta: il mouse porta con sé il fuoco
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
              onClick={() => {
                close();
                run?.();
              }}
            >
              <span className={tile}>
                <Icon size={18} strokeWidth={2} aria-hidden="true" />
              </span>
              <span className={css({ flex: 1 })}>
                <b className={css({ display: "block", fontSize: "14px", fontWeight: "semibold" })}>{title}</b>
                <span className={small}>{text}</span>
              </span>
              {keys && (
                <span aria-hidden="true" className={small}>
                  {keys}
                </span>
              )}
            </button>
          ))}
        </Popover>
      </div>
    </div>
  );
}

const addButton = css(buttonSecondaryRaw, {
  h: "34px",
  minH: "34px",
  px: "16px",
  fontSize: "14px",
  "&[aria-expanded=true], &[aria-expanded=true]:hover:enabled": { bg: "ctl.secondaryActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
});
const list = css({
  boxSizing: "border-box",
  w: "306px",
  p: "8px",
  borderRadius: "14px",
  bg: "popover.bg",
  boxShadow: "popover",
});
const item = css({
  w: "100%",
  display: "flex",
  alignItems: "center",
  gap: "12px",
  px: "10px",
  py: "9px",
  border: 0,
  borderRadius: "9px",
  bg: "transparent",
  color: "text",
  textAlign: "left",
  fontSize: "15px",
  lineHeight: 1.4,
  transition: "background {durations.ctl} {easings.ctl}",
  _focus: { bg: "ctl.menuActive" },
  "&:active": { bg: "ctl.secondaryActive" },
});
const tile = css({ flex: "none", w: "34px", h: "34px", display: "grid", placeItems: "center", borderRadius: "8px", bg: "found.tile", color: "ctl.ghostText" });
const small = css({ fontSize: "12.5px", fontWeight: "normal", color: "muted" });
