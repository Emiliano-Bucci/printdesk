// La misura di T41/AC1: per ogni controllo acceso e visibile, i colori, i
// fondi e i bordi che cambiano al passaggio del mouse, e se ognuno ha una
// transizione. Il passaggio si simula nella pagina: nei fogli di stile ogni
// `:hover` diventa `[data-tz-hover]` (stessa specificità), e l'attributo si
// mette sul controllo e sui suoi antenati, come fa il browser. Così tutta la
// misura sta in una sola chiamata alla pagina: niente movimenti del mouse, e
// fra le due letture l'app non può cambiare da sola. Gli stili si leggono a
// riposo e sopra a transizioni concluse (`finish()` sulle animazioni finite).
//
// La transizione deve esserci a riposo e sopra (se no uno dei due versi è uno
// scatto), con la durata e la curva del token (`--durations-ctl` e
// `--easings-ctl`: in panda.config.ts `tokens.durations.ctl` e
// `tokens.easings.ctl`).
//
// Due casi non sono mancanze e non si segnalano:
// - un colore del testo ereditato (stesso prima e dopo di quello del genitore):
//   la transizione sta sul genitore, dove si segnala;
// - un bordo o un contorno `currentColor`, che segue il colore del testo.
import { CONTROLLI } from "../contrasto";
import type { Locator, Page } from "@playwright/test";
import { installaForma } from "./forma";

export interface SenzaTransizione {
  /** Il nome accessibile del controllo (e il suo tag) */
  controllo: string;
  /** L'elemento che cambia: il controllo o una sua parte, un antenato, un vicino */
  elemento: string;
  proprieta: string;
  /** "manca", "manca a riposo", "manca sopra" o la durata e curva che non sono quelle del token */
  difetto: string;
  cambio: string;
  /** Le classi Panda dell'elemento che parlano di passaggio o transizione, per trovare il sorgente */
  classi: string;
}

export interface Misura {
  problemi: SenzaTransizione[];
  /** Quanti controlli sono stati provati, gemelli compresi */
  provati: number;
  /** I controlli accesi e visibili che il mouse non raggiunge */
  coperti: string[];
}

