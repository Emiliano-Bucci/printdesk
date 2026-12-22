// Quando la stampante ha un problema, nella colonna destra della pagina
// Stampante (tavola cp/stampante-nonrisponde.html): se non risponde «Proviamo
// a ritrovarla» con i tre controlli numerati, «Riprova ora», «Cerca di nuovo
// in rete», l'indirizzo a mano e il dettaglio tecnico; se risponde ma non
// stampa «La stampante non stampa», con gli stessi controlli e i suoi testi.
// Gli avvisi della stampante (carta, sportello…) sono la fascia in cima agli
// elenchi (AlertTrouble).
import { RotateCw, ScanLine, Search } from "lucide-react";
import { useId } from "react";
import { css } from "../../styled-system/css";
import type { Endpoint, PrinterStatus } from "../api";
import { AlertBand } from "../components/Alerts";
import { ManualAddress } from "../components/ManualAddress";
import { MovedCard } from "../components/MovedCard";
import { Unfold } from "../components/Reveal";
import { blockingAlerts, describe } from "../lib/describe";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { buttonPrimary, buttonSoft, Spinner } from "../ui";
import { button, buttonMain } from "./printer/list";

interface Props {
  state: PrinterStatusState;
  onScan: () => void;
  /** Assente durante una stampa o una scansione */
  onSearch?: () => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
  /** Perché ora la stampante non si cambia ("Non durante una stampa") */
  locked?: string;
  /** La rete della stampante, se la si conosce ("Wi-Fi di casa") */
  network?: string | null;
}

/**
 * Lo stato da mostrare: durante la prima lettura l'ultimo salvato, con la sua
 * stessa disposizione, così all'arrivo della risposta niente si sposta.
 */
export function shownStatus({ status, lastGood, error }: Pick<PrinterStatusState, "status" | "lastGood" | "error">) {
  return status ?? (!error ? lastGood : null);
}

/** La stampante chiede qualcosa (carta, sportello, foglio inceppato) */
export function hasAlerts(state: Pick<PrinterStatusState, "status" | "lastGood" | "error">): boolean {
  const shown = shownStatus(state);
  return !!shown && blockingAlerts(describe(shown)).length > 0;
}

/** La stampante non risponde, o risponde ma non stampa: la colonna destra diventa Trouble */
export const isSilent = (state: Pick<PrinterStatusState, "status" | "error">) => !state.status && !!state.error;

/** "fra 15 secondi", "fra un minuto", "fra 4 minuti": l'attesa prima del prossimo tentativo */
function retryIn(ms: number): string {
  if (ms < 60_000) return `fra ${Math.max(1, Math.ceil(ms / 1000))} secondi`;
  const minutes = Math.ceil(ms / 60_000);
  return minutes === 1 ? "fra un minuto" : `fra ${minutes} minuti`;
}

