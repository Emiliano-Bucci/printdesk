// «Stampa con PrintDesk» nel menu PDF della finestra di stampa del Mac
// (pdf_service.rs): la riga dell'elenco «Dalle altre app» della pagina
// Stampante (tavola cp/stampante.html). Se il servizio manca lo si aggiunge
// con «Aggiungi»; se c'è, la riga lo dice e al posto del pulsante c'è il segno
// di fatto.
import { Check, Printer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { css } from "../../../styled-system/css";
import { Unfold } from "../../components/Reveal";
import { asCommandError, installPdfService, pdfServiceInstalled } from "../../api";
import { withCause } from "../../lib/scan";
import { Spinner } from "../../ui";
import { PrinterList, row, rowButton, rowHint, rowIcon, rowText, rowTitle } from "./list";

const MISSING = "Aggiunge PrintDesk al menu PDF della finestra di stampa del Mac";
const PRESENT = "Nel menu PDF della finestra di stampa c'è «Stampa con PrintDesk».";

export function PdfService() {
  // null finché non si sa: il pulsante arriva solo se il servizio manca
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Un clic solo: il secondo, prima che React ridisegni il pulsante, non riparte
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    // Se non si sa (il build di sviluppo, fuori da un pacchetto), si offre il
    // pulsante: l'installazione dirà perché no
    pdfServiceInstalled().then(
      (yes) => live && setInstalled(yes),
      () => live && setInstalled(false),
    );
    return () => {
      live = false;
    };
  }, []);

  const install = () => {
    if (busy.current) return;
    busy.current = true;
    setInstalling(true);
    setError(null);
    installPdfService()
      .then(
        () => setInstalled(true),
        (e: unknown) => setError(withCause("Non l'ho aggiunto", asCommandError(e).message)),
      )
      .finally(() => {
        busy.current = false;
        setInstalling(false);
      });
  };

  return (
    <PrinterList title="Dalle altre app">
      <li className={row}>
        <span className={rowIcon}>
          <Printer size={18} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className={rowText}>
          <b className={rowTitle}>Stampa con PrintDesk</b>
          {/* Finché non si sa se c'è, niente frase: potrebbe essere falsa */}
          {installed !== null && <span className={rowHint}>{installed ? PRESENT : MISSING}</span>}
          <Unfold as="span" open={!!error}>
            <span role="alert" data-selectable className={css({ display: "block", mt: "4px", fontSize: "13px", color: "error", lineHeight: 1.45 })}>
              {error}
            </span>
          </Unfold>
        </span>
        {installed === false && (
          <button type="button" className={rowButton} onClick={install} disabled={installing} aria-busy={installing}>
            {installing && <Spinner size={14} />}
            Aggiungi
          </button>
        )}
        {installed && (
          <span className={css({ display: "flex", color: "success", flexShrink: 0 })}>
            <Check size={18} strokeWidth={2.5} aria-hidden="true" />
          </span>
        )}
      </li>
    </PrinterList>
  );
}
