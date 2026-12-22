// Le parti comuni dei comandi Rust: indirizzi della stampante ed errori.

export interface FoundPrinter {
  name: string;
  model: string | null;
  hostname: string;
  address: string;
  port: number;
  path: string;
  uuid: string | null;
  adminUrl: string | null;
  canScan: boolean;
}

/** Indirizzo di un servizio della stampante: IPP per lo stato, eSCL per lo scanner */
export interface Endpoint {
  host: string;
  port?: number | null;
  path?: string | null;
}

/** Porta e percorso quando l'indirizzo non li dice (endpoint.rs, Defaults) */
export interface EndpointDefaults {
  port: number;
  path: string;
}
export const IPP: EndpointDefaults = { port: 631, path: "ipp/print" };
export const ESCL: EndpointDefaults = { port: 8080, path: "eSCL" };

/**
 * Un IPv6 fe80:: o un indirizzo con la zona ("%en0"): senza l'interfaccia
 * non si raggiunge, e Rust lo rifiuta (endpoint.rs, BadAddress::LinkLocal).
 * Al suo posto si usa il nome .local.
 */
export function isLinkLocalHost(host: string): boolean {
  const bare = host.trim().replace(/^\[(.*)\]$/, "$1");
  return bare.includes("%") || (bare.includes(":") && /^fe[89ab]/i.test(bare));
}

/**
 * L'indirizzo in una forma sola, per confrontarlo: host minuscolo e senza
 * parentesi quadre, porta e percorso con i valori predefiniti, percorso senza
 * le barre ai lati. Così `{host, port: null}` scritto a mano e
 * `{host, port: 631, path: "ipp/print"}` trovato in rete sono uguali.
 */
export function endpointKey(e: Endpoint, defaults: EndpointDefaults = IPP): string {
  const host = e.host.trim().toLowerCase().replace(/^\[(.*)\]$/, "$1");
  const path = (e.path ?? defaults.path).replace(/^\/+|\/+$/g, "");
  return `${host}|${e.port ?? defaults.port}|${path}`;
}

export const sameEndpoint = (a: Endpoint, b: Endpoint, defaults: EndpointDefaults = IPP) =>
  endpointKey(a, defaults) === endpointKey(b, defaults);

/** L'indirizzo IPP di una stampante trovata in rete */
export const endpointOf = (f: FoundPrinter): Endpoint => ({ host: f.address, port: f.port, path: f.path });

export interface CommandError {
  kind:
    | "unreachable"
    | "protocol"
    | "discovery"
    | "invalid-address"
    | "internal"
    // stampa (ipp.rs, jobs.rs)
    | "invalid-request"
    | "rejected"
    /** La stampante sta finendo un altro lavoro, o lo scanner è occupato */
    | "busy"
    /** La stampante non accetta lavori (ferma, in pausa) */
    | "not-accepting"
    /** La connessione non si è aperta: la richiesta non è partita */
    | "not-connected"
    /** Accesa (lo scanner risponde) ma la stampa no: l'app aspetta prima di riprovare */
    | "stalled"
    /** Stampa e scansione si escludono: c'è l'altra in corso (activity.rs) */
    | "printing"
    | "scanning"
    /** Nessuno segue più la stampa, ma la stampante può star finendo l'ultima pagina */
    | "finishing"
    // scansione (escl.rs) e archivio (archive.rs)
    | "feeder-empty"
    | "feeder"
    | "unsupported"
    | "cancelled"
    | "not-found"
    | "archive"
    // file salvato, elenco dell'archivio no: lo riprende la prossima lettura
    | "not-indexed"
    // Rinomina: nome già di un altro documento, o non valido come nome di file
    | "name-taken"
    | "invalid-name"
    // composizione da risalvare: un file già salvato non c'è più
    | "missing-source"
    // pagine non salvate sul disco
    | "storage"
    // manutenzione (maintenance.rs): la stampante la sta facendo, non la
    // dichiara, l'ha rifiutata, o non ha risposto (può essere partita)
    | "maintenance"
    | "unavailable"
    | "refused"
    | "unsure";
  message: string;
  /** La stampa non risponde: l'app non la interroga per questi millisecondi */
  retryInMs?: number;
}

export function asCommandError(e: unknown): CommandError {
  if (e && typeof e === "object" && "message" in e && "kind" in e) {
    return e as CommandError;
  }
  return { kind: "internal", message: e instanceof Error ? e.message : String(e) };
}

