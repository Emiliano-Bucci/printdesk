// Indirizzo IP inserito a mano, quando la ricerca in rete non la trova.
import { useId, useState, type FormEvent } from "react";
import { css } from "../../styled-system/css";
import { asCommandError, parsePrinterAddress, printerStatus, type PrinterStatus, type PrinterTarget } from "../api";
import { buttonPrimary, buttonSoft, card, field, label, Spinner } from "../ui";

interface Props {
  title: string;
  primary?: boolean;
  hint?: boolean;
  onConnected: (target: PrinterTarget, status: PrinterStatus) => void;
}

export function ManualAddress({ title, primary, hint, onConnected }: Props) {
  const id = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const target = await parsePrinterAddress(value);
      const status = await printerStatus(target);
      onConnected(target, status);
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

  return (
    <form className={card} onSubmit={submit} noValidate>
      <span className={label}>{title}</span>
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
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-err` : undefined}
          />
        </label>
        <button type="submit" className={primary ? buttonPrimary : buttonSoft} disabled={busy || !value.trim()}>
          {busy && <Spinner />}
          Collega
        </button>
      </div>
      {error && (
        <p id={`${id}-err`} role="alert" className={css({ m: 0, fontSize: "14px", color: "error", lineHeight: 1.45 })}>
          {error}
        </p>
      )}
      {hint && (
        <p className={css({ m: 0, fontSize: "13px", color: "muted", lineHeight: 1.45 })}>
          Lo trovi nel rapporto di rete che la stampante sa stampare, oppure nell'elenco dei dispositivi del router.
        </p>
      )}
    </form>
  );
}
