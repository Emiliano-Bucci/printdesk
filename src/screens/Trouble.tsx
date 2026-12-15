// Quando la stampante ha un problema: cosa fare, a passi. Lo mostrano la
// Scrivania, sopra i riquadri, e la pagina Stampante, sotto la scheda.
// (Erano le viste di avviso della vecchia schermata Stato: Mac-Errore.dc.html
// e Mac-NonTrovata.dc.html.)
import { RotateCw, ScanLine } from "lucide-react";
import { css, cx } from "../../styled-system/css";
import type { Endpoint, PrinterStatus } from "../api";
import { AlertList, AlertRow } from "../components/Alerts";
import { ManualAddress } from "../components/ManualAddress";
import { MovedCard } from "../components/MovedCard";
import { blockingAlerts, describe } from "../lib/describe";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { token } from "../../styled-system/tokens";
import { accent, buttonPrimary, buttonSoft, card, label, sectionTitle, Spinner, title } from "../ui";

interface Props {
  state: PrinterStatusState;
  onScan: () => void;
  /** Assente durante una stampa o una scansione */
  onSearch?: () => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
  /** Perché ora la stampante non si cambia ("Non durante una stampa") */
  locked?: string;
  /** Il titolo grande sopra ("Carica la carta"); la pagina Stampante ha già la sua scheda */
  titled?: boolean;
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

/** C'è un problema da mostrare (la stampante non risponde, o chiede qualcosa) */
export function hasTrouble(state: Pick<PrinterStatusState, "status" | "lastGood" | "error">): boolean {
  return (!state.status && !!state.error) || hasAlerts(state);
}

/** Gli avvisi di inchiostro basso dello stato mostrato: non fermano niente */
export function lowInkAlerts(state: Pick<PrinterStatusState, "status" | "lastGood" | "error">) {
  const shown = shownStatus(state);
  return shown ? describe(shown).alerts.filter((a) => a.id === "low-ink") : [];
}

/** Chiede subito lo stato, senza aspettare il prossimo giro */
export function RetryButton({ state }: { state: Pick<PrinterStatusState, "refresh" | "refreshing"> }) {
  return (
    <button type="button" className={buttonPrimary} onClick={state.refresh} disabled={state.refreshing}>
      {state.refreshing ? <Spinner /> : <RotateCw size={16} strokeWidth={2} aria-hidden="true" />}
      Riprova
    </button>
  );
}

/** "fra 15 secondi", "fra un minuto", "fra 4 minuti": l'attesa prima del prossimo tentativo */
function retryIn(ms: number): string {
  if (ms < 60_000) return `fra ${Math.max(1, Math.ceil(ms / 1000))} secondi`;
  const minutes = Math.ceil(ms / 60_000);
  return minutes === 1 ? "fra un minuto" : `fra ${minutes} minuti`;
}

export function Trouble(props: Props) {
  // Nella pagina Stampante, senza il titolo grande: un titolino come "Collegamento"
  if (props.titled === false) {
    if (!hasTrouble(props.state)) return null;
    return (
      <section aria-labelledby="cosa-fare" className={css({ display: "flex", flexDirection: "column", gap: "14px" })}>
        <h3 id="cosa-fare" className={label}>
          Cosa fare
        </h3>
        <TroubleBody {...props} />
      </section>
    );
  }
  return <TroubleBody {...props} />;
}

function TroubleBody({ state, onScan, onSearch, onManual, locked, titled = true }: Props) {
  const { status, error } = state;

  // Non risponde
  if (!status && error) {
    // Accesa (lo scanner risponde), ma la stampa no: non serve cercarla
    const stalled = error.kind === "stalled";
    const retry = <RetryButton state={state} />;
    if (stalled) {
      return (
        <>
          {titled && (
            <h2 className={sectionTitle}>
              La stampante non <span className={accent}>stampa</span>
            </h2>
          )}
          <section className={card} role="alert" aria-label="La stampante non stampa">
            <p className={css({ m: 0, fontSize: "15px", lineHeight: 1.45 })}>
              La stampante è accesa, ma non risponde quando le chiedo di stampare.
            </p>
            <ol className={steps}>
              <Step
                n={1}
                title="Aspetta qualche minuto."
                text="Spesso si sblocca da sola. Riprovo io ogni tanto, senza insistere: troppe richieste la tengono bloccata."
              />
              <Step n={2} title="Lo scanner funziona." text="Intanto puoi scansionare." />
              <Step
                n={3}
                title="Se resta bloccata,"
                text="spegnila con il suo tasto di accensione e riaccendila dopo qualche secondo. Non serve staccare il cavo."
              />
            </ol>
            <div className={actions}>
              {retry}
              <button type="button" className={buttonSoft} onClick={onScan}>
                <ScanLine size={16} strokeWidth={2} aria-hidden="true" />
                Scansiona
              </button>
            </div>
            <p data-selectable className={technical}>
              Dettaglio tecnico: {error.message}.
            </p>
          </section>
        </>
      );
    }
    return (
      <>
        {titled && (
          <h2 className={sectionTitle}>
            Proviamo a <span className={accent}>ritrovarla</span>
          </h2>
        )}
        <MovedCard state={state} />
        <section className={card} role="alert">
          <ol className={steps}>
            <Step n={1} title="È accesa?" text="Il pulsante di accensione deve essere illuminato." />
            <Step n={2} title="È sul Wi‑Fi?" text="La spia Wi‑Fi della stampante deve essere fissa, non lampeggiante." />
            <Step n={3} title="Stessa rete?" text="Il Mac deve usare la stessa rete Wi‑Fi della stampante." />
          </ol>
          <div className={actions}>
            {retry}
            {onSearch && (
              <button type="button" className={buttonSoft} onClick={onSearch}>
                Cerca di nuovo in rete
              </button>
            )}
          </div>
          <p data-selectable className={technical}>
            Dettaglio tecnico: {error.message}.
            {error.retryInMs === undefined ? " Riprovo da solo ogni 10 secondi." : ` Riprovo da solo ${retryIn(error.retryInMs)}.`}
          </p>
        </section>
        <ManualAddress title="Inserisci IP a mano" primary hint disabled={locked} onConnected={onManual} />
      </>
    );
  }

  return <AlertTrouble state={state} titled={titled} />;
}

/**
 * La stampante chiede qualcosa (carta, sportello, foglio inceppato): la scheda
 * con "Fatto, controlla", e sotto gli altri avvisi. La Scrivania mostra solo
 * questa: per "non risponde" ha la sua scheda corta.
 */
export function AlertTrouble({ state, titled = true }: { state: PrinterStatusState; titled?: boolean }) {
  const shown = shownStatus(state);
  if (!shown) return null;
  const [main, ...rest] = blockingAlerts(describe(shown));
  if (!main) return null;
  // Un avviso che chiede di fare qualcosa, e sotto gli altri
  const others = [...rest, ...lowInkAlerts(state)];
  const [first, highlighted] = main.heading ?? ["Controlla", "la stampante"];
  return (
    <>
      {titled && (
        <h2 className={sectionTitle}>
          {first} <span className={accent}>{highlighted}</span>
        </h2>
      )}
      <section
        className={card}
        role="alert"
        style={main.stops ? { boxShadow: `inset 0 0 0 2px ${token.var("colors.error")}` } : undefined}
      >
        <AlertRow alert={main} large />
        <div className={css({ display: "flex", gap: "10px", pt: "4px" })}>
          <button type="button" className={buttonPrimary} onClick={state.refresh} disabled={state.refreshing}>
            {state.refreshing && <Spinner />}
            Fatto, controlla
          </button>
        </div>
      </section>
      {others.length > 0 && <AlertList alerts={others} />}
    </>
  );
}

const steps = css({ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "14px" });
const actions = css({ display: "flex", gap: "10px", pt: "4px", flexWrap: "wrap" });
const technical = css({ m: 0, fontSize: "12px", color: "muted" });

function Step({ n, title: t, text }: { n: number; title: string; text: string }) {
  return (
    <li className={css({ display: "flex", gap: "12px", alignItems: "flex-start" })}>
      <span
        className={cx(
          title,
          css({
            w: "28px",
            h: "28px",
            borderRadius: "50%",
            bg: "zone",
            color: "primary",
            fontSize: "14px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }),
        )}
      >
        {n}
      </span>
      <span className={css({ fontSize: "15px", lineHeight: 1.45, pt: "3px" })}>
        <strong className={css({ fontWeight: "semibold" })}>{t}</strong>{" "}
        <span className={css({ color: "muted" })}>{text}</span>
      </span>
    </li>
  );
}
