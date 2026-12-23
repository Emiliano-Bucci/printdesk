// Quali pagine mettere sul foglio, e come (componi/aggiungi-pdf.html).
import { useId, useRef, useState } from "react";
import { Check } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import { DialogBox } from "../../components/Reveal";
import { Segmented } from "../../components/Segmented";
import type { AskedPage, PlaceHow } from "../../lib/useComposition";
import { useDialogKeys } from "../../lib/useDialogKeys";
import { useElementImage } from "../../lib/useElementImage";
import { useVisible } from "../../lib/useVisible";
import { plural } from "../../lib/words";
import { dialogBox, dialogFoot, dialogHead, dialogPrimary, dialogSecondary, dialogText, dialogTitle } from "./dialog";

/** Il riquadro di una pagina */
const BOX = { width: 92, height: 130 };
/** Oltre, una foto si disegnerebbe dalla copia per l'anteprima, decodificandola intera (THUMB_LONG_SIDE di pages.ts) */
const THUMB_PIXELS = 256;

export function PickPages({
  name,
  pages,
  chosen: first,
  sheetsLeft,
  onCancel,
  onPlace,
}: {
  /** Da dove vengono: "ricette.pdf", o "2 file" */
  name: string;
  pages: readonly AskedPage[];
  /** I posti in `pages` di quelle già scelte aprendo la finestra */
  chosen: readonly number[];
  /** Quante pagine ci stanno ancora mettendone una per foglio */
  sheetsLeft: number;
  onCancel: () => void;
  /** I posti in `pages` di quelle scelte, in ordine */
  onPlace: (chosen: number[], how: PlaceHow) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useDialogKeys(box, onCancel);
  const titleId = useId();
  const [how, setHow] = useState<PlaceHow>("together");
  const [chosen, setChosen] = useState<ReadonlySet<number>>(() => new Set(first));
  const last = useRef(0);
  const severalFiles = pages.some((p) => p.number === undefined && p.doc !== pages[0].doc);

  // Con Maiuscole si sceglie, o si toglie, tutto quello che sta in mezzo
  const toggle = (at: number, range: boolean) => {
    const from = range ? last.current : at;
    last.current = at;
    setChosen((now) => {
      const next = new Set(now);
      for (let i = Math.min(from, at); i <= Math.max(from, at); i++) {
        if (now.has(at)) next.delete(i);
        else next.add(i);
      }
      return next;
    });
  };
  const n = chosen.size;
  const tooMany = how === "each" && n > sheetsLeft;

  return (
    <DialogBox
      ref={box}
      aria-labelledby={titleId}
      className={cx(dialogBox, css({ minH: "404px" }))}
      onKeyDown={(e) => {
        if (!e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== "a") return;
        e.preventDefault();
        setChosen(new Set(pages.map((_, i) => i)));
      }}
    >
      <div className={dialogHead}>
        <h2 id={titleId} className={dialogTitle}>
          Quali pagine?
        </h2>
        <span className={dialogText}>{`${name}, ${plural(pages.length, "pagina", "pagine")}`}</span>
      </div>
      <div role="group" aria-label="Pagine" className={grid}>
        {pages.map((p, i) => (
          <Thumb
            key={i}
            page={p}
            // Da più file (anche le foto di un documento) si contano di seguito: ognuno ricomincerebbe da 1
            number={p.number ?? i + 1}
            name={`Pagina ${p.number ?? i + 1}${severalFiles ? `, ${p.name}` : ""}`}
            chosen={chosen.has(i)}
            onToggle={(range) => toggle(i, range)}
          />
        ))}
      </div>
      <div className={row}>
        <span>
          Come metterle
          <span className={css({ display: "block", fontSize: "12.5px", fontWeight: "normal", color: "muted" })}>Poi le sposti e le ridimensioni come vuoi</span>
        </span>
        <Segmented
          label="Come metterle"
          hideLabel
          inline
          value={how}
          onChange={setHow}
          options={[
            { value: "together", label: "Insieme su questo foglio" },
            { value: "each", label: "Una per foglio" },
          ]}
        />
      </div>
      <div className={dialogFoot}>
        <span aria-live="polite" className={css({ mr: "auto", fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums" })}>
          {tooMany
            ? `Una per foglio ce ne stanno ancora ${sheetsLeft}: scegline di meno`
            : `${plural(n, "pagina scelta", "pagine scelte")} su ${pages.length}`}
        </span>
        <button type="button" className={dialogSecondary} onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className={dialogPrimary} disabled={n === 0 || tooMany} onClick={() => onPlace([...chosen].sort((a, b) => a - b), how)}>
          {n === 0 ? "Metti sul foglio" : `Metti ${plural(n, "pagina", "pagine")}`}
        </button>
      </div>
    </DialogBox>
  );
}

function Thumb({ page: p, number, name, chosen, onToggle }: { page: AskedPage; number: number; name: string; chosen: boolean; onToggle: (range: boolean) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const visible = useVisible(button);
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  const angle = p.angle ?? 0;
  const onSide = angle % 180 !== 0;
  const by = Math.min(BOX.width / (onSide ? p.size.height : p.size.width), BOX.height / (onSide ? p.size.width : p.size.height));
  const width = p.size.width * by;
  const height = p.size.height * by;
  const image = useElementImage(visible ? p.doc : undefined, p.page, Math.min(THUMB_PIXELS, Math.max(width, height) * dpr), width / height);
  return (
    <button
      ref={button}
      type="button"
      role="checkbox"
      aria-checked={chosen}
      aria-label={name}
      title={name}
      // Esplicito: senza, WebKit su Mac salta i pulsanti con Tab
      tabIndex={0}
      className={thumb}
      onClick={(e) => onToggle(e.shiftKey)}
    >
      <span data-paper className={sheet} style={BOX}>
        <canvas ref={image} width={0} height={0} aria-hidden="true" style={{ width, height, flex: "none", transform: angle ? `rotate(${angle}deg)` : undefined }} />
        <span data-check className={check}>
          {chosen && <Check size={12} strokeWidth={2} aria-hidden="true" />}
        </span>
      </span>
      <span className={css({ fontSize: "13px", color: "muted", fontVariantNumeric: "tabular-nums", "[aria-checked=true] > &": { color: "text", fontWeight: "semibold" } })}>
        {number}
      </span>
    </button>
  );
}

const grid = css({
  flex: 1,
  minH: 0,
  overflowY: "auto",
  display: "grid",
  gridTemplateColumns: "repeat(6, 92px)",
  justifyContent: "space-between",
  rowGap: "16px",
  px: "24px",
  pt: "4px",
  pb: "18px",
});
const thumb = css({ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px", p: 0, border: 0, bg: "transparent", lineHeight: 1.4, borderRadius: "sheet" });
// La pagina resta carta anche al buio
const sheet = css({
  position: "relative",
  display: "grid",
  // Il posto resta quello del foglio anche con una pagina girata, più larga prima di girarla
  gridTemplate: "100% / 100%",
  overflow: "hidden",
  placeItems: "center",
  bg: "paper",
  borderRadius: "sheet",
  boxShadow: "0 0 0 1px {colors.editor.presetLine}",
  transition: "box-shadow {durations.ctl} {easings.ctl}",
  "button:hover > &": { boxShadow: "0 0 0 1px {colors.ctl.checkLine}" },
  "[aria-checked=true] > &, [aria-checked=true]:hover > &": { boxShadow: "0 0 0 2px {colors.ctl.ghostText}" },
});
const check = css({
  position: "absolute",
  top: "7px",
  left: "7px",
  w: "16px",
  h: "16px",
  display: "grid",
  placeItems: "center",
  borderRadius: "4px",
  bg: "paper",
  color: "paper",
  boxShadow: "inset 0 0 0 1.5px {colors.compose.check}",
  transition: "background {durations.ctl} {easings.ctl}",
  "[aria-checked=true] &": { bg: "compose.select", boxShadow: "none" },
});
const row = css({
  flexShrink: 0,
  mx: "24px",
  mb: "18px",
  minH: "60px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  borderTop: "1px solid {colors.divider}",
  fontSize: "14px",
  fontWeight: "editor.row",
});
