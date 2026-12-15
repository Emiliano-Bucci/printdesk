// Com'è andata: finita, annullata o non riuscita, con la ripresa dal foglio
// dove si è fermata.
import { Check, RotateCw, X } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import { totalSheets, type RunState } from "../../lib/printRun";
import { accent, buttonPrimary, buttonSoft, cardRaw, iconTile, sectionTitle } from "../../ui";
import { FileLine } from "./parts";

/** "Riprendi da pagina 2" o "Riprendi da pagina 2, copia 1" */
export function resumeLabel(run: Pick<RunState, "resumeFrom" | "copies">): string | null {
  const from = run.resumeFrom;
  if (!from) return null;
  if (from.page === 1 && from.copy === 1) return "Riprova";
  return run.copies > 1 ? `Riprendi da pagina ${from.page}, copia ${from.copy}` : `Riprendi da pagina ${from.page}`;
}

export function RunResult({
  run,
  fileName,
  summaryText,
  onAnother,
  onBack,
  onResume,
  blocked,
}: {
  run: RunState;
  fileName: string;
  summaryText: string;
  onAnother: () => void;
  onBack: () => void;
  onResume: () => void;
  /** Perché ora non si può riprendere (una scansione in corso) */
  blocked?: string;
}) {
  const total = totalSheets(run);
  const failed = run.phase === "failed";
  const resume = failed ? resumeLabel(run) : null;
  const [first, highlighted] =
    run.phase === "done" ? ["Stampa", "finita"] : run.phase === "canceled" ? ["Stampa", "annullata"] : ["Stampa", "non riuscita"];
  const sheets =
    run.phase === "done"
      ? total === 1
        ? "Il foglio è uscito."
        : `Sono usciti tutti i ${total} fogli.`
      : run.printed === 0
        ? "Non è uscito nessun foglio."
        : `${run.printed === 1 ? "È uscito 1 foglio" : `Sono usciti ${run.printed} fogli`} su ${total}.`;

  return (
    <>
      <h2 className={sectionTitle}>
        {first} <span className={accent}>{highlighted}</span>
      </h2>
      <section
        className={css(cardRaw, { maxW: "620px", gap: "18px" })}
        role={failed ? "alert" : "status"}
        style={failed ? { boxShadow: `inset 0 0 0 2px ${token.var("colors.error")}` } : undefined}
      >
        <FileLine fileName={fileName} summaryText={summaryText} />
        <div className={css({ display: "flex", gap: "12px", alignItems: "flex-start" })}>
          <span
            className={iconTile}
            style={
              failed
                ? { background: token.var("colors.errorSoft"), color: token.var("colors.error") }
                : run.phase === "done"
                  ? { background: token.var("colors.primary"), color: token.var("colors.onPrimary") }
                  : undefined
            }
          >
            {run.phase === "done" ? (
              <Check size={20} strokeWidth={2.5} aria-hidden="true" />
            ) : (
              <X size={20} strokeWidth={2.5} aria-hidden="true" />
            )}
          </span>
          <div className={css({ display: "flex", flexDirection: "column", gap: "4px", pt: "2px" })}>
            <strong className={css({ fontSize: "17px", fontWeight: "semibold" })}>{sheets}</strong>
            {failed && run.error && (
              <span data-selectable className={css({ fontSize: "14px", color: "muted", lineHeight: 1.45 })}>
                {run.error}
              </span>
            )}
            {run.phase === "canceled" && run.printed < total && (
              <span className={css({ fontSize: "14px", color: "muted", lineHeight: 1.45 })}>
                Se un foglio era già nella stampante, può uscire lo stesso.
              </span>
            )}
          </div>
        </div>
        <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
          {resume ? (
            <button type="button" className={buttonPrimary} onClick={onResume} disabled={!!blocked} title={blocked}>
              <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
              {resume}
            </button>
          ) : (
            <button type="button" className={buttonPrimary} onClick={onAnother}>
              Stampa un altro file
            </button>
          )}
          <button type="button" className={buttonSoft} onClick={onBack}>
            Torna alle opzioni
          </button>
          {resume && (
            <button type="button" className={buttonSoft} onClick={onAnother}>
              Stampa un altro file
            </button>
          )}
        </div>
      </section>
    </>
  );
}
