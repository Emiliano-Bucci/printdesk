import { css } from "../../../styled-system/css";

/** Il pulsante dei tre puntini sopra il foglio e le miniature: si stacca da quello che ha sotto */
export const dotsRaw = css.raw({
  display: "grid",
  placeItems: "center",
  p: 0,
  border: 0,
  borderRadius: "9px",
  bg: "card",
  color: "text",
  boxShadow: "0 0 0 1px {colors.divider}, 0 2px 6px rgba(34,38,31,.16)",
  cursor: "pointer",
  transition: "background {durations.ctl} {easings.ctl}, color {durations.ctl} {easings.ctl}",
  "&:hover": { bg: "ctl.secondaryHover" },
  "&:active": { bg: "ctl.secondaryActive" },
  "&[aria-expanded=true], &[aria-expanded=true]:hover": { bg: "primary", color: "onPrimary" },
});
