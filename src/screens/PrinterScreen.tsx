// Stampante (tavole cp/stampante.html, -dettagli, -riposo e -nonrisponde): a
// sinistra le stampanti ricordate (tavola stampanti/pagina.html), lo stato come titolo con il pallino e la frase, le
// cartucce grandi con la linea del 20% e la nota sulla stima. A destra
// gli elenchi Manutenzione, Energia, Collegamento (con i dettagli tecnici richiudibili) e Dalle altre app; quando la stampante
// non risponde, al loro posto «Proviamo a ritrovarla» (Trouble) e le cartucce
// dell'ultimo contatto sbiadite. Pagine, firmware, rete e stand-by arrivano da
// maintenance.rs (usePrinterDetails).
import { openUrl } from "@tauri-apps/plugin-opener";
import { ChevronDown, CircleAlert, ExternalLink, Info, Pencil, Plus, Wifi, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import { css, cva } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import type { Endpoint, PrinterStatus } from "../api";
import { ActivePrinter, OtherPrinters, printerCard, type SwitcherProps } from "../components/PrinterSwitcher";
import { Question } from "../components/Question";
import { Unfold } from "../components/Reveal";
import { TRICOLOR } from "../components/StatusPill";
import { formatContact, inkPages, knownInks, LOW_INK_PERCENT, type Ink } from "../lib/describe";
import { networkText, readValue, thousandsText } from "../lib/details";
import { PRINTER_NAME_MAX, printerKey, printerModel, printerName, type SavedPrinter } from "../lib/storage";
import type { PrinterDetailsState } from "../lib/usePrinterDetails";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { webPanelUrl } from "../lib/webPanel";
import { minutesLeft } from "../lib/maintenanceTime";
import { MAINTENANCE_WORD, type PillTone, type StatusView } from "../lib/statusView";
import { boardGhostRaw, fieldRaw, Pill, Spinner } from "../ui";
import { button, ghostRaw, PrinterList, row, rowHint, rowIcon, rowRaw, rowText, rowTitle } from "./printer/list";
import { Maintenance } from "./printer/Maintenance";
import { PdfService } from "./printer/PdfService";
import { PowerSettings } from "./printer/PowerSettings";
import { AlertTrouble, hasAlerts, isSilent, shownStatus, Trouble } from "./Trouble";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  /** Le stesse parole della pillola */
  view: StatusView;
  /** L'elenco delle stampanti, lo stesso della pillola */
  switcher: SwitcherProps;
  onRename: (name: string) => void;
  onForget: () => void;
  /** C'è una sua stampa da riprendere: togliendola si perde */
  resumable: boolean;
  onScan: () => void;
  /** Assente durante una stampa o una scansione */
  onSearch?: () => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
  locked?: string;
  details: PrinterDetailsState;
  /** L'ora di Shell, che si rinfresca durante la manutenzione */
  now: number;
}

/** La frase sotto «A riposo» (tavola cp/stampante-riposo.html) */
const ASLEEP = "Si sveglia da sola alla prossima stampa: ci mette qualche secondo in più.";

