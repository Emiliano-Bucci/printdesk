// La stampante ritrovata a un altro indirizzo: si passa al nuovo solo dopo un sì.
// È la fascia delle domande (tono blu) (cp/scrivania-nuovoindirizzo.html).
import type { PrinterStatusState } from "../lib/usePrinterStatus";
import { Band } from "./Band";

export function MovedCard({
  state,
  desk = false,
}: {
  state: Pick<PrinterStatusState, "moved" | "acceptMove" | "dismissMove">;
  /** Sulla Scrivania (cp/scrivania-nuovoindirizzo): la fascia larga (Band roomy), con i pulsanti in alto */
  desk?: boolean;
}) {
  const moved = state.moved;
  if (!moved) return null;
  return (
    <Band
      tone="blu"
      label="Nuovo indirizzo"
      title="La stampante ha un indirizzo nuovo"
      text={`L'ho ritrovata in rete a ${moved.target.host}: succede quando il router le assegna un indirizzo diverso.`}
      primary={{ label: "Usa il nuovo indirizzo", onClick: state.acceptMove }}
      secondary={[{ label: "No, lascia stare", onClick: state.dismissMove, plain: desk }]}
      roomy={desk}
    />
  );
}
