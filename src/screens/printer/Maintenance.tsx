// La manutenzione della pagina Stampante (tavole cp/stampante.html,
// cp/stampante-pulizia.html e cp/stampante-puliziaincorso.html, elenco
// «Manutenzione»): pulizia delle testine, allineamento e pagina di prova, una
// riga ciascuno con il pulsante a destra. Tutto succede nella riga del
// comando: la conferma che dice quanto inchiostro usa, l'avanzamento mentre la
// stampante ci lavora (maintenance.rs) e com'è andata, con «Chiudi».
import { CircleAlert, Droplet, FileText, MoveHorizontal, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { css, cx } from "../../../styled-system/css";
import type { MaintenanceCommand } from "../../api";
import { Unfold } from "../../components/Reveal";
import { commandOffered, maintenanceErrorText, maintenanceTone, type Doing } from "../../lib/details";
import { maintenanceProgress, minutesLeft } from "../../lib/maintenanceTime";
import type { MaintenanceRun, PrinterDetailsState } from "../../lib/usePrinterDetails";
import { Spinner, textLink } from "../../ui";
import { buttonMain, ghostRaw, PrinterList, rowButton, rowHint, rowIcon, rowRaw, rowText, rowTitle } from "./list";

interface Step {
  command: MaintenanceCommand;
  title: string;
  hint: string;
  /** Il pulsante a destra della riga: "Pulisci" */
  short: string;
  Icon: LucideIcon;
  what: Doing;
  /** La conferma, al posto dell'aiuto: quanto inchiostro usa e cosa succede */
  confirm: string;
  go: string;
  /** Mentre la stampante ci lavora (per gli screen reader) */
  doing: string;
  /** Cosa esce alla fine, dopo «In corso: al massimo 3 minuti, » */
  then: string;
  /** Le altre righe, mentre questo è in corso */
  after: string;
}

const STEPS: Step[] = [
  {
    command: "clean",
    title: "Pulisci le testine",
    hint: "Se escono righe o colori sbiaditi",
    short: "Pulisci",
    Icon: Droplet,
    what: { noun: "la pulizia delle testine", feminine: true },
    confirm:
      "Usa un po' d'inchiostro di tutte e due le cartucce. Dura qualche minuto e alla fine stampa un foglio di controllo: lascia carta nel vassoio.",
    go: "Pulisci le testine",
    doing: "Sta pulendo le testine",
    then: "poi esce un foglio di controllo",
    after: "Dopo la pulizia in corso",
  },
  {
    command: "align",
    title: "Allinea le cartucce",
    hint: "Dopo averne messa una nuova",
    short: "Allinea",
    Icon: MoveHorizontal,
    what: { noun: "l'allineamento delle cartucce", feminine: false },
    confirm: "Stampa un foglio di allineamento e usa poco inchiostro. Serve dopo aver messo una cartuccia nuova, o se le righe escono storte. Lascia della carta nel vassoio.",
    go: "Allinea le cartucce",
    doing: "Sta allineando le cartucce",
    then: "poi esce il foglio di allineamento",
    after: "Dopo l'allineamento in corso",
  },
  {
    command: "test-page",
    title: "Stampa una pagina di prova",
    hint: "Usa poco inchiostro",
    short: "Stampa",
    Icon: FileText,
    what: { noun: "la pagina di prova", feminine: true },
    confirm: "Stampa un foglio con i colori e qualche riga, per vedere come stampa: usa poco inchiostro. Lascia della carta nel vassoio.",
    go: "Stampa la prova",
    doing: "Sta stampando la pagina di prova",
    then: "poi esce la pagina di prova",
    after: "Dopo la pagina di prova in corso",
  },
];

const stepOf = (command: MaintenanceCommand) => STEPS.find((s) => s.command === command)!;

export function Maintenance({
  details,
  locked,
  now: clock,
}: {
  details: PrinterDetailsState;
  /** Perché ora no: una stampa o una scansione in corso */
  locked?: string;
  /** L'ora di Shell: la stessa della pillola e del titolo, così dicono gli stessi minuti */
  now: number;
}) {
  const [open, setOpen] = useState<MaintenanceCommand | null>(null);
  const { run, starting } = details;
  const working = run?.phase === "running" || run?.phase === "unsure";
  // Appena partito, l'ora del giro prima è vecchia: non prima della partenza
  const now = Math.max(clock, run?.since ?? 0);
  const id = useId();
  const rows = useRef(new Map<MaintenanceCommand, HTMLButtonElement>());
  // Il focus è dentro la conferma aperta (vedi l'effetto di openBlocked)
  const focusInConfirm = useRef(false);
  // Il comando su cui la stampante lavora, o che sta partendo
  const busy = run && working ? run.command : starting;
  // La riga che ha la regione di stato: quella del comando che sta partendo,
  // dell'ultimo o di quello che si sta per chiedere. Prima chi parte: la regione
  // nasce vuota nella sua riga, e gli screen reader leggono l'esito che arriva dopo
  const host = starting ?? run?.command ?? open;

  // Perché il comando non si può chiedere adesso, o null
  const blocked = (command: MaintenanceCommand): string | null => {
    if (locked) return locked;
    if (busy) return stepOf(busy).after;
    if (!commandOffered(details.details, command)) return "Non disponibile: c'è nel pannello web";
    return null;
  };

  // Chiusa la conferma, il focus torna sulla sua riga (anche dopo averlo
  // fatto partire: la riga resta raggiungibile, con aria-disabled)
  const close = (command: MaintenanceCommand) => {
    setOpen(null);
    rows.current.get(command)?.focus();
  };

  // Escape chiude la conferma. Sulla finestra: in WebKit un clic non dà il
  // focus al pulsante, e il tasto arriva al body
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Una scansione o una stampa chiude la conferma aperta: finita, non si riapre
  // da sola. Se il focus era dentro, torna sulla riga invece di perdersi nel body
  // (nel layout: la conferma che esce perde il fuoco subito dopo)
  const openBlocked = open !== null && blocked(open) !== null;
  useLayoutEffect(() => {
    if (!openBlocked || !open) return;
    if (focusInConfirm.current) close(open);
    else setOpen(null);
  }, [openBlocked]);

  const go = (command: MaintenanceCommand) => {
    close(command);
    details.start(command);
  };

  return (
    <PrinterList title="Manutenzione">
      {STEPS.map((step) => {
        const why = blocked(step.command);
        const expanded = open === step.command && !why;
        // La barra al posto del pulsante: la stampante ci lavora
        const mine = run?.command === step.command ? run : null;
        const progress = mine && working ? Math.round(maintenanceProgress(mine.since, mine.until, now) * 100) : null;
        const confirmId = `${id}-${step.command}`;
        let hint = why ?? step.hint;
        if (starting === step.command) hint = "Sta partendo…";
        else if (mine?.phase === "running") hint = `In corso: al massimo ${minutesLeft(mine.until, now)}, ${step.then}`;
        else if (mine?.phase === "unsure") hint = `Forse in corso: aspetta al massimo ${minutesLeft(mine.until, now)}`;
        return (
          <li key={step.command} className={cx(item, (expanded || progress !== null) && itemOn)}>
            <button
              type="button"
              ref={(el) => {
                if (el) rows.current.set(step.command, el);
                else rows.current.delete(step.command);
              }}
              className={expanded ? rowOpen : row}
              aria-disabled={why ? true : undefined}
              aria-expanded={expanded}
              aria-controls={expanded ? confirmId : undefined}
              onClick={() => {
                if (!why) setOpen(expanded ? null : step.command);
              }}
            >
              <span className={expanded ? iconOpen : rowIcon}>
                <step.Icon size={18} strokeWidth={2} aria-hidden="true" />
              </span>
              <span className={rowText}>
                <b className={rowTitle}>{step.title}</b>
                {/* Con la conferma aperta al suo posto c'è la spiegazione (nel
                    gruppo sotto): l'aiuto resta nel nome della riga */}
                <span className={expanded ? css({ srOnly: true }) : rowHint}>{hint}</span>
              </span>
              {progress !== null ? (
                <span aria-hidden="true" className={track}>
                  <span className={fill} style={{ width: `${progress}%` }} />
                </span>
              ) : (
                // L'aspetto del pulsante: il pulsante vero è tutta la riga.
                // Nella conferma aperta i pulsanti sono sotto
                !expanded && (
                  <span className={cx(rowButton, shortButton)}>
                    {starting === step.command && <Spinner size={14} />}
                    {step.short}
                  </span>
                )
              )}
            </button>
            {/* Fuori dal pulsante: dentro, gli screen reader non la espongono */}
            {progress !== null && (
              <span role="progressbar" aria-label={step.doing} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className={css({ srOnly: true })} />
            )}
            <Unfold
              open={expanded}
              swap={ROW_SWAP}
              id={confirmId}
              role="group"
              aria-label={`Conferma: ${step.title.toLowerCase()}`}
              onFocus={() => (focusInConfirm.current = true)}
              onBlur={() => (focusInConfirm.current = false)}
            >
              <div className={css({ p: "12px 16px 16px 48px" })}>
                {/* Sul rigo della riga (15 px × 1,4), come l'aiuto, anche se il testo è più piccolo */}
                <p id={`${confirmId}-text`} className={css({ m: 0, fontSize: "13px", lineHeight: "21px", color: "band.text" })}>
                  {step.confirm}
                </p>
                <div className={css({ display: "flex", justifyContent: "flex-end", gap: "12px", mt: "16px" })}>
                  <button type="button" className={cancel} onClick={() => close(step.command)}>
                    Annulla
                  </button>
                  {/* Il focus resta sulla riga: Invio non fa partire niente per sbaglio */}
                  <button type="button" className={buttonMain} aria-describedby={`${confirmId}-text`} onClick={() => go(step.command)}>
                    {step.go}
                  </button>
                </div>
              </div>
            </Unfold>
            {/* Una sola regione di stato, nella riga del comando: c'è già con
                la conferma aperta, così gli screen reader leggono quello che
                arriva dopo. Mentre lavora la riga dice «In corso» con la
                barra, e la frase qui è solo per loro. Nelle altre righe il
                contenitore resta senza ruolo: l'esito chiuso, o di prima quando
                parte un altro comando, ci finisce di uscire */}
            <div role={host === step.command ? "status" : undefined}>
              {mine?.phase === "running" && <span className={css({ srOnly: true })}>{runText(mine, step, now)}</span>}
              <Unfold open={host === step.command && !!mine && mine.phase !== "running"}>
                {mine && <RunLine run={mine} text={runText(mine, step, now)} onClose={details.dismiss} />}
              </Unfold>
            </div>
          </li>
        );
      })}
    </PrinterList>
  );
}

/** Com'è andato il comando, o cosa sta facendo: la stessa frase per la riga e per gli screen reader */
function runText(run: MaintenanceRun, step: Step, now: number): string {
  switch (run.phase) {
    case "running":
      return `${step.doing}: ci vuole al massimo ${minutesLeft(run.until, now)}. Le stampe aspettano che finisca, la scansione si fa dopo.`;
    case "unsure":
    case "failed":
      return maintenanceErrorText(step.what, run.error!);
    case "done":
      // Da unsure resta l'errore: non si sa se sia partito
      return run.error
        ? `Se è ${step.what.feminine ? "partita" : "partito"}, dovrebbe aver finito: guarda se è uscito un foglio dalla stampante.`
        : "Dovrebbe aver finito: guarda il foglio uscito dalla stampante.";
  }
}

/** Com'è andato il comando, sotto la sua riga; mentre non si sa ancora, senza «Chiudi» */
function RunLine({ run, text, onClose }: { run: MaintenanceRun; text: string; onClose: () => void }) {
  const tone = maintenanceTone(run);
  const Icon = tone === "amber" ? TriangleAlert : tone === "red" ? CircleAlert : null;
  return (
    <div data-selectable className={lineTone[tone]}>
      {Icon && (
        <span className={css({ display: "inline-flex", flexShrink: 0, mt: "3px" })}>
          <Icon size={14} strokeWidth={2} aria-hidden="true" />
        </span>
      )}
      <span className={css({ flex: 1 })}>{text}</span>
      {run.phase !== "unsure" && (
        <button type="button" className={css(textLink.raw(), { fontSize: "13px" })} onClick={onClose}>
          Chiudi
        </button>
      )}
    </div>
  );
}

const lineRaw = css.raw({ display: "flex", alignItems: "flex-start", gap: "8px", p: "0 16px 12px 48px", fontSize: "13px", lineHeight: 1.5, color: "muted" });
const lineTone = {
  neutral: css(lineRaw),
  amber: css(lineRaw, { color: "warningText" }),
  red: css(lineRaw, { color: "error" }),
};

/** La riga con la conferma aperta o al lavoro: il fondo della riga sotto il puntatore */
const item = css({ transition: "background {durations.ctl} {easings.ctl}" });
const itemOn = css({ bg: "ctl.rowHover" });

/** Tutta la riga è il pulsante: sopra cambia il fondo, spenta resta raggiungibile (aria-disabled) */
const rowPressRaw = css.raw(rowRaw, {
  cursor: "pointer",
  transition: "background {durations.ctl} {easings.ctl}",
  "&:hover:not([aria-disabled=true])": { bg: "ctl.rowHover" },
  "&[aria-disabled=true]": { cursor: "default" },
});
const row = css(rowPressRaw);

/**
 * Con la conferma aperta (`.li` della tavola cp/stampante-pulizia): solo il
 * titolo, con la spiegazione e i pulsanti sotto. Unite con css(), non con cx():
 * due classi atomiche della stessa proprietà non si scavalcano
 */
const rowOpen = css(rowPressRaw, { alignItems: "flex-start", minH: 0, p: "14px 16px 0" });
/** Di quanto si abbassa la riga con la conferma aperta: perde l'aiuto (21 px) e 6 px di spazio sotto e sopra */
const ROW_SWAP = 27;
const iconOpen = css({ display: "flex", flexShrink: 0, color: "primary" });

/** Il pulsante secondario della conferma (`.btn.g`) */
const cancel = css(ghostRaw, { px: "8px" });

/** Il pulsante disegnato a destra: sopra la riga segue il pulsante, spento è sbiadito */
const shortButton = css({
  pointerEvents: "none",
  "button:hover:not([aria-disabled=true]) > &": { bg: "ctl.secondaryHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "[aria-disabled=true] > &": { opacity: 0.45 },
});

/** La barra di avanzamento al posto del pulsante (tavola cp/stampante-puliziaincorso) */
const track = css({ position: "relative", flexShrink: 0, w: "110px", h: "6px", borderRadius: "3px", bg: "ctl.rowTrack", overflow: "hidden" });
const fill = css({ position: "absolute", top: 0, bottom: 0, left: 0, bg: "primary" });
