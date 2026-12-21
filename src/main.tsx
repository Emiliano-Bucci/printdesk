import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import { preventFileNavigation } from "./lib/usePrintDraft";

/**
 * Il primo disegno aspetta il font, così il testo non cambia larghezza dopo
 * (al massimo mezzo secondo: il file è locale e di solito basta molto meno).
 */
const fontReady = () =>
  Promise.race([document.fonts.load('400 16px "Bricolage Grotesque"'), new Promise((r) => setTimeout(r, 500))]).catch(() => {});

async function start() {
  // Solo nelle prove e2e (vite --mode e2e, server di sviluppo): DEV è falso in
  // ogni build, quindi il build non contiene il mock nemmeno con --mode e2e
  if (import.meta.env.DEV && import.meta.env.MODE === "e2e") {
    const { installMockBackend } = await import("./e2e/mockBackend");
    installMockBackend();
  }
  preventFileNavigation();
  await fontReady();
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void start();