/** Tutta la misura, nella pagina (la funzione si serializza: niente riferimenti esterni) */
function misura(radice: Element, sel: string): Misura {
  const SOPRA = "data-tz-hover";
  type Stile = Record<string, string>;

  // I `:hover` dei fogli di stile, una volta per pagina. Non quelli dentro il
  // nome di una classe Panda (`.\&\:hover…`, con i due punti protetti). Una
  // regola che il browser non riscrive darebbe un falso verde: si ferma tutto
  const passaggio = /(?<!\\):hover/g;
  const riscrivi = (regole: CSSRuleList) => {
    for (const r of regole) {
      if (r instanceof CSSStyleRule && passaggio.test(r.selectorText)) {
        const nuovo = r.selectorText.replace(passaggio, `[${SOPRA}]`);
        r.selectorText = nuovo;
        passaggio.lastIndex = 0;
        if (passaggio.test(r.selectorText)) throw new Error(`regola non riscritta: ${r.selectorText}`);
      }
      passaggio.lastIndex = 0;
      if ("cssRules" in r) riscrivi((r as CSSGroupingRule).cssRules);
    }
  };
  if (!document.documentElement.hasAttribute("data-tz-pronta")) {
    for (const foglio of document.styleSheets) riscrivi(foglio.cssRules);
    document.documentElement.setAttribute("data-tz-pronta", "");
  }

  // Lo stile ricalcolato fa partire le transizioni, che si concludono subito
  const concludi = () => {
    for (let i = 0; i < 2; i++) {
      void getComputedStyle(document.body).color;
      for (const a of document.getAnimations()) {
        if (a.effect?.getComputedTiming().endTime !== Infinity) a.finish();
      }
    }
  };

  const visibile = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[inert]");
  };
  const acceso = (e: Element) => !e.matches(":disabled") && !e.closest('[aria-disabled="true"]');
  const testo = (e: Element | null) => e?.textContent?.replace(/\s+/g, " ").trim() ?? "";
  const nomeDi = (e: Element) => {
    const di = e.getAttribute("aria-labelledby");
    const nome =
      e.getAttribute("aria-label") ||
      (di ? testo(document.getElementById(di.split(" ")[0])) : "") ||
      testo((e as HTMLInputElement).labels?.[0] ?? null) ||
      testo(e) ||
      e.getAttribute("title") ||
      e.getAttribute("placeholder") ||
      "(senza nome)";
    return `«${nome.slice(0, 50)}» (${e.getAttribute("role") ?? e.tagName.toLowerCase()})`;
  };

  const leggi = (e: Element, pseudo: string | null): Stile | null => {
    const s = getComputedStyle(e, pseudo);
    if (s.display === "none" || s.visibility === "hidden") return null;
    const out: Stile = { color: s.color, "background-color": s.backgroundColor, "background-image": s.backgroundImage, "box-shadow": s.boxShadow };
    for (const lato of ["top", "right", "bottom", "left"]) {
      const w = parseFloat(s.getPropertyValue(`border-${lato}-width`));
      const stile = s.getPropertyValue(`border-${lato}-style`);
      out[`border-${lato}-color`] = w > 0 && stile !== "none" && stile !== "hidden" ? s.getPropertyValue(`border-${lato}-color`) : "-";
    }
    out["outline-color"] = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 ? s.outlineColor : "-";
    return out;
  };

  // Il token: durata e curva come le dà il browser
  const radiceStile = getComputedStyle(document.documentElement);
  const sonda = document.createElement("span");
  sonda.style.transitionDuration = "var(--durations-ctl)";
  sonda.style.transitionTimingFunction = "var(--easings-ctl)";
  document.body.append(sonda);
  const token =
    radiceStile.getPropertyValue("--durations-ctl").trim() && radiceStile.getPropertyValue("--easings-ctl").trim()
      ? `${getComputedStyle(sonda).transitionDuration} ${getComputedStyle(sonda).transitionTimingFunction}`
      : null;
  sonda.remove();
  const usate = new Set<string>();

  const SCORCIATOIE: Record<string, string[]> = {
    color: ["color"],
    "background-color": ["background-color", "background"],
    "background-image": ["background-image", "background"],
    "box-shadow": ["box-shadow"],
    "outline-color": ["outline-color", "outline"],
  };
  for (const l of ["top", "right", "bottom", "left"]) SCORCIATOIE[`border-${l}-color`] = [`border-${l}-color`, "border-color", `border-${l}`, "border"];
  /** Divide una lista CSS sulle virgole fuori dalle parentesi (`cubic-bezier(…)`) */
  const lista = (t: string) => t.split(/,(?![^(]*\))/).map((x) => x.trim());
  /** La transizione di `prop`: l'ultima voce di `transition-property` che la copre; null se non c'è o dura 0 */
  const transizione = (e: Element, pseudo: string | null, prop: string): string | null => {
    const s = getComputedStyle(e, pseudo);
    const nomi = lista(s.transitionProperty);
    const tempi = lista(s.transitionDuration);
    const curve = lista(s.transitionTimingFunction);
    for (let k = nomi.length - 1; k >= 0; k--) {
      if (nomi[k] !== "all" && !SCORCIATOIE[prop].includes(nomi[k])) continue;
      const d = tempi[k % tempi.length];
      return parseFloat(d) > 0 ? `${d} ${curve[k % curve.length]}` : null;
    }
    return null;
  };

  /** Il colore di `prop` segue `color` (è `currentColor`): si prova con un colore che l'app non ha */
  const segueIlTesto = (e: Element, pseudo: string | null, prop: string) => {
    const stile = (e as HTMLElement).style;
    const [valore, priorita] = [stile.getPropertyValue("color"), stile.getPropertyPriority("color")];
    stile.setProperty("color", "rgb(1, 2, 3)", "important");
    concludi();
    const segue = getComputedStyle(e, pseudo).getPropertyValue(prop) === "rgb(1, 2, 3)";
    stile.setProperty("color", valore, priorita);
    concludi();
    return segue;
  };

  /** Il mouse arriva al controllo: non è coperto da un foglio o da un riquadro */
  const raggiungibile = (c: Element) => {
    c.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = c.getBoundingClientRect();
    const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!t && (c.contains(t) || [...((c as HTMLInputElement).labels ?? [])].some((l) => l.contains(t)));
  };

  const prova = (c: Element): Omit<SenzaTransizione, "controllo">[] | null => {
    const catena: Element[] = [];
    for (let e: Element | null = c; e; e = e.parentElement) catena.push(e);
    const passa = (on: boolean) => {
      for (const e of catena) e.toggleAttribute(SOPRA, on);
      concludi();
    };
    // Prima il passaggio, poi il controllo che ci si arrivi: certi pulsanti
    // compaiono solo sotto il mouse (`.group:hover &`)
    passa(true);
    const arriva = raggiungibile(c);
    passa(false);
    if (!arriva) return null;

    // Il controllo e le sue parti, chi lo contiene, i suoi vicini e il gruppo
    // (`.group:hover &`): un `:hover` non arriva più lontano
    const zona = new Set<Element>(catena);
    for (const radice of [c, c.parentElement, c.closest(".group")]) {
      if (!radice) continue;
      zona.add(radice);
      for (const e of radice.querySelectorAll("*")) zona.add(e);
    }
    const voci: [Element, string | null][] = [];
    for (const e of zona) {
      voci.push([e, null]);
      for (const p of ["::before", "::after"]) if (getComputedStyle(e, p).content !== "none") voci.push([e, p]);
    }
    const prima = voci.map(([e, p]) => leggi(e, p));
    const aRiposo = voci.map(([e, p], i) => Object.fromEntries(Object.keys(prima[i] ?? {}).map((k) => [k, transizione(e, p, k)])));
    passa(true);
    const sopra = voci.map(([e, p]) => leggi(e, p));
    const indice = new Map<Element, number>();
    voci.forEach(([e, p], i) => {
      if (!p) indice.set(e, i);
    });

    const out: Omit<SenzaTransizione, "controllo">[] = [];
    voci.forEach(([e, pseudo], i) => {
      const a = prima[i];
      const b = sopra[i];
      if (!a || !b) return;
      for (const prop of Object.keys(a)) {
        if (a[prop] === b[prop]) continue;
        if (prop === "color") {
          const su = pseudo ? e : e.parentElement;
          const g = su ? indice.get(su) : undefined;
          if (g !== undefined && prima[g]?.color === a.color && sopra[g]?.color === b.color) continue;
        } else if (
          (prop.startsWith("border") || prop === "outline-color") &&
          a[prop] === a.color &&
          b[prop] === b.color &&
          segueIlTesto(e, pseudo, prop)
        )
          continue;
        const su = transizione(e, pseudo, prop);
        const giu = aRiposo[i][prop];
        for (const t of [su, giu]) if (t) usate.add(t);
        const difetto = !su
          ? giu
            ? "manca sopra"
            : "manca"
          : !giu
            ? "manca a riposo"
            : token && (su !== token || giu !== token)
              ? `durata o curva diverse dal token (${su === token ? giu : su}, token ${token})`
              : null;
        if (!difetto) continue;
        const tag = `${e.tagName.toLowerCase()}${pseudo ?? ""}`;
        const parte =
          e === c && !pseudo ? "il controllo" : `${c.contains(e) ? "parte" : e.contains(c) ? "contenitore" : "vicino"} <${tag}> «${testo(e).slice(0, 30)}»`;
        const classi = (e.getAttribute("class") ?? "")
          .split(/\s+/)
          .filter((k) => /hover|trs|transition|group/.test(k))
          .join(" ");
        out.push({ elemento: parte, proprieta: prop, difetto, cambio: `${a[prop]} → ${b[prop]}`, classi });
      }
    });
    passa(false);
    return out;
  };

  concludi();
  const trovati = new Map<string, Omit<SenzaTransizione, "controllo">[]>();
  const problemi: SenzaTransizione[] = [];
  const coperti: string[] = [];
  let provati = 0;
  for (const c of [radice, ...radice.querySelectorAll(sel)].filter((e) => e.matches(sel) && visibile(e) && acceso(e))) {
    const f = window.__forma(c, true);
    const controllo = nomeDi(c);
    // Un gemello di un controllo già provato ha gli stessi esiti, con il suo nome
    const esiti = trovati.get(f) ?? prova(c);
    if (!esiti) {
      coperti.push(controllo);
      continue;
    }
    trovati.set(f, esiti);
    provati++;
    for (const e of esiti) problemi.push({ controllo, ...e });
  }
  if (!token) {
    const nessuno = { controllo: "token", elemento: "panda.config.ts", proprieta: "transizione", cambio: "", classi: "" };
    problemi.push({ ...nessuno, difetto: "mancano i token durations.ctl e easings.ctl" });
    if (usate.size > 1) problemi.push({ ...nessuno, difetto: `durate e curve diverse fra loro: ${[...usate].sort().join("; ")}` });
  }
  return { problemi, provati, coperti };
}

/** La misura di tutti i controlli sotto `radice` */
export async function senzaTransizione(page: Page, radice: Locator): Promise<Misura> {
  // Il mouse fuori dai controlli: la lettura a riposo è davvero a riposo
  await page.mouse.move(0, 0);
  await installaForma(page);
  return radice.evaluate(misura, CONTROLLI);
}
