// Gli avvisi della stampante come righe: icona, titolo e cosa fare.
import {
  CircleAlert,
  DoorOpen,
  Droplet,
  FileWarning,
  Info,
  StickyNote,
  type LucideIcon,
} from "lucide-react";
import { css } from "../../styled-system/css";
import type { Alert, AlertIcon } from "../lib/describe";
import { cardRaw, iconTile } from "../ui";

const ALERT_ICONS: Record<AlertIcon, LucideIcon> = {
  paper: StickyNote,
  jam: FileWarning,
  door: DoorOpen,
  cartridge: CircleAlert,
  ink: Droplet,
  info: Info,
};

export function AlertRow({ alert, large }: { alert: Alert; large?: boolean }) {
  const Icon = ALERT_ICONS[alert.icon];
  return (
    <div className={css({ display: "flex", gap: "12px", alignItems: "flex-start" })}>
      <span
        className={iconTile}
        style={
          large
            ? alert.stops
              ? { background: "var(--colors-error-soft)", color: "var(--colors-error)" }
              : undefined
            : { width: 34, height: 34, borderRadius: 10 }
        }
      >
        <Icon size={large ? 20 : 17} strokeWidth={2} aria-hidden="true" />
      </span>
      <div className={css({ display: "flex", flexDirection: "column", gap: large ? "4px" : "2px" })}>
        <strong className={css({ fontWeight: "semibold" })} style={{ fontSize: large ? 19 : 15 }}>
          {alert.title}
        </strong>
        <span className={css({ color: "muted", lineHeight: 1.45 })} style={{ fontSize: large ? 15 : 13 }}>
          {alert.action}
        </span>
      </div>
    </div>
  );
}

export function AlertList({ alerts }: { alerts: Alert[] }) {
  return (
    <section className={css(cardRaw, { gap: 0, py: "8px" })} aria-label="Avvisi">
      <ul className={css({ m: 0, p: 0, listStyle: "none" })}>
        {alerts.map((a) => (
          <li
            key={a.id}
            className={css({ py: "12px", borderTop: "1px solid token(colors.divider)", _first: { borderTop: 0 } })}
          >
            <AlertRow alert={a} />
          </li>
        ))}
      </ul>
    </section>
  );
}
