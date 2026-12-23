// Le righe del pannello Stampa che valgono anche per un foglio composto: copie, colore, carta, margini e qualità,
// lo scontrino con i fogli e l'inchiostro, e perché con questa stampante ora non si stampa.
import type { ReactNode } from "react";
import { ChevronDown, Minus, Plus, TriangleAlert } from "lucide-react";
import { css, cx } from "../../../../styled-system/css";
import { token } from "../../../../styled-system/tokens";
import { Unfold } from "../../../components/Reveal";
import { Segmented, type SegmentOption } from "../../../components/Segmented";
import { isEnvelope, MAX_COPIES, paperLabel, paperSize, type InkChange, type MediaChoice, type PrintSettings } from "../../../lib/printOptions";
import type { CapabilitiesState } from "../../../lib/useCapabilities";
import type { PrintSettingsState } from "../../../lib/usePrintSettings";
import { plural } from "../../../lib/words";
import { field, Spinner } from "../../../ui";
import { InlineAction, Row } from "./MoreOptions";

interface RowProps {
  print: PrintSettingsState;
}

/** Una di queste impostazioni è stata cambiata perché la stampante non la offre più */
export const isChanged = (print: PrintSettingsState, ...keys: (keyof PrintSettings)[]) => keys.some((k) => print.changed.has(k));

/** Il primo motivo per non stampare che riguarda la stampante e le impostazioni, a parole; null: si può */
export function printerProblem({
  blocked,
  caps,
  print,
  borderlessLoading,
  printerDown,
}: {
  /** Perché ora non si stampa: una scansione in corso */
  blocked?: string;
  caps: CapabilitiesState;
  print: PrintSettingsState;
  borderlessLoading: boolean;
  printerDown: boolean;
}): { hint: ReactNode; error: boolean } | null {
  const { settings, choices, problem } = print;
  if (blocked) return { hint: blocked, error: false };
  if (!choices && caps.error) {
    return {
      hint: (
        <>
          Non riesco a leggere cosa sa fare la stampante.
          <button type="button" onClick={caps.retry} disabled={caps.loading} className={linkButton}>
            Riprova
          </button>
        </>
      ),
      error: true,
    };
  }
  const waiting = (text: string) => ({
    hint: (
      <>
        <Spinner size={13} /> {text}
      </>
    ),
    error: false,
  });
  if (!choices || !settings) return waiting("Leggo cosa sa fare la stampante…");
  // Senza bordi scelto: finché la risposta non arriva, la stampa uscirebbe coi bordi
  if (print.borderlessAsking || (settings.borderless && print.wantsBorderless && borderlessLoading)) {
    return waiting("Chiedo alla stampante se stampa senza bordi…");
  }
  if (problem) return { hint: problem, error: true };
  if (printerDown) return { hint: "La stampante non risponde: controlla che sia accesa e sul Wi‑Fi.", error: true };
  return null;
}

/** Un avviso della stampante sopra il pulsante: in rosso se la ferma */
export function PrinterWarning({ warning }: { warning: { text: string; stops: boolean } | null | undefined }) {
  return (
    <Unfold open={!!warning}>
      <p role="status" className={warningRow} style={{ color: token.var(warning?.stops ? "colors.error" : "colors.warningText") }}>
        <TriangleAlert size={15} strokeWidth={2} aria-hidden="true" className={css({ flex: "none" })} />
        {warning?.text}
      </p>
    </Unfold>
  );
}

/** Perché ora il foglio di prova non si stampa; null: si può */
export const testSheetOff = (blocked: string | undefined, printerDown: boolean, problem: string | null) =>
  blocked ?? (printerDown ? "La stampante non risponde" : problem);

/** La stampante lavora per un altro: si può stampare lo stesso */
export const PRINTER_BUSY = "La stampante sta finendo un altro lavoro: la tua stampa partirà dopo.";

export const TWO_SIDED_HELP = "In due giri: ti diciamo quando girare i fogli";

/** Sotto «Fronte e retro» acceso: il foglio di prova, che dice come rimettere i fogli in questa stampante */
export function TwoSidedHelp({ checked, off, onTest }: { checked: boolean; off: string | null; onTest: () => void }) {
  return (
    <>
      In due giri. {checked ? "I retro escono storti?" : "Prima volta?"}{" "}
      <InlineAction disabled={!!off} title={off ?? undefined} onClick={onTest}>
        {checked ? "Rifai il foglio di prova" : "Stampa il foglio di prova"}
      </InlineAction>
    </>
  );
}

