// «Stampa con PrintDesk» nel menu PDF della finestra di stampa del Mac
// (pdf_service.rs): la scheda in fondo alla pagina Stampante. Se il servizio
// manca lo si aggiunge da qui; se c'è, la scheda lo dice. Il titolo è un h3:
// il solo h2 della pagina è lo stato della stampante.
import { useEffect, useRef, useState } from "react";
import { css, cx } from "../../../styled-system/css";
import { asCommandError, installPdfService, pdfServiceInstalled } from "../../api";
import { withCause } from "../../lib/scan";
import { buttonSoft, card, label, Spinner } from "../../ui";

const TITLE = "Stampa con PrintDesk";
const MISSING =
  "Aggiunge «Stampa con PrintDesk» al menu PDF della finestra di stampa del Mac: da ogni app il documento si apre qui, pronto da stampare.";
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
    <section className={card} aria-label={TITLE}>
      <h3 className={label}>{TITLE}</h3>
      {installed !== null && <p className={line}>{installed ? PRESENT : MISSING}</p>}
      {error && (
        <p role="alert" data-selectable className={css({ m: 0, fontSize: "13px", color: "error", lineHeight: 1.45 })}>
          {error}
        </p>
      )}
      {installed === false && (
        <button type="button" className={cx(buttonSoft, css({ alignSelf: "flex-start" }))} onClick={install} disabled={installing} aria-busy={installing}>
          {installing && <Spinner size={14} />}
          Aggiungi al menu PDF
        </button>
      )}
    </section>
  );
}

const line = css({ m: 0, fontSize: "14px", lineHeight: 1.5, color: "text" });
