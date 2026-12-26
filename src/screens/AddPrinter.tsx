// «Aggiungi stampante» (tavola stampanti/aggiungi.html): quelle viste in rete, o un
// indirizzo scritto a mano, un nome per riconoscerla, e se usarla subito.
import { Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { css } from "../../styled-system/css";
import { asCommandError, discoverPrinters, sameEndpoint, type FoundPrinter, type PrinterStatus } from "../api";
import { ManualAddress } from "../components/ManualAddress";
import { Chosen, printerCard, PrinterItem, useButton } from "../components/PrinterSwitcher";
import { DialogBox, Unfold } from "../components/Reveal";
import { normalizeUuid, PRINTER_NAME_MAX, printerKey, shortLabel, type SavedPrinter } from "../lib/storage";
import { useDialogKeys } from "../lib/useDialogKeys";
import { samePrinter, savedFrom } from "../lib/useNearby";
import { boardButtonRaw, boardGhostRaw, buttonPrimaryRaw, buttonSecondaryRaw, fieldRaw, Spinner } from "../ui";

const whole = (model: string) => model.replace(/\s+series\b.*$/i, "");

interface Candidate {
  printer: SavedPrinter;
  /** Il modello intero, con la marca */
  title: string;
  detail: string;
  /** Letto collegandola a mano: non si richiede */
  status?: PrinterStatus;
}

const candidate = (f: FoundPrinter): Candidate => ({
  printer: savedFrom(f),
  title: whole(f.model ?? f.name),
  detail: `${f.address}, ${f.canScan ? "stampa e scansione" : "solo stampa"}`,
});

export function AddPrinter({
  known,
  active,
  locked,
  onAdd,
  onClose,
}: {
  known: readonly SavedPrinter[];
  active: SavedPrinter;
  /** Un lavoro partito nel frattempo: si aggiunge, ma non si cambia */
  locked?: string;
  onAdd: (p: SavedPrinter, use: boolean, status?: PrinterStatus) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const box = useRef<HTMLDivElement>(null);
  useDialogKeys(box, onClose, true);
  const [found, setFound] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(true);
  const [failed, setFailed] = useState(false);
  const [byHand, setByHand] = useState<Candidate | null>(null);
  const [manual, setManual] = useState(false);
  // Resta quella finché non se ne sceglie un'altra: una ricerca nuova non la cambia sotto il nome già scritto
  const [picked, setPicked] = useState<Candidate | null>(null);
  const [name, setName] = useState("");
  const gone = useRef(false);
  const knownRef = useRef(known);
  knownRef.current = known;
  const manualRef = useRef(manual);
  manualRef.current = manual;

  const search = useCallback(async () => {
    setSearching(true);
    setFailed(false);
    try {
      const all = await discoverPrinters(5000);
      if (gone.current) return;
      const seen = all.map(candidate);
      setFound(seen);
      // La prima nuova è già scelta
      setPicked((p) => p ?? seen.find((c) => !knownRef.current.some((k) => samePrinter(k, c.printer))) ?? null);
    } catch (e) {
      console.error("discover_printers", asCommandError(e));
      if (gone.current) return;
      setFound([]);
      setFailed(true);
    } finally {
      if (!gone.current) setSearching(false);
    }
  }, []);
  useEffect(() => {
    gone.current = false;
    void search();
    return () => {
      gone.current = true;
    };
  }, [search]);

  // Quella collegata a mano e quella scelta restano, anche se la ricerca non le vede
  const rows = [...(found ?? [])];
  for (const kept of [picked, byHand]) {
    const i = kept ? rows.findIndex((c) => samePrinter(c.printer, kept.printer)) : -1;
    if (kept && i < 0) rows.unshift(kept);
    else if (kept?.status) rows[i] = { ...rows[i], status: kept.status };
  }
  const knownAs = (c: Candidate) => known.find((p) => samePrinter(p, c.printer));
  const chosen = picked && rows.find((c) => samePrinter(c.printer, picked.printer) && !knownAs(c));
  const add = (use: boolean) => {
    if (!chosen) return;
    onAdd({ ...chosen.printer, ...(name.trim() && { name: name.trim() }) }, use, chosen.status);
  };

  const intro = !found
    ? "Cerco sulla tua rete Wi-Fi. Ci vuole qualche secondo."
    : failed
      ? "La ricerca in rete non è riuscita. Riprova, o scrivi l'indirizzo."
      : rows.some((c) => !knownAs(c))
        ? "Queste sono sulla tua stessa rete Wi-Fi."
        : rows.length > 0
          ? "Sulla tua rete ci sono solo stampanti che hai già."
          : "Non ne ho trovate. Controlla che sia accesa e sulla stessa rete Wi-Fi del Mac.";

  return (
    <DialogBox ref={box} aria-labelledby={`${ids}-titolo`} className={dialog}>
      <div className={css({ display: "flex", alignItems: "center", justifyContent: "space-between" })}>
        <h2 id={`${ids}-titolo`} className={css({ m: 0, fontSize: "20px", fontWeight: 700, letterSpacing: "-.01em" })}>
          Aggiungi stampante
        </h2>
        <button type="button" aria-label="Chiudi" className={closeButton} onClick={onClose}>
          <X size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <p role="status" className={css({ m: "4px 0 14px", fontSize: "14px", color: failed ? "error" : "muted" })}>
        {intro}
      </p>
      {rows.length > 0 && (
        <ul aria-label="Stampanti trovate" className={printerCard}>
          {rows.map((c) => {
            const mine = knownAs(c);
            const name = mine?.name ?? c.title;
            return (
              <PrinterItem key={printerKey(c.printer)} name={name} detail={c.detail} current={c === chosen}>
                {c === chosen ? (
                  <Chosen>Scelta</Chosen>
                ) : !mine ? (
                  <button type="button" className={useButton} aria-label={`Scegli ${name}`} onClick={() => setPicked(c)}>
                    Scegli
                  </button>
                ) : samePrinter(mine, active) && sameEndpoint(active.target, c.printer.target) ? (
                  <Chosen>In uso</Chosen>
                ) : (
                  // Già fra le sue: si passa a lei, all'indirizzo di adesso
                  <button type="button" className={useButton} disabled={!!locked} title={locked} aria-label={`Usa ${name}`} onClick={() => onAdd(c.printer, true, c.status)}>
                    Usa
                  </button>
                )}
              </PrinterItem>
            );
          })}
        </ul>
      )}
      <div className={css({ display: "flex", justifyContent: "space-between", mt: "8px" })}>
        <button type="button" className={ghost} disabled={searching} onClick={() => void search()}>
          {searching ? <Spinner size={15} /> : <Search size={15} strokeWidth={2} aria-hidden="true" />}
          Cerca di nuovo
        </button>
        <button type="button" className={ghost} aria-expanded={manual} onClick={() => setManual((m) => !m)}>
          Scrivi l'indirizzo
        </button>
      </div>
      <Unfold open={manual}>
        <ManualAddress
          title="Conosci l'indirizzo?"
          autoFocus
          onConnected={(target, status) => {
            // Risposta arrivata dopo aver chiuso il campo: intanto si fa altro
            if (!manualRef.current) return;
            const printer = { target, label: shortLabel(status.model ?? status.name), uuid: normalizeUuid(status.uuid) };
            const connected = { printer, title: whole(status.model ?? status.name ?? target.host), detail: target.host, status };
            setByHand(connected);
            setPicked(connected);
            setManual(false);
            // Il campo dell'indirizzo se ne va: il fuoco resta nella finestra
            box.current?.focus({ preventScroll: true });
          }}
          plain={{ label: "Indirizzo IP o nome della stampante", button: connectButton, className: css({ mt: "10px" }) }}
        />
      </Unfold>
      <Unfold open={!!chosen}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add(true);
          }}
        >
          <label htmlFor={`${ids}-nome`} className={css({ display: "block", mt: "14px", mb: "6px", fontSize: "14px", fontWeight: 700 })}>
            Come la chiami?
          </label>
          <input
            id={`${ids}-nome`}
            type="text"
            value={name}
            maxLength={PRINTER_NAME_MAX}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={`${ids}-nota`}
            onChange={(e) => setName(e.target.value)}
            className={nameField}
          />
          <p id={`${ids}-nota`} className={css({ m: "6px 0 0", fontSize: "13px", color: "muted" })}>
            Serve solo a riconoscerla. Se lo lasci vuoto uso il modello.
          </p>
          <div className={css({ display: "flex", justifyContent: "flex-end", gap: "8px", mt: "20px" })}>
            <button type="button" className={secondary} onClick={() => add(false)}>
              Solo aggiungi
            </button>
            <button type="submit" className={primary} disabled={!!locked} title={locked}>
              Aggiungi e usa
            </button>
          </div>
        </form>
      </Unfold>
    </DialogBox>
  );
}

const dialog = css({
  position: "absolute",
  top: "min(112px, 15.6vh)",
  left: "calc(50% - 250px)",
  w: "500px",
  maxH: "calc(100vh - min(112px, 15.6vh) - 24px)",
  overflowY: "auto",
  p: "22px",
  bg: "popover.bg",
  borderRadius: "14px",
  boxShadow: "popover",
  fontSize: "15px",
  lineHeight: 1.4,
  outline: "none",
  _focusVisible: { outline: "none" },
});
const ghost = css(boardGhostRaw, { px: "6px" });
const closeButton = css(boardGhostRaw, { px: "6px", color: "muted" });
const tall = { h: "38px", minH: "38px", px: "16px", fontSize: "14px" } as const;
const secondary = css(boardButtonRaw, buttonSecondaryRaw, tall);
const primary = css(boardButtonRaw, buttonPrimaryRaw, tall);
const connectButton = secondary;
const nameField = css(fieldRaw, { w: "100%", h: "40px", minH: "40px", px: "12px", borderRadius: "9px", fontSize: "15px" });
