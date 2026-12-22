// Stampante (tavole cp/stampante.html, -dettagli, -riposo e -nonrisponde): a
// sinistra il modello, lo stato come titolo con il pallino e la frase, le
// cartucce grandi con la linea del 20%, la nota sulla stima e «Compra
// cartucce HP 302». A destra gli elenchi Manutenzione, Energia, Collegamento
// (con i dettagli tecnici richiudibili) e Dalle altre app; quando la stampante
// non risponde, al loro posto «Proviamo a ritrovarla» (Trouble) e le cartucce
// dell'ultimo contatto sbiadite. Pagine, firmware, rete e stand-by arrivano da
// maintenance.rs (usePrinterDetails).
import { ChevronDown, CircleAlert, ExternalLink, Info, Wifi } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useId, useState } from "react";
import { css, cva } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";
import type { Endpoint, PrinterStatus } from "../api";
import { TRICOLOR } from "../components/StatusPill";
import { CARTRIDGES_URL, formatContact, inkPages, LOW_INK_PERCENT, type Ink } from "../lib/describe";
import { networkText, readValue, thousandsText } from "../lib/details";
import type { SavedPrinter } from "../lib/storage";
import type { PrinterDetailsState } from "../lib/usePrinterDetails";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { webPanelUrl } from "../lib/webPanel";
import { minutesLeft } from "../lib/maintenanceTime";
import { MAINTENANCE_WORD, type PillTone, type StatusView } from "../lib/statusView";
import { Pill, Spinner } from "../ui";
import { button, ghost, ghostRaw, PrinterList, row, rowHint, rowIcon, rowRaw, rowText, rowTitle } from "./printer/list";
import { Maintenance } from "./printer/Maintenance";
import { PdfService } from "./printer/PdfService";
import { PowerSettings } from "./printer/PowerSettings";
import { AlertTrouble, hasAlerts, isSilent, shownStatus, Trouble } from "./Trouble";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  /** Le stesse parole della pillola */
  view: StatusView;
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

export function PrinterScreen({ printer, state, view, onScan, onSearch, onManual, locked, details, now: clock }: Props) {
  const silent = isSilent(state);
  const last = state.status ?? state.lastGood;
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
        <div>
          {/* Il modello senza "series": "HP OfficeJet 3830" */}
          <span data-selectable className={css({ fontSize: "13px", fontWeight: 600, color: "muted" })}>
            {last?.model?.replace(/ series$/, "") ?? printer.label}
          </span>
          <div className={css({ display: "flex", alignItems: "center", gap: "10px", mt: "4px" })}>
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
            <div className={css({ display: "flex", flexDirection: "column", gap: "20px" })}>
              {view.inks.map((ink) => (
                <InkBlock key={ink.label} ink={ink} stale={view.stale} />
              ))}
            </div>
            <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>
              La linea tratteggiata è il {LOW_INK_PERCENT}%: lì ti avvisiamo. Le pagine sono una stima sulla resa delle cartucce HP 302.
            </p>
          </>
        )}
        <div className={css({ mt: "auto" })}>
          <button type="button" className={button} onClick={() => void openUrl(CARTRIDGES_URL)}>
            <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
            Compra cartucce HP 302
          </button>
        </div>
      </div>

      <div className={right}>
        {silent ? (
          <Trouble state={state} onScan={onScan} onSearch={onSearch} onManual={onManual} locked={locked} network={networkName} />
        ) : (
          <>
            {hasAlerts(state) && <AlertTrouble state={state} />}
            <Maintenance details={details} locked={locked} now={now} />
            <PowerSettings details={d} failed={details.failed} webPanel={webPanel} />
            <Connection
              printer={printer}
              state={state}
              network={networkName}
              details={details}
              webPanel={webPanel}
              onSearch={onSearch}
              locked={locked}
            />
            <PdfService />
          </>
        )}
      </div>
    </main>
  );
}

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
  p: "28px 32px",
  display: "flex",
  flexDirection: "column",
  gap: "22px",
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

/** "Nero", "Colore": la tricromia si chiama col suo colore */
const inkName = (ink: Ink) => (ink.kind === "black" ? "Nero" : ink.kind === "color" ? "Colore" : ink.label);

/** Una cartuccia grande con la percentuale, il nome e le pagine stimate (o «In esaurimento») */
function InkBlock({ ink, stale }: { ink: Ink; stale: boolean }) {
  const name = inkName(ink);
  const pages = inkPages(ink);
  return (
    <div className={css({ display: "flex", alignItems: "flex-end", gap: "16px", "&[data-stale]": { opacity: 0.5 } })} data-stale={stale || undefined}>
      <span
        role="img"
        aria-label={ink.level === null ? `${name}: livello sconosciuto` : `${name} al ${ink.level} per cento`}
        className={cartridge}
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
      <div className={css({ pb: "4px" })}>
        <b className={css({ display: "block", fontSize: "40px", fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1, fontVariantNumeric: "tabular-nums" })}>
          {ink.level === null ? "—" : `${ink.level}%`}
        </b>
        <b className={css({ display: "block", mt: "6px", fontSize: "15px", fontWeight: 700 })}>{name}</b>
        {ink.low ? (
          <span className={css({ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12.5px", fontWeight: 550, color: "warningText" })}>
            <CircleAlert size={13} strokeWidth={2} aria-hidden="true" />
            In esaurimento
          </span>
        ) : (
          pages !== null && (
            <span className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>
              {pages < 10 ? "meno di 10 pagine" : `circa ${pages} pagine`}
            </span>
          )
        )}
      </div>
    </div>
  );
}

/** La cartuccia disegnata (`.cart` della tavola), alta 150 px */
const cartridge = css({
  position: "relative",
  display: "block",
  flexShrink: 0,
  w: "92px",
  h: "150px",
  borderRadius: "23px",
  overflow: "hidden",
  bg: "cartridge.bg",
  boxShadow: "inset 0 0 0 1.5px {colors.ctl.lineHover}",
});

/** Rete, indirizzo e ultimo contatto, con «Cambia stampante»; sotto, chiusi, i dati per confrontare l'app con il pannello web */
function Connection({
  printer,
  state,
  network,
  details,
  webPanel,
  onSearch,
  locked,
}: {
  printer: SavedPrinter;
  state: PrinterStatusState;
  network: string | null;
  details: PrinterDetailsState;
  webPanel: string | null;
  onSearch?: () => void;
  locked?: string;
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
        {(onSearch || locked) && (
          <button type="button" onClick={onSearch} disabled={!onSearch} title={onSearch ? undefined : locked} className={ghost}>
            Cambia stampante
          </button>
        )}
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
      {open && (
        <li id={panelId}>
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
        </li>
      )}
    </PrinterList>
  );
}

const toggle = css(rowRaw, {
  cursor: "pointer",
  transition: "background .15s",
  _hover: { bg: "ctl.rowHover" },
});

const chevron = css({ display: "flex", color: "muted", flexShrink: 0, transition: "transform .15s", "[aria-expanded=true] > &": { transform: "rotate(180deg)" } });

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
