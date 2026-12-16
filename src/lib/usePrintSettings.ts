// Le impostazioni di stampa dell'editor: sempre valide per questa stampante,
// salvate a ogni cambio. Le usano il pannello Stampa e l'anteprima (il foglio).
// Una stampa riaperta da Documenti porta le sue: valgono al posto di quelle
// globali, che restano com'erano finché l'utente non ne cambia una.
import { useEffect, useMemo, useState } from "react";
import {
  borderlessFor,
  borderlessMatters,
  canBorderless,
  choicesFor,
  defaultSettings,
  findMedia,
  validateSettings,
  type MediaChoice,
  type PrintChoices,
  type PrintSettings,
} from "./printOptions";
import { loadPrintSettings, savePrintSettings } from "./storage";
import type { BorderlessState } from "./useBorderless";
import type { CapabilitiesState } from "./useCapabilities";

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
  /** Un'impostazione iniziale che la stampante non offre più (cambiata con la sua) */
  stale: boolean;
}

const SETTING_KEYS = ["media", "mediaType", "quality", "color", "copies", "borderless", "duplex"] as const satisfies readonly (keyof PrintSettings)[];
const sameSettings = (a: PrintSettings, b: PrintSettings) => SETTING_KEYS.every((k) => a[k] === b[k]);

/**
 * `ask` false (stampa o scansione in corso): le carte senza bordi non si
 * chiedono alla stampante, che ha la coda occupata. Si chiedono dopo.
 * `initial`: le impostazioni di una stampa riaperta, al posto di quelle
 * globali; `onChange` avvisa che l'utente ne ha cambiata una, e da lì
 * valgono (e si salvano) come globali.
 */
export function usePrintSettings(
  caps: CapabilitiesState,
  borderless: BorderlessState,
  ask = true,
  initial: PrintSettings | null = null,
  onChange?: () => void,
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

  const change = (patch: Partial<PrintSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSaved(next);
    savePrintSettings(next);
    if (initial) onChange?.();
  };

  const borderlessOk = !!settings && !!choices && canBorderless(settings, choices);
  const borderlessPending = !!settings?.borderless && wantsBorderless && !borderless.read;
  // Offerte vuol dire rese valide senza cambiare niente; senza bordi, se conta,
  // anche dopo aver letto le carte che la stampante stampa così
  const stale =
    !!initial &&
    !!settings &&
    (!sameSettings(settings, initial) || (settings.borderless && wantsBorderless && !!borderless.read && !borderlessOk));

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
    stale,
  };
}
