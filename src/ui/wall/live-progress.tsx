import { useState } from "react";
import { evidenceTarget } from "@desk/live-work";
import { safeHref } from "@desk/safe-link";
import type { LiveWorkCriterion, LiveWorkRun } from "@desk/types";
import { useI18n } from "../i18n";
import { useLivePreferences } from "./live-preferences";
import { useRunTitle } from "./live-detail";

function Criterion({ criterion: { label, state, evidence } }: { criterion: LiveWorkCriterion }) {
  const { t } = useI18n();
  const link = evidence?.href?.startsWith("https://github.com/") && evidenceTarget(evidence.href)
    ? safeHref(new URL(evidence.href, window.location.origin).href) : undefined;
  return <li>
    <div><span data-criterion={state}>{t(`wall.live.${state}`)}</span> {label}</div>
    {evidence && <p>{evidence.summary}</p>}
    {link && <a className="wall-link" href={link} target="_blank" rel="noopener noreferrer">{t("wall.live.evidence")}</a>}
  </li>;
}

function Criteria({ criteria, name }: { criteria: readonly LiveWorkCriterion[]; name: string }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  return <>
    <button type="button" className="live-criteria-toggle" aria-label={name} aria-expanded={expanded}
      onClick={() => { setExpanded(!expanded); }}>{t("wall.live.criteria")}</button>
    {expanded && <ul className="live-criteria">
      {criteria.map(criterion => <Criterion key={criterion.id} criterion={criterion} />)}
    </ul>}
  </>;
}

export function RunProgress({ run, ready }: { run: LiveWorkRun; ready: boolean }) {
  const { t } = useI18n();
  const detail = useLivePreferences().detail.value;
  const title = useRunTitle();
  const { criteria } = run;
  if (!criteria?.length) return null;
  const name = t("wall.live.progress", { title: title(run) });
  const counts: Record<LiveWorkCriterion["state"], number> = { passed: 0, failed: 0, pending: 0, deferred: 0, dropped: 0 };
  for (const { state } of criteria) counts[state]++;
  const states = (Object.keys(counts) as LiveWorkCriterion["state"][]).filter(state => counts[state] || state === "passed");
  const labels = states.map(state => t(`wall.live.count.${state}`, { count: counts[state], total: criteria.length }));
  return <div className="live-progress">
    <div role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={criteria.length}
      aria-valuenow={counts.passed} aria-valuetext={labels.join(", ")}>
      <div className="live-segments">
        {states.filter(state => counts[state]).map(state =>
          <span key={state} data-criterion={state} style={{ flexGrow: counts[state] }} />)}
      </div>
      <div className="live-counts">
        {states.map((state, index) => <span key={state} data-criterion={state}>{labels[index]}</span>)}
      </div>
    </div>
    {ready && detail !== "minimal" && <Criteria key={`${run.id}:${detail}`} name={name} criteria={criteria} />}
  </div>;
}
