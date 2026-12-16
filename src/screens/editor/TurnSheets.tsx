// Fronte/retro guidato, a metà stampa: i fronti sono usciti, l'utente rimette
// i fogli nel vassoio e la stampa riparte con i retro. Nell'editor sta al
// posto dell'anteprima, finché i fogli non sono girati.
import { RefreshCcw } from "lucide-react";
import { css } from "../../../styled-system/css";
import type { RunState } from "../../lib/printRun";
import { plural } from "../../lib/words";
import { accent, buttonPrimary, cardRaw, iconTile, sectionTitle } from "../../ui";
import { CancelButton, FileLine } from "./parts";

/**
 * Le istruzioni per rimettere i fogli. Vengono dalla guida HP del fronte/retro
 * manuale (lato bianco in alto, bordo alto della pagina verso la stampante);
 * se la stampante li riprende in un altro ordine o verso, il foglio di prova
 * lo scopre e la stampa lo corregge, così i gesti restano sempre questi.
 */
export const LOAD_STEP =
  "Rimettili nel vassoio della carta con il lato bianco in alto e il bordo alto delle pagine verso la stampante.";

export function turnSteps(fronts: number): string[] {
  return [
    `Aspetta che ${fronts === 1 ? "il foglio sia uscito" : `siano usciti tutti e ${fronts} i fogli`}, poi ${fronts === 1 ? "prendilo" : "prendili insieme, senza cambiarne l'ordine"}.`,
    "Togli la carta rimasta nel vassoio, così la stampante prende solo questi fogli.",
    LOAD_STEP,
  ];
}

export function TurnSheets({
  run,
  fileName,
  summaryText,
  canceling,
  onTurned,
  onCancel,
}: {
  run: RunState;
  fileName: string;
  summaryText: string;
  canceling: boolean;
  onTurned: () => void;
  onCancel: () => void;
}) {
  const fronts = run.turnAt ?? run.printed;
  return (
    <>
      <h2 className={sectionTitle} data-focus-first>
        Gira <span className={accent}>i fogli</span>
      </h2>
      <section className={css(cardRaw, { maxW: "620px", gap: "18px" })} role="status" aria-label="Gira i fogli">
        <FileLine fileName={fileName} summaryText={summaryText} />
        <div className={css({ display: "flex", gap: "12px", alignItems: "flex-start" })}>
          <span className={iconTile}>
            <RefreshCcw size={20} strokeWidth={2} aria-hidden="true" />
          </span>
          <div className={css({ display: "flex", flexDirection: "column", gap: "8px", pt: "2px" })}>
            <strong className={css({ fontSize: "17px", fontWeight: "semibold" })}>
              {fronts === 1 ? "Il fronte è stampato." : `I fronti sono stampati: ${plural(fronts, "foglio", "fogli")}.`}
            </strong>
            <ol className={css({ m: 0, pl: "20px", display: "flex", flexDirection: "column", gap: "6px", fontSize: "14px", lineHeight: 1.45 })}>
              {turnSteps(fronts).map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        </div>
        <div className={css({ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" })}>
          <button type="button" className={buttonPrimary} onClick={onTurned} disabled={canceling}>
            Ho rimesso i fogli, stampa i retro
          </button>
          {/* I fronti sono già usciti: annullare adesso vuol dire lasciar perdere i retro */}
          <CancelButton canceling={canceling} onCancel={onCancel}>
            Non stampare i retro
          </CancelButton>
        </div>
      </section>
    </>
  );
}
