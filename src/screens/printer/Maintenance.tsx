// La manutenzione della pagina Stampante (b8-stampante.html): pulizia delle
// testine, allineamento e pagina di prova. Ognuno chiede prima una conferma
// che dice quanto inchiostro usa; partito, la stampante resta occupata per il
// suo tempo (maintenance.rs) e qui lo si vede.
import { ChevronRight, CircleAlert, Droplet, FileText, MoveHorizontal, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { css } from "../../../styled-system/css";
import type { MaintenanceCommand } from "../../api";
import { commandOffered, maintenanceErrorText, type Doing } from "../../lib/details";
import type { MaintenanceRun, PrinterDetailsState } from "../../lib/usePrinterDetails";
import { buttonPrimary, buttonSoft, card, iconTile, label, Spinner, textLink } from "../../ui";

interface Step {
  command: MaintenanceCommand;
  title: string;
  hint: string;
  Icon: LucideIcon;
  what: Doing;
  /** La conferma: quanto inchiostro usa e cosa succede */
  confirm: string;
  go: string;
  /** Mentre la stampante ci lavora */
  doing: string;
}

const STEPS: Step[] = [
  {
    command: "clean",
    title: "Pulisci le testine",
    hint: "Se escono righe o colori sbiaditi",
    Icon: Droplet,
    what: { noun: "la pulizia delle testine", feminine: true },
    confirm:
      "Usa un po' d'inchiostro di tutte e due le cartucce: falla solo se le stampe escono con righe o colori sbiaditi. Dura qualche minuto e alla fine stampa un foglio di controllo, quindi lascia della carta nel vassoio.",
    go: "Pulisci le testine",
    doing: "Sta pulendo le testine",
  },
  {
    command: "align",
    title: "Allinea le cartucce",
    hint: "Dopo averne messa una nuova",
    Icon: MoveHorizontal,
    what: { noun: "l'allineamento delle cartucce", feminine: false },
    confirm: "Stampa un foglio di allineamento e usa poco inchiostro. Serve dopo aver messo una cartuccia nuova, o se le righe escono storte. Lascia della carta nel vassoio.",
    go: "Allinea le cartucce",
    doing: "Sta allineando le cartucce",
  },
  {
    command: "test-page",
    title: "Stampa una pagina di prova",
    hint: "Usa poco inchiostro",
    Icon: FileText,
    what: { noun: "la pagina di prova", feminine: true },
    confirm: "Stampa un foglio con i colori e qualche riga, per vedere come stampa: usa poco inchiostro. Lascia della carta nel vassoio.",
    go: "Stampa la prova",
    doing: "Sta stampando la pagina di prova",
  },
];

const stepOf = (command: MaintenanceCommand) => STEPS.find((s) => s.command === command)!;

export function Maintenance({
  details,
  locked,
  children,
}: {
  details: PrinterDetailsState;
  /** Perché ora no: una stampa o una scansione in corso */
  locked?: string;
  /** Le righe che seguono i comandi (stand-by e spegnimento) */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState<MaintenanceCommand | null>(null);
  const { run, starting } = details;
  const working = run?.phase === "running" || run?.phase === "unsure";
  const id = useId();
  const rows = useRef(new Map<MaintenanceCommand, HTMLButtonElement>());
  // Il focus è dentro la conferma aperta (vedi l'effetto di openBlocked)
  const focusInConfirm = useRef(false);

  // Perché il comando non si può chiedere adesso, o null
  const blocked = (command: MaintenanceCommand): string | null => {
    if (locked) return locked;
    if (working || starting) return "Dopo quella in corso";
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
  const openBlocked = open !== null && blocked(open) !== null;
  useEffect(() => {
    if (!openBlocked || !open) return;
    if (focusInConfirm.current) close(open);
    else setOpen(null);
  }, [openBlocked]);

  const go = (command: MaintenanceCommand) => {
    close(command);
    details.start(command);
  };

  return (
    <section className={card} aria-label="Manutenzione">
      <h3 className={label}>Manutenzione</h3>
      <ul className={list}>
        {STEPS.map((step) => {
          const why = blocked(step.command);
          const expanded = open === step.command && !why;
          const confirmId = `${id}-${step.command}`;
          return (
            <li key={step.command}>
              <button
                type="button"
                ref={(el) => {
                  if (el) rows.current.set(step.command, el);
                  else rows.current.delete(step.command);
                }}
                className={row}
                aria-disabled={why ? true : undefined}
                aria-expanded={expanded}
                aria-controls={expanded ? confirmId : undefined}
                onClick={() => {
                  if (!why) setOpen(expanded ? null : step.command);
                }}
              >
                <span className={iconTile}>
                  <step.Icon size={20} strokeWidth={2} aria-hidden="true" />
                </span>
                <span className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column", gap: "2px" })}>
                  <span className={rowTitle}>{step.title}</span>
                  <span className={rowHint}>{starting === step.command ? "Sta partendo…" : (why ?? step.hint)}</span>
                </span>
                {starting === step.command ? (
                  <Spinner size={16} />
                ) : (
                  <ChevronRight size={18} strokeWidth={2} aria-hidden="true" className={chevron} />
                )}
              </button>
              {expanded && (
                <div
                  id={confirmId}
                  role="group"
                  aria-label={`Conferma: ${step.title.toLowerCase()}`}
                  onFocus={() => (focusInConfirm.current = true)}
                  onBlur={() => (focusInConfirm.current = false)}
                  className={css({ pl: "58px", pb: "14px", display: "flex", flexDirection: "column", gap: "12px" })}
                >
                  <p id={`${confirmId}-text`} className={css({ m: 0, fontSize: "14px", lineHeight: 1.5, color: "muted" })}>
                    {step.confirm}
                  </p>
                  <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
                    {/* Il focus resta sulla riga: Invio non fa partire niente per sbaglio */}
                    <button type="button" className={buttonPrimary} aria-describedby={`${confirmId}-text`} onClick={() => go(step.command)}>
                      {step.go}
                    </button>
                    <button type="button" className={buttonSoft} onClick={() => close(step.command)}>
                      Annulla
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {children}
      </ul>
      {/* Sempre presente (non display: none), perché gli screen reader leggano
          quello che arriva; vuota, si mangia lo spazio fra le righe della scheda */}
      <div role="status" className={css({ "&:empty": { mt: "-14px" } })}>
        {run && <RunLine run={run} onClose={details.dismiss} />}
      </div>
    </section>
  );
}

/** Com'è andato l'ultimo comando */
function RunLine({ run, onClose }: { run: MaintenanceRun; onClose: () => void }) {
  const step = stepOf(run.command);
  let icon: ReactNode = null;
  let text: string;
  let closable = true;
  switch (run.phase) {
    case "running": {
      const minutes = Math.max(1, Math.ceil((run.until - Date.now()) / 60_000));
      icon = <Spinner size={14} />;
      text = `${step.doing}: ci vuole al massimo ${minutes === 1 ? "un minuto" : `${minutes} minuti`}. Le stampe aspettano che finisca, la scansione si fa dopo.`;
      closable = false;
      break;
    }
    case "unsure":
      icon = <Spinner size={14} />;
      text = maintenanceErrorText(step.what, run.error!);
      closable = false;
      break;
    case "done":
      // Da unsure resta l'errore: non si sa se sia partito
      text = run.error
        ? `Se è ${step.what.feminine ? "partita" : "partito"}, dovrebbe aver finito: guarda se è uscito un foglio dalla stampante.`
        : "Dovrebbe aver finito: guarda il foglio uscito dalla stampante.";
      break;
    case "failed":
      icon = <CircleAlert size={14} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, mt: "3px" })} />;
      text = maintenanceErrorText(step.what, run.error!);
      break;
  }
  return (
    <div
      data-selectable
      className={css({
        display: "flex",
        alignItems: "flex-start",
        gap: "8px",
        fontSize: "13px",
        lineHeight: 1.5,
        color: run.phase === "failed" ? "error" : "muted",
        "& > svg, & > span:first-child": { flexShrink: 0 },
      })}
    >
      {icon && <span className={css({ display: "inline-flex", mt: "2px" })}>{icon}</span>}
      <span className={css({ flex: 1 })}>{text}</span>
      {closable && (
        <button type="button" className={css(textLink.raw(), { fontSize: "13px" })} onClick={onClose}>
          Chiudi
        </button>
      )}
    </div>
  );
}

const chevron = css({ flexShrink: 0, transition: "transform .15s", "[aria-expanded=true] > &": { transform: "rotate(90deg)" } });

const list = css({ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", "& > li + li": { borderTop: "1px solid token(colors.divider)" } });

export const row = css({
  w: "100%",
  display: "flex",
  alignItems: "center",
  gap: "14px",
  py: "10px",
  border: 0,
  bg: "transparent",
  color: "text",
  textAlign: "left",
  cursor: "pointer",
  borderRadius: "field",
  _disabled: { cursor: "default", "& > span:first-child, & svg": { opacity: 0.5 } },
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "2px" },
});

export const rowTitle = css({ fontSize: "15px", fontWeight: "semibold" });
export const rowHint = css({ fontSize: "13px", color: "muted" });
