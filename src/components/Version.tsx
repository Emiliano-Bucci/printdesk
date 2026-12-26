// La versione dell'app, in alto a destra in ogni schermata: è quella del pacchetto (tauri.conf.json)
import { version } from "../../src-tauri/tauri.conf.json";
import { css } from "../../styled-system/css";

export const Version = () => <span data-version className={place}>Versione {version}</span>;

const place = css({
  position: "fixed",
  top: 0,
  right: "16px",
  h: "titleBar",
  display: "flex",
  alignItems: "center",
  zIndex: 11,
  fontSize: "12px",
  color: "muted",
  fontVariantNumeric: "tabular-nums",
  // Da qui la finestra si trascina, come dal resto della barra
  pointerEvents: "none",
});