export function CopiesRow({ print: { settings, change, changed }, last }: RowProps & { last?: boolean }) {
  return (
    <Row label="Copie" last={last} changed={changed.has("copies")}>
      <span className={stepper}>
        <button
          type="button"
          className={stepButton}
          aria-label="Una copia in meno"
          disabled={!settings || settings.copies <= 1}
          onClick={() => settings && change({ copies: settings.copies - 1 })}
        >
          <Minus size={14} strokeWidth={2} aria-hidden="true" />
        </button>
        <b aria-live="polite" className={stepCount}>
          {settings?.copies ?? 1}
        </b>
        <button
          type="button"
          className={stepButton}
          aria-label="Una copia in più"
          disabled={!settings || settings.copies >= MAX_COPIES}
          onClick={() => settings && change({ copies: settings.copies + 1 })}
        >
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      </span>
    </Row>
  );
}

export function ColorRow({ print }: RowProps) {
  const { settings, choices, change } = print;
  return (
    <Row label="Colore" changed={isChanged(print, "color")}>
      <Segmented
        inline
        hideLabel
        label="Colore"
        value={settings ? (settings.color ? "color" : "mono") : ""}
        disabled={!choices}
        options={[
          { value: "color", label: "A colori", disabled: !choices?.color },
          { value: "mono", label: "Bianco e nero", disabled: !choices?.monochrome },
        ]}
        onChange={(v) => change({ color: v === "color" })}
      />
    </Row>
  );
}

