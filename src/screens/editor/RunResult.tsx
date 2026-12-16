// Com'è andata: finita, annullata o non riuscita, con la ripresa dal foglio
// dove si è fermata.
import { Check, RotateCw, X } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import type { ArchiveOutcome, RunState, Sheet } from "../../lib/printRun";
import { plural } from "../../lib/words";
import { accent, buttonPrimary, buttonSoft, cardRaw, iconTile, panelTitle } from "../../ui";
import { FileLine, sideWords } from "./parts";

/**
 * Quanti fogli sono usciti. Col fronte/retro, a stampa finita si contano i
 * fogli di carta; a metà le facciate, perché un foglio può avere solo il fronte.
 */
export function outcomeText(run: Pick<RunState, "phase" | "printed" | "total" | "turnAt" | "skipped">): string {
  const { phase, printed, total, turnAt, skipped } = run;
  if (phase === "done") {
    const paper = turnAt ?? total;
    const both = turnAt === null ? "" : ", fronte e retro";
    // Lasciati indietro con "Riprendi dal retro successivo": il foglio è uscito, il retro no
    const left = skipped === 0 ? "" : skipped === 1 ? ", un retro saltato" : `, ${skipped} retro saltati`;
    return paper === 1 ? `Il foglio è uscito${both}${left}.` : `Sono usciti tutti i ${paper} fogli${both}${left}.`;
  }
  // "foglio" è maschile, "facciata" femminile
  const female = turnAt !== null;
  if (printed === 0) return female ? "Non è uscita nessuna facciata." : "Non è uscito nessun foglio.";
  const verb = printed === 1 ? (female ? "È uscita" : "È uscito") : female ? "Sono uscite" : "Sono usciti";
  return `${verb} ${plural(printed, ...sideWords(run))} su ${total}.`;
}

/** La riga sotto l'esito, quando una stampa riuscita non è finita in Documenti */
export const ARCHIVE_TEXT: Record<Exclude<ArchiveOutcome, "saved">, string> = {
  "not-saved": "Stampa riuscita, ma non salvata in Documenti.",
  "not-archivable": "Si salvano in Documenti solo le stampe di un PDF o di un JPEG.",
};

type Resumable = Pick<RunState, "resumeFrom" | "copies" | "turnAt" | "total">;

/** Fronte/retro, fermata su un retro: i fogli girati sono già nel vassoio */
const onBack = (run: Resumable) => run.turnAt !== null && run.resumeFrom !== null && run.resumeFrom >= run.turnAt;

/** "Riprova", "Riprendi da pagina 2", "Riprendi da pagina 2, copia 1", "Riprendi da questo retro" */
export function resumeLabel(run: Resumable, sheet: Sheet | null): string | null {
  if (run.resumeFrom === null || !sheet) return null;
  if (run.resumeFrom === 0) return "Riprova";
  if (onBack(run)) return "Riprendi da questo retro";
  const page = sheet.page === null ? "Riprendi dalla pagina bianca" : `Riprendi da pagina ${sheet.page}`;
  return run.copies > 1 ? `${page}, copia ${sheet.copy}` : page;
}

/**
 * Fermata su un retro: quale foglio guardare, e se c'è un retro dopo da cui
 * ripartire. Se il foglio è ancora nel vassoio si rifà il suo retro; se è
 * uscito (inceppato, o stampato a metà) si passa al retro dopo.
 */
export function backResume(run: Resumable, sheet: Sheet | null): { check: string; next: boolean } | null {
  if (!sheet || !onBack(run) || sheet.front === undefined) return null;
  const which = run.copies > 1 ? `pagina ${sheet.front}, copia ${sheet.copy}` : `pagina ${sheet.front}`;
  const next = run.resumeFrom! + 1 < run.total;
  return {
    check: `Controlla il foglio della ${which} sul fronte. Se è ancora nel vassoio, o lo rimetti dove la stampante lo prende per primo, riprendi da questo retro.${next ? " Se è uscito e lo lasci fuori, riprendi dal retro successivo." : ""}`,
    next,
  };
}

export function RunResult({
  run,
  resumeSheet,
  fileName,
  summaryText,
  onAnother,
  onBack,
  onResume,
  blocked,
}: {
  run: RunState;
  /** Il foglio da cui si riprende, dopo un errore */
  resumeSheet: Sheet | null;
  fileName: string;
  summaryText: string;
  onAnother: () => void;
  onBack: () => void;
  /** `skip`: si riparte dal foglio dopo (un retro il cui foglio è uscito) */
  onResume: (skip?: boolean) => void;
  /** Perché ora non si può riprendere (una scansione in corso) */
  blocked?: string;
}) {
  const failed = run.phase === "failed";
  const resume = failed ? resumeLabel(run, resumeSheet) : null;
  const back = failed ? backResume(run, resumeSheet) : null;
  const [first, highlighted] =
    run.phase === "done" ? ["Stampa", "finita"] : run.phase === "canceled" ? ["Stampa", "annullata"] : ["Stampa", "non riuscita"];
  const sheets = outcomeText(run);

  return (
    <>
      <h2 className={panelTitle}>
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
            {back && <span className={css({ fontSize: "14px", color: "muted", lineHeight: 1.45 })}>{back.check}</span>}
            {run.phase === "done" && run.archive && run.archive !== "saved" && (
              <span className={css({ fontSize: "14px", color: "muted", lineHeight: 1.45 })}>{ARCHIVE_TEXT[run.archive]}</span>
            )}
            {run.phase === "canceled" && run.jobOpen && (
              <span className={css({ fontSize: "14px", color: "muted", lineHeight: 1.45 })}>
                Se un foglio era già nella stampante, può uscire lo stesso.
              </span>
            )}
          </div>
        </div>
        <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
          {resume ? (
            <button type="button" className={buttonPrimary} onClick={() => onResume()} disabled={!!blocked} title={blocked}>
              <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
              {resume}
            </button>
          ) : (
            <button type="button" className={buttonPrimary} onClick={onAnother}>
              Stampa un altro file
            </button>
          )}
          {back?.next && (
            <button type="button" className={buttonSoft} onClick={() => onResume(true)} disabled={!!blocked} title={blocked}>
              Riprendi dal retro successivo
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
