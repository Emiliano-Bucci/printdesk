// Ricerca della stampante in rete: al primo avvio e con «Cambia stampante»
// (tavole cp/ricerca e cp/ricerca-nessuna). A sinistra il pannello verde pino, a
// destra il titolo che dice com'è andata, le stampanti trovate e l'indirizzo
// scritto a mano.
import { useCallback, useEffect, useState } from "react";
import { Printer, Search } from "lucide-react";
import { css } from "../../styled-system/css";
import { asCommandError, discoverPrinters, type Endpoint, type FoundPrinter, type PrinterStatus } from "../api";
import { ManualAddress } from "../components/ManualAddress";
import { Unfold } from "../components/Reveal";
import { SearchPanel } from "../components/SearchPanel";
import { buttonPrimaryRaw, buttonSecondaryRaw, Spinner } from "../ui";

interface Props {
  onChoose: (printer: FoundPrinter) => void;
  onManual: (target: Endpoint, status: PrinterStatus) => void;
  onCancel?: () => void;
}

export function SearchScreen({ onChoose, onManual, onCancel }: Props) {
  const [found, setFound] = useState<FoundPrinter[]>([]);
  const [searching, setSearching] = useState(true);
  // La prima ricerca finita: da lì il titolo dice com'è andata
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // «Scrivi il suo indirizzo» sotto le stampanti trovate
  const [manualOpen, setManualOpen] = useState(false);

  const search = useCallback(async () => {
    setSearching(true);
    setError(null);
    try {
      setFound(await discoverPrinters(5000));
    } catch (e) {
      const err = asCommandError(e);
      console.error("discover_printers", err);
      setFound([]);
      setError(
        err.kind === "internal"
          ? "La ricerca in rete non è partita. Riprova, oppure scrivi l'indirizzo qui sotto."
          : `La ricerca in rete non è riuscita (${err.message}). Riprova, oppure scrivi l'indirizzo qui sotto.`,
      );
    } finally {
      setSearching(false);
      setSearched(true);
    }
  }, []);

  useEffect(() => {
    void search();
  }, [search]);

  const none = searched && found.length === 0;
  const title = !searched
    ? "Cerco la stampante"
    : found.length === 1
      ? "Ho trovato 1 stampante"
      : found.length > 1
        ? `Ho trovato ${found.length} stampanti`
        : "Non ho trovato stampanti";
  const intro = !searched
    ? "Cerco la tua stampante sulla rete Wi‑Fi. Ci vuole qualche secondo."
    : found.length > 0
      ? "Scegli quella da usare. Mac e stampante devono essere sulla stessa rete Wi-Fi."
      : (error ?? "Controlla che sia accesa e che la spia Wi-Fi sia fissa. Poi cerca di nuovo, o scrivi l'indirizzo.");

  const again = (
    <button
      type="button"
      className={none ? againPrimary : againGhost}
      disabled={searching}
      onClick={() => void search()}
    >
      {searching ? <Spinner size={none ? 16 : 15} /> : <Search size={none ? 16 : 15} strokeWidth={2} aria-hidden="true" />}
      Cerca di nuovo
    </button>
  );

  return (
    <div className={css({ display: "flex", h: "100%", overflow: "hidden", fontSize: "15px", lineHeight: 1.4 })}>
      <SearchPanel
        caption="PrintDesk"
        word="Ciao."
        detail="Colleghiamo la tua stampante. Non servono account né programmi HP."
      />

      <main className={column}>
        <h1 aria-live="polite" className={titleStyle}>
          {title}
          {!searched && (
            <span className={css({ color: "primary", display: "inline-flex" })}>
              <Spinner size={22} />
            </span>
          )}
        </h1>
        <p className={css({ m: "0 0 10px", maxW: "52ch", color: none && error ? "error" : "muted" })}>{intro}</p>

        {found.length > 0 && (
          <>
            <ul aria-label="Stampanti trovate" className={list}>
              {found.map((p, i) => (
                <li key={`${p.name}-${p.address}`} className={row}>
                  <span className={tile}>
                    <Printer size={20} strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className={css({ flex: 1, minW: 0 })}>
                    <b className={css({ display: "block", fontWeight: "bold" })}>{p.model ?? p.name}</b>
                    <span data-selectable className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>
                      {p.address}, {p.canScan ? "stampa e scansione" : "solo stampa"}
                    </span>
                  </span>
                  {/* La prima è quella proposta: primario; le altre secondarie */}
                  <button type="button" className={i === 0 ? usePrimary : useSecondary} onClick={() => onChoose(p)}>
                    Usa questa
                  </button>
                </li>
              ))}
            </ul>
            {again}
            <Unfold open={manualOpen} gap={14}>
              <ManualAddress title="Conosci l'indirizzo?" hint autoFocus onConnected={onManual} />
            </Unfold>
          </>
        )}

        {none && (
          <>
            <div>{again}</div>
            <ManualAddress title="Conosci l'indirizzo?" hint onConnected={onManual} />
          </>
        )}

        {/* In fondo: l'elenco che cresce non lo sposta */}
        <div className={footer}>
          {!none && !manualOpen && (
            <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>
              Non la vedi?{" "}
              <button type="button" className={inlineLink} onClick={() => setManualOpen(true)}>
                Scrivi il suo indirizzo
              </button>
            </p>
          )}
          {onCancel && (
            <button type="button" className={css(ghostRaw, { ml: "auto" })} onClick={onCancel}>
              Torna alla stampante di prima
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

const column = css({
  flex: 1,
  minW: 0,
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  p: "120px 56px 40px",
  bg: "zone",
  overflowY: "auto",
});
const titleStyle = css({
  m: 0,
  display: "flex",
  alignItems: "center",
  gap: "12px",
  fontSize: "30px",
  fontWeight: "bold",
  letterSpacing: "-.02em",
  lineHeight: 1.1,
  fontVariationSettings: "'opsz' 72",
});
const list = css({
  listStyle: "none",
  m: 0,
  p: 0,
  bg: "card",
  border: "1px solid {colors.divider}",
  borderRadius: "10px",
});
const row = css({
  display: "flex",
  alignItems: "center",
  gap: "14px",
  h: "72px",
  px: "16px",
  borderBottom: "1px solid {colors.found.rowLine}",
  _last: { borderBottom: 0 },
});
const tile = css({
  w: "42px",
  h: "42px",
  flexShrink: 0,
  borderRadius: "10px",
  bg: "found.tile",
  color: "primary",
  display: "grid",
  placeItems: "center",
});
/** I pulsanti della tavola: alti 38 px, 14 px di testo */
const compact = { minH: "38px", h: "38px", px: "16px", fontSize: "14px" } as const;
const usePrimary = css(buttonPrimaryRaw, compact);
const useSecondary = css(buttonSecondaryRaw, compact);
const againPrimary = css(buttonPrimaryRaw, compact);
/** Il pulsante di testo della tavola (`.btn.g`): del primario, senza fondo finché non ci si passa sopra */
const ghostRaw = css.raw({
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  h: "38px",
  px: 0,
  border: 0,
  borderRadius: "button",
  bg: "transparent",
  color: "ctl.ghostText",
  fontSize: "14px",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
  _disabled: { color: "ctl.offText", cursor: "default" },
});
const againGhost = css(ghostRaw, { alignSelf: "flex-start" });
/** Alta quanto un pulsante anche vuota (nessuna stampante): non si sposta quando la frase se ne va */
const footer = css({ mt: "auto", display: "flex", alignItems: "flex-end", gap: "16px", minH: "38px" });
/** «Scrivi il suo indirizzo»: un collegamento dentro la frase */
const inlineLink = css({
  display: "inline",
  p: 0,
  border: 0,
  bg: "transparent",
  color: "ctl.ghostText",
  font: "inherit",
  fontWeight: "semibold",
  textDecoration: "underline",
  cursor: "pointer",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover": { color: "ctl.ghostHover" },
  "&:active, &:active:hover": { color: "ctl.ghostActive" },
});
