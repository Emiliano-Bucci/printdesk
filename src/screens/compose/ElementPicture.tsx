// L'immagine di un elemento, sul foglio e nella scheda Elemento: un riquadro grande quanto la parte che si vede, con
// dietro la pagina intera. Il canvas copre solo la parte disegnata, e si mette al suo posto da sé (useElementImage).
import type { CSSProperties } from "react";
import { css } from "../../../styled-system/css";
import type { Placed } from "../../lib/composition";
import { WHOLE } from "../../lib/elementCrop";
import type { FileDocument } from "../../lib/pages";
import { useElementImage } from "../../lib/useElementImage";

interface Props {
  element: Pick<Placed, "page" | "width" | "height" | "crop">;
  doc: FileDocument | undefined;
  /** I pixel dello schermo che occupa il lato lungo della parte che si vede */
  longSide: number;
  /** Il nome per chi non vede l'immagine; senza, è una decorazione */
  label?: string;
  style: CSSProperties;
}

const percent = (n: number) => `${n * 100}%`;

export function ElementPicture({ element: e, doc, longSide, label, style }: Props) {
  const crop = e.crop ?? WHOLE;
  const image = useElementImage(doc, e.page, longSide, e.width / e.height, crop);
  const page = {
    left: percent(-crop.x / crop.width),
    top: percent(-crop.y / crop.height),
    width: percent(1 / crop.width),
    height: percent(1 / crop.height),
  };
  return (
    <div className={frame} style={style}>
      <div className={css({ position: "absolute" })} style={page}>
        <canvas ref={image} width={0} height={0} className={css({ position: "absolute" })} {...(label === undefined ? { "aria-hidden": true } : { role: "img", "aria-label": label })} />
      </div>
    </div>
  );
}

const frame = css({ position: "relative", overflow: "hidden" });
