// Fronte/retro guidato, a metà stampa (tavola cp/editor-girafogli.html): i
// fronti sono usciti, l'utente rimette i fogli nel vassoio e la stampa riparte
// con i retro. Al centro, al posto dell'anteprima, il disegno e le istruzioni;
// nel pannello i passi e i due pulsanti.
import { useId } from "react";
import { ArrowRight } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import type { RunState } from "../../lib/printRun";
import { plural } from "../../lib/words";
import { centerTitle, drawnSheet, footMain, footPlain, PanelSteps, PrintSide } from "./parts";

/**
 * Le istruzioni per rimettere i fogli. Vengono dalla guida HP del fronte/retro
 * manuale (lato bianco in alto, bordo alto della pagina verso la stampante);
 * se la stampante li riprende in un altro ordine o verso, il foglio di prova
 * lo scopre e la stampa lo corregge, così i gesti restano sempre questi.
 */
export const LOAD_STEP = "Rimetti i fogli con il lato bianco in alto e il bordo alto delle pagine verso la stampante.";

export function turnSteps(fronts: number): string[] {
  return [
    fronts === 1
      ? "Aspetta che esca il foglio, poi prendilo."
      : `Aspetta che escano tutti e ${fronts} i fogli, poi prendili insieme senza cambiarne l'ordine.`,
    "Togli la carta rimasta nel vassoio.",
    LOAD_STEP,
  ];
}

/** Al centro: i fogli da girare. `pages`: le pagine dei fronti, i numeri sui fogli disegnati */
export function TurnSheets({ run, pages }: { run: RunState; pages: readonly number[] }) {
  const titleId = useId();
  const fronts = run.turnAt ?? run.printed;
  return (
    <section role="status" aria-labelledby={titleId} className={css({ display: "flex", flexDirection: "column", flex: 1 })}>
      <h2 id={titleId} className={cx(centerTitle, css({ mt: "6px" }))} data-focus-first>
        {fronts === 1 ? "Il fronte è stampato" : "I fronti sono stampati"}
      </h2>
      <div className={css({ flex: 1, alignSelf: "center", display: "flex", flexDirection: "column", justifyContent: "center", gap: "22px", w: "100%", maxW: "520px", py: "18px" })}>
        <div
          role="img"
          aria-label="I fogli tornano nel vassoio con il lato bianco in alto"
          className={css({ display: "flex", alignItems: "center", justifyContent: "center", gap: "26px" })}
        >
          <span className={css({ position: "relative", w: "130px", h: "150px", flexShrink: 0 })}>
            {pages.slice(0, 2).map((page, i) => (
              <span
                // Per posizione: con più copie due fogli hanno lo stesso numero
                key={i}
                data-foglio
                className={css(drawnRaw, { position: "absolute" })}
                style={i === 0 && fronts > 1 ? { left: 10, top: 0, transform: "rotate(3deg)" } : { left: 0, top: 8 }}
              >
                {page}
              </span>
            ))}
          </span>
          <ArrowRight size={30} strokeWidth={2} aria-hidden="true" className={css({ flexShrink: 0, color: "ctl.ghostText" })} />
          <span className={css({ position: "relative", flexShrink: 0, w: "150px", h: "110px", borderRadius: "10px", bg: "run.tray", boxShadow: "inset 0 -18px 0 {colors.run.trayFront}" })}>
            <span data-foglio className={blankSide}>
              lato bianco su
            </span>
          </span>
        </div>
        <ol aria-label="Come rimettere i fogli" className={css({ m: 0, p: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "12px", fontSize: "15px", lineHeight: 1.4 })}>
          {turnSteps(fronts).map((s, i) => (
            <li key={s} className={css({ display: "flex", gap: "12px" })}>
              <b className={css({ flexShrink: 0, w: "9px", color: "ctl.ghostText", fontWeight: "bold" })}>{i + 1}</b>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Nel pannello: a che punto è il fronte e retro, e i due pulsanti */
export function TurnSide({
  run,
  fileName,
  canceling,
  onTurned,
  onCancel,
}: {
  run: RunState;
  fileName: string;
  canceling: boolean;
  onTurned: () => void;
  onCancel: () => void;
}) {
  const fronts = run.turnAt ?? run.printed;
  const sheets = plural(fronts, "foglio", "fogli");
  const pages = plural(run.pages, "pagina", "pagine");
  return (
    <PrintSide
      title="Fronte e retro"
      fileName={fileName}
      detail={`${run.copies > 1 ? `${run.copies} copie di ${pages}` : pages} su ${sheets}`}
      footer={
        <>
          <button type="button" className={footMain} onClick={onTurned} disabled={canceling}>
            Ho rimesso i fogli, stampa i retro
          </button>
          {/* I fronti sono già usciti: annullare adesso vuol dire lasciar perdere i retro */}
          <button type="button" className={footPlain} onClick={onCancel} disabled={canceling}>
            {canceling ? "Annullo…" : "Non stampare i retro"}
          </button>
        </>
      }
    >
      <PanelSteps
        steps={[
          { title: "Fronti stampati", state: "done", detail: sheets },
          { title: "Gira i fogli", state: "active", detail: "Aspetto te" },
          { title: "Retro", state: "todo", detail: sheets },
        ]}
      />
    </PrintSide>
  );
}

const drawnRaw = css.raw(drawnSheet, { w: "110px", h: "140px", p: "14px", placeItems: "start", fontSize: "40px" });
/** Il foglio che spunta dal vassoio, col lato bianco in alto */
const blankSide = css({
  position: "absolute",
  left: "20px",
  right: "20px",
  top: "-26px",
  h: "60px",
  display: "grid",
  placeItems: "center",
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "0 1px 0 {colors.paper.edge}",
  fontSize: "13px",
  color: "run.blank",
});
