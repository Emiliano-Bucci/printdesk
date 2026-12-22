// Indirizzo IP inserito a mano, quando la ricerca in rete non la trova. Due
// aspetti: la sezione della Ricerca «Conosci l'indirizzo?» (tavola
// cp/ricerca-nessuna) e la colonna della pagina Stampante (`plain`, tavola
// cp/stampante-nonrisponde).
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { css, cx } from "../../styled-system/css";
import { asCommandError, parsePrinterAddress, printerStatus, type Endpoint, type PrinterStatus } from "../api";
import { buttonSecondaryRaw, Spinner } from "../ui";
import { Unfold } from "./Reveal";

interface Props {
  title: string;
  hint?: boolean;
  /** Il campo prende il fuoco appena compare (aperto con «Scrivi il suo indirizzo») */
  autoFocus?: boolean;
  /** Perché ora la stampante non si cambia (stampa o scansione in corso):
   *  il riquadro resta al suo posto, spento, con il motivo accanto al titolo */
  disabled?: string;
  onConnected: (target: Endpoint, status: PrinterStatus) => void;
  /**
   * Senza scheda, nella colonna della pagina Stampante: `label` è l'etichetta
   * del campo per gli screen reader (il campo ha solo l'esempio), `button` lo
   * stile di «Collega», `footer` quello che va sotto
   */
  plain?: { label: string; button: string; className?: string; footer?: ReactNode };
}

const FIELD_LABEL = "Indirizzo IP o nome della stampante";

export function ManualAddress({ title, hint, autoFocus, disabled, onConnected, plain }: Props) {
  const id = useId();
  // Un lavoro partito mentre si aspettava la risposta: la stampante non si cambia più
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim() || busy || disabled) return;
    setBusy(true);
    setError(null);
    try {
      const target = await parsePrinterAddress(value);
      // Scritto a mano: un gesto dell'utente, passa anche durante l'attesa
      const status = await printerStatus(target, true);
      if (!disabledRef.current) onConnected(target, status);
    } catch (err) {
      const { kind, message } = asCommandError(err);
      setError(
        kind === "invalid-address" ? message : `Nessuna risposta da ${value.trim()}: controlla l'indirizzo e che sia accesa.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const input = (className: string, extra?: { label?: string }) => (
    <input
      id={id}
      className={className}
      type="text"
      inputMode="url"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      autoFocus={autoFocus}
      placeholder="es. 192.168.1.20"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      disabled={!!disabled}
      aria-label={extra?.label}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-err` : undefined}
    />
  );

  // Nella colonna della pagina Stampante (tavola cp/stampante-nonrisponde.html):
  // la domanda, il campo con «Collega» accanto, alti 38 px, e sotto la nota
  if (plain) {
    return (
      <form onSubmit={submit} noValidate className={cx(css({ display: "flex", flexDirection: "column" }), plain.className)}>
        {/* In linea, sul rigo del testo intorno (15 px × 1,4) come nella tavola */}
        <div>
          <b className={css({ fontSize: "14px", fontWeight: 700 })}>{title}</b>
          {disabled && <span className={css({ ml: "12px", fontSize: "13px", color: "muted" })}>{disabled}</span>}
        </div>
        <div className={css({ display: "flex", gap: "10px", mt: "8px" })}>
          <label htmlFor={id} className={css({ srOnly: true })}>
            {plain.label}
          </label>
          {input(plainField)}
          {/* Acceso anche col campo vuoto, come nella tavola: vuoto non fa niente */}
          <button type="submit" className={plain.button} disabled={busy || !!disabled} title={disabled}>
            {busy && <Spinner />}
            Collega
          </button>
        </div>
        <Unfold open={!!error}>
          <p id={`${id}-err`} role="alert" className={css({ m: 0, mt: "10px", fontSize: "14px", color: "error", lineHeight: 1.45 })}>
            {error}
          </p>
        </Unfold>
        {plain.footer}
      </form>
    );
  }

  return (
    <form className={searchSection} onSubmit={submit} noValidate>
      <h2 className={searchTitle}>{title}</h2>
      {hint && <p className={searchHint}>Lo trovi nel rapporto di rete, che si stampa dal pannello della stampante.</p>}
      <div className={css({ display: "flex", gap: "10px", alignItems: "flex-start" })}>
        <div className={css({ flex: 1, minW: 0 })}>
          {input(searchField, { label: FIELD_LABEL })}
          <Unfold open={!!error}>
            <p id={`${id}-err`} role="alert" className={searchError}>
              <CircleAlert size={14} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0 })} />
              {error}
            </p>
          </Unfold>
        </div>
        <button type="submit" className={searchConnect} disabled={busy || !value.trim() || !!disabled} title={disabled}>
          {busy && <Spinner />}
          Collega
        </button>
      </div>
    </form>
  );
}

