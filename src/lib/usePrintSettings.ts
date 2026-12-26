// Le impostazioni di stampa dell'editor: sempre valide per questa stampante,
// salvate a ogni cambio. Le usano il pannello Stampa e l'anteprima (il foglio).
// Una stampa riaperta da Documenti porta le sue: valgono al posto di quelle
// globali, che restano com'erano finché l'utente non ne cambia una.
import { useEffect, useMemo, useState } from "react";
import {
  borderlessFor,
  borderlessMatters,
  borderlessPaper,
  canBorderless,
  choicesFor,
  defaultSettings,
  findMedia,
  paperLabel,
  validateSettings,
  type MediaChoice,
  type PrintChoices,
  type PrintSettings,
} from "./printOptions";
import { loadPrintSettings, savePrintSettings } from "./storage";
import type { BorderlessState } from "./useBorderless";
import type { CapabilitiesState } from "./useCapabilities";

/**
 * Com'è andata la scelta «Senza bordi», quando non basta segnarla: la carta
 * cambiata da sola (`paper`, come la dice la riga Carta), la stampante che non
 * stampa senza bordi, o che non ha risposto (non si sa).
 */
export type BorderlessNews = { kind: "paper"; paper: string } | { kind: "never" } | { kind: "unknown" };

export interface PrintSettingsState {
  /** null finché le capacità della stampante non sono lette */
  settings: PrintSettings | null;
  choices: PrintChoices | null;
  change: (patch: Partial<PrintSettings>) => void;
  /** Cosa non va nelle impostazioni, in parole semplici */
  problem: string | null;
  /** Il formato scelto */
  media: MediaChoice | null;
  /** Senza bordi conta per questa carta: si sta chiedendo alla stampante */
  wantsBorderless: boolean;
  /** Questa carta si stampa senza bordi */
  borderlessOk: boolean;
  /** Si stampa senza bordi davvero (scelto, e la carta lo permette) */
  borderless: boolean;
  /** Senza bordi scelto e utile per questa carta: le carte senza bordi non sono ancora arrivate */
  borderlessPending: boolean;
  /**
   * Sceglie «Senza bordi». Prima si sa quali carte lo permettono, poi si
   * cambia: la carta scelta se va bene, altrimenti la prima fotografica che va
   * bene. Se nessuna va bene, o la stampante non risponde, resta tutto com'era.
   */
  chooseBorderless: () => void;
  /** Senza bordi scelto, e si aspetta di sapere con quali carte si può */
  borderlessAsking: boolean;
  borderlessNews: BorderlessNews | null;
  /** La stampante non ha risposto alla domanda sulle carte senza bordi */
  borderlessFailed: boolean;
  /** Le impostazioni iniziali che la stampante non offre più, finché l'utente non le tocca */
  changed: ReadonlySet<keyof PrintSettings>;
  /** Un'impostazione iniziale che la stampante non offre più (cambiata con la sua) */
  stale: boolean;
}

const SETTING_KEYS = ["media", "mediaType", "quality", "color", "copies", "borderless", "duplex"] as const satisfies readonly (keyof PrintSettings)[];
const NOTHING: ReadonlySet<keyof PrintSettings> = new Set();
// Il formato e il tipo sono la stessa scelta, la riga Carta
const PAPER_KEYS = ["media", "mediaType"] as const;
const touchesPaper = (patch: Partial<PrintSettings>) => PAPER_KEYS.some((k) => k in patch);

/**
 * `ask` false (stampa o scansione in corso): le carte senza bordi non si
 * chiedono alla stampante, che ha la coda occupata. Si chiedono dopo.
 * `initial`: le impostazioni di una stampa riaperta, al posto di quelle
 * globali; `onChange` avvisa che l'utente ne ha cambiata una, e da lì
 * valgono (e si salvano) come globali. `subject`: il documento di cui sono le
 * impostazioni; con un altro, le righe cambiate di prima non contano più.
 */
