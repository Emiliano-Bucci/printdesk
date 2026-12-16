// Dopo il foglio di prova del fronte/retro: com'è venuto? Le risposte
// correggono ordine e verso dei retro, e restano salvate per la stampante.
import { useState } from "react";
import { css } from "../../../styled-system/css";
import { Segmented } from "../../components/Segmented";
import { checkedDuplex, type Duplex } from "../../lib/printRun";
import { accent, buttonPrimary, buttonSoft, cardRaw, sectionTitle } from "../../ui";
import { LOAD_STEP, turnSteps } from "./TurnSheets";

/** Cosa c'è dietro all'1: il 2, il 4, o niente perché il retro è finito sopra il fronte */
type Behind = "2" | "4" | "over" | "";

/** I fogli sono rientrati dal lato stampato: si rifà il gesto, non si corregge l'ordine */
export const OVER_FRONT = `Il retro è finito sul lato già stampato: i fogli sono rientrati girati dalla parte sbagliata. Quando la stampa si ferma per farti girare i fogli, al passo ${turnSteps(1).indexOf(LOAD_STEP) + 1}: «${LOAD_STEP}»`;

export function DuplexCheck({
  tried,
  onSave,
  onRetry,
  onClose,
  blocked,
}: {
  tried: Duplex;
  onSave: (d: Duplex) => void;
  /** Ristampa la prova: con le risposte, da salvare, o (null) con quello appena provato */
  onRetry: (d: Duplex | null) => void;
  onClose: () => void;
  /** Perché ora non si ristampa: una scansione in corso */
  blocked?: string;
}) {
  // "" finché l'utente non ha risposto
  const [behind, setBehind] = useState<Behind>("");
  const [side, setSide] = useState<"yes" | "no" | "">("");
  const over = behind === "over";
  const result = (behind === "2" || behind === "4") && side ? checkedDuplex(tried, behind === "4" ? 4 : 2, side === "yes") : null;
  const right = behind === "2" && side === "yes";

  return (
    <>
      <h2 className={sectionTitle}>
        Foglio <span className={accent}>di prova</span>
      </h2>
      <section className={css(cardRaw, { maxW: "620px", gap: "18px" })} aria-label="Com'è venuto il foglio di prova">
        <p className={css({ m: 0, fontSize: "15px", lineHeight: 1.5 })}>
          Prendi il primo foglio, quello con l'1, e giralo come la pagina di un libro.
        </p>
        <div className={css({ display: "flex", flexDirection: "column", gap: "8px" })}>
          <Segmented<Behind>
            label="Dietro all'1 c'è il numero…"
            value={behind}
            options={[
              { value: "2", label: "2" },
              { value: "4", label: "4" },
            ]}
            onChange={setBehind}
          />
          <button type="button" aria-pressed={over} className={over ? overOn : overOff} onClick={() => setBehind(over ? "" : "over")}>
            Non c'è un numero dietro: è stampato sopra il fronte
          </button>
        </div>
        {!over && (
          <Segmented<"yes" | "no" | "">
            label="La sua freccia punta in alto, come quella dell'1?"
            value={side}
            options={[
              { value: "yes", label: "Sì, è dritto" },
              { value: "no", label: "No, è capovolto" },
            ]}
            onChange={setSide}
          />
        )}
        <p aria-live="polite" className={css({ m: 0, minH: "40px", fontSize: "13px", color: "muted", lineHeight: 1.4 })}>
          {over
            ? OVER_FRONT
            : !result
              ? "Rispondi alle due domande: PrintDesk sistema da solo l'ordine e il verso dei retro."
              : right
                ? "Perfetto: il fronte/retro di questa stampante è a posto."
                : "Sistemo l'ordine e il verso dei retro. Se vuoi, ristampa il foglio di prova per controllare."}
        </p>
        <div className={css({ display: "flex", gap: "10px", flexWrap: "wrap" })}>
          {over ? (
            // Non si salva niente: ordine e verso non si sono potuti vedere
            <button
              type="button"
              className={buttonPrimary}
              onClick={() => onRetry(null)}
              disabled={!!blocked}
              title={blocked}
            >
              Ristampa la prova
            </button>
          ) : (
            <button type="button" className={buttonPrimary} disabled={!result} onClick={() => result && onSave(result)}>
              Salva
            </button>
          )}
          {result && !right && (
            <button type="button" className={buttonSoft} onClick={() => onRetry(result)} disabled={!!blocked} title={blocked}>
              Salva e ristampa la prova
            </button>
          )}
          <button type="button" className={buttonSoft} onClick={onClose}>
            Non ora
          </button>
        </div>
      </section>
    </>
  );
}

const overRaw = css.raw({
  alignSelf: "flex-start",
  border: 0,
  borderRadius: "10px",
  minH: "touch",
  px: "12px",
  fontSize: "14px",
  textAlign: "left",
  transition: "background .15s, color .15s",
  _focusVisible: { outline: "2px solid", outlineColor: "primary", outlineOffset: "1px" },
});
const overOff = css(overRaw, { bg: "zone", color: "text", _hover: { bg: "soft" } });
const overOn = css(overRaw, { bg: "primary", color: "onPrimary", fontWeight: "semibold" });
