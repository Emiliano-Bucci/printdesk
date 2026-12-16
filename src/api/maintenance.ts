// Dettagli e manutenzione della stampante (src-tauri/src/maintenance.rs).
import { invoke } from "@tauri-apps/api/core";
import type { Endpoint } from "./core";

/** Una lettura: il valore, «non disponibile» (la stampante non lo dice) o un intoppo. */
export type Reading<T> = { state: "ok"; value: T } | { state: "unavailable" } | { state: "failed" };

export interface Cartridge {
  kind: "black" | "color" | "other";
  /** Il numero da comprare ("302") */
  number: string | null;
}

export interface Network {
  kind: "wifi" | "ethernet" | null;
  ssid: string | null;
}

export interface Firmware {
  version: string;
}

export type Timer = { kind: "after"; minutes: number } | { kind: "never" };

export interface PowerSettings {
  /** Dopo quanto va in risparmio energetico */
  sleep: Timer | null;
  /** Dopo quanto si spegne da sola */
  off: Timer | null;
}

export type MaintenanceCommand = "clean" | "align" | "test-page";

export interface PrinterDetails {
  cartridges: Reading<Cartridge[]>;
  /** Pagine stampate dalla prima accensione */
  pages: Reading<number>;
  network: Reading<Network>;
  firmware: Reading<Firmware>;
  power: Reading<PowerSettings>;
  /** I comandi che la stampante dichiara */
  commands: Reading<MaintenanceCommand[]>;
}

/** `manual`: il pulsante Aggiorna, che rilegge anche i dettagli freschi. */
export const printerDetails = (target: Endpoint, manual = false) =>
  invoke<PrinterDetails>("printer_details", { target, manual });

/** Fa partire il comando; restituisce per quanti millisecondi la stampante resta occupata. */
export const runMaintenance = (target: Endpoint, command: MaintenanceCommand) =>
  invoke<number>("run_maintenance", { target, command });
