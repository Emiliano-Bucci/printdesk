// Pezzi comuni alle viste della stampa: la riga del file, i tre passi, Annulla.
import type { ReactNode } from "react";
import { Check, CircleAlert, FileText, Image as ImageIcon } from "lucide-react";
import { css } from "../../../styled-system/css";
import { token } from "../../../styled-system/tokens";
import type { JobStatus } from "../../api";
import { isPdfName } from "../../lib/pages";
import { capitalize, pageLabel, plural } from "../../lib/words";
import { isRunning, type RunState } from "../../lib/printRun";
import { buttonDangerRaw, buttonPrimaryRaw, buttonSecondaryRaw, buttonSoft, iconTile, Spinner } from "../../ui";
import { sheetText, waitText } from "../../lib/runText";

export const KEEP_OPEN = "Tieni PrintDesk aperto finché tutte le pagine sono state inviate.";

/**
 * Cosa si conta: i fogli, o le facciate col fronte/retro (4 facciate sono 2
 * fogli, e "4 fogli" farebbe cercare due fogli che non ci sono).
 */
export const sideWords = (rs: Pick<RunState, "turnAt">): [string, string] =>
  rs.turnAt === null ? ["foglio", "fogli"] : ["facciata", "facciate"];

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
            {/* Due righe sempre: nel pannello stretto il dettaglio può andare a capo, e niente deve spostarsi */}
            <span className={css({ fontSize: "13px", lineHeight: "18px", minH: "36px", color: "muted", fontVariantNumeric: "tabular-nums" })}>
              {s.detail}
            </span>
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

// ——— Il pannello della stampa (tavole cp/editor-incorso, -pausa, -girafogli,
// -foglioprova, -finita e -nonriuscita, `.insp`): il titoletto con il
// documento, i passi, e in fondo i pulsanti. Le viste qui sopra restano al
// foglio Fotocopia, che mostra la sua pausa con quelle ———

/** Il numero `n` è un foglio: senza fronte/retro, o nel giro dei fronti. Nei retro si contano le facciate */
const isSheet = (rs: Pick<RunState, "turnAt">, n: number) => rs.turnAt === null || n <= rs.turnAt;
/** Quanti ne sono usciti a stampa non finita: "1 foglio su 2" nel giro dei fronti, "3 facciate su 4" nei retro */
export const printedOf = (rs: Pick<RunState, "turnAt" | "printed" | "total">) =>
  isSheet(rs, rs.printed + 1)
    ? `${plural(rs.printed, "foglio", "fogli")} su ${rs.turnAt ?? rs.total}`
    : `${plural(rs.printed, "facciata", "facciate")} su ${rs.total}`;
/** Dove si è fermata, o dov'è, la stampa: "al foglio 2", "alla facciata 3" nei retro */
export const atSheet = (rs: Pick<RunState, "turnAt">, n: number) => (isSheet(rs, n) ? `al foglio ${n}` : `alla facciata ${n}`);
/** "il foglio 2", "la facciata 3" */
export const theSheet = (rs: Pick<RunState, "turnAt">, n: number) => (isSheet(rs, n) ? `il foglio ${n}` : `la facciata ${n}`);
/** "dal foglio 2", "dalla facciata 3" */
export const fromSheet = (rs: Pick<RunState, "turnAt">, n: number) => (isSheet(rs, n) ? `dal foglio ${n}` : `dalla facciata ${n}`);
/** Il foglio in lavorazione, o quello da cui si riprende: quello dopo gli usciti */
export const currentSheet = (rs: Pick<RunState, "printed" | "total" | "resumeFrom">) =>
  Math.min(rs.total, (rs.resumeFrom ?? rs.printed) + 1);

/** La stampante tiene il lavoro senza stamparlo: il foglio aspetta lei */
const isHeld = (rs: Pick<RunState, "phase" | "current">) => rs.phase === "waiting" && rs.current?.job?.state === "held";

export interface PanelStep {
  title: string;
  state: "done" | "active" | "failed" | "todo";
  detail: string;
}

/**
 * Il passo in cui si è fermata una stampa non riuscita: il foglio non si è
 * preparato, non è partito, o era nella stampante e non è uscito.
 */
