// Dopo il foglio di prova del fronte/retro (tavola cp/editor-foglioprova.html):
// com'è uscito? Le risposte correggono ordine e verso dei retro, e restano
// salvate per la stampante. Al centro il foglio disegnato e le due domande, nel
// pannello quante risposte mancano.
import { useEffect, useId, useState } from "react";
import { RotateCw } from "lucide-react";
import { css } from "../../../styled-system/css";
import { Segmented } from "../../components/Segmented";
import { checkedDuplex, type Duplex } from "../../lib/printRun";
import { plural } from "../../lib/words";
import { buttonPrimaryRaw } from "../../ui";
import { centerTitle, drawnSheet, footPlain, footSecondary, PanelSteps, PrintSide } from "./parts";
import { LOAD_STEP, turnSteps } from "./TurnSheets";

/** Cosa c'è dietro all'1: il 2, il 4, o niente perché il retro è finito sopra il fronte */
type Behind = "2" | "4" | "over" | "";

/** I fogli sono rientrati dal lato stampato: si rifà il gesto, non si corregge l'ordine */
export const OVER_FRONT = `Il retro è finito sul lato già stampato: i fogli sono rientrati girati dalla parte sbagliata. Quando la stampa si ferma per farti girare i fogli, al passo ${turnSteps(1).indexOf(LOAD_STEP) + 1}: «${LOAD_STEP}»`;

/** Le risposte date e quante ne servono: senza un retro da guardare la freccia non si chiede */
export interface Answers {
  given: number;
  of: number;
}
export const NO_ANSWERS: Answers = { given: 0, of: 2 };

export function DuplexCheck({
  tried,
  saved,
  onSave,
  onRetry,
  onClose,
  onAnswers,
  blocked,
}: {
  tried: Duplex;
  /** La calibrazione della stampante, quella di Salva: dopo «Ristampa la prova» può non essere quella provata */
  saved: Duplex;
  onSave: (d: Duplex) => void;
  /** Ristampa la prova: con le risposte, senza salvarle, o (null) con quello appena provato */
  onRetry: (d: Duplex | null) => void;
  onClose: () => void;
  /** Quante risposte ci sono, per il pannello */
  onAnswers?: (answers: Answers) => void;
  /** Perché ora non si ristampa: una scansione in corso */
  blocked?: string;
}) {
  const titleId = useId();
  // "" finché l'utente non ha risposto
  const [behind, setBehind] = useState<Behind>("");
  const [side, setSide] = useState<"yes" | "no" | "">("");
  const over = behind === "over";
  const result = (behind === "2" || behind === "4") && side ? checkedDuplex(tried, behind === "4" ? 4 : 2, side === "yes") : null;
  const right = behind === "2" && side === "yes";
  const kept = tried.reverse === saved.reverse && tried.upsideDown === saved.upsideDown;
  const of = over ? 1 : 2;
  const given = over ? 1 : (behind ? 1 : 0) + (side ? 1 : 0);
  useEffect(() => onAnswers?.({ given, of }), [onAnswers, given, of]);

  const behindText = "Dietro all'1 c'è il numero…";
  const arrowText = `La freccia del ${behind === "4" ? "4" : "2"} punta in alto, come quella dell'1?`;

  return (
    <section aria-labelledby={titleId} className={css({ display: "flex", alignItems: "center", justifyContent: "center", gap: "40px", flex: 1, fontSize: "15px", lineHeight: 1.4 })}>
      <span aria-hidden="true" className={css({ position: "relative", flexShrink: 0 })}>
        <span data-foglio className={css(drawnSheet, { w: "190px", h: "260px", fontSize: "84px" })}>
          1
        </span>
        <RotateCw size={34} strokeWidth={2} className={css({ position: "absolute", right: "-18px", top: "30px", color: "ctl.ghostText" })} />
      </span>
      <div className={css({ display: "flex", flexDirection: "column", gap: "22px", minW: 0, maxW: "46ch" })}>
        <h2 id={titleId} className={centerTitle} data-focus-first>
          Com'è uscito il foglio di prova?
        </h2>
        <p className={css({ m: 0, mt: "-12px", color: "muted" })}>
          Prendi il foglio con l'1 e giralo come la pagina di un libro. Due risposte e PrintDesk sistema da solo ordine e verso dei retro.
        </p>
        <div className={question}>
          <b className={questionText}>{behindText}</b>
          <Segmented<Behind>
            label={behindText}
            hideLabel
            inline
            value={behind}
            options={[
              { value: "2", label: "2" },
              { value: "4", label: "4" },
              { value: "over", label: "Nessuno" },
            ]}
            onChange={setBehind}
          />
        </div>
        <div className={question}>
          <b className={questionText}>{arrowText}</b>
          <Segmented<"yes" | "no" | "">
            label={arrowText}
            hideLabel
            inline
            // Senza un numero dietro non c'è una freccia da guardare
            value={over ? "" : side}
            disabled={over}
            options={[
              { value: "yes", label: "Sì, è dritta" },
              { value: "no", label: "No, è capovolta" },
            ]}
            onChange={setSide}
          />
        </div>
        <div className={css({ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" })}>
          {/* Con «Nessuno» non si salva niente: ordine e verso non si sono potuti vedere */}
          <button type="button" className={saveButton} disabled={!result} onClick={() => result && onSave(result)}>
            Salva
          </button>
          <button
            type="button"
            className={footSecondary}
            // Con le due risposte la nuova prova le usa, ma le registra solo Salva
            onClick={() => onRetry(result)}
            disabled={!!blocked}
            title={blocked}
          >
            Ristampa la prova
          </button>
          <button type="button" className={footPlain} onClick={onClose}>
            Non ora
          </button>
        </div>
        {/* Il posto di quattro righe c'è sempre: le domande sopra non si spostano */}
        <p aria-live="polite" className={css({ m: 0, minH: "76px", fontSize: "13px", lineHeight: "19px", color: "muted" })}>
          {over
            ? OVER_FRONT
            : !result
              ? ""
              : right
                ? kept
                  ? "Perfetto: il fronte/retro di questa stampante è a posto."
                  : "Ora esce bene: premi Salva per usarlo nelle prossime stampe."
                : "Con Salva sistemo l'ordine e il verso dei retro. Per controllare prima, ristampa la prova."}
        </p>
      </div>
    </section>
  );
}

/** Nel pannello: la prova è stampata, e quante risposte ci sono */
export function DuplexSide({ sheets, fileName, answers }: { sheets: number; fileName: string; answers: Answers }) {
  return (
    <PrintSide title="Foglio di prova" fileName={fileName} detail="fronte e retro">
      <PanelSteps
        steps={[
          { title: "Prova stampata", state: "done", detail: plural(sheets, "foglio", "fogli") },
          { title: "Le tue risposte", state: answers.given >= answers.of ? "done" : "active", detail: `${answers.given} su ${answers.of}` },
        ]}
      />
    </PrintSide>
  );
}

const question = css({ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "10px" });
const questionText = css({ fontSize: "16px", fontWeight: "bold", color: "text" });
const saveButton = css(buttonPrimaryRaw, { minH: "38px", h: "38px", px: "16px", fontSize: "14px" });