/** La carta: il formato e il tipo si scelgono nel riquadro che si apre sotto la riga */
export function PaperRow({ print, open, onOpen }: RowProps & { open: boolean; onOpen: (open: boolean) => void }) {
  const { settings, choices, change } = print;
  return (
    <>
      <Row label="Carta" labelId="paper-label" changed={isChanged(print, "media", "mediaType")}>
        <button
          type="button"
          className={paperButton}
          aria-labelledby="paper-label paper-value"
          aria-expanded={open}
          aria-controls={open ? "paper-menu" : undefined}
          disabled={!choices}
          onClick={() => onOpen(!open)}
        >
          <span id="paper-value">{settings && choices ? paperLabel(settings, choices) : "…"}</span>
          <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      </Row>
      <Unfold open={open && !!settings && !!choices}>
        {settings && choices && (
          <div id="paper-menu" className={paperMenu}>
            <label className={fieldLabel}>
              Formato
              <select className={field} value={settings.media} onChange={(e) => change({ media: e.target.value })}>
                {choices.media.map((m) => (
                  <option key={m.keyword} value={m.keyword}>
                    {m.label}
                  </option>
                ))}
                {choices.otherMedia.length > 0 && (
                  <optgroup label="Altri formati">
                    {choices.otherMedia.map((m) => (
                      <option key={m.keyword} value={m.keyword}>
                        {m.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            <label className={fieldLabel}>
              Tipo
              <select className={field} value={settings.mediaType} onChange={(e) => change({ mediaType: e.target.value })}>
                {choices.mediaTypes.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </Unfold>
    </>
  );
}

const BORDERLESS_FILLS = "La foto riempie il foglio: i bordi si tagliano un poco";
const BORDERLESS_NONE = "Questa stampante non stampa senza bordi.";
const BORDERLESS_UNKNOWN = "La stampante non ha risposto: non so se stampa senza bordi.";
const BORDERLESS_ENVELOPE = "Con le buste non si stampa senza bordi.";
const BORDERLESS_PAPER = "Senza bordi solo su carta fotografica: con questa carta si stampa con i margini.";
const BORDERLESS_SIZE = "Con questa carta si stampa con i margini.";

export interface Margins {
  /** Senza bordi si mostra scelto */
  borderless: boolean;
  envelope: boolean;
  /** La spiegazione sotto la riga */
  help: string | null;
  /** Perché Margini non è quello che ci si aspetta */
  note: string | null;
  /** La carta cambiata da sola per il senza bordi */
  switched: string | null;
}

/** Come si mostra la riga Margini. `fills`: che cosa vuol dire senza bordi, per una pagina sola o per un foglio composto */
export function marginsOf(print: PrintSettingsState, borderlessLoading: boolean, fills = BORDERLESS_FILLS): Margins {
  const { settings, choices } = print;
  const envelope = !!settings && isEnvelope(settings);
  // Senza bordi si mostra scelto quando lo è davvero, o mentre si chiede alla stampante
  const shown =
    !envelope && (print.borderlessAsking || (!!settings?.borderless && (print.borderless || print.borderlessPending || borderlessLoading)));
  const news = print.borderlessNews;
  // Perché Margini non è quello che ci si aspetta: si legge sotto la riga
  let note: string | null = null;
  if (news) note = news.kind === "never" ? BORDERLESS_NONE : news.kind === "unknown" ? BORDERLESS_UNKNOWN : null;
  else if (envelope) note = BORDERLESS_ENVELOPE;
  else if (settings?.borderless && !shown) {
    if (choices && !choices.zeroMargins) note = BORDERLESS_NONE;
    // Carta comune: la stampante non lo fa di sicuro, e non glielo si chiede
    else if (!print.wantsBorderless) note = BORDERLESS_PAPER;
    else if (print.borderlessFailed) note = BORDERLESS_UNKNOWN;
    else note = choices?.borderless.length ? BORDERLESS_SIZE : BORDERLESS_NONE;
  }
  const switched = news?.kind === "paper" ? news.paper : null;
  const help = switched ? `Senza bordi si stampa su ${switched}: ho cambiato la carta.` : (note ?? (shown ? fills : null));
  return { borderless: shown, envelope, help, note, switched };
}

export function MarginsRow({ print, margins: { borderless, envelope, help } }: RowProps & { margins: Margins }) {
  const { settings, choices, change } = print;
  return (
    <Row roomy label="Margini" help={help} helpId="margins-help" changed={isChanged(print, "borderless")}>
      <Segmented<"normal" | "borderless">
        inline
        hideLabel
        label="Margini"
        describedBy={help ? "margins-help" : undefined}
        value={settings ? (borderless ? "borderless" : "normal") : ""}
        disabled={!choices}
        options={[
          { value: "normal", label: "Normali" },
          // Con le buste il senza bordi non si offre: la riga lo spiega
          ...(envelope ? [] : [{ value: "borderless" as const, label: "Senza bordi" }]),
        ]}
        onChange={(v) => (v === "borderless" ? print.chooseBorderless() : change({ borderless: false }))}
      />
    </Row>
  );
}

/** La carta cambiata da sola, o perché il senza bordi non c'è. Sempre montata: un cambio si annuncia solo in una regione che c'era già */
export function MarginsNews({ margins: { switched, note } }: { margins: Margins }) {
  return (
    <span id="margins-news" aria-live="polite" className={css({ srOnly: true })}>
              {switched ? `Carta cambiata: ${switched}.` : note === BORDERLESS_NONE || note === BORDERLESS_UNKNOWN ? note : null}
            </span>
  );
}

const QUALITY_PLACEHOLDER: SegmentOption<PrintSettings["quality"]>[] = [
  { value: "draft", label: "Bozza", disabled: true },
  { value: "normal", label: "Normale", disabled: true },
  { value: "high", label: "Alta", disabled: true },
];

export function QualityRow({ print, last }: RowProps & { last?: boolean }) {
  const { settings, choices, change } = print;
  return (
    <Row label="Qualità" last={last} changed={isChanged(print, "quality")}>
      <Segmented
        inline
        hideLabel
        label="Qualità"
        value={settings?.quality ?? ""}
        disabled={!choices}
        options={choices?.qualities ?? QUALITY_PLACEHOLDER}
        onChange={(v) => change({ quality: v })}
      />
    </Row>
  );
}

/** Lo scontrino: i fogli, come escono, l'inchiostro prima e dopo */
export function Receipt({
  sheets,
  media,
  how,
  ink,
}: {
  sheets: number;
  media: MediaChoice;
  how: string;
  ink: { black: InkChange | null; color: InkChange | null } | null;
}) {
  return (
    <div className={css({ display: "flex", flexDirection: "column", gap: "10px", mb: "10px" })}>
      <div className={css({ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "12px" })}>
        <b className={receiptSheets}>
          {plural(sheets, "foglio", "fogli")} {paperSize(media)}
        </b>
        <span className={css({ fontSize: "13px", color: "muted", textAlign: "right" })}>{how}</span>
      </div>
      {ink && (ink.black || ink.color) && (
        <div title="Una stima, dalla resa dichiarata delle cartucce HP 302" className={css({ display: "contents" })}>
          <span className={css({ srOnly: true })}>Inchiostro prima e dopo la stampa, una stima:</span>
          {ink.black && <InkRow label="Nero" ink={ink.black} fill={token.var("colors.editor.inkBlack")} />}
          {ink.color && <InkRow label="Colore" ink={ink.color} fill={TRICOLOR} />}
        </div>
      )}
    </div>
  );
}

const TRICOLOR = `linear-gradient(90deg, ${token("colors.ink.cyan")} 0 33.4%, ${token("colors.ink.magenta")} 33.4% 66.7%, ${token("colors.ink.yellow")} 66.7%)`;

/** Una cartuccia nello scontrino: la barra fino a dopo la stampa, la parte che si consuma tratteggiata, e le cifre */
function InkRow({ label, ink, fill }: { label: string; ink: InkChange; fill: string }) {
  return (
    <div className={css({ display: "flex", alignItems: "center", gap: "10px", fontSize: "12.5px" })}>
      <span className={css({ w: "44px", color: "muted" })}>{label}</span>
      <span aria-hidden="true" className={inkTrack}>
        <span className={inkPart} style={{ left: 0, width: `${ink.after}%`, background: fill }} />
        <span className={cx(inkPart, inkUsed)} style={{ left: `${ink.after}%`, width: `${ink.before - ink.after}%` }} />
      </span>
      <span className={inkValue}>
        {ink.before} → {ink.after}%
      </span>
    </div>
  );
}

const stepper = css({ display: "inline-flex", alignItems: "center", gap: "10px" });
const stepButton = css({
  w: "28px",
  h: "28px",
  p: 0,
  border: 0,
  borderRadius: "7px",
  bg: "ctl.surface",
  color: "text",
  display: "grid",
  placeItems: "center",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "ctl.secondaryHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.secondaryActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  _disabled: { color: "ctl.offText", cursor: "not-allowed" },
});
const stepCount = css({ minW: "14px", textAlign: "center", fontWeight: "bold", fontVariantNumeric: "tabular-nums" });

// Il menu della carta (`.sel` delle tavole): 30 px, la carta scelta e la
// freccia, con gli stati di `menuButton` (ui.tsx), che è alto 36
const paperButton = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  h: "30px",
  px: "10px",
  border: 0,
  borderRadius: "7px",
  bg: "ctl.surface",
  color: "text",
  fontSize: "13.5px",
  lineHeight: 1.4,
  whiteSpace: "nowrap",
  boxShadow: "inset 0 0 0 1px {colors.ctl.line}",
  transition: "background {durations.ctl} {easings.ctl}, box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { bg: "ctl.menuHover", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&:active:enabled, &:active:hover:enabled": { bg: "ctl.menuActive", boxShadow: "inset 0 0 0 1px {colors.ctl.lineHover}" },
  "&[aria-expanded=true], &[aria-expanded=true]:hover:enabled": { bg: "ctl.menuOpen", boxShadow: "inset 0 0 0 2px {colors.focusRing}" },
  _disabled: { bg: "ctl.fieldOff", color: "ctl.offText", boxShadow: "inset 0 0 0 1px {colors.divider}", cursor: "not-allowed" },
});
const paperMenu = css({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "10px",
  py: "12px",
  borderBottom: "1px solid {colors.rowDivider}",
});
const fieldLabel = css({ display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", color: "muted", minW: 0 });

const receiptSheets = css({ fontSize: "18px", fontWeight: "bold", fontVariantNumeric: "tabular-nums" });
const inkTrack = css({ flex: 1, h: "8px", borderRadius: "4px", bg: "ctl.rowTrack", position: "relative", overflow: "hidden" });
const inkPart = css({ position: "absolute", top: 0, bottom: 0 });
const inkUsed = css({
  background:
    "repeating-linear-gradient(45deg, {colors.editor.inkHatch} 0 2px, {colors.ctl.rowTrack} 2px 4px)",
});
const inkValue = css({ w: "70px", textAlign: "right", fontWeight: "semibold", fontVariantNumeric: "tabular-nums" });

const linkButton = css({
  border: 0,
  bg: "transparent",
  p: 0,
  color: "ctl.ghostText",
  fontSize: "inherit",
  lineHeight: "inherit",
  fontWeight: "semibold",
  textDecoration: "underline",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
  _disabled: { opacity: 0.5 },
});
const warningRow = css({ m: 0, mb: "10px", display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: "medium" });