export function stoppedStep(rs: Pick<RunState, "sent" | "printed" | "current">): "prepare" | "send" | "print" {
  if (rs.sent > rs.printed) return "print";
  return rs.current?.jobId === null ? "send" : "prepare";
}

/** I tre passi della stampa, durante e dopo. `paused`: un avviso della stampante la ferma */
export function panelSteps(rs: RunState, paused = false): [PanelStep, PanelStep, PanelStep] {
  const { total, printed, sent, phase, cause } = rs;
  const running = isRunning(rs);
  const n = currentSheet(rs);
  // Nel giro dei fronti si contano i suoi fogli, uno per fronte; in quello dei retro tutte le facciate
  const sheets = isSheet(rs, n);
  const of = sheets ? (rs.turnAt ?? total) : total;
  const count = (done: number) => `${done} di ${of}${sheets ? "" : " facciate"}`;
  const which = `${sheets ? "foglio" : "facciata"} ${n} di ${of}`;
  const at = atSheet(rs, n);
  const stop = phase === "failed" ? stoppedStep(rs) : null;
  const inPrinter = phase === "waiting" && sent > printed;

  const ready = rs.prepared >= rs.toPrepare;
  const prepare: PanelStep = {
    title: "Pagine pronte",
    state: stop === "prepare" ? "failed" : ready || (phase === "failed" && rs.prepared > 0) ? "done" : running ? "active" : "todo",
    detail: stop === "prepare" ? `Ferma ${at}` : `${rs.prepared} di ${rs.toPrepare}`,
  };

  // «Rifiutata», «Interrotta»: la stampa, non il foglio (come nella tavola)
  const sendStopped = cause === "rejected" ? "Rifiutata" : cause === "unsure" ? "Senza conferma" : cause === "unreachable" ? "Senza risposta" : "Ferma";
  const send: PanelStep = { title: "Inviate alla stampante", state: "todo", detail: count(sent) };
  if (stop === "send") Object.assign(send, { state: "failed", detail: `${sendStopped} ${at}` });
  else if (stop === "print") Object.assign(send, { state: "done", detail: capitalize(which) });
  else if (paused && !inPrinter) Object.assign(send, { state: "failed", detail: `In pausa ${at}` });
  else if (paused) Object.assign(send, { state: "done", detail: capitalize(which) });
  else if (phase === "preparing") send.detail = "In attesa";
  else if (sent >= total && phase !== "sending") send.state = "done";
  else if (running) {
    send.state = "active";
    if (rs.busy) send.detail = `${waitText(rs.busy)}: riprovo da solo`;
    else if (phase === "sending") send.detail = `Invio ${theSheet(rs, n)} di ${of}`;
    else if (inPrinter) {
      // «In coda» no: è il momento fra l'invio e la stampa, e la tavola tiene il solo conteggio
      const word = isHeld(rs) ? jobWord(rs.current?.job ?? null) : null;
      send.detail = capitalize(which) + (word ? ` · ${sheets ? word : word.replace("trattenuto", "trattenuta")}` : "");
    }
  }

  const print: PanelStep = { title: "Fogli usciti", state: "todo", detail: count(printed) };
  if (stop === "print") {
    Object.assign(print, { state: "failed", detail: `${cause === "interrupted" ? "Interrotta" : "Senza risposta"} ${at}` });
  } else if (paused && inPrinter) Object.assign(print, { state: "failed", detail: `In pausa: ${count(printed)}` });
  else if (phase === "done") print.state = "done";
  else if (running && sent >= total) print.state = "active";

  return [prepare, send, print];
}

/**
 * La riga sotto l'anteprima durante e dopo la stampa: "Sta stampando il foglio
 * 2", "In pausa al foglio 2", "Fermata al foglio 2", "3 fogli stampati"
 */
