// Com'è andata, nel pannello (tavole cp/editor-finita.html e
// cp/editor-nonriuscita.html): finita, annullata o non riuscita, con la ripresa
// dal foglio dove si è fermata.
import { css } from "../../../styled-system/css";
import { Band } from "../../components/Band";
import type { ArchiveOutcome, RunState, Sheet, StopCause } from "../../lib/printRun";
import { capitalize } from "../../lib/words";
import {
  currentSheet,
  footMain,
  footPlain,
  footSecondary,
  PanelSteps,
  panelSteps,
  panelSummary,
  PrintSide,
  sideBand,
  printedOf,
  smallText,
  stoppedStep,
} from "./parts";

/**
 * Quanti fogli sono usciti. Col fronte/retro, a stampa finita e nel giro dei
 * fronti si contano i fogli di carta; nei retro le facciate, perché un foglio
 * può avere solo il fronte.
 */
export function outcomeText(run: Pick<RunState, "phase" | "printed" | "total" | "turnAt" | "skipped">): string {
  const { phase, printed, total, turnAt, skipped } = run;
  if (phase === "done") {
    const paper = turnAt ?? total;
    const both = turnAt === null ? "" : ", fronte e retro";
    // Lasciati indietro con "Riprendi dal retro successivo": il foglio è uscito, il retro no
    const left = skipped === 0 ? "" : skipped === 1 ? ", un retro saltato" : `, ${skipped} retro saltati`;
    return paper === 1 ? `Il foglio è uscito${both}${left}.` : `Sono usciti tutti e ${paper} i fogli${both}${left}.`;
  }
  if (printed === 0) return "Non è uscito nessun foglio.";
  // "foglio" è maschile, "facciata" femminile
  const female = turnAt !== null && printed >= turnAt;
  const verb = printed === 1 ? (female ? "È uscita" : "È uscito") : female ? "Sono uscite" : "Sono usciti";
  return `${verb} ${printedOf(run)}.`;
}

/** La riga sotto l'esito di una stampa riuscita: se è finita in Documenti */
export const ARCHIVE_TEXT: Record<ArchiveOutcome, string> = {
  saved: "Salvata in Documenti: la ristampi uguale quando vuoi.",
  "not-saved": "Stampa riuscita, ma non salvata in Documenti.",
  "not-archivable": "Si salvano in Documenti solo le stampe di un PDF o di un JPEG.",
};

type Resumable = Pick<RunState, "resumeFrom" | "copies" | "turnAt" | "total">;

/** Fronte/retro, fermata su un retro: i fogli girati sono già nel vassoio */
const onBack = (run: Resumable) => run.turnAt !== null && run.resumeFrom !== null && run.resumeFrom >= run.turnAt;

/**
 * "Riprova", "Riprendi dal foglio 2" (come sulla Scrivania), "Riprendi da
 * pagina 2, copia 1" con più copie, "Riprendi da questo retro"
 */
export function resumeLabel(run: Resumable, sheet: Sheet | null): string | null {
  if (run.resumeFrom === null || !sheet) return null;
  if (run.resumeFrom === 0) return "Riprova";
  if (onBack(run)) return "Riprendi da questo retro";
  const page = sheet.page === null ? "Riprendi dalla pagina bianca" : `Riprendi da pagina ${sheet.page}`;
  if (run.copies > 1) return `${page}, copia ${sheet.copy}`;
  return sheet.page === null ? page : `Riprendi dal foglio ${run.resumeFrom + 1}`;
}

/** La causa detta in breve dopo quanto è uscito, sulla Scrivania */
const CAUSE_TEXT: Record<Exclude<StopCause, "unsure">, string> = {
  rejected: "la stampante ha rifiutato il documento",
  interrupted: "la stampante ha interrotto la stampa",
  unreachable: "la stampante non ha più risposto",
};

/**
 * La fascia della stampa da riprendere sulla Scrivania (cp/scrivania-ripresa):
 * quanto è uscito e perché si è fermata («È uscito 1 foglio su 3, poi la
 * stampante ha rifiutato il documento.»), e il pulsante. `auto`: il pulsante
 * riprende da solo; fermata su un retro, o su un foglio che forse è partito,
 * no: prima va guardato nel vassoio (lo dice l'editor, dove porta), se no
 * uscirebbe due volte.
 */
