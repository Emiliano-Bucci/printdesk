// Il pannello mentre si ritaglia un elemento del foglio (componi/ritaglia.html).
import type { KeyboardEvent } from "react";
import { Check, RotateCcw } from "lucide-react";
import { css, cx } from "../../../styled-system/css";
import { Segmented } from "../../components/Segmented";
import type { Placed } from "../../lib/composition";
import { cropToSize, ratioValue, uncropped, type CropRatio } from "../../lib/elementCrop";
import { isPdfName } from "../../lib/pages";
import type { CompositionState } from "../../lib/useComposition";
import { applyButton, cancelButton, footer } from "../editor/CropStage";
import { panelBody, rowLabel } from "../editor/panels/MoreOptions";
import { textButton } from "./ElementPanel";
import { NumberField, pair } from "./NumberField";

const RATIOS: { value: CropRatio; label: string }[] = [
  { value: "free", label: "Libere" },
  { value: "original", label: "Originali" },
  { value: "10x15", label: "10×15" },
  { value: "1:1", label: "1:1" },
];

export function CropPanel({ work, cropping: { element: e, ratio } }: { work: CompositionState; cropping: { element: Placed; ratio: CropRatio } }) {
  const name = work.sources.get(e.source)?.file.name ?? "";
  const resize = (size: { width: number } | { height: number }) => work.editCrop((now) => cropToSize(now, size, ratioValue(now, ratio)));
  // In un campo dove non si sta scrivendo valgono i tasti del ritaglio
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !(event.target instanceof HTMLInputElement) || (event.key !== "Enter" && event.key !== "Escape")) return;
    event.preventDefault();
    if (!event.repeat) work.endCrop(event.key === "Enter");
  };
  return (
    <div className={panelBody} onKeyDown={onKey}>
      <div className={content}>
        <div>
          <h2 className={title}>Ritaglia</h2>
          <span title={name} className={fileName}>
            {name}
          </span>
        </div>
        <div className={block}>
          <span className={rowLabel}>Proporzioni</span>
          <Segmented<CropRatio> label="Proporzioni" hideLabel inline fill options={RATIOS} value={ratio} onChange={work.setCropRatio} />
        </div>
        <div role="group" aria-labelledby="crop-left" className={block}>
          <span id="crop-left" className={rowLabel}>
            Cosa resta
          </span>
          <div className={pair}>
            <NumberField passes label="Larghezza" unit="mm" value={e.width} valid={(n) => n > 0} onChange={(width) => resize({ width })} />
            <span />
            <NumberField passes label="Altezza" unit="mm" value={e.height} valid={(n) => n > 0} onChange={(height) => resize({ height })} />
          </div>
        </div>
        <p className={css({ m: 0, fontSize: "13px", color: "muted" })}>
          Quello che resta non cambia misura né posto. La parte tagliata non si perde: la riprendi quando vuoi.
        </p>
        <button
          type="button"
          className={cx(textButton, whole)}
          disabled={!e.crop}
          onClick={() => {
            work.setCropRatio("free");
            work.editCrop(uncropped);
          }}
        >
          <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
          {isPdfName(name) ? "Torna alla pagina intera" : "Torna alla foto intera"}
        </button>
      </div>
      <div className={footer}>
        <button type="button" className={cancelButton} onClick={() => work.endCrop(false)}>
          Annulla
        </button>
        <button type="button" className={applyButton} onClick={() => work.endCrop(true)}>
          <Check size={16} strokeWidth={2} aria-hidden="true" />
          Applica
        </button>
      </div>
    </div>
  );
}

const content = css({ flex: 1, minH: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: "18px", pt: "18px", px: "18px" });
const title = css({ m: 0, fontSize: "18px", fontWeight: "demibold", letterSpacing: "-0.005em", lineHeight: 1.4 });
const fileName = css({ display: "block", fontSize: "13px", lineHeight: "21px", color: "muted", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" });
const block = css({ display: "flex", flexDirection: "column", gap: "8px" });
const whole = css({ alignSelf: "flex-start" });
