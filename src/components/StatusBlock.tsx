// Il blocco di stato in fondo alla barra laterale: la stampante in una parola,
// in tre misure. Grande sulla Scrivania, piccolo sulle altre pagine, ridotto
// nella barra a icone (punto, parola, due barrette).
//
// Ogni misura ha un'altezza fissa e il testo scorre dall'alto: quando cambiano
// la parola, il dettaglio o l'etichetta, niente si sposta e il blocco resta
// della stessa misura.
import { ArrowRight, Moon } from "lucide-react";
import { css, cx, sva } from "../../styled-system/css";
import type { Ink } from "../lib/describe";
import type { StatusView } from "../lib/statusView";
import { LevelBar, Pill, Spinner, textLink, title, TricolorDots } from "../ui";

export type StatusSize = "small" | "big" | "rail";

interface Props {
  size: StatusSize;
  /** Il nome della stampante */
  caption: string;
  view: StatusView;
  /** Assente durante una stampa o una scansione: la stampante non si cambia a metà */
  onChangePrinter?: () => void;
  /** Perché "Cambia stampante" è spento ("Non durante una stampa") */
  locked?: string;
  /** Solo nel blocco grande: porta alla pagina Stampante */
  onDetails?: () => void;
}

/** Le due misure con il testo: altezze fisse, righe fisse del dettaglio */
const block = sva({
  slots: ["root", "word", "spinner", "detail", "ink", "percent"],
  base: {
    root: { position: "relative", display: "flex", flexDirection: "column", flexShrink: 0, color: "onPrussian" },
    word: { m: 0, mt: "4px", fontWeight: "semibold", letterSpacing: "display", lineHeight: 1.02 },
    spinner: { display: "inline-flex", verticalAlign: "middle", ml: "8px", color: "onPrussian.bar" },
    detail: {
      m: 0,
      color: "onPrussian.soft",
      lineHeight: 1.45,
      fontSize: "13px",
    },
    percent: { lineHeight: 1.1 },
  },
  variants: {
    size: {
      big: {
        root: { h: "410px" },
        // Due righe sempre: "Serve carta" va a capo, "Pronta" no, e il resto non si sposta
        word: { fontSize: "46px", minH: "2.04em" },
        detail: { mt: "12px", h: "calc(4 * 1.45em)", lineClamp: 4 },
        ink: { mt: "14px" },
        percent: { fontSize: "24px" },
      },
      small: {
        root: { h: "300px" },
        word: { fontSize: "30px" },
        detail: { mt: "10px", h: "calc(3 * 1.45em)", lineClamp: 3 },
        ink: { mt: "10px" },
        percent: { fontSize: "17px" },
      },
    },
  },
});

/** Livelli dell'ultimo contatto: più tenui */
const stale = css({ transition: "opacity .3s", "&[data-stale]": { opacity: 0.55 } });

export function StatusBlock({ size, caption, view, onChangePrinter, locked, onDetails }: Props) {
  if (size === "rail") return <RailStatus caption={caption} view={view} />;
  const big = size === "big";
  const c = block({ size });

  return (
    <section aria-label="Stato della stampante" className={c.root}>
      <span data-selectable className={css({ fontSize: "12px", color: "onPrussian.muted", letterSpacing: ".02em" })}>
        {caption}
      </span>
      <h1
        aria-live="polite"
        // Il nome dice di chi è la parola: "Gira i fogli" come titolo è quello dell'editor
        aria-label={`Stato: ${view.word}`}
        className={cx(c.word, css({ color: view.alert ? "onPrussian.alert" : "onPrussian" }))}
      >
        {view.word}
        {/* Dopo la parola: quando sparisce, la parola non si sposta */}
        {view.busy && (
          <span className={c.spinner}>
            <Spinner size={big ? 28 : 20} />
          </span>
        )}
      </h1>
      {/* Righe fisse: un dettaglio più lungo non spinge giù il resto */}
      <p className={c.detail}>{view.detail}</p>
      {/* Annunciata come la parola quando compare o sparisce: la regione c'è
          sempre (vuota non occupa spazio), altrimenti il lettore di schermo non
          la sente. Sotto il dettaglio, che ha righe fisse: compare senza spostare niente */}
      <div aria-live="polite" className={css({ mt: "8px" })}>
        {view.stopped ? (
          <Pill tone="alert">Ferma</Pill>
        ) : (
          view.powerSave && <Pill icon={<Moon size={12} strokeWidth={2.5} aria-hidden="true" />}>Risparmio energetico</Pill>
        )}
      </div>

      <div className={css({ mt: "auto" })}>
        {view.inks.length > 0 && (
          <div className={stale} data-stale={view.stale || undefined}>
            {view.inks.map((ink) => (
              <InkRow key={ink.label} ink={ink} c={c} />
            ))}
          </div>
        )}
        {onDetails && (
          <button type="button" onClick={onDetails} className={css(textLink.raw({ surface: "prussian" }), { mt: "6px" })}>
            Dettagli e manutenzione
            <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        )}
        {(onChangePrinter || locked) && (
          <button
            type="button"
            onClick={onChangePrinter}
            disabled={!onChangePrinter}
            title={onChangePrinter ? undefined : locked}
            className={css(textLink.raw({ surface: "prussian" }), { display: "flex", mt: onDetails ? 0 : "6px" })}
          >
            Cambia stampante
          </button>
        )}
      </div>
    </section>
  );
}

