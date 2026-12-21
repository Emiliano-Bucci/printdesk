// Stampante (design/proposte-ux/b8-stampante.html): lo stato completo su una
// scheda chiara, gli inchiostri con la cartuccia, la manutenzione e il
// collegamento. I dettagli tecnici sono chiusi di partenza. Pagine stampate,
// software, rete e cartucce arrivano da maintenance.rs (usePrinterDetails).
// In fondo «Stampa con PrintDesk», il servizio del menu PDF del Mac.
import { ChevronDown, ExternalLink, Moon, RotateCw, Wrench } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { css } from "../../styled-system/css";
import type { Endpoint, PrinterStatus } from "../api";
import { LowInkBand } from "../components/Alerts";
import { describeInks, formatContact, type Ink } from "../lib/describe";
import { cartridgeNumber, networkText, pagesText, readText } from "../lib/details";
import type { SavedPrinter } from "../lib/storage";
import type { PrinterDetailsState } from "../lib/usePrinterDetails";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { webPanelUrl } from "../lib/webPanel";
import type { StatusView } from "../lib/statusView";
import { buttonSoft, card, label, LevelBar, Pill, sectionMain, Spinner, textLink, titleRaw, TricolorDots } from "../ui";
import { Maintenance } from "./printer/Maintenance";
import { PdfService } from "./printer/PdfService";
import { PowerSettings } from "./printer/PowerSettings";
import { hasTrouble, lowInkAlerts, shownStatus, Trouble } from "./Trouble";

interface Props {
  printer: SavedPrinter;
  state: PrinterStatusState;
  /** Le stesse parole del blocco di stato */
  view: StatusView;
  onScan: () => void;
  /** Assente durante una stampa o una scansione */
  onSearch?: () => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
  locked?: string;
  details: PrinterDetailsState;
}

export function PrinterScreen({ printer, state, view, onScan, onSearch, onManual, locked, details }: Props) {
  const shown = shownStatus(state);
  // L'inchiostro basso solo se niente blocca: un problema alla volta
  const lowInk = shown && !hasTrouble(state) && lowInkAlerts(state).length > 0 ? describeInks(shown.markers) : null;
  const d = details.details;
  const pages = readText(d?.pages, pagesText);
  const firmware = readText(d?.firmware, (f) => f.version);
  const webPanel = webPanelUrl(printer.target.host);

  return (
    <main className={sectionMain}>
      <div className={css({ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: "16px", alignItems: "start" })}>
        <section aria-label="La stampante" className={css({ bg: "card", borderRadius: "tile", p: "24px 28px", display: "flex", flexDirection: "column" })}>
          <span data-selectable className={css({ fontSize: "13px", color: "muted" })}>
            {printer.label}
          </span>
          <h2 className={css(titleRaw, { m: 0, mt: "6px", fontSize: "48px", lineHeight: 1.02, letterSpacing: "display" })}>
            {view.word}
            {view.busy && (
              <span className={css({ display: "inline-flex", verticalAlign: "middle", ml: "10px", color: "primary" })}>
                <Spinner size={28} />
              </span>
            )}
          </h2>
          {view.stopped ? (
            <Pill surface="card" tone="alert" className={pillPlace}>
              Ferma
            </Pill>
          ) : (
            view.powerSave && (
              <Pill surface="card" icon={<Moon size={14} strokeWidth={2.5} aria-hidden="true" />} className={pillPlace}>
                In risparmio energetico
              </Pill>
            )
          )}
          <p className={css({ m: 0, mt: "12px", color: "muted", lineHeight: 1.5, fontSize: "14px" })}>
            {view.detail}
            {view.powerSave && " Si sveglia da sola alla prossima stampa o scansione: ci vuole qualche secondo in più."}
          </p>
          {shown && (
            <dl className={css(facts, { mt: "18px" })}>
              <dt>Modello</dt>
              <dd data-selectable>{shown.model ?? printer.label}</dd>
              <dt>Carta</dt>
              <dd>{shown.defaultMedia ?? "—"}</dd>
              {/* Righe fisse: i dettagli arrivano dopo lo stato, e niente si sposta */}
              <dt>Pagine stampate</dt>
              <dd>{pages ?? "—"}</dd>
              <dt>Software</dt>
              <dd data-selectable>{firmware ?? "—"}</dd>
            </dl>
          )}
          {view.inks.length > 0 && (
            <div
              className={css({ mt: "22px", display: "flex", flexDirection: "column", gap: "14px", transition: "opacity .3s", "&[data-stale]": { opacity: 0.55 } })}
              data-stale={view.stale || undefined}
            >
              {view.inks.map((ink) => (
                <InkLine key={ink.label} ink={ink} cartridge={ink.kind === "other" ? null : (cartridgeNumber(d, ink.kind) ?? ink.cartridge)} />
              ))}
            </div>
          )}
          {(onSearch || locked) && (
            <button
              type="button"
              onClick={onSearch}
              disabled={!onSearch}
              title={onSearch ? undefined : locked}
              className={css(textLink.raw(), { mt: "8px", alignSelf: "flex-start" })}
            >
              Cambia stampante
            </button>
          )}
        </section>

        <div className={css({ display: "flex", flexDirection: "column", gap: "16px", minW: 0 })}>
          <Trouble state={state} onScan={onScan} onSearch={onSearch} onManual={onManual} locked={locked} titled={false} />
          {lowInk && <LowInkBand inks={lowInk} />}
          <Maintenance details={details} locked={locked}>
            <PowerSettings details={d} failed={details.failed} webPanel={webPanel} />
          </Maintenance>
          <Connection
            printer={printer}
            state={state}
            shown={shown}
            network={readText(d?.network, networkText)}
            webPanel={webPanel}
            onRefresh={() => {
              state.refresh();
              details.refresh();
            }}
          />
          <PdfService />
        </div>
      </div>
    </main>
  );
}

