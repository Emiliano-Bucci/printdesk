// Le scansioni già salvate, all'ora fissa delle prove.
import type { ArchiveEntry } from "../../api";
import { ready } from "./printer";
import type { Scenario } from "./scenario";

/** 15 dicembre 2026, ora di Roma: l'ora fissa delle prove di Scansione e Archivio */
export const SCAN_NOW = Date.parse("2026-12-15T10:12:00+01:00");
const HOUR = 3_600_000;

/** Tre scansioni come le salva archive.rs: un PDF di oggi, due JPG di ieri, un PDF vecchio */
export const ARCHIVE: ArchiveEntry[] = [
  {
    id: `${SCAN_NOW - HOUR}-3`,
    name: "Bolletta luce",
    files: ["Bolletta luce.pdf"],
    format: "pdf",
    pages: 2,
    resolution: 300,
    color: "color",
    createdAt: SCAN_NOW - HOUR,
    bytes: 842_000,
  },
  {
    id: `${SCAN_NOW - 17 * HOUR}-2`,
    name: "Ricetta nonna",
    files: ["Ricetta nonna – 1.jpg", "Ricetta nonna – 2.jpg"],
    format: "jpeg",
    pages: 2,
    resolution: 200,
    color: "gray",
    createdAt: SCAN_NOW - 17 * HOUR,
    bytes: 1_380_000,
  },
  {
    id: `${SCAN_NOW - 33 * 24 * HOUR}-1`,
    name: "Contratto affitto",
    files: ["Contratto affitto.pdf"],
    format: "pdf",
    pages: 6,
    resolution: 600,
    color: "gray",
    createdAt: SCAN_NOW - 33 * 24 * HOUR,
    bytes: 5_400_000,
  },
];

export const ARCHIVE_SCENARIOS = {
  archivio: { ...ready, archive: ARCHIVE },
} satisfies Record<string, Scenario>;
