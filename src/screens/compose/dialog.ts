// Gli stili comuni alle finestre del foglio da comporre (design/proposte-ux/componi/aggiungi-*.html).
import { css } from "../../../styled-system/css";
import { buttonPrimaryRaw, buttonSecondaryRaw } from "../../ui";

/** Le finestre stanno sopra tutto, anche la barra del titolo e la pillola: finché sono aperte non si preme altro */
export const dialogLayer = css({ position: "relative", zIndex: 20 });

// In mezzo senza trasformazioni, che sfumerebbero testo e bordi
export const dialogBoxRaw = css.raw({
  position: "absolute",
  inset: 0,
  m: "auto",
  boxSizing: "border-box",
  w: "700px",
  maxW: "calc(100vw - 48px)",
  h: "fit-content",
  maxH: "calc(100vh - 64px)",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
  borderRadius: "14px",
  bg: "popover.bg",
  color: "text",
  fontSize: "15px",
  lineHeight: 1.4,
  boxShadow: "dialog",
  outline: "none",
});
export const dialogBox = css(dialogBoxRaw);
export const dialogHead = css({ flexShrink: 0, px: "24px", pt: "22px", pb: "14px" });
export const dialogTitle = css({ m: 0, fontSize: "18px", fontWeight: "demibold", letterSpacing: "-0.005em" });
export const dialogText = css({ fontSize: "14px", color: "muted", overflowWrap: "anywhere" });
export const dialogFoot = css({
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: "8px",
  px: "24px",
  py: "14px",
  borderTop: "1px solid {colors.divider}",
});
const size = { minH: "38px", h: "38px", px: "16px", fontSize: "14px" } as const;
export const dialogPrimary = css(buttonPrimaryRaw, size);
export const dialogSecondary = css(buttonSecondaryRaw, size);
export const dialogGhost = css({
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  h: "38px",
  px: "8px",
  border: 0,
  borderRadius: "button",
  bg: "transparent",
  color: "ctl.ghostText",
  fontSize: "14px",
  fontWeight: "semibold",
  whiteSpace: "nowrap",
  transition: "color {durations.ctl} {easings.ctl}",
  "&:hover:enabled": { color: "ctl.ghostHover" },
  "&:active:enabled, &:active:hover:enabled": { color: "ctl.ghostActive" },
  _disabled: { color: "ctl.offText", cursor: "not-allowed" },
});
