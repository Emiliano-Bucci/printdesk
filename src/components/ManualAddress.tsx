// Indirizzo IP inserito a mano, quando la ricerca in rete non la trova.
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { css, cx } from "../../styled-system/css";
import { asCommandError, parsePrinterAddress, printerStatus, type Endpoint, type PrinterStatus } from "../api";
import { buttonPrimary, buttonSoft, card, field, label, Spinner } from "../ui";

interface Props {
  title: string;
  primary?: boolean;
  hint?: boolean;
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

export function ManualAddress({ title, primary, hint, disabled, onConnected, plain }: Props) {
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
        kind === "invalid-address"
          ? message
          : `Nessuna risposta da ${value.trim()}. Controlla l'indirizzo e che la stampante sia accesa.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const failure = error && (
    <p id={`${id}-err`} role="alert" className={css({ m: 0, fontSize: "14px", color: "error", lineHeight: 1.45 })}>
      {error}
    </p>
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
          <input
            id={id}
            className={plainField}
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="es. 192.168.1.20"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={!!disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
          />
          {/* Acceso anche col campo vuoto, come nella tavola: vuoto non fa niente */}
          <button type="submit" className={plain.button} disabled={busy || !!disabled} title={disabled}>
            {busy && <Spinner />}
            Collega
          </button>
        </div>
        {failure && <div className={css({ mt: "10px" })}>{failure}</div>}
        {plain.footer}
      </form>
    );
  }

  return (
    <form className={card} onSubmit={submit} noValidate>
      <div className={css({ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "12px" })}>
        <span className={label}>{title}</span>
        {disabled && <span className={css({ fontSize: "13px", color: "muted" })}>{disabled}</span>}
      </div>
      <div className={css({ display: "flex", gap: "10px", alignItems: "flex-end" })}>
        <label
          htmlFor={id}
          className={css({ flex: 1, display: "flex", flexDirection: "column", gap: "6px", fontSize: "13px", color: "muted" })}
        >
          Indirizzo IP o nome della stampante
          <input
            id={id}
            className={field}
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="es. 192.168.1.20"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={!!disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
          />
        </label>
        <button
          type="submit"
          className={primary ? buttonPrimary : buttonSoft}
          disabled={busy || !value.trim() || !!disabled}
          title={disabled}
        >
          {busy && <Spinner />}
          Collega
        </button>
      </div>
      {failure}
      {hint && (
        <p className={css({ m: 0, fontSize: "13px", color: "muted", lineHeight: 1.45 })}>
          Lo trovi nel rapporto di rete che la stampante sa stampare, oppure nell'elenco dei dispositivi del router.
        </p>
      )}
    </form>
  );
}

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
  transition: "box-shadow .15s",
  _placeholder: { color: "muted", opacity: 1 },
  "&:hover:enabled:not(:focus)": { boxShadow: "inset 0 0 0 1px {colors.ctl.fieldLineHover}" },
  "&:focus, &:focus:hover": { outline: "none", boxShadow: "inset 0 0 0 2px {colors.focusRing}, 0 0 0 3px {colors.ctl.fieldHalo}" },
  "&[aria-invalid=true]": { boxShadow: "inset 0 0 0 1.5px {colors.error}" },
  _disabled: { bg: "ctl.fieldOff", boxShadow: "inset 0 0 0 1px {colors.divider}", color: "ctl.offText", cursor: "not-allowed" },
});
