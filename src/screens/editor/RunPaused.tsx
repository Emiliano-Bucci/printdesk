// La stampa ferma per un avviso della stampante (design/proposte-ux/b7-stampa-avviso.html).
// Nel pannello dell'editor le due schede vanno una sotto l'altra.
import { RotateCw } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import type { Alert } from "../../lib/describe";
import type { RunState } from "../../lib/printRun";
import { pausedAt } from "../../lib/runText";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import { accent, buttonPrimary, card, panelTitle, Spinner } from "../../ui";
import { AlertRow } from "../../components/Alerts";
import { CancelButton, FileLine, KEEP_OPEN, Steps } from "./parts";

export function RunPaused({
  run,
  alert,
  fileName,
  summaryText,
  state,
  canceling,
  onCancel,
}: {
  run: RunState;
  alert: Alert;
  fileName: string;
  summaryText: string;
  state: PrinterStatusState;
  canceling: boolean;
  onCancel: () => void;
}) {
  const [first, highlighted] = alert.heading ?? ["Controlla", "la stampante"];
  return (
    <>
      <h2 className={panelTitle}>
        {first} <span className={accent}>{highlighted}</span>
      </h2>
      <div className={css({ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "18px", alignItems: "start" })}>
        <section className={card} role="alert" style={{ boxShadow: `inset 0 0 0 2px ${token.var("colors.error")}` }}>
          <AlertRow alert={alert} large />
          <div
            data-selectable
            className={css({ bg: "zone", borderRadius: "12px", px: "14px", py: "10px", fontSize: "14px", color: "muted" })}
          >
            {fileName} · {pausedAt(run)}
          </div>
          <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
            <button type="button" className={buttonPrimary} onClick={state.refresh} disabled={state.refreshing}>
              {state.refreshing ? <Spinner /> : <RotateCw size={16} strokeWidth={2} aria-hidden="true" />}
              Fatto, controlla
            </button>
            <CancelButton canceling={canceling} onCancel={onCancel} />
          </div>
        </section>
        <section className={card} aria-label="Avanzamento">
          <FileLine fileName={fileName} summaryText={summaryText} />
          <Steps run={run} />
          <span className={css({ fontSize: "13px", color: "muted" })}>{KEEP_OPEN}</span>
        </section>
      </div>
    </>
  );
}