export function underPreviewText(rs: RunState, paused: boolean): string {
  const at = atSheet(rs, currentSheet(rs));
  if (paused) return `In pausa ${at}`;
  if (rs.phase === "failed") return `Fermata ${at}`;
  if (rs.phase === "done") return plural(rs.turnAt ?? rs.total, "foglio stampato", "fogli stampati");
  if (rs.phase === "canceled") {
    // Un foglio già nella stampante può ancora uscire: non si dice che non c'è niente
    if (rs.printed === 0) return rs.jobOpen ? "Annullata" : "Niente di stampato";
    return `${printedOf(rs)}, poi annullata`;
  }
  if (rs.phase === "preparing") return "Preparo la stampa";
  return rs.busy || isHeld(rs) ? `In attesa ${at}` : `Sta stampando ${theSheet(rs, currentSheet(rs))}`;
}

/**
 * "3 pagine, a colori, A4": il riepilogo della stampa come lo scrive il
 * pannello. La carta comune non si nomina, le altre sì.
 */
export const panelSummary = (summary: string) =>
  summary
    .split(" · ")
    .filter((part) => part !== "carta comune")
    .join(", ");

/** Il pannello: titoletto e documento in alto, il contenuto che scorre, i pulsanti in fondo */
export function PrintSide({
  title,
  fileName,
  detail,
  children,
  footer,
  row = false,
}: {
  title: string;
  fileName: string;
  detail: string;
  children: ReactNode;
  footer?: ReactNode;
  /** I pulsanti in fondo uno accanto all'altro (la pausa) */
  row?: boolean;
}) {
  return (
    <>
      <div className={css({ flexShrink: 0, p: "18px 18px 4px", fontSize: "15px", lineHeight: 1.4 })}>
        <h2 className={sideTitle}>
          <span className={css({ fontSize: "13px" })}>{title}</span>
        </h2>
        <div className={css({ display: "flex", alignItems: "center", gap: "12px", mt: "10px" })}>
          {/* Il foglio disegnato: una riga di titolo e tre di testo */}
          <span aria-hidden="true" className={miniSheet}>
            <span data-drawn className={css({ h: "3px", w: "60%", bg: "popover.sheetHeading", borderRadius: "1px" })} />
            <span data-drawn className={miniLine} />
            <span data-drawn className={miniLine} />
            <span data-drawn className={miniLine} style={{ width: "70%" }} />
          </span>
          <div className={css({ minW: 0 })}>
            <b data-selectable title={fileName} className={sideFile}>
              <bdi>{fileName}</bdi>
            </b>
            <span className={css({ fontSize: "13px", color: "muted" })}>{detail}</span>
          </div>
        </div>
      </div>
      <div className={sideBody}>{children}</div>
      {footer && <div className={row ? sideFootRow : sideFoot}>{footer}</div>}
    </>
  );
}

const STEP_WORDS: Record<PanelStep["state"], string> = { done: "fatto", active: "in corso", failed: "fermo", todo: "da fare" };