export function deskResume(run: Resumable & Pick<RunState, "phase" | "printed" | "skipped" | "cause">): { text: string; label: string; auto: boolean } | null {
  if (run.phase !== "failed" || run.resumeFrom === null) return null;
  const sheets = outcomeText(run).replace(/\.$/, "");
  if (run.cause === "unsure") {
    // Sui retro l'indice conta le facciate, non i fogli di carta
    const which = onBack(run) ? "Un retro" : `Il foglio ${run.resumeFrom + 1}`;
    const doubt = `${which} forse è partito: guarda nel vassoio prima di riprendere.`;
    return { text: run.printed === 0 ? doubt : `${sheets}. ${doubt}`, label: "Controlla e riprendi", auto: false };
  }
  const cause = run.cause ? CAUSE_TEXT[run.cause] : null;
  const text = !cause ? `${sheets}.` : run.printed === 0 ? `${sheets}: ${cause}.` : `${sheets}, poi ${cause}.`;
  if (run.resumeFrom === 0) return { text, label: "Riprova", auto: true };
  if (onBack(run)) return { text, label: "Riprendi da questo retro", auto: false };
  return { text, label: `Riprendi dal foglio ${run.resumeFrom + 1}`, auto: true };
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

/**
 * Il foglio fermo con le parole del pulsante che riprende (`resumeLabel`): "il
 * foglio 2", "la pagina 2, copia 1" con più copie, "il retro della pagina 3".
 * `ending`: la vocale del participio
 */
function stoppedSheet(run: Resumable & Pick<RunState, "printed">, sheet: Sheet | null): { name: string; ending: "o" | "a" } {
  const n = currentSheet(run);
  if (sheet && onBack(run) && sheet.front !== undefined) {
    return { name: `il retro della pagina ${sheet.front}${run.copies > 1 ? `, copia ${sheet.copy}` : ""}`, ending: "o" };
  }
  const page = sheet?.page === null ? "la pagina bianca" : `la pagina ${sheet?.page}`;
  if (sheet && run.copies > 1) return { name: `${page}, copia ${sheet.copy}`, ending: "a" };
  return sheet?.page === null ? { name: page, ending: "a" } : { name: `il foglio ${n}`, ending: "o" };
}

/** La pagina è troppo grande per la stampante (client-error-request-entity-too-large), il solo codice che parla del peso */
const TOO_LARGE = /codice IPP 0x0408\b/;

/**
 * Cosa dice la fascia di una stampa non riuscita: cos'è successo al foglio, e
 * cosa fare. `sheet`: il foglio da cui si riprende. `reason`: le parole della
 * stampante, quando il testo ne dice di più semplici
 */
export function failureText(
  run: Resumable & Pick<RunState, "printed" | "sent" | "current" | "cause" | "error">,
  sheet: Sheet | null,
): { title: string; text: string; reason?: string } {
  const { name, ending } = stoppedSheet(run, sheet);
  const said = run.error ?? "";
  const text = TOO_LARGE.test(said) ? `${said} Succede con pagine molto pesanti.` : said;
  if (run.resumeFrom === null) return { title: "La stampa si è fermata", text };
  if (run.cause === "rejected") {
    const title = `La stampante ha rifiutato ${name}`;
    // Rifiutato il primo, si ricomincia: basta il motivo. Più avanti si dice anche cosa non si ristampa
    if (run.printed === 0) return { title, text };
    const safe =
      run.printed === 1 && run.copies === 1 && !onBack(run)
        ? "il foglio 1 non si ristampa"
        : `${onBack(run) ? "le facciate già uscite" : "i fogli già usciti"} non si ristampano`;
    return { title, text: `Riprendi da lì: ${safe}.`, reason: text || undefined };
  }
  if (run.cause === "interrupted") return { title: `La stampante ha interrotto ${name}`, text };
  if (run.cause === "unsure") return { title: `${capitalize(name)} forse è partit${ending}`, text };
  if (run.cause === "unreachable") return { title: "La stampante non risponde", text };
  return { title: `${capitalize(name)} non è ${stoppedStep(run) === "prepare" ? "pront" : "partit"}${ending}`, text };
}

const TITLES = { done: "Stampa finita", canceled: "Stampa annullata", failed: "Stampa non riuscita" } as const;

export function RunResult({
  run,
  resumeSheet,
  fileName,
  summaryText,
  onDone,
  onAnother,
  onBack,
  onResume,
  blocked: busy,
  elsewhere,
}: {
  run: RunState;
  /** Il foglio da cui si riprende, dopo un errore */
  resumeSheet: Sheet | null;
  fileName: string;
  summaryText: string;
  /**
   * «Fatto»: chiude l'editor; il pulsante serve a chi chiede conferma, per ridargli il fuoco. Senza (il foglio da
   * comporre), al suo posto c'è «Torna al foglio»: si esce solo con Chiudi
   */
  onDone?: (button: HTMLElement) => void;
  /** «Stampa un altro file»: apre la scelta del file; annullata, si resta qui. Senza, il pulsante non c'è */
  onAnother?: () => void;
  onBack: () => void;
  /** `skip`: si riparte dal foglio dopo (un retro il cui foglio è uscito) */
  onResume: (skip?: boolean) => void;
  /** Perché ora non si può riprendere (una scansione in corso) */
  blocked?: string;
  /** La stampa è di un'altra stampante: dove si riprende. Si legge, non basta il suggerimento del pulsante */
  elsewhere?: string;
}) {
  const blocked = busy ?? elsewhere;
  const failed = run.phase === "failed";
  const resume = failed ? resumeLabel(run, resumeSheet) : null;
  const back = failed ? backResume(run, resumeSheet) : null;
  // Il pulsante pieno è uno: tornare indietro lo è quando non c'è altro da fare
  const backMain = !resume && !onAnother && (failed || !onDone);
  const failure = failed ? failureText(run, resumeSheet) : null;
  const title = failed ? TITLES.failed : run.phase === "canceled" ? TITLES.canceled : TITLES.done;

  return (
    <PrintSide
      title={title}
      fileName={fileName}
      detail={panelSummary(summaryText)}
      footer={
        <>
          {resume ? (
            <button type="button" className={footMain} onClick={() => onResume()} disabled={!!blocked} title={blocked}>
              {resume}
            </button>
          ) : (
            !failed &&
            onDone && (
              <button type="button" className={footMain} onClick={(e) => onDone(e.currentTarget)}>
                Fatto
              </button>
            )
          )}
          {back?.next && (
            <button type="button" className={footSecondary} onClick={() => onResume(true)} disabled={!!blocked} title={blocked}>
              Riprendi dal retro successivo
            </button>
          )}
          {onAnother && (
            <button type="button" className={failed && !resume ? footMain : footSecondary} onClick={onAnother}>
              Stampa un altro file
            </button>
          )}
          <button type="button" className={backMain ? footMain : footPlain} onClick={onBack}>
            {onDone ? "Torna alle opzioni" : "Torna al foglio"}
          </button>
        </>
      }
    >
      <PanelSteps steps={panelSteps(run)} />
      {failure ? (
        <div className={sideBand}>
          <Band
            tone="rosso"
            title={failure.title}
            text={
              <>
                {failure.text}
                {back && ` ${back.check}`}
                {failure.reason && <span className={css({ display: "block", mt: "6px" })}>{failure.reason}</span>}
                {elsewhere && run.resumeFrom !== null && <span className={css({ display: "block", mt: "6px" })}>{elsewhere}</span>}
              </>
            }
            roomy
          />
        </div>
      ) : (
        <div role="status" className={css({ display: "flex", flexDirection: "column", gap: "6px", mt: "14px", pb: "12px" })}>
          <b className={css({ fontSize: "20px", fontWeight: "bold" })}>{outcomeText(run).replace(/\.$/, "")}</b>
          {run.phase === "done" && run.archive && <span className={smallText}>{ARCHIVE_TEXT[run.archive]}</span>}
          {run.phase === "canceled" && run.jobOpen && (
            <span className={smallText}>Se un foglio era già nella stampante, può uscire lo stesso.</span>
          )}
        </div>
      )}
    </PrintSide>
  );
}
