import type { DeskView } from "@desk/types";
import { useI18n } from "../i18n";
import { entryTitle } from "../queue/around";
import { buildQueue, EMPTY_SESSION } from "../queue/order";
import type { WallReadings } from "./use-wall-data";

const VISIBLE_TITLES = 3;
const EMPTY_DESK: DeskView = { generatedAt: 0, displayName: null, items: [], today: [] };

export function WallAttention({ data: { desk, studio } }: { data: WallReadings }) {
  const { t } = useI18n();
  const entries = buildQueue(desk.data ?? EMPTY_DESK, studio.data, EMPTY_SESSION, desk.lastSuccess ?? 0)
    .filter(entry => entry.type === "agent" || entry.type === "handoff" || entry.type === "thread");
  const remaining = entries.length - VISIBLE_TITLES;
  const message = desk.status === "unavailable" || studio.status === "unavailable"
    ? desk.status === "ready" || studio.status === "ready" ? "partial" : "unavailable"
    : desk.status === "checking" || studio.status === "checking" ? "checking"
    : entries.length === 0 ? "empty" : null;

  return <>
    {entries.length > 0 && <ul className="wall-attention">
      {entries.slice(0, VISIBLE_TITLES).map(entry => <li key={entry.k}>{entryTitle(entry)}</li>)}
    </ul>}
    {remaining > 0 && <p className="wall-panel-note">{t("wall.attention.more", { count: remaining })}</p>}
    {message && <p className="wall-panel-note" role="status" data-state={message}>{t(`wall.attention.${message}`)}</p>}
  </>;
}
