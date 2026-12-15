import { isLinkLocalHost } from "../api";

/**
 * L'indirizzo del pannello web della stampante, dall'host che l'app usa.
 * Un IPv6 va fra parentesi quadre; un fe80:: (o con la zona, "%en0") vale
 * solo su un'interfaccia che l'URL non sa dire: lì niente link. La ricerca in
 * rete mette già il nome .local al posto di un fe80:: (discovery.rs).
 */
export function webPanelUrl(host: string): string | null {
  if (isLinkLocalHost(host)) return null;
  const bare = host.trim().replace(/^\[(.*)\]$/, "$1");
  return bare.includes(":") ? `http://[${bare}]/` : `http://${bare}/`;
}
