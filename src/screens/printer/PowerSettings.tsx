// Stand-by e spegnimento automatico, nella scheda Manutenzione: si leggono
// qui; si cambiano dal pannello web della stampante, finché non si conoscono
// le richieste che fa lui (PIANO-LOTTI, lotto 7).
import { ExternalLink, Moon } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { css } from "../../../styled-system/css";
import type { PrinterDetails } from "../../api";
import { powerText, readText } from "../../lib/details";
import { iconTile, textLink } from "../../ui";
import { rowHint, rowTitle } from "./Maintenance";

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
  const text =
    power?.state === "unavailable"
      ? "Non disponibile da qui"
      : (readText(power, powerText) ?? (details || failed ? "Non letto: riprova più tardi" : "Lettura in corso…"));
  return (
    <li className={css({ display: "flex", alignItems: "center", gap: "14px", py: "10px" })}>
      <span className={iconTile}>
        <Moon size={20} strokeWidth={2} aria-hidden="true" />
      </span>
      <span className={css({ flex: 1, minW: 0, display: "flex", flexDirection: "column", gap: "2px" })}>
        <span className={rowTitle}>Stand-by e spegnimento</span>
        <span className={rowHint} data-selectable>
          {text}
        </span>
      </span>
      {webPanel && (
        <button
          type="button"
          title="Si cambia dal pannello web della stampante"
          aria-label="Cambia stand-by e spegnimento nel pannello web"
          className={css(textLink.raw(), { flexShrink: 0 })}
          onClick={() => void openUrl(webPanel)}
        >
          Cambia
          <ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}
