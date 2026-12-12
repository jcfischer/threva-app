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

function attentionRows(entries: ReturnType<typeof attentionEntries>, live?: LiveWorkSnapshot | null) {
  if (!live) return entries;
  const keys = new Set(entries.flatMap(entry => "item" in entry ? [entry.k, entry.item.key] : [entry.k]));
  const waits = live.runs.filter(run => {
    if (run.state !== "waiting" || run.waitingOn !== "principal") return false;
    if (run.attentionKey && keys.has(run.attentionKey)) return false;
    if (run.attentionKey) keys.add(run.attentionKey);
    return true;
  });
  return [...entries, ...waits.map(run => ({ run, observedAt: live.observedAt }))];
}

export function WallAttention({ data: { desk, studio }, live }: { data: WallReadings; live?: LiveWorkSnapshot | null }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const entries = attentionEntries(desk.data ?? EMPTY_DESK, studio.data, desk.lastSuccess ?? 0);
  const rows = attentionRows(entries, live);
  const remaining = rows.length - VISIBLE_TITLES;
  const message = desk.status === "unavailable" || studio.status === "unavailable"
    ? rows.length > 0 || desk.status === "ready" || studio.status === "ready" ? "partial" : "unavailable"
    : desk.status === "checking" || studio.status === "checking" || live === undefined ? "checking"
    : rows.length > 0 ? null
    : live?.sources.every(row => row.state === "ready") ? "empty" : "deskEmpty";

  return <>
    {rows.length > 0 && <ul className="wall-attention" data-expanded={expanded}>
      {(expanded ? rows : rows.slice(0, VISIBLE_TITLES)).map(row => {
        if (!("run" in row)) return <li key={row.k}><WallLink view="attention" id={row.k}>{entryTitle(row)}</WallLink></li>;
        const { run, observedAt } = row;
        return <li key={`live:${run.id}`}>
          <details>
            <summary>{run.title ?? run.project ?? run.worker ?? t(`wall.live.${run.source}`)}</summary>
            <RunDetails run={run} observedAt={observedAt} />
          </details>
        </li>;
      })}
    </ul>}
    {remaining > 0 && <button className="btn wall-panel-note" type="button" aria-expanded={expanded}
      onClick={() => { setExpanded(!expanded); }}>
      {expanded ? t("wall.attention.less") : t("wall.attention.more", { count: remaining })}
    </button>}
    {message && <p className="wall-panel-note" role="status" data-state={message}>{t(`wall.attention.${message}`)}</p>}
  </>;
}
