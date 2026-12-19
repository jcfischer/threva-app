import type { DeskClient } from "@desk/client";
import type { DeskItem, DeskView } from "@desk/types";
import { QueueContext } from "../cards/act";
import { AgentCard } from "../cards/queue-cards";
import { useI18n, type TextKey } from "../i18n";
import { developmentItems } from "../queue/order";

const WAITING_KINDS: readonly DeskItem["kind"][] = ["agent-blocked", "agent-failed", "escalation"];

const OTHER: TextKey = "development.group.other";

interface Group { id: string; title: TextKey; kinds: readonly DeskItem["kind"][] }

const GROUPS: readonly Group[] = [
  { id: "waiting", title: "development.group.waiting", kinds: WAITING_KINDS },
  { id: "decisions", title: "development.group.decisions", kinds: ["decision"] },
  { id: "grilling", title: "development.group.grilling", kinds: ["grilling"] },
];

export interface DevelopmentGroup { id: string; title: TextKey; source?: string; items: DeskItem[] }

export function developmentCountsDiffer(view: DeskView, items: readonly DeskItem[]): boolean {
  const waiting = view.agents?.waiting;
  return waiting !== undefined && items.filter(item => WAITING_KINDS.includes(item.kind)).length < waiting;
}

export function developmentGroups(items: readonly DeskItem[]): DevelopmentGroup[] {
  const bySource = new Map<string, DeskItem[]>();
  for (const item of items) {
    if (item.kind !== "agent-blocked" || item.question || item.explanation) continue;
    const reports = bySource.get(item.source) ?? [];
    reports.push(item);
    bySource.set(item.source, reports);
  }
  const repeated: DevelopmentGroup[] = [];
  for (const [source, reports] of bySource) {
    if (reports.length > 1) repeated.push({ id: `blocked:${source}`, title: "development.group.blockers", source, items: reports });
  }
  const grouped = new Set(repeated.flatMap(group => group.items));
  const named = [...repeated, ...GROUPS.map((group): DevelopmentGroup => ({ id: group.id, title: group.title, items: items.filter(item => !grouped.has(item) && group.kinds.includes(item.kind)) }))];
  const listed = new Set(named.flatMap(group => group.items));
  const rest = items.filter(item => !listed.has(item));
  const groups = rest.length ? [...named, { id: "other", title: OTHER, items: rest }] : named;
  return groups.filter(group => group.items.length > 0);
}

function Row({ item, failed }: { item: DeskItem; failed: boolean }) {
  const { t } = useI18n();
  const notice = failed || (item.freshness && item.freshness !== "fresh" && item.freshness !== "stale")
    ? t("delegated.unavailable") : item.freshness === "stale" ? t("delegated.stale") : null;
  return notice ? <span role="status">{item.title} · {notice}</span> : <AgentCard key={JSON.stringify([item.kind, item.source, item.sourceRevision, item.since])} item={item} />;
}

export function DevelopmentPage({ view, client, refresh, stale }: { view: DeskView; client: DeskClient; refresh: () => void; stale: boolean }) {
  const { t, tn } = useI18n();
  const items = developmentItems(view);
  const partial = developmentCountsDiffer(view, items);
  const failed = new Set(view.sources?.filter(source => !source.ok).map(source => source.id));
  return (
    <QueueContext.Provider value={{ client, refresh, myDayDate: view.myDay?.date, assistantName: view.assistantName }}>
      <section className="development-page" aria-label={t("view.development")}>
        <h2>{t("view.development")} <small className="faint">{tn("footer.development.count", items.length)}</small></h2>
        {stale && <p role="status">{t("delegated.stale")}</p>}
        {partial && <p role="status">{t("development.partial")}</p>}
        {items.length === 0 && <p>{t("development.empty")}</p>}
        {!stale && developmentGroups(items).map(group => (
          <section key={group.id} aria-label={t(group.title, { source: group.source ?? "" })}>
            <h3>{t(group.title, { source: group.source ?? "" })} <small className="faint">{group.items.length}</small></h3>
            <ul className="plain development-list">
              {group.items.map(item => <li key={item.key}><Row item={item} failed={failed.has(item.source)} /></li>)}
            </ul>
          </section>
        ))}
      </section>
    </QueueContext.Provider>
  );
}
