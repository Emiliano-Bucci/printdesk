// I pezzi che appaiono e spariscono con un movimento (molle e tempi in
// lib/motion.ts): Popover (riquadro, avviso), Unfold (riga che si apre in
// altezza) e Dialog (finestra con il velo). Si scrivono sempre, con `open`, al
// posto di `{open && …}`:
// - l'elemento è nel DOM da quando si apre a quando l'uscita è finita;
// - mentre esce è `inert`: niente clic, fuoco o screen reader, e i clic vanno a
//   quello che c'è sotto. Mostra ancora il contenuto di prima, anche se i dati
//   da cui veniva non ci sono più;
// - ogni apertura riparte da capo, come se fosse montato di nuovo.
// Fermi al loro posto non hanno stili propri: contano solo le classi.
import { animated, type SpringValue } from "@react-spring/web";
import { createContext, Fragment, useContext, useRef, type HTMLAttributes, type ReactNode, type Ref } from "react";
import { css } from "../../styled-system/css";
import { TRAVEL, useReveal, type Reveal } from "../lib/motion";

/** Mentre esce non c'è più per nessuno. `aria-hidden` ripete `inert` per chi non lo conosce */
const gone = (leaving: boolean) => ({ inert: leaving, "aria-hidden": leaving || undefined });

const fade = (t: SpringValue<number>) => t.to((v) => (v === 1 ? "" : v));
const slide = (t: SpringValue<number>, from: number, base = "") => t.to((v) => (v === 1 ? "" : `${base} translateY(${(1 - v) * from}px)`));

/** Il contenuto: durante l'uscita quello dell'ultimo momento in cui era aperto */
function useKept(children: ReactNode, open: boolean, { opening }: Reveal) {
  const kept = useRef(children);
  if (open) kept.current = children;
  return <Fragment key={opening}>{kept.current}</Fragment>;
}

type Attributes = Omit<HTMLAttributes<HTMLElement>, "style" | "hidden">;

/** Un riquadro sopra la pagina, o un avviso a scomparsa: sfuma e si sposta di poco */
export function Popover({
  open,
  from = "above",
  centered = false,
  ref,
  children,
  ...rest
}: Attributes & {
  open: boolean;
  /** Da dove arriva: dall'alto (sotto il suo pulsante), dal basso, o fermo */
  from?: "above" | "below" | "still";
  /** La classe lo centra con `translateX(-50%)`: il movimento lo conserva */
  centered?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  const reveal = useReveal(open);
  const content = useKept(children, open, reveal);
  if (!reveal.shown) return null;
  const travel = { above: -TRAVEL, below: TRAVEL, still: 0 }[from];
  return (
    <animated.div
      ref={ref}
      {...rest}
      {...gone(reveal.leaving)}
      style={{ opacity: fade(reveal.t), transform: slide(reveal.t, travel, centered ? "translateX(-50%)" : "") }}
    >
      {content}
    </animated.div>
  );
}

/**
 * Un pezzo di pagina che si apre in altezza e spinge giù quello che ha sotto.
 * I margini del contenuto restano dentro. Lo spazio interno va su un figlio
 */
export function Unfold({
  open,
  as = "div",
  gap = 0,
  swap = 0,
  children,
  ...rest
}: Attributes & {
  open: boolean;
  as?: "div" | "li" | "span";
  /** Il `gap` della colonna in cui sta: si apre e si chiude con lui */
  gap?: number;
  /** Di quanto si accorcia, aprendosi, la riga sopra: l'altezza parte da lì, e l'insieme non salta */
  swap?: number;
}) {
  const inner = useRef<HTMLDivElement>(null);
  // Un campo che ha preso il fuoco appena nato, quando il pezzo era alto zero:
  // la pagina è scorsa verso quel punto, e il campo può essere finito sotto il bordo
  const reveal = useReveal(open, () => {
    const at = document.activeElement;
    if (!at || !inner.current?.contains(at)) return;
    inner.current.scrollIntoView({ block: "nearest" });
    at.scrollIntoView({ block: "nearest" });
  });
  const content = useKept(children, open, reveal);
  if (!reveal.shown) return null;
  const { t } = reveal;
  const Outer = animated[as] as typeof animated.div;
  const Inner = as === "span" ? "span" : "div";
  // Aperto e fermo l'altezza è la sua; uscendo si parte da 1, che non è fermo
  const height = (v: number) => {
    if (open && v === 1) return "";
    const full = Math.max(0, (inner.current?.getBoundingClientRect().height ?? 0) - swap);
    return `${v * full + (open ? swap : 0)}px`;
  };
  return (
    <Outer
      {...rest}
      {...gone(reveal.leaving)}
      style={{
        display: as === "span" ? "block" : undefined,
        flexShrink: 0,
        opacity: fade(t),
        height: t.to(height),
        // `clip` e non `hidden`: un campo che prende il fuoco appena nato lo farebbe scorrere
        overflow: t.to((v) => (open && v === 1 ? "" : "clip")),
        marginBottom: t.to((v) => (v === 1 || !gap ? "" : `${(v - 1) * gap}px`)),
      }}
    >
      <Inner ref={inner} className={css({ display: "flow-root", scrollMarginBlock: "16px" })}>
        {content}
      </Inner>
    </Outer>
  );
}

const DialogReveal = createContext<Reveal | null>(null);

/** Una finestra sopra la pagina: il velo sfuma, e la scatola sale (DialogBox) */
export function Dialog({ open, children }: { open: boolean; children: ReactNode }) {
  const reveal = useReveal(open);
  const content = useKept(children, open, reveal);
  if (!reveal.shown) return null;
  return (
    <animated.div
      {...gone(reveal.leaving)}
      className={css({ position: "fixed", inset: 0, zIndex: 10, bg: "scrim" })}
      style={{ opacity: fade(reveal.t) }}
      // Un clic sul velo non toglie il fuoco alla finestra
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
    >
      <DialogReveal value={reveal}>{content}</DialogReveal>
    </animated.div>
  );
}

function useDialog() {
  const reveal = useContext(DialogReveal);
  if (!reveal) throw new Error("Serve una Dialog intorno");
  return reveal;
}

/** La finestra sta uscendo: i tasti ascoltati sulla pagina non sono più suoi */
export const useDialogLeaving = () => useDialog().leaving;

/** La scatola dentro la Dialog: l'elemento con il ruolo, il nome e il fuoco */
export function DialogBox({ ref, children, ...rest }: Attributes & { ref?: Ref<HTMLDivElement> }) {
  const { t } = useDialog();
  return (
    <animated.div ref={ref} role="dialog" aria-modal="true" tabIndex={-1} {...rest} style={{ transform: slide(t, TRAVEL) }}>
      {children}
    </animated.div>
  );
}
