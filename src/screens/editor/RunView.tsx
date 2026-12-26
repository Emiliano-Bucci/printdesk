// La stampa in corso e com'è andata, uguali nell'editor e sul foglio da comporre: cosa si vede nel pannello a ogni
// passo, e cosa prende il centro (i fogli da girare, le domande sul foglio di prova).
import { useState } from "react";
import { css } from "../../../styled-system/css";
import type { Alert } from "../../lib/describe";
import { haltFor } from "../../lib/halt";
import { isRunning, pageMarks, type Duplex, type PageMark, type RunState } from "../../lib/printRun";
import { pausedAt, sheetText } from "../../lib/runText";
import { printerName } from "../../lib/storage";
import type { PrinterStatusState } from "../../lib/usePrinterStatus";
import type { PrintRun, TestSheet } from "../../lib/usePrintRun";
import { DuplexCheck, DuplexSide, NO_ANSWERS, type Answers } from "./DuplexCheck";
import { RunPausedSide } from "./RunPaused";
import { RunProgress } from "./RunProgress";
import { RunResult } from "./RunResult";
import { TurnSheets, TurnSide } from "./TurnSheets";

export interface RunView {
  run: PrintRun;
  rs: RunState;
  running: boolean;
  /** L'avviso che ferma la stampa, se c'è */
  halt: Alert | undefined;
  /** Il foglio di prova del fronte/retro, se è lui che si stampa */
  tried: TestSheet | null;
  /** La prova è uscita: si chiede com'è venuta */
  testDone: boolean;
  /** Il centro è della stampa (RunCenter), non del documento */
  takesCenter: boolean;
  /** Le pagine della colonna e com'è andata ognuna; vuoto per il foglio di prova */
  marks: [page: number, mark: PageMark][];
  /** Ferma, o in attesa della stampante: dov'è arrivata */
  stopped: string | null;
}

/** La stampa da mostrare in questa schermata; null se non ce n'è, o se è di un'altra (`mine` falso) */
export function runView(run: PrintRun, { status, error }: PrinterStatusState, mine: boolean): RunView | null {
  const { state: rs, info } = run;
  if (!mine || !rs) return null;
  const running = isRunning(rs);
  // Solo un avviso che ferma la stampa sospende la vista "In stampa".
  // Mentre si girano i fogli il vassoio è vuoto apposta: niente avvisi della carta
  const halt = running && rs.phase !== "turn" ? haltFor(rs, status, error) : undefined;
  const tried = info?.testSheet ?? null;
  const testDone = !!tried && rs.phase === "done";
  return {
    run,
    rs,
    running,
    halt,
    tried,
    testDone,
    takesCenter: testDone || rs.phase === "turn",
    marks: !info || tried ? [] : pageMarks(info.sheets, info.order, rs, !!halt || rs.phase === "failed"),
    stopped: halt ? pausedAt(rs) : running && rs.busy && rs.current ? `in attesa alla ${sheetText(rs.current, rs)}` : null,
  };
}

/** Le risposte al foglio di prova, contate nel pannello */
export const useAnswers = () => useState<Answers>(NO_ANSWERS);

/** Al centro quando `takesCenter`: i fogli da girare, o le domande sul foglio di prova */
export function RunCenter({
  view: { run, rs, tried, testDone },
  duplex,
  onDuplex,
  onAnswers,
  blocked,
}: {
  view: RunView;
  /** Come rimettere i fogli di questa stampante, e come si salva */
  duplex: Duplex;
  onDuplex: (setup: Duplex) => void;
  onAnswers: (answers: Answers) => void;
  blocked?: string;
}) {
  if (testDone && tried) {
    return (
      // Le pagine del documento non c'entrano con la prova: il centro prende anche la loro colonna
      <div className={css(runCenterRaw, { gridColumn: "1 / 3", px: "40px" })}>
        <DuplexCheck
          tried={tried.duplex}
          saved={duplex}
          onSave={(setup) => {
            onDuplex(setup);
            run.dismiss();
          }}
          onRetry={(setup) => {
            // Le risposte valgono per questa prova: la calibrazione la registra solo Salva
            run.dismiss();
            // La stessa carta e lo stesso colore della prova appena fatta:
            // non dipende dalle capacità, che potrebbero essere da rileggere
            run.startTestSheet({ ...tried, duplex: setup ?? tried.duplex });
          }}
          onClose={run.dismiss}
          onAnswers={onAnswers}
          blocked={blocked}
        />
      </div>
    );
  }
  return (
    <div className={runCenter}>
      <TurnSheets run={rs} pages={(run.info?.sheets ?? []).slice(0, rs.turnAt ?? 0).flatMap((s) => (s.page === null ? [] : [s.page]))} />
    </div>
  );
}

/** Perché non si riprende: la stampa è di un'altra stampante */
export const resumeElsewhere = (run: PrintRun) => (run.elsewhere ? `Puoi riprendere quando torni a usare ${printerName(run.elsewhere)}.` : undefined);

/** Il pannello durante e dopo la stampa */
export function RunSide({
  view: { run, rs, running, halt, testDone },
  state,
  documentName,
  answers,
  onDone,
  onBack,
  onAnother,
  blocked,
}: {
  view: RunView;
  state: PrinterStatusState;
  /** Il documento per cui si è fatta la prova */
  documentName: string;
  answers: Answers;
  /** «Fatto»; senza, c'è «Torna al foglio» */
  onDone?: (button: HTMLElement) => void;
  /** Toglie il risultato e torna al documento */
  onBack: () => void;
  /** «Stampa un altro file»; senza, il pulsante non c'è */
  onAnother?: () => void;
  blocked?: string;
}) {
  const { info, canceling, cancel } = run;
  const fileName = info?.fileName ?? "";
  const summaryText = info?.summary ?? "";
  if (testDone) return <DuplexSide sheets={rs.turnAt ?? rs.total} fileName={documentName || fileName} answers={answers} />;
  if (!running) {
    return (
      <RunResult
        run={rs}
        resumeSheet={run.resumeSheet}
        fileName={fileName}
        summaryText={summaryText}
        onDone={onDone}
        onAnother={onAnother}
        onBack={onBack}
        onResume={run.resume}
        blocked={blocked}
        elsewhere={resumeElsewhere(run)}
      />
    );
  }
  if (rs.phase === "turn") return <TurnSide run={rs} fileName={fileName} canceling={canceling} onTurned={run.turned} onCancel={cancel} />;
  if (halt) {
    return <RunPausedSide run={rs} alert={halt} fileName={fileName} summaryText={summaryText} state={state} canceling={canceling} onCancel={cancel} />;
  }
  return <RunProgress run={rs} fileName={fileName} summaryText={summaryText} canceling={canceling} onCancel={cancel} />;
}

// I fogli da girare e il foglio di prova, sul tavolo al posto dell'anteprima
const runCenterRaw = css.raw({
  display: "flex",
  flexDirection: "column",
  minW: 0,
  minH: 0,
  overflowY: "auto",
  bg: "zone",
  py: "18px",
  px: "24px",
});
const runCenter = css(runCenterRaw);