export function PrinterScreen({ printer, state, view, switcher, onRename, onForget, resumable, onScan, onSearch, onManual, locked, details, now: clock }: Props) {
  const silent = isSilent(state);
  // Cambiata o tolta la stampante il pulsante premuto se ne va: il fuoco va al titolo dell'elenco
  const listTitle = useRef<HTMLHeadingElement>(null);
  const toList = () => listTitle.current?.focus({ preventScroll: true });
  const d = details.details;
  const network = readValue(d?.network);
  const networkName = network ? networkText(network) : null;
  const webPanel = webPanelUrl(printer.target.host);
  // La manutenzione in corso è il titolo (tavola cp/stampante-puliziaincorso),
  // se non c'è un problema da dire prima
  const run = details.run;
  const care = run && (run.phase === "running" || run.phase === "unsure") && !silent && !view.alert && !view.stopped ? run : null;
  const now = Math.max(clock, care?.since ?? 0);
  const word = care ? MAINTENANCE_WORD[care.command] : view.powerSave ? "A riposo" : view.word;
  const detail = care
    ? care.phase === "unsure"
      ? `Forse in corso: aspetta al massimo ${minutesLeft(care.until, now)}.`
      : `Ci mette al massimo ${minutesLeft(care.until, now)}. Le stampe aspettano che finisca.`
    : view.powerSave
      ? ASLEEP
      : view.detail;

  return (
    <main className={page}>
      <div className={left}>
        <Mine
          title={listTitle}
          switcher={{
            ...switcher,
            onUse: (p) => {
              switcher.onUse(p);
              toList();
            },
          }}
        />
        <div>
          <div className={css({ display: "flex", alignItems: "center", gap: "10px" })}>
            <span aria-hidden="true" className={dot({ tone: care ? "busy" : titleTone(view) })} />
            <h2 className={title}>
              {word}
              {view.busy && (
                <span className={css({ display: "inline-flex", verticalAlign: "middle", ml: "10px", color: "primary" })}>
                  <Spinner size={22} />
                </span>
              )}
            </h2>
          </div>
          <p className={css({ m: 0, mt: "6px", color: "muted" })}>{detail}</p>
          {view.stopped && (
            <Pill surface="card" tone="alert" className={css({ mt: "10px" })}>
              Ferma
            </Pill>
          )}
        </div>
        {view.inks.length > 0 && (
          <>
            <div className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" })}>
              {view.inks.map((ink) => (
                <InkBlock key={ink.label} ink={ink} stale={view.stale} />
              ))}
            </div>
            <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>
              {INK_NOTE[knownInks(view.inks)]} la linea tratteggiata è il {LOW_INK_PERCENT}%: lì ti avvisiamo.
            </p>
          </>
        )}
        <Own key={printerKey(printer)} printer={printer} last={switcher.others.length === 0} onRename={onRename}
          resumable={resumable}
          onForget={() => {
            onForget();
            toList();
          }}
          locked={locked}
        />
      </div>

      <div className={right}>
        {silent ? (
          <Trouble state={state} onScan={onScan} onSearch={onSearch} onManual={onManual} locked={locked} network={networkName} />
        ) : (
          <>
            <Unfold open={hasAlerts(state)} gap={20}>
              <AlertTrouble state={state} />
            </Unfold>
            <Maintenance key={printerKey(printer)} details={details} locked={locked} now={now} />
            <PowerSettings details={d} failed={details.failed} webPanel={webPanel} />
            <Connection
              printer={printer}
              state={state}
              network={networkName}
              details={details}
              webPanel={webPanel}
            />
            <PdfService />
          </>
        )}
      </div>
    </main>
  );
}

/** Le stampanti ricordate: quella in uso, le altre, e «Aggiungi» */
function Mine({ switcher, title }: { switcher: SwitcherProps; title: Ref<HTMLHeadingElement> }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between", mb: "6px" })}>
        <h3 ref={title} id={id} tabIndex={-1} className={css({ outline: "none", m: 0, fontSize: "15px", fontWeight: 650, letterSpacing: "-.005em" })}>
          Le tue stampanti
        </h3>
        <button type="button" tabIndex={0} aria-label="Aggiungi stampante" className={smallAction} onClick={switcher.onAdd} disabled={!!switcher.locked} title={switcher.locked}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          Aggiungi
        </button>
      </div>
      <ul className={printerCard}>
        <ActivePrinter active={switcher.active} pill={switcher.pill} />
        <OtherPrinters others={switcher.others} onUse={switcher.onUse} locked={switcher.locked} />
      </ul>
    </section>
  );
}

/** Il nome di quella in uso, e toglierla dall'elenco */
function Own({
  printer,
  last,
  resumable,
  onRename,
  onForget,
  locked,
}: {
  printer: SavedPrinter;
  last: boolean;
  resumable: boolean;
  onRename: (name: string) => void;
  onForget: () => void;
  locked?: string;
}) {
  const name = printerName(printer);
  const [value, setValue] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const renaming = value !== null;
  // Il campo si apre con il nome già scelto; chiuso, il fuoco torna al pulsante
  const wasRenaming = useRef(false);
  useEffect(() => {
    if (renaming) field.current?.select();
    else if (wasRenaming.current) renameButton.current?.focus({ preventScroll: true });
    wasRenaming.current = renaming;
  }, [renaming]);
  // Un lavoro partito nel frattempo: non si toglie più
  useEffect(() => {
    if (locked) setAsking(false);
  }, [locked]);

  if (renaming) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRename(value);
          setValue(null);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          setValue(null);
        }}
      >
        <input
          ref={field}
          type="text"
          aria-label="Nome della stampante"
          placeholder={printerModel(printer)}
          value={value}
          maxLength={PRINTER_NAME_MAX}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setValue(e.target.value)}
          className={css(fieldRaw, { w: "100%", h: "38px", px: "12px", fontSize: "15px" })}
        />
        <div className={css({ display: "flex", gap: "8px", mt: "8px" })}>
          <button type="submit" tabIndex={0} className={button}>
            Salva
          </button>
          <button type="button" tabIndex={0} className={smallAction} onClick={() => setValue(null)}>
            Annulla
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className={css({ position: "relative", display: "flex", gap: "18px", m: "-4px 0 0 -6px" })}>
      <button ref={renameButton} type="button" tabIndex={0} title={`Rinomina ${name}`} className={smallAction} onClick={() => setValue(printer.name ?? "")}>
        <Pencil size={15} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
        <span className={css({ minW: 0, overflow: "hidden", textOverflow: "ellipsis" })}>Rinomina {name}</span>
      </button>
      <button ref={removeButton} type="button" tabIndex={0} aria-label={`Togli ${name}`} className={smallAction} style={{ flexShrink: 0 }} onClick={() => setAsking(true)} disabled={!!locked} title={locked}>
        <X size={15} strokeWidth={2} aria-hidden="true" />
        Togli
      </button>
      <Question
        open={asking}
        title={`Togliere ${name}?`}
        text={`${last ? "È l'unica: per stampare ne sceglierai un'altra. I documenti salvati restano." : "Si passa a un'altra delle tue. Puoi riaggiungerla quando vuoi."}${resumable ? " La stampa rimasta a metà non si potrà più riprendere." : ""}`}
        confirm="Togli"
        onCancel={() => {
          setAsking(false);
          removeButton.current?.focus({ preventScroll: true });
        }}
        onConfirm={() => {
          setAsking(false);
          onForget();
        }}
        className={css({ bottom: "calc(100% + 8px)", left: "6px", zIndex: 2 })}
      />
    </div>
  );
}

