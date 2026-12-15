// Ricerca della stampante in rete (design/Mac-Ricerca.dc.html).
import { useCallback, useEffect, useState } from "react";
import { Printer, RotateCw } from "lucide-react";
import { css } from "../../styled-system/css";
import { asCommandError, discoverPrinters, type FoundPrinter, type PrinterStatus, type PrinterTarget } from "../api";
import { ManualAddress } from "../components/ManualAddress";
import { PrinterZone } from "../components/PrinterZone";
import { accent, buttonPrimary, buttonSoft, h2, Spinner } from "../ui";

interface Props {
  onChoose: (printer: FoundPrinter) => void;
  onManual: (target: PrinterTarget, status: PrinterStatus) => void;
  onCancel?: () => void;
}

export function SearchScreen({ onChoose, onManual, onCancel }: Props) {
  const [found, setFound] = useState<FoundPrinter[]>([]);
  const [searching, setSearching] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(async () => {
    setSearching(true);
    setError(null);
    try {
      setFound(await discoverPrinters(5000));
    } catch (e) {
      const err = asCommandError(e);
      console.error("discover_printers", err);
      setError(
        err.kind === "internal"
          ? "La ricerca in rete non è partita. Riprova, oppure scrivi l'indirizzo qui sotto."
          : `La ricerca in rete non è riuscita (${err.message}). Riprova, oppure scrivi l'indirizzo qui sotto.`,
      );
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    void search();
  }, [search]);

  const intro = searching
    ? "Cerco la tua stampante sulla rete Wi‑Fi. Ci vuole qualche secondo."
    : found.length > 0
      ? `Ho trovato ${found.length === 1 ? "una stampante" : `${found.length} stampanti`}. Scegli quella da usare.`
      : "Non ho trovato stampanti. Puoi cercare di nuovo o scrivere l'indirizzo a mano.";

  return (
    <div className={css({ display: "grid", gridTemplateColumns: "500px 1fr", h: "100%" })}>
      <PrinterZone variant="wide" caption="PrintDesk" word="Ciao." detail={intro} showNav={false} />

      <main className={mainStyle}>
        <h2 className={h2}>
          Stampanti <span className={accent}>trovate</span>
        </h2>
        <p className={css({ m: 0, mt: "10px", fontSize: "15px", color: "muted", lineHeight: 1.5 })}>
          Mac e stampante devono essere sulla stessa rete Wi‑Fi. Non servono account né programmi HP.
        </p>

        <div className={css({ mt: "22px", bg: "card", borderRadius: "18px", overflow: "hidden" })}>
          <div
            aria-live="polite"
            className={css({
              display: "flex",
              alignItems: "center",
              gap: "10px",
              px: "18px",
              // Alta quanto il pulsante "Cerca di nuovo", che compare a ricerca finita
              h: "65px",
              fontSize: "14px",
              color: "muted",
            })}
          >
            {searching ? (
              <span className={css({ flex: 1, display: "inline-flex", alignItems: "center", gap: "10px" })}>
                <span className={accent}>
                  <Spinner />
                </span>
                Cerco sulla rete…
              </span>
            ) : (
              <>
                <span className={css({ flex: 1, color: error ? "error" : "muted" })}>
                  {error ?? (found.length > 0 ? "Ricerca finita." : "Nessuna stampante trovata.")}
                </span>
                <button type="button" className={buttonSoft} onClick={() => void search()}>
                  <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
                  Cerca di nuovo
                </button>
              </>
            )}
          </div>
          {found.map((p) => (
            <div
              key={`${p.name}-${p.address}`}
              className={css({
                display: "flex",
                alignItems: "center",
                gap: "14px",
                px: "18px",
                py: "16px",
                // Il colore dentro la scorciatoia: un borderColor a parte perdeva
                // contro il currentColor, e la riga veniva scura
                borderTop: "1px solid token(colors.divider)",
              })}
            >
              <i
                className={css({
                  w: "46px",
                  h: "46px",
                  borderRadius: "50%",
                  bg: "zone",
                  color: "primary",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                })}
              >
                <Printer size={22} strokeWidth={2} aria-hidden="true" />
              </i>
              <div className={css({ flex: 1, minW: 0 })}>
                <div className={css({ fontSize: "17px", fontWeight: "semibold" })}>{p.model ?? p.name}</div>
                <div data-selectable className={css({ fontSize: "13px", color: "muted" })}>
                  {p.address} · {p.hostname} · {p.canScan ? "stampa e scansione" : "stampa"}
                </div>
              </div>
              <button type="button" className={buttonPrimary} onClick={() => onChoose(p)}>
                Usa questa
              </button>
            </div>
          ))}
        </div>

        {/* In fondo: l'elenco che cresce non lo sposta */}
        <div className={css({ mt: "auto", pt: "18px", display: "flex", flexDirection: "column", gap: "12px" })}>
          <ManualAddress title="Non la vedi?" hint onConnected={onManual} />
          {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className={css({
              alignSelf: "flex-start",
              minH: "touch",
              bg: "transparent",
              border: 0,
              p: 0,
              color: "primary",
              fontSize: "14px",
              fontWeight: "semibold",
            })}
          >
            Torna alla stampante di prima
          </button>
          )}
        </div>
      </main>
    </div>
  );
}

export const mainRaw = css.raw({
  bg: "zone",
  display: "flex",
  flexDirection: "column",
  minW: 0,
  overflowY: "auto",
  px: "44px",
  pt: "66px",
  pb: "34px",
});
export const mainStyle = css(mainRaw);
