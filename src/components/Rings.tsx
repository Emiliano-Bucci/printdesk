// I cerchi chiari in un angolo del blu di Prussia: barra laterale e pannello della ricerca.
import { css } from "../../styled-system/css";
import { token } from "../../styled-system/tokens";

export function Rings() {
  return (
    <svg
      width="460"
      height="460"
      viewBox="0 0 460 460"
      fill="none"
      stroke={token.var("colors.onPrussian.sky")}
      aria-hidden="true"
      className={css({ position: "absolute", right: "-170px", bottom: "-150px", opacity: 0.09, pointerEvents: "none" })}
    >
      <circle cx="230" cy="230" r="80" />
      <circle cx="230" cy="230" r="138" />
      <circle cx="230" cy="230" r="195" />
    </svg>
  );
}
