// La stampante ritrovata a un altro indirizzo: si passa al nuovo solo dopo un sì.
import { css } from "../../styled-system/css";
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { buttonPrimary, buttonSoft, card } from "../ui";

export function MovedCard({ state }: { state: Pick<PrinterStatusState, "moved" | "acceptMove" | "dismissMove"> }) {
  const moved = state.moved;
  if (!moved) return null;
  return (
    <section className={card} role="alert" aria-label="Nuovo indirizzo">
      <strong className={css({ fontSize: "16px", fontWeight: "semibold" })}>La stampante ha cambiato indirizzo</strong>
      <span data-selectable className={css({ fontSize: "14px", color: "muted", lineHeight: 1.45 })}>
        L'ho ritrovata in rete a {moved.target.host}. Di solito succede quando il router le assegna un indirizzo
        nuovo. Uso questo da ora in poi?
      </span>
      <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
        <button type="button" className={buttonPrimary} onClick={state.acceptMove}>
          Usa il nuovo indirizzo
        </button>
        <button type="button" className={buttonSoft} onClick={state.dismissMove}>
          No, lascia stare
        </button>
      </div>
    </section>
  );
}
