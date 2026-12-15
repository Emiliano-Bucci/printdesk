// La stampa in corso (design/Mac-StampaInCorso.dc.html).
import { css } from "../../../styled-system/css";
import type { RunState } from "../../lib/printRun";
import { accent, cardRaw, sectionTitle } from "../../ui";
import { CancelButton, FileLine, KEEP_OPEN, Steps } from "./parts";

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
    <>
      <h2 className={sectionTitle}>
        Stampa <span className={accent}>in corso</span>
      </h2>
      <section className={css(cardRaw, { maxW: "620px", gap: "20px" })} aria-label="Avanzamento">
        <FileLine fileName={fileName} summaryText={summaryText} />
        <Steps run={run} />
        <div className={css({ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" })}>
          <CancelButton canceling={canceling} onCancel={onCancel} />
          <span className={css({ fontSize: "13px", color: "muted" })}>{KEEP_OPEN}</span>
        </div>
      </section>
    </>
  );
}
