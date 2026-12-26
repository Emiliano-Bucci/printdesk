// I tre puntini (tavole componi/barra-menu.html e recenti/menu.html): quello che si può fare con una cosa sola, un
// elemento, un foglio o un documento, ogni voce con icona e testo. Il menu sta sopra tutta la finestra, perché chi
// contiene il pulsante spesso taglia quello che sporge.
import { Ellipsis, type LucideIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { css } from "../../styled-system/css";
import { useMenu } from "../lib/useMenu";
import { Spinner } from "../ui";
import { Popover } from "./Reveal";

export interface MenuAction {
  icon: LucideIcon;
  label: string;
  /** Il tasto che fa la stessa cosa */
  keys?: string;
  /** Toglie qualcosa: in rosso */
  danger?: boolean;
  /** Comincia un gruppo: un filo sopra */
  group?: boolean;
  disabled?: boolean;
  /** Perché è spenta */
  why?: string;
  /** Il pulsante dei tre puntini: chi apre una domanda ci riporta il fuoco */
  run: (button: HTMLButtonElement | null) => void;
}

const WIDTH = 236;
/** Fra il pulsante e il menu, e fra il menu e il bordo della finestra */
const GAP = 6;
const EDGE = 8;

/** Sotto il pulsante, allineato a sinistra; dove non ci sta passa a destra, o sopra. Sempre dentro la finestra */
export function menuPlace(button: { left: number; right: number; top: number; bottom: number }, height: number, view: { width: number; height: number }) {
  const fits = (left: number) => left >= EDGE && left + WIDTH <= view.width - EDGE;
  const left = fits(button.left) ? button.left : button.right - WIDTH;
  const below = button.bottom + GAP + height <= view.height - EDGE;
  const top = below ? button.bottom + GAP : button.top - GAP - height;
  return {
    left: Math.round(Math.min(Math.max(EDGE, left), view.width - WIDTH - EDGE)),
    top: Math.round(Math.min(Math.max(EDGE, top), Math.max(EDGE, view.height - height - EDGE))),
    above: !below,
  };
}

const ROW = 36;
const LINE = 13;
const PAD = 12;

export function ActionMenu({ label, actions, className, opener, busy }: { label: string; actions: readonly MenuAction[]; className: string; opener?: string; busy?: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const { open, setOpen, menu, close, onMenuKey, onButtonKey } = useMenu(button);
  const [place, setPlace] = useState({ left: 0, top: 0, above: false });
  const show = () => {
    const box = button.current?.getBoundingClientRect();
    if (!box) return;
    const height = PAD + actions.length * ROW + actions.filter((a) => a.group).length * LINE;
    setPlace(menuPlace(box, height, { width: innerWidth, height: innerHeight }));
    setOpen(true);
  };
  // Il menu è fermo nella finestra: se sotto si muove qualcosa si chiude
  useEffect(() => {
    if (!open) return;
    // Il fuoco che era su una voce torna al pulsante
    const away = () => {
      if (menu.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true });
      setOpen(false);
    };
    window.addEventListener("resize", away);
    window.addEventListener("scroll", away, true);
    return () => {
      window.removeEventListener("resize", away);
      window.removeEventListener("scroll", away, true);
    };
  }, [open, setOpen, menu]);

  return (
    <>
      <button
        ref={button}
        type="button"
        tabIndex={0}
        className={className}
        data-opener={opener}
        aria-label={label}
        title="Altre azioni"
        aria-haspopup="menu"
        aria-expanded={open}
        // Sul foglio un clic fuori dagli elementi toglie la scelta, e qui partirebbe un trascinamento
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else show();
        }}
        onKeyDown={onButtonKey(show)}
      >
        {busy ? <Spinner size={14} /> : <Ellipsis size={16} strokeWidth={2} aria-hidden="true" />}
      </button>
      {createPortal(
        <div className={layer} style={{ left: place.left, top: place.top }}>
          <Popover
            open={open}
            from={place.above ? "below" : "above"}
            ref={menu}
            role="menu"
            aria-label={label}
            className={list}
            onKeyDown={onMenuKey}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {actions.map(({ icon: Icon, label: text, keys, danger, group, disabled, why, run }) => (
              <Fragment key={text}>
                {group && <hr className={line} />}
                <button
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={disabled}
                  title={disabled ? why : undefined}
                  className={danger ? dangerItem : item}
                  // Una voce illuminata alla volta: il mouse porta con sé il fuoco
                  onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
                  onClick={() => {
                    close();
                    run(button.current);
                  }}
                >
                  <Icon size={16} strokeWidth={2} aria-hidden="true" className={css({ flex: "none" })} />
                  {text}
                  {keys && (
                    <span aria-hidden="true" className={css({ ml: "auto", fontSize: "12.5px", fontWeight: "normal", color: "muted" })}>
                      {keys}
                    </span>
                  )}
                </button>
              </Fragment>
            ))}
          </Popover>
        </div>,
        document.body,
      )}
    </>
  );
}

// Sopra tutto, anche sopra la pillola: è l'unica cosa aperta
const layer = css({ position: "fixed", zIndex: 30 });
const list = css({ boxSizing: "border-box", w: "236px", p: "6px", borderRadius: "14px", bg: "popover.bg", boxShadow: "popover" });
const line = css({ border: 0, borderTop: "1px solid {colors.popover.divider}", mx: "4px", my: "6px" });
const itemRaw = css.raw({
  w: "100%",
  h: "36px",
  display: "flex",
  alignItems: "center",
  gap: "11px",
  px: "10px",
  border: 0,
  borderRadius: "8px",
  bg: "transparent",
  color: "text",
  textAlign: "left",
  fontSize: "14px",
  fontWeight: "normal",
  lineHeight: 1.4,
  whiteSpace: "nowrap",
  transition: "background {durations.ctl} {easings.ctl}",
  _focus: { bg: "ctl.menuActive" },
  "&:active:enabled": { bg: "ctl.secondaryActive" },
  "&:disabled": { opacity: 0.4, cursor: "default" },
});
const item = css(itemRaw);
const dangerItem = css(itemRaw, { color: "error", _focus: { bg: "ctl.dangerHover" }, "&:active:enabled": { bg: "ctl.dangerActive" } });
