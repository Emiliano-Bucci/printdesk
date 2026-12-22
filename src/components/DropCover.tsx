// La zona di rilascio di un file trascinato (cp/scrivania-trascina.html), sulla Scrivania e sul foglio da comporre,
// e il foglio disegnato che ci sta dentro.
import { css } from "../../styled-system/css";
import { Popover } from "./Reveal";

/** Il titolo grande della tavola (`h1.t`): «Stampa un file», «Lascia qui …» */
export const bigTitleRaw = css.raw({
  m: 0,
  fontSize: "30px",
  fontWeight: "bold",
  letterSpacing: "-0.02em",
  lineHeight: 1.1,
  fontVariationSettings: '"opsz" 72',
  color: "text",
});

export const drawnSheet = { position: "absolute", bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet", flex: "none" } as const;

/** Un foglio disegnato con le righe del testo: nella zona Stampa un file e in quella di rilascio */
export function DrawnSheet({ lines, gap, className }: { lines: string[]; gap: number; className: string }) {
  return (
    <div className={className} aria-hidden="true">
      <div data-drawn className={css({ display: "flex", flexDirection: "column" })} style={{ gap }}>
        <span className={css({ display: "block", h: "9px", w: "48%", mb: "6px", borderRadius: "1px", bg: "desk.sheetHeading" })} />
        {lines.map((w, i) => (
          <span key={i} className={css({ display: "block", h: "4px", borderRadius: "1px", bg: "desk.sheetLine" })} style={{ width: w }} />
        ))}
      </div>
    </div>
  );
}

/**
 * La zona di rilascio mentre si trascina un file: copre la pagina accanto
 * alla barra laterale e sotto la barra del titolo, a 16 px dai bordi. Lasciando
 * il file se ne va, come uscendo dalla finestra. `full`: la pagina è a finestra
 * intera, senza barra laterale. `text`: che cosa succede al file.
 */
export function DropCover({ name, text, full = false }: { name: string | false; text: string; full?: boolean }) {
  return (
    <Popover
      open={!!name}
      from="still"
      className={full ? coverFull : cover}
    >
      <div className={css({ textAlign: "center" })}>
        <div className={css({ display: "inline-flex" })}>
          <DrawnSheet
            lines={["100%", "92%", "96%", "70%", "100%", "88%", "94%", "60%", "100%"]}
            gap={10}
            className={css({ w: "96px", h: "128px", p: "12px", boxSizing: "border-box", bg: "paper", borderRadius: "sheet", boxShadow: "deskSheet", transform: "rotate(-4deg)" })}
          />
        </div>
        <p className={css(bigTitleRaw, { mt: "22px" })}>
          Lascia qui <bdi>{name}</bdi>
        </p>
        <p className={css({ mt: "6px", mb: 0, color: "muted" })}>{text}</p>
      </div>
    </Popover>
  );
}

const coverRaw = css.raw({
  position: "fixed",
  top: "calc(token(sizes.titleBar) + 16px)",
  right: "16px",
  bottom: "16px",
  zIndex: 5,
  borderRadius: "14px",
  border: "2.5px dashed {colors.focusRing}",
  bg: "desk.cover",
  display: "grid",
  placeItems: "center",
});
const cover = css(coverRaw, { left: "calc(token(sizes.sidebar) + 16px)" });
const coverFull = css(coverRaw, { left: "16px" });