/** I passi della tavola: il segno di com'è messo, il titolo e il conteggio */
export function PanelSteps({ steps }: { steps: readonly PanelStep[] }) {
  return (
    <ol className={css({ m: 0, p: 0, listStyle: "none", flexShrink: 0 })}>
      {steps.map((s) => (
        <li key={s.title} className={css({ display: "flex", gap: "12px", py: "10px" })}>
          <span role="img" aria-label={`${s.title}: ${STEP_WORDS[s.state]}`} data-state={s.state} className={stepMark}>
            {s.state === "done" ? (
              <Check size={13} strokeWidth={2} aria-hidden="true" />
            ) : s.state === "failed" ? (
              <CircleAlert size={13} strokeWidth={2} aria-hidden="true" />
            ) : s.state === "active" ? (
              <span className={css({ w: "8px", h: "8px", borderRadius: "50%", bg: "ctl.ghostText" })} />
            ) : null}
          </span>
          <div className={css({ minW: 0 })}>
            <b data-state={s.state} className={stepTitle}>
              {s.title}
            </b>
            <span className={smallText}>{s.detail}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * La fascia rossa sotto i passi (`.band.err`): nel pannello stretto il testo
 * resta accanto all'icona, col titolo e il testo delle tavole della stampa
 */
export const sideBand = css({
  mt: "12px",
  // Poco: con il motivo e tre pulsanti la fascia arriva quasi in fondo (cp/editor-nonriuscita)
  pb: "4px",
  "& [data-band]": { flexWrap: "nowrap" },
  "& [data-part=title]": { fontWeight: "bold" },
});

/** «Annulla la stampa», «Annulla»: il pulsante di pericolo in fondo al pannello */
export function CancelRun({ canceling, onCancel, children }: { canceling: boolean; onCancel: () => void; children: string }) {
  return (
    <button type="button" className={footDanger} onClick={onCancel} disabled={canceling}>
      {canceling && <Spinner size={14} />}
      {canceling ? "Annullo…" : children}
    </button>
  );
}

// Il testo piccolo su un rigo da 15 px, come lo `.sm` in linea della tavola
const sideTitle = css({ m: 0, fontSize: "15px", fontWeight: "semibold", lineHeight: 1.4, color: "ctl.ghostText" });
const sideFile = css({ display: "block", fontSize: "15px", fontWeight: "bold", color: "text", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
/** Il testo piccolo e spento (`.mut.sm.num`) */
export const smallText = css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" });
const miniSheet = css({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  flexShrink: 0,
  w: "30px",
  h: "40px",
  p: "7px 6px",
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "0 0 0 1px {colors.run.sheetEdge}",
});
const miniLine = css({ display: "block", h: "2px", bg: "popover.sheetLine", borderRadius: "1px" });

const sideBody = css({
  flex: 1,
  minH: 0,
  overflowY: "auto",
  display: "flex",
  flexDirection: "column",
  p: "12px 18px 0",
  fontSize: "15px",
  lineHeight: 1.4,
});
const sideFootRaw = css.raw({
  flexShrink: 0,
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  p: "14px 18px 16px",
  borderTop: "1px solid {colors.divider}",
  fontSize: "15px",
  lineHeight: 1.4,
});
const sideFoot = css(sideFootRaw);
const sideFootRow = css(sideFootRaw, { flexDirection: "row" });

const stepMark = css({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  w: "22px",
  h: "22px",
  borderRadius: "50%",
  color: "onPrimary",
  "&[data-state=done]": { bg: "success" },
  "&[data-state=failed]": { bg: "error" },
  "&[data-state=active]": { boxShadow: "inset 0 0 0 2.5px {colors.ctl.ghostText}" },
  "&[data-state=todo]": { boxShadow: "inset 0 0 0 1.5px {colors.run.todo}" },
});
const stepTitle = css({
  display: "block",
  fontSize: "14px",
  fontWeight: "bold",
  color: "text",
  "&[data-state=todo]": { color: "muted", fontWeight: "medium" },
});

// I pulsanti in fondo: `.btn.p.lg` da 46 px, gli altri `.btn` da 38
const footRaw = { minH: "38px", h: "38px", px: "16px", fontSize: "14px", flexShrink: 0 } as const;
export const footMain = css(buttonPrimaryRaw, { minH: "46px", h: "46px", px: "16px", fontSize: "15px", flexShrink: 0 });
export const footPrimary = css(buttonPrimaryRaw, footRaw, { flex: 1 });
export const footSecondary = css(buttonSecondaryRaw, footRaw);
const footDanger = css(buttonDangerRaw, footRaw);
/** Il pulsante di solo testo (`.btn.g`) */
export const footPlain = css(buttonSecondaryRaw, footRaw, {
  px: "8px",
  bg: "transparent",
  color: "ctl.ghostText",
  boxShadow: "none",
  transition: "color {durations.ctl} {easings.ctl}",
  // Un pulsante testuale: cambia solo il colore, senza sfondo
  "&:hover:enabled": { bg: "transparent", color: "ctl.ghostHover", boxShadow: "none" },
  "&:active:enabled, &:active:hover:enabled": { bg: "transparent", color: "ctl.ghostActive", boxShadow: "none" },
  _disabled: { bg: "transparent", color: "ctl.offText" },
});

/** Il titolo grande al centro (`h1.t`), al posto dell'anteprima */
export const centerTitle = css({ m: 0, fontSize: "30px", fontWeight: "bold", letterSpacing: "-.02em", lineHeight: 1.1, fontVariationSettings: '"opsz" 72', color: "text" });
/** Un foglio disegnato al centro (`.sheet`), col numero grande */
export const drawnSheet = css.raw({
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "deskSheet",
  fontWeight: "bold",
  color: "run.sheetNumber",
});
