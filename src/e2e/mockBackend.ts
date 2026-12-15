// Finto backend per le prove e2e: risponde ai comandi Tauri al posto della
// parte Rust, secondo lo scenario scelto dal test. Si carica solo in
// `vite --mode e2e` (vedi main.tsx) e non entra nel build di produzione.
//
// Il test sceglie lo scenario prima dell'avvio con `window.__E2E_SCENARIO__`
// (page.addInitScript) e lo cambia durante la prova con `window.__e2e`.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { CommandError, JobStatus, PrinterStatus, PrintOptions } from "../api";
import { readImageSize } from "../lib/imageSize";
import {
  CAPABILITIES,
  isScenario,
  SCANNER,
  SCANNER_CAPABILITIES,
  SCENARIOS,
  type Scenario,
  type ScenarioName,
} from "./scenarios";

/** Una pagina arrivata a print_page, già decodificata */
export interface SentPage {
  jobId: number;
  jobName: string;
  options: PrintOptions;
  /** Misure lette dal marcatore SOF del JPEG */
  width: number;
  height: number;
  bytes: number;
}

export interface Call {
  cmd: string;
  at: number;
  /** Argomenti JSON; per print_page solo la lunghezza del corpo */
  args: unknown;
}

interface Job {
  id: number;
  name: string;
  polls: number;
  state: JobStatus["state"];
}

/**
 * Un guasto su un invio, contato dal primo print_page della prova: la
 * stampante occupata, una pagina rifiutata, o accettata e poi senza risposta.
 */
export interface SendFault {
  /** Il numero dell'invio (1 = il primo print_page) */
  send: number;
  error: CommandError;
  /** Il lavoro nasce lo stesso: la risposta si è persa per strada */
  accepted?: boolean;
}

export interface E2EControl {
  setScenario: (name: ScenarioName) => void;
  /** Con true i lavori restano fermi dove sono, per guardare uno stato intermedio */
  hold: (on: boolean) => void;
  /** Guasti sugli invii, vedi SendFault */
  faults: SendFault[];
  /** Pagine (per numero d'invio riuscito) che la stampante interrompe: job-state aborted */
  abortPages: number[];
  calls: Call[];
  pages: SentPage[];
  canceled: number[];
  /**
   * Pagine inviate mentre il lavoro della precedente non era ancora finito:
   * la stampante ne accetta una per volta, quindi deve restare vuoto.
   */
  overlaps: string[];
  /** Comandi sconosciuti: un test che li trova fallisce */
  unknown: string[];
}

declare global {
  interface Window {
    __E2E_SCENARIO__?: string;
    __e2e: E2EControl;
  }
}

/** Ritardo finto di rete, perché l'interfaccia mostri davvero gli stati di attesa */
const LATENCY_MS = { discover: 400, status: 120, page: 250, job: 40 };

/** Il lavoro nasce in coda; alla prima lettura esce, dalla seconda è finito */
const JOB_STEPS: JobStatus["state"][] = ["pending", "processing", "completed"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const unreachable = (): CommandError => ({
  kind: "unreachable",
  message: "la stampante non risponde (operation timed out)",
});

/** Il corpo di print_page: lunghezza, intestazione JSON, JPEG (api.ts, framePage). */
function readPage(body: ArrayBuffer) {
  const view = new DataView(body);
  const headerLength = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(body, 4, headerLength))) as {
    options: PrintOptions;
  };
  const jpeg = new Uint8Array(body, 4 + headerLength);
  return { options: header.options, jpeg };
}

