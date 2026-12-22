// Il tema prima del primo disegno: con lo script dell'app, che parte dopo, si
// vedrebbe per un attimo l'altro. In un file a parte perché la CSP non ammette
// script nella pagina. La stessa regola di src/lib/themeChoice.ts, che poi la
// tiene aggiornata (themeChoice.test.ts prova che le due dicano lo stesso).
(function () {
  var choice = null;
  try {
    choice = JSON.parse(localStorage.getItem("printdesk.theme"));
  } catch (e) {
    // Una scelta illeggibile vale come nessuna: si segue il Mac
  }
  var dark = choice === "dark" || (choice !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
