// La stampa ferma per un avviso della stampante. Nel pannello dell'editor
// (`RunPausedSide`, tavola cp/editor-pausa.html) il passo fermo, la fascia con
// il motivo e i pulsanti in fondo; nel foglio Fotocopia (`RunPaused`) le due
// schede di sempre, una sotto l'altra.
import { CircleAlert } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import type { Alert } from "../../lib/describe";
import type { RunState } from "../../lib/printRun";
import { pausedAt } from "../../lib/runText";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import { accent, card, panelTitle, Spinner } from "../../ui";
import { AlertBand, remedyLabel } from "../../components/Alerts";
import { Band } from "../../components/Band";
import {
  CancelButton,
  CancelRun,
  currentSheet,
  FileLine,
  footPrimary,
  fromSheet,
  KEEP_OPEN,
  PanelSteps,
  panelSteps,
  panelSummary,
  PrintSide,
  sideBand,
  smallText,
  Steps,
} from "./parts";

export function RunPausedSide({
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
  // Il rimedio della fascia della Scrivania: rilegge lo stato della stampante
  const fix = remedyLabel(alert);
  // Con la carta la stampa riparte dal foglio fermo, senza rifare quelli usciti
  const restart = alert.id === "paper" ? ` La stampa riparte ${fromSheet(run, currentSheet(run))}.` : "";
  return (
    <PrintSide
      title="Stampa in pausa"
      fileName={fileName}
      detail={panelSummary(summaryText)}
      row
      footer={
        <>
          <CancelRun canceling={canceling} onCancel={onCancel}>
            Annulla
          </CancelRun>
          {fix && (
            <button type="button" className={footPrimary} onClick={state.refresh} disabled={state.refreshing || canceling}>
              {state.refreshing && <Spinner size={14} />}
              {fix}
            </button>
          )}
        </>
      }
    >
      <PanelSteps steps={panelSteps(run, true)} />
      <div className={sideBand}>
        <Band tone="rosso" icon={CircleAlert} title={alert.title} text={`${alert.action}${restart}`} roomy />
      </div>
      {/* In fondo, nello spazio che resta: la fascia e i passi non si spostano */}
      <span className={cx(smallText, css({ mt: "auto", pb: "12px" }))}>{KEEP_OPEN}</span>
    </PrintSide>
  );
}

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
        <div className={css({ display: "flex", flexDirection: "column", gap: "12px", minW: 0 })}>
          <AlertBand alert={alert} state={state} />
          <div
            data-selectable
            className={css({ bg: "zone", borderRadius: "12px", px: "14px", py: "10px", fontSize: "14px", color: "muted" })}
          >
            {fileName} · {pausedAt(run)}
          </div>
          <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
            <CancelButton canceling={canceling} onCancel={onCancel} />
          </div>
        </div>
        <section className={card} aria-label="Avanzamento">
          <FileLine fileName={fileName} summaryText={summaryText} />
          <Steps run={run} />
          <span className={css({ fontSize: "13px", color: "muted" })}>{KEEP_OPEN}</span>
        </section>
      </div>
    </>
  );
}
