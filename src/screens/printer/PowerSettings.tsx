// Stand-by e spegnimento automatico, la riga dell'elenco «Energia» (tavola
// cp/stampante.html): si leggono qui; si cambiano dal pannello web della
// stampante, finché non si conoscono le richieste che fa lui (PIANO-LOTTI,
// lotto 7). Senza le impostazioni la riga non c'è.
import { ExternalLink, Power } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { PrinterDetails } from "../../api";
import { powerText } from "../../lib/details";
import { ghost, PrinterList, row, rowHint, rowIcon, rowText, rowTitle } from "./list";

export function PowerSettings({
  details,
  failed,
  webPanel,
}: {
  details: PrinterDetails | null;
  /** L'ultima lettura non è riuscita */
  failed: boolean;
  webPanel: string | null;
}) {
  const power = details?.power;
  // In attesa della prima lettura la riga c'è già, così niente si sposta
  const text = power?.state === "ok" ? powerText(power.value) : !details && !failed ? "Lettura in corso…" : null;
  if (!text) return null;
  return (
    <PrinterList title="Energia">
      <li className={row}>
        <span className={rowIcon}>
          <Power size={18} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className={rowText}>
          <b className={rowTitle}>Stand-by e spegnimento</b>
          <span className={rowHint} data-selectable>
            {text}
          </span>
        </span>
        {webPanel && (
          <button
            type="button"
            title="Si cambia dal pannello web della stampante"
            aria-label="Cambia stand-by e spegnimento nel pannello web"
            className={ghost}
            onClick={() => void openUrl(webPanel)}
          >
            <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
            Cambia
          </button>
        )}
      </li>
    </PrinterList>
  );
}