// La sezione della Ricerca (tavola cp/ricerca-nessuna): un filo sopra, il
// titolo, l'aiuto, il campo alto 40 px con «Collega» accanto e l'errore sotto
const searchSection = css({ mt: "8px", pt: "22px", borderTop: "1px solid {colors.divider}" });
const searchTitle = css({ m: 0, fontSize: "18px", fontWeight: "demibold", letterSpacing: "-.005em", lineHeight: 1.4 });
const searchHint = css({ m: "4px 0 12px", fontSize: "13px", color: "muted", lineHeight: 1.4 });
/** Il filetto è un'ombra interna: in errore diventa rosso e più spesso (1,5 px) */
const searchField = css({
  display: "block",
  boxSizing: "border-box",
  w: "100%",
  h: "40px",
  px: "12px",
  border: 0,
  borderRadius: "field",
  bg: "ctl.field",
  color: "text",
  fontSize: "15px",
  fontVariantNumeric: "tabular-nums",
  boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLine}",
  transition: "box-shadow {durations.ctl} {easings.ctl}",
  "&:hover:enabled:not(:focus)": { boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLineHover}" },
  "&:focus, &:focus:hover": { outline: "none", boxShadow: "inset 0 0 0 2px {colors.focusRing}, 0 0 0 3px {colors.ctl.fieldHalo}" },
  "&[aria-invalid=true], &[aria-invalid=true]:hover:enabled:not(:focus)": { boxShadow: "inset 0 0 0 1.5px {colors.error}" },
  "&[aria-invalid=true]:focus": { boxShadow: "inset 0 0 0 2px {colors.error}, 0 0 0 3px {colors.ctl.fieldHalo}" },
  _disabled: { bg: "ctl.fieldOff", boxShadow: "inset 0 0 0 1px {colors.divider}", color: "ctl.offText", cursor: "not-allowed" },
});
const searchError = css({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  m: 0,
  mt: "6px",
  fontSize: "13px",
  lineHeight: 1.4,
  color: "error",
});
const searchConnect = css(buttonSecondaryRaw, { minH: "40px", h: "40px", px: "16px", fontSize: "14px" });

/** Il campo della tavola: alto 38 px, il filetto è un'ombra interna (`.fld`) */
const plainField = css({
  flex: 1,
  minW: 0,
  h: "38px",
  px: "12px",
  border: 0,
  borderRadius: "field",
  bg: "ctl.field",
  color: "text",
  font: "inherit",
  fontSize: "15px",
  fontVariantNumeric: "tabular-nums",
  boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLine}",
  transition: "box-shadow {durations.ctl} {easings.ctl}",
  _placeholder: { color: "muted", opacity: 1 },
  "&:hover:enabled:not(:focus)": { boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLineHover}" },
  "&:focus, &:focus:hover": { outline: "none", boxShadow: "inset 0 0 0 2px {colors.focusRing}, 0 0 0 3px {colors.ctl.fieldHalo}" },
  "&[aria-invalid=true]": { boxShadow: "inset 0 0 0 1.5px {colors.error}" },
  _disabled: { bg: "ctl.fieldOff", boxShadow: "inset 0 0 0 1px {colors.divider}", color: "ctl.offText", cursor: "not-allowed" },
});
