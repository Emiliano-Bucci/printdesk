// Le impostazioni di stampa dell'editor: sempre valide per questa stampante,
// salvate a ogni cambio. Le usano il pannello Stampa e l'anteprima (il foglio).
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
}

/**
 * `ask` false (stampa o scansione in corso): le carte senza bordi non si
 * chiedono alla stampante, che ha la coda occupata. Si chiedono dopo.
 */
export function usePrintSettings(caps: CapabilitiesState, borderless: BorderlessState, ask = true): PrintSettingsState {
  const c = caps.caps;
  const [saved, setSaved] = useState(() => loadPrintSettings());
  const base = useMemo(() => (c ? choicesFor(c) : null), [c]);
  // Sempre valide per questa stampante: le scelte non offerte tornano ai suoi valori
  const settings = useMemo(() => (base ? defaultSettings(base, saved) : null), [base, saved]);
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
  };

  return {
    settings,
    choices,
    change,
    problem: settings && choices ? validateSettings(settings, choices) : null,
    media: (settings && choices && findMedia(choices, settings.media)) || null,
    wantsBorderless,
    borderlessOk: !!settings && !!choices && canBorderless(settings, choices),
    borderless: !!settings && !!choices && borderlessFor(settings, choices),
  };
}
