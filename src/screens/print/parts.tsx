// Pezzi comuni alle viste della stampa: la riga del file, i tre passi, Annulla.
import { Check, FileText, Image as ImageIcon } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import type { JobStatus } from "../../api";
import { isPdfName } from "../../lib/pages";
import { capitalize, pageLabel, plural } from "../../lib/words";
import { isRunning, type RunState, type Sheet } from "../../lib/printRun";
import { buttonSoft, iconTile, Spinner } from "../../ui";

export const KEEP_OPEN = "Tieni PrintDesk aperto finché tutte le pagine sono state inviate.";

export const BUSY_TEXT = "La stampante sta finendo un altro lavoro";

/** Perché la pagina aspetta, per la zona e i passi */
export function waitText(busy: RunState["busy"]): string {
  return busy === "not-accepting" ? "La stampante non accetta lavori in questo momento" : BUSY_TEXT;
}

/**
 * Cosa si conta: i fogli, o le facciate col fronte/retro (4 facciate sono 2
 * fogli, e "4 fogli" farebbe cercare due fogli che non ci sono).
 */
export const sideWords = (rs: Pick<RunState, "turnAt">): [string, string] =>
  rs.turnAt === null ? ["foglio", "fogli"] : ["facciata", "facciate"];

/** "pagina 2 di 3", "pagina 2 di 3 · copia 1 di 2", "pagina bianca" */
export function sheetText(sheet: Sheet | null, rs: Pick<RunState, "pages" | "copies">): string {
  if (!sheet) return "";
  const page = sheet.page === null ? pageLabel(sheet) : `${pageLabel(sheet)} di ${rs.pages}`;
  return rs.copies > 1 ? `${page} · copia ${sheet.copy} di ${rs.copies}` : page;
}

export const pausedAt = (rs: RunState) => (rs.current ? `in pausa alla ${sheetText(rs.current, rs)}` : "in pausa prima di iniziare");

export function FileLine({ fileName, summaryText }: { fileName: string; summaryText: string }) {
  const Icon = isPdfName(fileName) ? FileText : ImageIcon;
  return (
    <div className={css({ display: "flex", alignItems: "center", gap: "12px" })}>
      <span className={iconTile}>
        <Icon size={20} strokeWidth={2} aria-hidden="true" />
      </span>
      <div className={css({ minW: 0, display: "flex", flexDirection: "column", gap: "2px" })}>
        <strong
          data-selectable
          className={css({ fontSize: "16px", fontWeight: "semibold", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" })}
        >
          {fileName}
        </strong>
        <span className={css({ fontSize: "13px", color: "muted" })}>{summaryText}</span>
      </div>
    </div>
  );
}

const JOB_WORDS: Partial<Record<JobStatus["state"], string>> = {
  pending: "in coda nella stampante",
  held: "trattenuto dalla stampante",
  processing: "sta uscendo",
  stopped: "fermo",
};

function jobWord(job: JobStatus | null): string | null {
  return job ? (JOB_WORDS[job.state] ?? null) : null;
}

type StepState = "done" | "active" | "todo";

export function steps(rs: RunState) {
  const total = rs.total;
  const running = isRunning(rs);
  const allPrepared = rs.prepared >= rs.toPrepare;
  const allSent = rs.sent >= total;
  const current = rs.current;

  // Le pagine si preparano una alla volta mentre le altre si stampano: il
  // passo resta attivo finché c'è ancora una pagina da preparare
  const prepareState: StepState = allPrepared || !running ? "done" : "active";
  const prepare = {
    title: "Preparo le pagine",
    state: prepareState,
    detail:
      prepareState === "active"
        ? // Si prepara una pagina avanti: il conto dice quante sono pronte, non quale si sta facendo
          `${rs.prepared} di ${rs.toPrepare} pagine pronte`
        : plural(rs.prepared, "pagina pronta", "pagine pronte"),
    progress: rs.toPrepare > 0 ? rs.prepared / rs.toPrepare : 0,
  };

  const sendState: StepState = rs.phase === "preparing" ? "todo" : allSent && rs.phase !== "sending" ? "done" : "active";
  let sendDetail: string;
  if (sendState === "todo") sendDetail = "In attesa";
  else if (sendState === "done") sendDetail = total === 1 ? "Pagina inviata" : "Tutte le pagine inviate";
  else if (rs.phase === "turn") sendDetail = "Aspetto che rimetti i fogli";
  else if (rs.busy) sendDetail = `${waitText(rs.busy)}: riprovo da solo`;
  else if (!current) sendDetail = "In attesa";
  else sendDetail = rs.phase === "sending" ? `Invio la ${sheetText(current, rs)}` : capitalize(sheetText(current, rs));
  const send = { title: "Invio alla stampante", state: sendState, detail: sendDetail, progress: total > 0 ? rs.sent / total : 0 };

  const printState: StepState = rs.phase === "done" ? "done" : rs.sent > 0 ? "active" : "todo";
  const word = rs.phase === "waiting" ? jobWord(current?.job ?? null) : null;
  const print = {
    title: "Stampa",
    state: printState,
    detail:
      printState === "todo"
        ? "In attesa"
        : `${rs.printed} di ${plural(total, ...sideWords(rs))} stampat${rs.turnAt === null ? "i" : "e"}${word && current ? ` · ${pageLabel(current)} ${word}` : ""}`,
    progress: total > 0 ? rs.printed / total : 0,
  };

  return [prepare, send, print];
}

export function Steps({ run }: { run: RunState }) {
  return (
    <ol className={css({ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "16px" })}>
      {steps(run).map((s, i) => (
        <li key={s.title} className={css({ display: "flex", gap: "12px", alignItems: "flex-start" })}>
          <span
            className={css({
              w: "28px",
              h: "28px",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
              fontSize: "14px",
              fontWeight: "semibold",
            })}
            style={
              s.state === "done"
                ? { background: token.var("colors.primary"), color: token.var("colors.onPrimary") }
                : {
                    background: token.var("colors.zone"),
                    color: token.var(s.state === "active" ? "colors.primary" : "colors.muted"),
                  }
            }
          >
            {s.state === "done" ? (
              <Check size={15} strokeWidth={3} aria-hidden="true" />
            ) : s.state === "active" ? (
              <Spinner size={15} />
            ) : (
              i + 1
            )}
          </span>
          <div className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column", gap: "3px", pt: "3px" })}>
            <strong
              className={css({ fontSize: "15px", fontWeight: "semibold" })}
              style={{ color: s.state === "todo" ? token.var("colors.muted") : undefined }}
            >
              {s.title}
            </strong>
            <span className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>{s.detail}</span>
            {/* La barra c'è sempre: si vede solo nel passo attivo, così niente si sposta */}
            <div
              aria-hidden="true"
              className={css({ h: "6px", mt: "4px", borderRadius: "3px", bg: "zone", overflow: "hidden" })}
              style={{ visibility: s.state === "active" ? "visible" : "hidden" }}
            >
              <div
                className={css({ h: "100%", bg: "primary", borderRadius: "3px", transition: "width .4s ease" })}
                style={{ width: `${Math.round(Math.min(1, s.progress) * 100)}%` }}
              />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function CancelButton({
  canceling,
  onCancel,
  children = "Annulla stampa",
}: {
  canceling: boolean;
  onCancel: () => void;
  children?: string;
}) {
  return (
    <button
      type="button"
      className={buttonSoft}
      onClick={onCancel}
      disabled={canceling}
      style={{ color: token.var("colors.error"), background: token.var("colors.errorSoft") }}
    >
      {canceling && <Spinner />}
      {canceling ? "Annullo…" : children}
    </button>
  );
}