export function installMockBackend() {
  const initial = window.__E2E_SCENARIO__;
  let scenario: Scenario = SCENARIOS[isScenario(initial) ? initial : "pronta"];
  let held = false;
  let nextJobId = 101;
  let sends = 0;
  const jobs = new Map<number, Job>();

  const control: E2EControl = {
    setScenario(name) {
      scenario = SCENARIOS[name];
    },
    hold(on) {
      held = on;
    },
    faults: [],
    abortPages: [],
    calls: [],
    pages: [],
    canceled: [],
    overlaps: [],
    unknown: [],
  };
  window.__e2e = control;

  /** Come la coda seriale della parte Rust (queue.rs): una richiesta alla volta */
  let queue: Promise<unknown> = Promise.resolve();
  function toPrinter<T>(latency: number, work: () => T): Promise<T> {
    const next = queue.then(async () => {
      await sleep(latency);
      return work();
    });
    queue = next.catch(() => {});
    return next;
  }

  const printerStatus = (): PrinterStatus => {
    if (!scenario.status) throw unreachable();
    return { ...scenario.status, checkedAt: Date.now() };
  };

  /** La carta finita o lo sportello aperto fermano i lavori, come sulla stampante vera */
  const printerStopped = () => scenario.status?.state === "stopped";

  mockWindows("main");
  mockIPC(async (cmd, payload) => {
    const args = payload instanceof ArrayBuffer ? { bytes: payload.byteLength } : payload;
    control.calls.push({ cmd, at: Date.now(), args });
    const a = (payload ?? {}) as Record<string, unknown>;

    switch (cmd) {
      case "discover_printers":
        await sleep(LATENCY_MS.discover);
        return scenario.found;

      case "parse_printer_address":
        return { host: String(a.input).trim(), port: 631, path: "ipp/print" };

      case "printer_status":
        return toPrinter(LATENCY_MS.status, printerStatus);

      case "printer_capabilities":
        return toPrinter(LATENCY_MS.status, () => {
          if (!scenario.status) throw unreachable();
          return CAPABILITIES;
        });

      case "print_page": {
        if (!(payload instanceof ArrayBuffer)) throw new Error("print_page vuole un corpo binario");
        return toPrinter(LATENCY_MS.page, async () => {
          if (!scenario.status) throw unreachable();
          if (scenario.rejectPrint) throw scenario.rejectPrint;
          sends += 1;
          const fault = control.faults.find((f) => f.send === sends);
          if (fault && !fault.accepted) throw fault.error;
          const { options, jpeg } = readPage(payload);
          const size = jpeg[0] === 0xff && jpeg[1] === 0xd8 ? await readImageSize(new Blob([jpeg])) : null;
          if (!size) throw { kind: "invalid-request", message: "la pagina non è un'immagine JPEG" };
          const open = [...jobs.values()].filter((j) => !["completed", "canceled", "aborted"].includes(j.state));
          if (open.length > 0) control.overlaps.push(`${options.jobName} con il lavoro ${open[0].id} ancora aperto`);
          const id = nextJobId++;
          jobs.set(id, { id, name: options.jobName, polls: 0, state: "pending" });
          control.pages.push({ jobId: id, jobName: options.jobName, options, bytes: jpeg.length, ...size });
          if (fault) throw fault.error;
          return id;
        });
      }

      case "print_job_status":
        return toPrinter(LATENCY_MS.job, (): JobStatus => {
          if (!scenario.status) throw unreachable();
          const job = jobs.get(Number(a.jobId));
          if (!job) return { state: "gone", message: null, finished: true, reasons: [] };
          const done = (s: JobStatus["state"]) => s === "completed" || s === "canceled" || s === "aborted";
          if (!held && !printerStopped() && !done(job.state)) {
            job.polls += 1;
            job.state = JOB_STEPS[Math.min(job.polls, JOB_STEPS.length - 1)];
            const nth = control.pages.findIndex((p) => p.jobId === job.id) + 1;
            if (job.state === "completed" && control.abortPages.includes(nth)) job.state = "aborted";
          }
          const reasons = printerStopped() && !done(job.state) ? ["printer-stopped"] : [];
          const message = job.state === "aborted" ? "errore interno della stampante" : null;
          return { state: job.state, message, finished: done(job.state), reasons };
        });

      case "find_print_job":
        return toPrinter(LATENCY_MS.job, () => {
          if (!scenario.status) throw unreachable();
          const job = [...jobs.values()].find((j) => j.name === a.jobName);
          return job?.id ?? null;
        });

      case "cancel_print_job":
        return toPrinter(LATENCY_MS.job, () => {
          if (!scenario.status) throw unreachable();
          const job = jobs.get(Number(a.jobId));
          if (job) job.state = "canceled";
          control.canceled.push(Number(a.jobId));
          return null;
        });

      case "plugin:opener|open_url":
        return null;

      // Scansione e archivio: solo quello che serve per aprire le schermate.
      // L'archivio si legge all'avvio; lo scanner quando si apre Scansione.
      case "list_scans":
        return [];

      case "find_scanner":
        await sleep(LATENCY_MS.discover);
        if (!scenario.status) throw unreachable();
        return { target: SCANNER };

      case "scanner_capabilities":
        return toPrinter(LATENCY_MS.status, () => {
          if (!scenario.status) throw unreachable();
          return SCANNER_CAPABILITIES;
        });

      case "scanner_status":
        return toPrinter(LATENCY_MS.status, () => {
          if (!scenario.status) throw unreachable();
          return { state: "Idle", adf: "empty" };
        });

      default:
        // Finestra ed eventi di Tauri: niente da fare in un browser
        if (cmd.startsWith("plugin:window|") || cmd.startsWith("plugin:event|")) return null;
        control.unknown.push(cmd);
        throw new Error(`comando sconosciuto nel finto backend: ${cmd}`);
    }
  });
}
