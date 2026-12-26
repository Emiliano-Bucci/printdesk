// La fascia in cima alla Scrivania (tavole stampanti/insieme.html e
// insieme-cambia.html): quale stampante, quanto inchiostro, e «Cambia» con
// l'elenco. Lo stato lo dice la pillola.
import { ChevronDown, Printer, Wifi } from "lucide-react";
import { useId, useRef, type RefObject } from "react";
import { css } from "../../styled-system/css";
import { inkPages, type Ink } from "../lib/describe";
import { printerName, type SavedPrinter } from "../lib/storage";
import { boardButtonRaw, buttonPrimaryRaw, buttonSecondaryRaw } from "../ui";
import { ActivePrinter, OtherPrinters, printerDetail, printerList, printerTile, SwitcherFoot, type SwitcherProps } from "./PrinterSwitcher";
import { Popover } from "./Reveal";
import { Cartridge, inkLabel } from "./StatusPill";
import { useDismiss } from "../lib/useDismiss";

export interface ChangeProps extends SwitcherProps {
  /** L'elenco è aperto (da qui si cercano le altre: lo tiene Shell) */
  open: boolean;
  setOpen: (open: boolean) => void;
}

/**
 * `suggested`: quella in uso non risponde e in rete c'è quest'altra (insieme-fuori.html).
 * «Cambia» è lo stesso pulsante nei due casi: l'elenco aperto e il fuoco restano dove sono
 */
export function PrinterStrip({
  inks,
  stale,
  suggested,
  onFocusWithin,
  ...change
}: ChangeProps & { inks: Ink[]; stale: boolean; suggested: SavedPrinter | null; onFocusWithin: (inside: boolean) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <section
      aria-label={suggested ? "Un'altra stampante" : "Stampante in uso"}
      className={suggested ? notice : strip}
      onFocus={() => onFocusWithin(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onFocusWithin(false)}
    >
      {suggested ? (
        <Suggestion
          active={change.active}
          suggested={suggested}
          locked={change.locked}
          onUse={() => {
            // «Usa questa» se ne va: il fuoco passa a «Cambia»
            button.current?.focus({ preventScroll: true });
            change.onUse(suggested);
          }}
        />
      ) : (
        <InUse active={change.active} inks={stale ? [] : inks} />
      )}
      <ChangeButton {...change} button={button} />
    </section>
  );
}

/** Quale stampante, e quanto inchiostro (non quello dell'ultimo contatto, come nella pillola) */
function InUse({ active, inks }: { active: SavedPrinter; inks: Ink[] }) {
  return (
    <>
      <span aria-hidden="true" className={printerTile}>
        <Printer size={18} strokeWidth={2} />
      </span>
      <span className={css({ minW: 0, flex: 1 })}>
        <b title={printerName(active)} className={name}>
          {printerName(active)}
        </b>
        <span data-selectable className={detail}>
          {printerDetail(active)}
        </span>
      </span>
      {inks
        .filter((i) => i.kind !== "other")
        .map((ink) => {
          const pages = inkPages(ink);
          return (
            <span key={ink.label} className={css({ display: "flex", alignItems: "center", gap: "9px", ml: "8px", flexShrink: 0 })}>
              <Cartridge ink={ink} size="strip" />
              <span className={css({ lineHeight: 1.2, fontVariantNumeric: "tabular-nums" })}>
                <b className={css({ display: "block", fontSize: "14.5px", color: ink.low ? "error" : "text" })}>
                  <span className={css({ srOnly: true })}>{inkLabel(ink)} </span>
                  {ink.level === null ? "—" : `${ink.level}%`}
                </b>
                <span className={css({ fontSize: "12.5px", color: "muted" })}>{pages === null ? inkLabel(ink) : `≈ ${pages} pagine`}</span>
              </span>
            </span>
          );
        })}
    </>
  );
}

function Suggestion({ active, suggested, locked, onUse }: { active: SavedPrinter; suggested: SavedPrinter; locked?: string; onUse: () => void }) {
  const mine = printerName(active);
  const title = `${mine} non risponde. Qui c'è ${printerName(suggested)}`;
  return (
    <>
      <Wifi size={20} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, color: "ctl.ghostText" })} />
      <span className={css({ minW: 0, flex: 1 })}>
        <b title={title} className={name}>
          {title}
        </b>
        <span className={detail}>Puoi usare questa: {mine} resta fra le tue stampanti.</span>
      </span>
      <button type="button" tabIndex={0} className={useThis} disabled={!!locked} title={locked} onClick={onUse}>
        Usa questa
      </button>
    </>
  );
}

/** «Cambia» con l'elenco sotto */
function ChangeButton({ button, open, setOpen, active, pill, others, onUse, onAdd, onDetails, locked }: ChangeProps & { button: RefObject<HTMLButtonElement | null> }) {
  const wrap = useRef<HTMLSpanElement>(null);
  const id = useId();
  const close = useDismiss(open, wrap, button, () => setOpen(false));
  const then = (act: () => void) => () => {
    close(false);
    act();
  };
  // Chiusa la finestra «Aggiungi stampante» il fuoco torna al pulsante
  const add = () => {
    close(true);
    onAdd();
  };
  return (
    <span ref={wrap} className={css({ position: "relative", flexShrink: 0, ml: "8px" })}>
      <button
        ref={button}
        type="button"
        tabIndex={0}
        className={changeButton}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label="Cambia stampante"
        disabled={!!locked}
        title={locked}
        onClick={() => setOpen(!open)}
      >
        Cambia
        <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      <Popover open={open} id={id} role="dialog" aria-label="Cambia stampante" className={menu}>
        <ul className={printerList}>
          <ActivePrinter active={active} pill={pill} />
          <OtherPrinters
            others={others}
            locked={locked}
            onUse={(p) => {
              close(true);
              onUse(p);
            }}
          />
        </ul>
        <SwitcherFoot onAdd={add} onDetails={onDetails && then(onDetails)} locked={locked} />
      </Popover>
    </span>
  );
}

const stripRaw = css.raw({
  display: "flex",
  alignItems: "center",
  gap: "14px",
  h: "60px",
  flexShrink: 0,
  pl: "14px",
  pr: "10px",
  borderRadius: "12px",
  bg: "card",
  border: "1px solid {colors.divider}",
});
const strip = css(stripRaw);
const notice = css(stripRaw, { bg: "band.blu", borderColor: "band.bluBorder", "& > :last-child": { ml: 0 } });
const cut = { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
const name = css({ ...cut, fontSize: "15px" });
const detail = css({ ...cut, fontSize: "13px", lineHeight: "20px", pt: "1px", color: "muted" });
const useThis = css(boardButtonRaw, buttonPrimaryRaw, { h: "36px", minH: "36px", px: "16px", fontSize: "14px", flexShrink: 0 });
const changeButton = css(boardButtonRaw, buttonSecondaryRaw, {
  h: "36px",
  minH: "36px",
  px: "16px",
  fontSize: "14px",
  "&[aria-expanded=true]:enabled": { boxShadow: "inset 0 0 0 1px {colors.primary}" },
});
const menu = css({
  position: "absolute",
  // Sotto la fascia, allineato al suo bordo destro
  top: "calc(100% + 19px)",
  right: "-10px",
  zIndex: 11,
  w: "380px",
  // Con tante stampanti scorre, e non esce dalla finestra
  maxH: "calc(100vh - 160px)",
  overflowY: "auto",
  p: "12px",
  bg: "popover.bg",
  color: "text",
  borderRadius: "card",
  boxShadow: "popover",
  fontSize: "15px",
  lineHeight: 1.4,
  textAlign: "left",
});
