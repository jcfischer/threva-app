import { useState } from "react";
import { safeHref } from "@desk/safe-link";
import type { DeskView } from "@desk/types";
import { useI18n } from "../i18n";
import { entryTitle } from "../queue/around";
import { buildQueue, EMPTY_SESSION } from "../queue/order";
import type { WallReadings } from "./use-wall-data";

const VISIBLE_TITLES = 3;
const EMPTY_DESK: DeskView = { generatedAt: 0, displayName: null, items: [], today: [] };

export function attentionEntries(desk: DeskView, studio: WallReadings["studio"]["data"], now: number) {
  return buildQueue(desk, studio, EMPTY_SESSION, now)
    .filter(entry => entry.type === "agent" || entry.type === "handoff" || entry.type === "thread");
}

export function WallAttention({ data: { desk, studio } }: { data: WallReadings }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const entries = attentionEntries(desk.data ?? EMPTY_DESK, studio.data, desk.lastSuccess ?? 0);
  const remaining = entries.length - VISIBLE_TITLES;
  const message = desk.status === "unavailable" || studio.status === "unavailable"
    ? desk.status === "ready" || studio.status === "ready" ? "partial" : "unavailable"
    : desk.status === "checking" || studio.status === "checking" ? "checking"
    : entries.length === 0 ? "empty" : null;

  return <>
    {entries.length > 0 && <ul className="wall-attention" data-expanded={expanded}>
      {(expanded ? entries : entries.slice(0, VISIBLE_TITLES)).map(entry => {
        const url = new URL("?view=attention", window.location.href);
        url.hash = new URLSearchParams({ key: entry.k }).toString();
        return <li key={entry.k}><a href={safeHref(url.href)} target="_blank" rel="noopener">{entryTitle(entry)}</a></li>;
      })}
    </ul>}
    {remaining > 0 && <button className="btn wall-panel-note" type="button" aria-expanded={expanded}
      onClick={() => { setExpanded(!expanded); }}>
      {expanded ? t("wall.attention.less") : t("wall.attention.more", { count: remaining })}
    </button>}
    {message && <p className="wall-panel-note" role="status" data-state={message}>{t(`wall.attention.${message}`)}</p>}
  </>;
}
