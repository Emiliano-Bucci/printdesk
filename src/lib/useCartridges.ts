// Il numero delle cartucce, dal canale HP (maintenance.rs): si chiede una volta
// per stampante e si ricorda. Serve a nominarle e a stimare le pagine, che si
// può fare solo con quelle di cui si conosce la resa (describe.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { printerDetails, type PrinterDetails, type PrinterStatus } from "../api";
import { cartridgeNumber } from "./details";
import { loadCartridges, printerKey, saveCartridges, type CartridgeNumbers, type SavedPrinter } from "./storage";
import type { PrinterStatusState } from "./usePrinterStatus";

const numbered = (status: PrinterStatus | null, numbers: CartridgeNumbers | null) =>
  status && numbers
    ? { ...status, markers: status.markers.map((m) => (m.kind === "other" ? m : { ...m, number: numbers[m.kind] ?? null })) }
    : status;

/** Occupata, o lettura non riuscita: si riprova, ma di rado */
const RETRY_MS = 5 * 60_000;

/**
 * Lo stato con il numero su ogni cartuccia. `quiet`: non si chiede niente,
 * durante un lavoro o con la pagina Stampanti aperta, che legge già i dettagli
 * e li passa a `learn`
 */
export function useCartridges(
  printer: SavedPrinter,
  state: PrinterStatusState,
  quiet: boolean,
): { state: PrinterStatusState; learn: (details: PrinterDetails | null) => void } {
  const id = printerKey(printer);
  const [known, setKnown] = useState(() => ({ id, numbers: loadCartridges(id) }));
  if (known.id !== id) setKnown({ id, numbers: loadCartridges(id) });

  const learn = useCallback(
    (details: PrinterDetails | null) => {
      const read = details?.cartridges;
      // Una lettura non riuscita non dice niente; «non lo dice» invece si ricorda, e non si chiede più
      if (!read || read.state === "failed") return;
      const numbers = read.state === "ok" ? { black: cartridgeNumber(details, "black"), color: cartridgeNumber(details, "color") } : {};
      saveCartridges(id, numbers);
      setKnown({ id, numbers });
    },
    [id],
  );

  // Null dopo lo smontaggio
  const idRef = useRef<string | null>(id);
  useEffect(() => {
    idRef.current = id;
    return () => {
      idRef.current = null;
    };
  }, [id]);
  const targetRef = useRef(printer.target);
  targetRef.current = printer.target;
  /** Quando si può richiedere a ognuna */
  const nextAt = useRef(new Map<string, number>());
  // Solo a chi ha risposto: con lo stato si è controllato che sia lei
  const ask = !known.numbers && !!state.status && !quiet;
  useEffect(() => {
    if (!ask) return;
    let gone = false;
    let timer: number | undefined;
    const wait = () => {
      timer = window.setTimeout(() => void read(), Math.max(0, (nextAt.current.get(id) ?? 0) - Date.now()));
    };
    const read = async () => {
      nextAt.current.set(id, Date.now() + RETRY_MS);
      // Un di più: senza, valgono le percentuali
      const details = await printerDetails(targetRef.current).catch(() => null);
      // Partito un lavoro intanto, la risposta è buona lo stesso; di un'altra stampante no
      if (idRef.current === id) learn(details);
      if (gone) return;
      if (!details || details.cartridges.state === "failed") wait();
    };
    wait();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [ask, id, learn]);

  const { numbers } = known;
  const status = useMemo(() => numbered(state.status, numbers), [state.status, numbers]);
  const lastGood = useMemo(() => numbered(state.lastGood, numbers), [state.lastGood, numbers]);
  return { state: { ...state, status, lastGood }, learn };
}