export function usePrintSettings(
  caps: CapabilitiesState,
  borderless: BorderlessState,
  ask = true,
  initial: PrintSettings | null = null,
  onChange?: () => void,
  subject: unknown = null,
): PrintSettingsState {
  const c = caps.caps;
  const [saved, setSaved] = useState(() => loadPrintSettings());
  const base = useMemo(() => (c ? choicesFor(c) : null), [c]);
  // Sempre valide per questa stampante: le scelte non offerte tornano ai suoi valori
  const settings = useMemo(() => (base ? defaultSettings(base, initial ?? saved) : null), [base, initial, saved]);
  const wantsBorderless = !!settings && !!base && borderlessMatters(settings, base);
  const { ensure: ensureBorderless } = borderless;
  useEffect(() => {
    if (wantsBorderless && ask) ensureBorderless();
  }, [wantsBorderless, ask, ensureBorderless]);
  const choices = useMemo(() => base && { ...base, borderless: borderless.media }, [base, borderless.media]);

  // La scelta «Senza bordi» in attesa delle carte: niente cambia finché non arrivano
  const [asking, setAsking] = useState(false);
  const [news, setNews] = useState<BorderlessNews | null>(null);
  // Un'altra stampante: la domanda era per quella di prima, e anche la risposta
  const [askedOf, setAskedOf] = useState(borderless.printer);
  if (askedOf !== borderless.printer) {
    setAskedOf(borderless.printer);
    setAsking(false);
    setNews(null);
  }
  const [kept, setKept] = useState<{ subject: unknown; keys: ReadonlySet<keyof PrintSettings> } | null>(null);

  const borderlessOk = !!settings && !!choices && canBorderless(settings, choices);
  const borderlessPending = !!settings?.borderless && wantsBorderless && !borderless.read;
  // Offerte vuol dire rese valide senza cambiare niente; senza bordi, se conta,
  // anche dopo aver letto le carte che la stampante stampa così
  const borderlessLost = !!settings?.borderless && wantsBorderless && !!borderless.read && !borderlessOk;
  const replaced = useMemo(() => new Set(initial && settings ? SETTING_KEYS.filter((k) => settings[k] !== initial[k]) : []), [initial, settings]);
  const stale = !!initial && (replaced.size > 0 || borderlessLost);
  let changed: ReadonlySet<keyof PrintSettings> = NOTHING;
  if (initial) changed = borderlessLost && !borderless.failed ? new Set([...replaced, "borderless"]) : replaced;
  else if (kept && kept.subject === subject) changed = kept.keys;

  const apply = (patch: Partial<PrintSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSaved(next);
    savePrintSettings(next);
    if (changed.size > 0) {
      const touched = (k: keyof PrintSettings) => k in patch || (touchesPaper(patch) && (k === "media" || k === "mediaType"));
      setKept({ subject, keys: new Set([...changed].filter((k) => !touched(k))) });
    }
    if (initial) onChange?.();
  };

  // Un'altra carta scelta mentre si aspetta: vale quella, e la richiesta del senza bordi cade
  const change = (patch: Partial<PrintSettings>) => {
    if (touchesPaper(patch) || "borderless" in patch) {
      setNews(null);
      setAsking(false);
    }
    apply(patch);
  };

  const settleBorderless = () => {
    if (!settings || !choices) return;
    if (canBorderless(settings, choices)) return apply({ borderless: true });
    const paper = choices.borderless.length > 0 ? borderlessPaper(choices) : null;
    if (!paper) return setNews({ kind: "never" });
    setNews({ kind: "paper", paper: paperLabel(paper, choices) });
    apply({ ...paper, borderless: true });
  };

  const chooseBorderless = () => {
    if (!choices || asking) return;
    setNews(null);
    if (!choices.zeroMargins) return setNews({ kind: "never" });
    if (borderless.read && !borderless.failed) return settleBorderless();
    setAsking(true);
    if (ask) ensureBorderless();
  };

  useEffect(() => {
    if (asking && ask) ensureBorderless();
  }, [asking, ask, ensureBorderless]);
  // Un'altra stampa riaperta porta le sue impostazioni: la scelta in attesa non la tocca
  useEffect(() => {
    if (!initial) return;
    setAsking(false);
    setNews(null);
  }, [initial]);
  // Arrivata la risposta (o fallita la domanda): solo ora si decide
  useEffect(() => {
    if (!asking || !borderless.read) return;
    setAsking(false);
    if (borderless.failed) setNews({ kind: "unknown" });
    else settleBorderless();
  });

  return {
    settings,
    choices,
    change,
    problem: settings && choices ? validateSettings(settings, choices) : null,
    media: (settings && choices && findMedia(choices, settings.media)) || null,
    wantsBorderless,
    borderlessOk,
    borderless: !!settings && !!choices && borderlessFor(settings, choices),
    borderlessPending,
    chooseBorderless,
    borderlessAsking: asking,
    borderlessNews: news,
    borderlessFailed: !!borderless.failed,
    changed,
    stale,
  };
}
