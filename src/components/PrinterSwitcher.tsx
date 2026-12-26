// L'elenco delle stampanti e il cambio, uguale nel riquadro della pillola,
// sotto la fascia della Scrivania e nella pagina Stampanti (tavole
// stampanti/insieme-cambia.html, pillola.html e pagina.html): quella in uso in
// cima, poi le altre con come stanno adesso (useNearby) e «Usa».
import { Check, Plus, Printer } from "lucide-react";
import type { ReactNode } from "react";
import { css, cva } from "../../styled-system/css";
import type { PillTone, StatusView } from "../lib/statusView";
import { printerKey, printerModel, printerName, type SavedPrinter } from "../lib/storage";
import type { Neighbour, NearbyState } from "../lib/useNearby";
import { boardButtonRaw, boardGhostRaw, buttonSecondaryRaw } from "../ui";

export interface SwitcherProps {
  active: SavedPrinter;
  /** Come sta quella in uso: la stessa parola e lo stesso colore della pillola */
  pill: Pick<StatusView["pill"], "word" | "tone">;
  others: Neighbour[];
  onUse: (p: SavedPrinter) => void;
  onAdd: () => void;
  /** La pagina della stampante */
  onDetails?: () => void;
  /** Perché ora non si cambia (una stampa o una scansione in corso) */
  locked?: string;
}

const TONE: Record<NearbyState, PillTone> = { ready: "ok", trouble: "warn", online: "idle", missing: "idle", looking: "idle" };

/** La seconda riga: il modello se ha un nome suo, se no l'indirizzo */
export const printerDetail = (p: SavedPrinter) => (p.name ? printerModel(p) : p.target.host);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function ActivePrinter({ active, pill }: Pick<SwitcherProps, "active" | "pill">) {
  return (
    <PrinterRow printer={active} tone={pill.tone} word={lower(pill.word)} current>
      <Chosen>In uso</Chosen>
    </PrinterRow>
  );
}

export function OtherPrinters({ others, onUse, locked }: Pick<SwitcherProps, "others" | "onUse" | "locked">) {
  return others.map(({ printer, state, word }) => (
    <PrinterRow
      key={printerKey(printer)}
      printer={printer}
      tone={TONE[state]}
      // Durante un lavoro non si cerca: come sta non si sa
      word={locked && state === "looking" ? "" : word}
      away={state === "missing"}
    >
      {/* Anche una non trovata: chi l'ha aggiunta con l'indirizzo può non vederla mai nella ricerca */}
      <button
        type="button"
        // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
        tabIndex={0}
        className={state === "missing" ? useQuiet : useButton}
        disabled={!!locked}
        title={locked}
        aria-label={`Usa ${printerName(printer)}`}
        onClick={() => onUse(printer)}
      >
        Usa
      </button>
    </PrinterRow>
  ));
}

function PrinterRow({
  printer,
  tone,
  word,
  current = false,
  away = false,
  children,
}: {
  printer: SavedPrinter;
  tone: PillTone;
  word: string;
  current?: boolean;
  away?: boolean;
  children: ReactNode;
}) {
  return (
    <PrinterItem
      name={printerName(printer)}
      current={current}
      away={away}
      detail={
        <>
          <i aria-hidden="true" className={rowDot({ tone })} />
          {/* Si accorcia il modello, come sta resta intero */}
          <span className={ellipsis}>{printerDetail(printer)}</span>
          {word && <span className={css({ flexShrink: 0, ml: "-6px" })}>, {word}</span>}
        </>
      }
    >
      {children}
    </PrinterItem>
  );
}

/** Una stampante in un elenco: l'icona, il nome, una riga sotto e a destra cosa se ne fa */
export function PrinterItem({ name, detail, current, away, children }: { name: string; detail: ReactNode; current?: boolean; away?: boolean; children: ReactNode }) {
  return (
    <li className={row} data-current={current || undefined} data-away={away || undefined}>
      <span aria-hidden="true" className={printerTile}>
        <Printer size={18} strokeWidth={2} />
      </span>
      <span className={css({ flex: 1, minW: 0 })}>
        <b title={name} className={rowName}>
          {name}
        </b>
        <span className={rowDetail}>{detail}</span>
      </span>
      {children}
    </li>
  );
}

/** «In uso», «Scelta»: con la spunta, al posto del pulsante */
export function Chosen({ children }: { children: ReactNode }) {
  return (
    <span className={inUse}>
      <Check size={14} strokeWidth={2} aria-hidden="true" />
      {children}
    </span>
  );
}

/** In fondo all'elenco: aggiungerne una, e la pagina con i dettagli */
export function SwitcherFoot({ onAdd, onDetails, locked }: { onAdd: () => void; onDetails?: () => void; locked?: string }) {
  return (
    <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between", mt: "8px", pt: "8px", px: "4px", borderTop: "1px solid {colors.popover.divider}" })}>
      <button type="button" tabIndex={0} className={footButton} onClick={onAdd} disabled={!!locked} title={locked}>
        <Plus size={16} strokeWidth={2} aria-hidden="true" />
        Aggiungi stampante
      </button>
      {onDetails && (
        <button type="button" tabIndex={0} className={footButton} onClick={onDetails}>
          Dettagli
        </button>
      )}
    </div>
  );
}

/** L'elenco in una scheda sua: nella pagina Stampanti e in «Aggiungi stampante» */
export const printerCard = css({ listStyle: "none", m: 0, p: "4px", border: "1px solid {colors.divider}", borderRadius: "12px", bg: "card", "& > li + li": { mt: "2px" } });
export const printerList = css({ listStyle: "none", m: 0, p: 0 });
/** L'icona della stampante nel quadratino verde chiaro (`.st .tl`) */
export const printerTile = css({
  w: "36px",
  h: "36px",
  flexShrink: 0,
  borderRadius: "9px",
  bg: "found.tile",
  color: "ctl.ghostText",
  display: "grid",
  placeItems: "center",
  "[data-away] > &": { color: "muted" },
});
const ellipsis = css({ minW: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
const row = css({
  display: "flex",
  alignItems: "center",
  gap: "12px",
  minH: "56px",
  px: "10px",
  py: "8px",
  borderRadius: "10px",
  "&[data-current]": { bg: "popover.job" },
});
const rowName = css({
  display: "block",
  fontSize: "14.5px",
  fontWeight: 650,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  "[data-away] &": { color: "muted" },
});
const rowDetail = css({ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", color: "muted", whiteSpace: "nowrap" });
const rowDot = cva({
  base: { w: "7px", h: "7px", borderRadius: "50%", flexShrink: 0 },
  variants: {
    tone: { ok: { bg: "pillDot.ok" }, busy: { bg: "pillDot.busy" }, warn: { bg: "pillDot.warn" }, block: { bg: "pillDot.block" }, idle: { bg: "pillDot.idle" } },
  },
});
const inUse = css({ display: "inline-flex", alignItems: "center", gap: "5px", flexShrink: 0, fontSize: "13px", fontWeight: "semibold", color: "ctl.ghostText" });
const small = { h: "32px", minH: "32px", px: "16px", fontSize: "13px", flexShrink: 0 } as const;
export const useButton = css(boardButtonRaw, buttonSecondaryRaw, small);
const useQuiet = css(boardGhostRaw, small);
const footButton = css(boardGhostRaw, { px: "6px" });