const smallAction = css(boardGhostRaw, { h: "30px", minH: "30px", px: "6px", minW: 0 });

/** Il colore del pallino del titolo: verde pronta, anche con l'inchiostro basso (lo dicono le cartucce) */
function titleTone(view: StatusView): PillTone {
  if (view.silent === "unreachable") return "idle";
  if (view.silent || view.alert || view.stopped) return "block";
  if (view.busy) return "busy";
  if (view.powerSave || view.word === "Un attimo") return "idle";
  return "ok";
}

const page = css({
  display: "flex",
  minW: 0,
  minH: 0,
  bg: "zone",
  overflow: "hidden",
  fontSize: "15px",
  lineHeight: 1.4,
});

const left = css({
  w: "380px",
  flexShrink: 0,
  p: "24px 28px",
  display: "flex",
  flexDirection: "column",
  gap: "20px",
  borderRight: "1px solid {colors.divider}",
  overflowY: "auto",
});

const right = css({
  flex: 1,
  minW: 0,
  p: "28px 32px",
  display: "flex",
  flexDirection: "column",
  gap: "20px",
  overflowY: "auto",
});

/** Lo stato come titolo (`h1.t` della tavola) */
const title = css({ m: 0, fontSize: "30px", fontWeight: 700, letterSpacing: "-.02em", lineHeight: 1.1, fontVariationSettings: '"opsz" 72' });

const dot = cva({
  base: { w: "11px", h: "11px", borderRadius: "50%", flexShrink: 0 },
  variants: {
    tone: {
      ok: { bg: "pillDot.ok" },
      busy: { bg: "pillDot.busy" },
      warn: { bg: "pillDot.warn" },
      block: { bg: "pillDot.block" },
      idle: { bg: "pillDot.idle" },
    },
  },
});

const INK_NOTE = {
  all: "Cartucce HP 302. Le pagine sono una stima sulla loro resa;",
  some: "Stimo le pagine solo della HP 302: dell'altra cartuccia non conosco la resa;",
  none: "Non conosco la resa di queste cartucce, quindi non stimo le pagine;",
};

/** "Nero", "Colore": la tricromia si chiama col suo colore */
const inkName = (ink: Ink) => (ink.kind === "black" ? "Nero" : ink.kind === "color" ? "Colore" : ink.label);

/**
 * Una cartuccia grande con la percentuale, il nome e le pagine stimate (o «In
 * esaurimento»). Con un dato vecchio (`stale`) sbiadisce solo il disegno: il testo si legge
 */
