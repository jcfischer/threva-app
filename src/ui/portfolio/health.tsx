import type { DiscoveryAction, Reading } from "@desk/discovery";
import { useI18n } from "../i18n";

type Preference = Reading["preferences"][number];
interface Props { health: Reading; project: string; days: number; change: (days: number) => void; review: (action: DiscoveryAction) => void };
const ratios = ["minimumProgress", "minimumGoalShare"] as const;
const counts = ["maxIdleDays", "maxBlockers", "graceDays"] as const;
export const thresholds = [...ratios, ...counts] as const;
export const dates = ["lastActivityAt", "milestoneDueAt"] as const;
function localTime(at: number | null | undefined) {
  if (at == null) return "";
  return new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 23);
}
function Preferences({ project, value, review }: Pick<Props, "project" | "review"> & { value?: Preference }) {
  const { t } = useI18n();
  return <details><summary>{t("discovery.preferences")}</summary>
    <form className="project-fields" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const n = (key: string) => Number(data.get(key));
      const at = (key: string) => { const raw = data.get(key); return typeof raw === "string" && raw ? Date.parse(raw) : null; };
      review({ kind: "health", preference: {
        project, blockers: data.get("blockers") ? n("blockers") : null,
        lastActivityAt: at("lastActivityAt"), milestoneDueAt: at("milestoneDueAt"),
        thresholds: { minimumProgress: n("minimumProgress"), minimumGoalShare: n("minimumGoalShare"),
          maxBlockers: n("maxBlockers"), maxIdleDays: n("maxIdleDays"), graceDays: n("graceDays") },
      } });
    }}>
      {dates.map(key => <label key={key}>{t(`discovery.${key}`)}<input type="datetime-local" step="any" name={key} defaultValue={localTime(value?.[key])} /></label>)}
      <label>{t("discovery.blockers")}<input name="blockers" type="number" min="0" defaultValue={value?.blockers ?? ""} /></label>
      {thresholds.map(key => {
        const ratio = ratios.some(r => r === key);
        return <label key={key}>{t(`discovery.${key}`)}<input required name={key} type="number" min="0"
          max={ratio ? 1 : undefined} step={ratio ? "any" : 1} defaultValue={value?.thresholds[key]} /></label>;
      })}
      <button className="btn">{t("hierarchy.review")}</button>
    </form>
  </details>;
}

export function Health({ health, project, days, change, review }: Props) {
  const { t, locale } = useI18n();
  const current = health.current.find(row => row.id === project);
  const rollup = health.rollups?.find(row => row.id === project);
  const comparison = health.comparison;
  const delta = comparison?.changes.find(row => row.id === project);
  const show = (value: number | null, percent = false) => value === null ? t("discovery.unknown")
    : value.toLocaleString(locale, { style: percent ? "percent" : "decimal", maximumFractionDigits: 2 });
  const date = (at: number) => new Date(at).toLocaleString(locale);
  return <section>
    <h3>{t("discovery.health")} · {t(`discovery.${current?.status ?? "unknown"}`)}</h3>
    {rollup && <p>{show(rollup.progress, true)} · {rollup.completed}/{rollup.total} · {t("discovery.unknown")} {rollup.unknown}</p>}
    {current?.signals.map(signal => {
      const percent = signal.kind === "progress" || signal.kind === "goals";
      return <p key={signal.kind}><b>{t(`discovery.${signal.kind}`)}</b> · {show(signal.value, percent)} · {t(`discovery.${signal.status}`)}
        <small> · {t("discovery.threshold")} {show(signal.threshold, percent)}</small></p>;
    })}
    <Preferences key={project} project={project} value={health.preferences.find(p => p.project === project)} review={review} />
    <h4>{t("discovery.compare")}</h4>
    <div className="seg">{[1, 7, 30].map(n => <button key={n} type="button" aria-pressed={days === n}
      onClick={() => { change(n); }}>{n} {t(n === 1 ? "discovery.day" : "discovery.days")}</button>)}</div>
    {comparison && delta ? <p>{date(comparison.from)} → {date(comparison.to)}<br />
      {t(`discovery.${delta.before}`)} → {t(`discovery.${delta.after}`)} · {show(delta.delta, true)}</p> : <p>{t("discovery.missing")}</p>}
    <details><summary>{t("discovery.events")}</summary>
      {health.history.map((snapshot, index) => {
        const row = snapshot.projects.find(p => p.id === project);
        return row && <p key={index}>{date(snapshot.at)} · {t(`discovery.${row.status}`)} · {show(row.progress, true)}</p>;
      })}
    </details>
  </section>;
}
