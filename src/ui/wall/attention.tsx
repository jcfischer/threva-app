import { useState } from "react";
import { WallLink } from "./item-link";
import { RunDetails } from "./live-overview";
import type { DeskView, LiveWorkSnapshot } from "@desk/types";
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

export function WallAttention({ data: { desk, studio }, live }: { data: WallReadings; live?: LiveWorkSnapshot | null }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const entries = attentionEntries(desk.data ?? EMPTY_DESK, studio.data, desk.lastSuccess ?? 0);
  const keys = new Set(entries.flatMap(entry => "item" in entry ? [entry.k, entry.item.key] : [entry.k]));
  const rows = entries.map(entry =>
    <li key={entry.k}><WallLink view="attention" id={entry.k}>{entryTitle(entry)}</WallLink></li>
  );
  for (const run of live?.runs ?? []) {
    if (!live || run.state !== "waiting" || run.waitingOn !== "principal") continue;
    if (run.attentionKey && keys.has(run.attentionKey)) continue;
    if (run.attentionKey) keys.add(run.attentionKey);
    rows.push(<li key={`live:${run.id}`}>
      <details>
        <summary>{run.title ?? run.project ?? run.worker ?? t(`wall.live.${run.source}`)}</summary>
        <RunDetails run={run} observedAt={live.observedAt} />
      </details>
    </li>);
  }
  const remaining = rows.length - VISIBLE_TITLES;
  const message = desk.status === "unavailable" || studio.status === "unavailable"
    ? rows.length > 0 || desk.status === "ready" || studio.status === "ready" ? "partial" : "unavailable"
    : desk.status === "checking" || studio.status === "checking" ? "checking"
    : rows.length === 0 ? "empty" : null;

  return <>
    {rows.length > 0 && <ul className="wall-attention" data-expanded={expanded}>
      {expanded ? rows : rows.slice(0, VISIBLE_TITLES)}
    </ul>}
    {remaining > 0 && <button className="btn wall-panel-note" type="button" aria-expanded={expanded}
      onClick={() => { setExpanded(!expanded); }}>
      {expanded ? t("wall.attention.less") : t("wall.attention.more", { count: remaining })}
    </button>}
    {message && <p className="wall-panel-note" role="status" data-state={message}>{t(`wall.attention.${message}`)}</p>}
  </>;
}
