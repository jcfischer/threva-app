import type { LiveWorkSnapshot, PlacementBudget, PlacementObservation, PlacementSnapshot } from "@desk/types";
import { useI18n } from "../i18n";
import { useLivePreferences } from "./live-preferences";

export function arrangePlacements(snapshot?: LiveWorkSnapshot | null, placement?: PlacementSnapshot | null) {
  const matched = new Map<string, PlacementObservation>();
  const standalone: PlacementObservation[] = [];
  if (placement?.coverage === "ready") {
    const runs = new Map(snapshot?.runs.map(run => [run.id, run]));
    const sessions = new Set(snapshot?.runs.map(run => run.sessionId));
    for (const observation of placement.observations) {
      const run = observation.runId && runs.get(observation.runId);
      if (run) {
        if (run.source === "ranger" && run.sessionId === observation.sessionId) matched.set(run.id, observation);
      } else if (!observation.sessionId || !sessions.has(observation.sessionId)) standalone.push(observation);
    }
  }
  return { matched, standalone };
}

export type Placements = ReturnType<typeof arrangePlacements>;

function ProjectBudget({ budget }: { budget: PlacementBudget }) {
  const { t, locale, date, time } = useI18n();
  const reset = new Date(budget.resetsAt);
  const usd = new Intl.NumberFormat(locale, { style: "currency", currency: "USD" });
  return <p className="live-budget">
    {budget.freshness === "expired" ? t("wall.placement.expiredBudget") : t("wall.placement.budget", {
      spent: usd.format(budget.spentUsd), limit: usd.format(budget.limitUsd),
      seconds: Math.floor(budget.ageMs / 1000), date: date(reset), time: time(reset),
    })}
  </p>;
}

export function Placement({ item, inspect = false }: { item?: PlacementObservation; inspect?: boolean }) {
  const { t } = useI18n();
  const minimal = useLivePreferences().detail.value === "minimal";
  if (!item) return null;
  const selected = item.targets.find(target => target.decision === "selected");
  const state = item.state === "refused" && !selected ? "none" : item.state;
  const summary = <span className="live-placement" data-placement={item.state}>
    {t(`wall.placement.${state}`)}
    {!minimal && !inspect && selected?.alias && <> · <b>{selected.alias}</b></>}
    {!minimal && item.cleanup && <> · {t(`wall.placement.cleanup.${item.cleanup}`)}</>}
  </span>;
  if (minimal || !inspect) return summary;
  return <div className="live-placement-details">
    <div>{summary} · {t(`wall.placement.mode.${item.mode}`)}</div>
    <div className="live-targets">
      {item.targets.map((target, index) => <p key={index}>
        <b>{target.alias ?? t("wall.placement.machine", { number: index + 1 })}</b>
        {" · "}{target.decision === "selected" ? t("wall.placement.selected") : t(`wall.placement.reason.${target.reason}`)}
        {target.ageMs !== undefined && <span className="live-capacity">
          {" · "}{t("wall.placement.capacity", { seconds: Math.floor(target.ageMs / 1000) })}
        </span>}
      </p>)}
    </div>
    {item.runId && <p>
      {[item.slot && t(`wall.placement.slot.${item.slot}`), t(`wall.placement.receipt.${item.receipt}`),
        item.adopted && t("wall.placement.adopted")].filter(Boolean).join(" · ")}
    </p>}
    {item.budget && <ProjectBudget budget={item.budget} />}
  </div>;
}

export function StandalonePlacements({ items, inspect }: { items: PlacementObservation[]; inspect?: boolean }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return <div className="live-standalone">
    <h3>{t("wall.placement.requests")}</h3>
    {items.map(item => <div key={item.requestId}><Placement item={item} inspect={inspect} /></div>)}
  </div>;
}