const pillPlace = css({ alignSelf: "flex-start", mt: "12px" });

const facts = css.raw({
  m: 0,
  display: "grid",
  gridTemplateColumns: "auto 1fr",
  columnGap: "16px",
  rowGap: "8px",
  fontSize: "14px",
  "& dt": { color: "muted" },
  "& dd": { m: 0, fontWeight: "medium", overflowWrap: "anywhere" },
});

/** "Nero · cartuccia 302", la percentuale e una barra chiara; il numero dalla stampante, se lo dice */
function InkLine({ ink, cartridge }: { ink: Ink; cartridge: string | null }) {
  return (
    <div>
      <div className={css({ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px" })}>
        <span className={css({ fontSize: "14px", color: "muted", display: "flex", alignItems: "center", gap: "6px" })}>
          {ink.label}
          {ink.kind === "color" && <TricolorDots />}
          {cartridge && ` · cartuccia ${cartridge}`}
        </span>
        <span className={css({ display: "flex", alignItems: "center", gap: "10px" })}>
          {ink.low && (
            <Pill surface="card" tone="alert">
              Bassa
            </Pill>
          )}
          <span className={css(titleRaw, { fontSize: "22px" })}>{ink.level === null ? "—" : `${ink.level}%`}</span>
        </span>
      </div>
      <div className={css({ mt: "6px" })}>
        <LevelBar level={ink.level} label={ink.label} low={ink.low} surface="card" />
      </div>
      {ink.note && <span className={css({ display: "block", mt: "6px", fontSize: "12px", color: "muted" })}>{ink.note}</span>}
    </div>
  );
}

/** Rete, indirizzo e ultimo contatto; sotto, chiusi, i dati per confrontare l'app con il pannello web. */
function Connection({
  printer,
  state,
  shown,
  network,
  webPanel,
  onRefresh,
}: {
  printer: SavedPrinter;
  state: PrinterStatusState;
  shown: PrinterStatus | null;
  network: string | null;
  webPanel: string | null;
  onRefresh: () => void;
}) {
  const contact = state.status ? "adesso" : state.lastGood ? formatContact(state.lastGood.checkedAt) : "mai";
  return (
    <section className={card} aria-label="Collegamento">
      <h3 className={label}>Collegamento</h3>
      <dl className={css(facts)}>
        <dt>Rete</dt>
        <dd data-selectable>{network ?? "—"}</dd>
        <dt>Indirizzo</dt>
        <dd data-selectable>{printer.target.host}</dd>
        <dt>Ultimo contatto</dt>
        <dd>{contact}</dd>
      </dl>
      <details className={css({ "& summary::-webkit-details-marker": { display: "none" }, "&[open] .chevron": { transform: "rotate(180deg)" } })}>
        <summary
          className={css({
            minH: "touch",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            listStyle: "none",
            cursor: "pointer",
            fontSize: "14px",
            fontWeight: "semibold",
            color: "primary",
            borderRadius: "10px",
            _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
          })}
        >
          <span className={css({ display: "inline-flex", alignItems: "center", gap: "8px" })}>
            <Wrench size={16} strokeWidth={2} aria-hidden="true" />
            Dettagli tecnici
          </span>
          <ChevronDown size={16} strokeWidth={2} aria-hidden="true" className="chevron" />
        </summary>
        {shown && <Technical status={shown} state={state} />}
        <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap", mt: "14px" })}>
          <button type="button" className={buttonSoft} onClick={onRefresh} disabled={state.refreshing}>
            <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
            Aggiorna ora
          </button>
          {webPanel && (
            <button type="button" className={buttonSoft} onClick={() => void openUrl(webPanel)}>
              <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
              Pannello web
            </button>
          )}
        </div>
      </details>
    </section>
  );
}

function Technical({ status, state }: { status: PrinterStatus; state: PrinterStatusState }) {
  const time = new Date(status.checkedAt).toLocaleTimeString("it-IT");
  const ipp = [status.state, ...status.reasons.map((r) => r.keyword + (r.severity ? `-${r.severity}` : ""))].join(" · ");
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "10px", mt: "6px" })}>
      {/* Larghezza fissa e testo a sinistra: le cifre dell'ora e la rotellina non spostano niente */}
      <span aria-live="polite" className={css({ display: "inline-flex", alignItems: "center", gap: "6px", minW: "170px", fontSize: "13px", color: "muted" })}>
        Aggiornato alle {time}
        {state.refreshing && <Spinner size={13} />}
      </span>
      <dl data-selectable className={css(facts)}>
        <dt>Stato IPP</dt>
        <dd>{ipp}</dd>
      </dl>
    </div>
  );
}