const percent = (level: number | null) => (level === null ? "—" : `${level}%`);

function InkRow({ ink, c }: { ink: Ink; c: ReturnType<typeof block> }) {
  return (
    <div className={c.ink}>
      <div className={css({ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" })}>
        <span className={css({ fontSize: "13px", color: "onPrussian.muted", display: "flex", alignItems: "center", gap: "6px" })}>
          {ink.label}
          {ink.kind === "color" && <TricolorDots />}
        </span>
        <span className={css({ display: "flex", alignItems: "center", gap: "8px" })}>
          {ink.low && <Pill>Bassa</Pill>}
          <span className={cx(title, c.percent)}>
            {percent(ink.level)}
          </span>
        </span>
      </div>
      <div className={css({ mt: "6px" })}>
        <LevelBar level={ink.level} label={ink.label} low={ink.low} />
      </div>
    </div>
  );
}

/** Nella barra a icone: punto, parola e due barrette. */
function RailStatus({ caption, view }: { caption: string; view: StatusView }) {
  const word = view.railWord ?? view.word;
  return (
    <section
      aria-label="Stato della stampante"
      className={css({
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        flexShrink: 0,
        h: "132px",
        color: "onPrussian",
      })}
    >
      {/* Il nome si legge solo con il lettore di schermo: nella colonna non c'è posto */}
      <span className={css({ srOnly: true })}>{caption}</span>
      <span
        aria-hidden="true"
        className={css({
          w: "10px",
          h: "10px",
          borderRadius: "50%",
          mb: "8px",
          flexShrink: 0,
          bg: view.alert ? "onPrussian.alert" : "onPrussian.ok",
          // Un alone dello stesso colore, più chiaro
          boxShadow: view.alert ? "0 0 0 3px {colors.onPrussian.alertHalo}" : "0 0 0 3px {colors.onPrussian.okHalo}",
        })}
      />
      <h1
        aria-live="polite"
        aria-label={`Stato: ${word}`}
        className={css({
          // Tutta la larghezza della colonna: una parola più corta non sposta la scatola
          alignSelf: "stretch",
          m: 0,
          fontSize: "13px",
          fontWeight: "semibold",
          lineHeight: 1.2,
          overflowWrap: "anywhere",
          color: view.alert ? "onPrussian.alert" : "onPrussian",
        })}
      >
        {/* Un nodo nuovo per ogni parola: la parola centrata che cambia non conta come uno spostamento */}
        <span key={word}>{word}</span>
      </h1>
      <div className={cx(stale, css({ mt: "auto", display: "flex", flexDirection: "column", gap: "8px", w: "56px" }))} data-stale={view.stale || undefined}>
        {view.inks.map((ink) => (
          <div key={ink.label} className={css({ fontSize: "10px", color: "onPrussian.muted", textAlign: "left" })}>
            {ink.label}
            <div className={css({ mt: "3px" })}>
              <LevelBar level={ink.level} label={ink.label} low={ink.low} />
            </div>
            {/* Basso lo dice anche a parole, non solo col colore della barra */}
            {ink.low && <span className={css({ display: "block", mt: "2px", color: "onPrussian.alert", fontWeight: "semibold" })}>Bassa</span>}
          </div>
        ))}
      </div>
    </section>
  );
}