/** La colonna destra quando la stampante non risponde (o non stampa); null se risponde */
export function Trouble({ state, onScan, onSearch, onManual, locked, network }: Props) {
  const headingId = useId();
  const { status, error } = state;
  if (status || !error) return null;

  const technical = (
    <p data-selectable className={technicalClass}>
      Dettaglio tecnico: {error.message}.
    </p>
  );

  // Accesa (lo scanner risponde), ma la stampa no: non serve cercarla
  if (error.kind === "stalled") {
    return (
      <section role="alert" aria-labelledby={headingId} className={column}>
        <div>
          <h3 id={headingId} className={heading}>
            La stampante non stampa
          </h3>
          <p className={lead}>La stampante è accesa, ma non risponde quando le chiedo di stampare.</p>
        </div>
        <ol className={steps}>
          <Step
            n={1}
            title="Aspetta qualche minuto."
            text="Spesso si sblocca da sola. Riprovo io ogni tanto, senza insistere: troppe richieste la tengono bloccata."
          />
          <Step n={2} title="Lo scanner funziona." text="Intanto puoi scansionare." />
          <Step n={3} title="Se resta bloccata," text="spegnila con il suo tasto di accensione e riaccendila dopo qualche secondo. Non serve staccare il cavo." />
        </ol>
        <div className={actions}>
          {/* Alti quanto un dito: qui si arriva dalla Scrivania per agire */}
          <button type="button" className={buttonPrimary} onClick={state.refresh} disabled={state.refreshing}>
            {state.refreshing ? <Spinner /> : <RotateCw size={16} strokeWidth={2} aria-hidden="true" />}
            Riprova
          </button>
          <button type="button" className={buttonSoft} onClick={onScan}>
            <ScanLine size={16} strokeWidth={2} aria-hidden="true" />
            Scansiona
          </button>
        </div>
        {technical}
      </section>
    );
  }

  return (
    <section aria-labelledby={headingId} className={column}>
      <Unfold open={!!state.moved} gap={20}>
        <MovedCard state={state} />
      </Unfold>
      <div>
        <h3 id={headingId} className={heading}>
          Proviamo a ritrovarla
        </h3>
        <p className={lead}>
          {error.retryInMs === undefined ? "Riprovo da solo ogni 10 secondi." : `Riprovo da solo ${retryIn(error.retryInMs)}.`} Intanto controlla:
        </p>
      </div>
      <ol className={steps}>
        <Step n={1} title="È accesa?" text="Il tasto di accensione deve essere illuminato." />
        <Step n={2} title="È sul Wi-Fi?" text="La spia Wi-Fi deve essere fissa, non lampeggiante." />
        <Step
          n={3}
          title="È sulla stessa rete del Mac?"
          text={network ? `Il Mac deve essere su ${network}.` : "Il Mac deve usare la stessa rete Wi-Fi della stampante."}
        />
      </ol>
      <div className={actions}>
        <button type="button" className={buttonMain} onClick={state.refresh} disabled={state.refreshing}>
          {state.refreshing && <Spinner />}
          Riprova ora
        </button>
        {(onSearch || locked) && (
          <button type="button" className={button} onClick={onSearch} disabled={!onSearch} title={onSearch ? undefined : locked}>
            <Search size={16} strokeWidth={2} aria-hidden="true" />
            Cerca di nuovo in rete
          </button>
        )}
      </div>
      <ManualAddress
        title="Ha cambiato indirizzo?"
        disabled={locked}
        onConnected={onManual}
        plain={{
          label: "Inserisci IP a mano: indirizzo IP o nome della stampante",
          button,
          className: css({ mt: "4px", pt: "18px", borderTop: "1px solid {colors.divider}" }),
          footer: <div className={css({ mt: "10px" })}>{technical}</div>,
        }}
      />
    </section>
  );
}

/**
 * La stampante chiede qualcosa (carta, sportello, foglio inceppato): la fascia
 * rossa del primo blocco con il suo rimedio, in cima agli elenchi. Un problema
 * alla volta: gli altri si vedono quando questo è risolto.
 */
export function AlertTrouble({ state }: { state: PrinterStatusState }) {
  const shown = shownStatus(state);
  if (!shown) return null;
  const main = blockingAlerts(describe(shown))[0];
  if (!main) return null;
  return <AlertBand alert={main} state={state} />;
}

/** La colonna: titolo, controlli, pulsanti e indirizzo, a 20 px l'uno dall'altro */
const column = css({ display: "flex", flexDirection: "column", gap: "20px" });
const heading = css({ m: 0, fontSize: "18px", fontWeight: 650, letterSpacing: "-.005em", lineHeight: 1.4 });
const lead = css({ m: 0, mt: "4px", fontSize: "13px", color: "muted" });
const steps = css({ m: 0, p: 0, listStyle: "none" });
const actions = css({ display: "flex", gap: "10px", flexWrap: "wrap" });
const technicalClass = css({ m: 0, fontSize: "12px", color: "muted" });

/** Un controllo: il numero nel cerchio, la domanda e cosa guardare */
function Step({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <li className={css({ display: "flex", gap: "14px", py: "12px", borderBottom: "1px solid {colors.zone}" })}>
      <span
        aria-hidden="true"
        className={css({
          w: "26px",
          h: "26px",
          borderRadius: "50%",
          boxShadow: "inset 0 0 0 1.5px {colors.ctl.lineHover}",
          display: "grid",
          placeItems: "center",
          flexShrink: 0,
          fontWeight: 600,
          fontSize: "13px",
          fontVariantNumeric: "tabular-nums",
        })}
      >
        {n}
      </span>
      <span>
        <b className={css({ display: "block", fontSize: "14px", fontWeight: 700 })}>{title}</b>
        <span className={css({ fontSize: "13px", color: "muted" })}>{text}</span>
      </span>
    </li>
  );
}