function InkBlock({ ink, stale }: { ink: Ink; stale: boolean }) {
  const name = inkName(ink);
  const pages = inkPages(ink);
  return (
    <div className={css({ display: "flex", alignItems: "flex-end", gap: "12px", minW: 0 })}>
      <span
        role="img"
        aria-label={ink.level === null ? `${name}: livello sconosciuto` : `${name} al ${ink.level} per cento`}
        className={cartridge}
        style={{ opacity: stale ? 0.5 : undefined }}
      >
        {ink.kind !== "other" && (
          <i
            className={css({ position: "absolute", left: 0, right: 0, bottom: 0, display: "block" })}
            style={{ height: `${Math.min(100, Math.max(0, ink.level ?? 0))}%`, background: ink.kind === "color" ? TRICOLOR : token.var("colors.cartridge.black") }}
          />
        )}
        <b
          className={css({ position: "absolute", left: 0, right: 0, borderTop: "1.5px dashed {colors.cartridge.mark}" })}
          style={{ bottom: `${LOW_INK_PERCENT}%` }}
        />
      </span>
      <div className={css({ minW: 0 })}>
        <b className={css({ display: "block", fontSize: "26px", fontWeight: 700, letterSpacing: "-.02em", lineHeight: 1, fontVariantNumeric: "tabular-nums" })}>
          {ink.level === null ? "—" : `${ink.level}%`}
        </b>
        <b className={css({ display: "block", mt: "5px", fontSize: "14px", fontWeight: 700 })}>{name}</b>
        {ink.low ? (
          <span className={css({ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12.5px", fontWeight: 550, color: "warningText" })}>
            <CircleAlert size={13} strokeWidth={2} aria-hidden="true" />
            In esaurimento
          </span>
        ) : (
          pages !== null && (
            <span className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>
              ≈ {pages} pagine
            </span>
          )
        )}
      </div>
    </div>
  );
}

/** La cartuccia disegnata (`.cart` della tavola), alta 94 px */
const cartridge = css({
  position: "relative",
  display: "block",
  flexShrink: 0,
  w: "58px",
  h: "94px",
  borderRadius: "15px",
  overflow: "hidden",
  bg: "cartridge.bg",
  boxShadow: "inset 0 0 0 1.5px {colors.ctl.lineHover}",
});

/** Rete, indirizzo e ultimo contatto; sotto, chiusi, i dati per confrontare l'app con il pannello web */
function Connection({
  printer,
  state,
  network,
  details,
  webPanel,
}: {
  printer: SavedPrinter;
  state: PrinterStatusState;
  network: string | null;
  details: PrinterDetailsState;
  webPanel: string | null;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const contact = state.status ? "adesso" : state.lastGood ? formatContact(state.lastGood.checkedAt) : "mai";
  return (
    <PrinterList title="Collegamento">
      <li className={row}>
        <span className={rowIcon}>
          <Wifi size={18} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className={rowText}>
          <b data-selectable className={rowTitle}>
            {network ? `${network}, ${printer.target.host}` : printer.target.host}
          </b>
          <span className={rowHint}>Ultimo contatto {contact}</span>
        </span>
      </li>
      <li>
        <button type="button" className={toggle} aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen((o) => !o)}>
          <span className={rowIcon}>
            <Info size={18} strokeWidth={2} aria-hidden="true" />
          </span>
          <span className={rowText}>
            <b className={rowTitle}>Dettagli tecnici</b>
            <span className={rowHint}>Modello, firmware, pagine stampate</span>
          </span>
          <span className={chevron}>
            <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
          </span>
        </button>
      </li>
      <Unfold open={open} as="li" id={panelId}>
        <Technical
          state={state}
          details={details}
          webPanel={webPanel}
          label={printer.label}
          onRefresh={() => {
            state.refresh();
            details.refresh();
          }}
        />
      </Unfold>
    </PrinterList>
  );
}

const toggle = css(rowRaw, {
  cursor: "pointer",
  transition: "background {durations.ctl} {easings.ctl}",
  _hover: { bg: "ctl.rowHover" },
});

const chevron = css({ display: "flex", color: "muted", flexShrink: 0, transition: "transform {durations.ctl} {easings.ctl}", "[aria-expanded=true] > &": { transform: "rotate(180deg)" } });

/** Modello e firmware, pagine stampate, stato IPP; solo le righe che la stampante dice */
function Technical({
  state,
  details,
  webPanel,
  label,
  onRefresh,
}: {
  state: PrinterStatusState;
  details: PrinterDetailsState;
  webPanel: string | null;
  label: string;
  onRefresh: () => void;
}) {
  const shown = shownStatus(state);
  const d = details.details;
  const firmware = readValue(d?.firmware)?.version;
  const pages = readValue(d?.pages);
  const ipp = shown ? [shown.state, ...shown.reasons.map((r) => r.keyword + (r.severity ? `-${r.severity}` : ""))].join(", ") : null;
  return (
    <div className={css({ p: "4px 16px 12px 48px", display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 18px", fontSize: "13px" })}>
      <span className={muted}>Modello</span>
      <span data-selectable>
        {shown?.model ?? label}
        {firmware && `, firmware ${firmware}`}
      </span>
      {pages !== undefined && (
        <>
          <span className={muted}>Pagine stampate</span>
          <span className={css({ fontVariantNumeric: "tabular-nums" })}>{thousandsText(pages)}</span>
        </>
      )}
      {ipp && (
        <>
          <span className={muted}>Stato IPP</span>
          <span data-selectable>{ipp}</span>
        </>
      )}
      <span />
      <span className={css({ display: "flex", gap: "14px", mt: "4px" })}>
        <button type="button" className={smallGhost} onClick={onRefresh} disabled={state.refreshing}>
          Aggiorna ora
        </button>
        {webPanel && (
          <button type="button" className={smallGhost} onClick={() => void openUrl(webPanel)}>
            <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
            Pannello web
          </button>
        )}
      </span>
    </div>
  );
}

const muted = css({ color: "muted" });
const smallGhost = css(ghostRaw, { h: "26px" });
