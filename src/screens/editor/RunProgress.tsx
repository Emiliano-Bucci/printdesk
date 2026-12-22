// La stampa in corso nel pannello (tavola cp/editor-incorso.html): i tre passi
// con il loro conteggio, la nota su dove si può andare e «Annulla la stampa».
import { css, cx } from "../../../styled-system/css";
import type { RunState } from "../../lib/printRun";
import { CancelRun, KEEP_OPEN, PanelSteps, PrintSide, panelSteps, panelSummary, smallText } from "./parts";

// Le pagine le manda questa finestra: si può lasciare l'editor, non chiudere l'app
const CAN_LEAVE = "Puoi tornare alla Scrivania: la stampa continua e la segui dalla pillola in alto.";

export function RunProgress({
  run,
  fileName,
  summaryText,
  canceling,
  onCancel,
}: {
  run: RunState;
  fileName: string;
  summaryText: string;
  canceling: boolean;
  onCancel: () => void;
}) {
  return (
    <PrintSide
      title="Stampa in corso"
      fileName={fileName}
      detail={panelSummary(summaryText)}
      footer={
        <>
          <span className={cx(smallText, css({ mb: "2px" }))}>{`${CAN_LEAVE} ${KEEP_OPEN}`}</span>
          <CancelRun canceling={canceling} onCancel={onCancel}>
            Annulla la stampa
          </CancelRun>
        </>
      }
    >
      <PanelSteps steps={panelSteps(run)} />
    </PrintSide>
  );
}
