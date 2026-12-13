import { useState, type ReactNode } from "react";
import type { WallSnapshot } from "@desk/wall";
import { useI18n } from "../i18n";

type Release = NonNullable<WallSnapshot["portfolio"]>;
type Row = Release["projects"][number];

function Readings({ row, titles }: { row: Row; titles: Map<string, string> }) {
  const { t, locale } = useI18n();
  const percent = (value: number | null) => value === null ? t("discovery.unknown")
    : value.toLocaleString(locale, { style: "percent", maximumFractionDigits: 2 });
  return <div className="released-readings">
    {!!row.contributesTo.length && <span>{t("hierarchy.more")} · {row.contributesTo.map(id => titles.get(id)).join(", ")}</span>}
    {row.progress && <span>{t("release.progress")} · {percent(row.progress.progress)} · {row.progress.completed}/{row.progress.total}
      {!!row.progress.unknown && <> · {t("discovery.unknown")} {row.progress.unknown}</>}</span>}
    {row.health && <span>{t(`discovery.${row.health.status}`)} {row.health.reasons.map(reason => t(`discovery.${reason}`)).join(" · ")}</span>}
    {row.attentionMinutes !== undefined && <span>{t("release.attention")} · {row.attentionMinutes ?? t("discovery.unknown")}</span>}
    {!!row.trends?.length && <details><summary>{t("release.trend")}</summary>
      {row.trends.map(({ days, delta }) => <div key={days}>{days} {t(days === 1 ? "discovery.day" : "discovery.days")} · {percent(delta)}</div>)}
    </details>}
  </div>;
}

export function ReleasedProjects({ release }: { release: Release }) {
  const { t } = useI18n();
  const [folded, fold] = useState(new Set<string>());
  const titles = new Map(release.projects.map(p => [p.id, p.title]));
  const groups = new Map<string | null, Row[]>();
  for (const row of release.projects) {
    const siblings = groups.get(row.parent) ?? [];
    siblings.push(row);
    groups.set(row.parent, siblings);
  }
  function branch(row: Row): ReactNode {
    const children = groups.get(row.id);
    const open = !folded.has(row.id);
    return <li key={row.id}>
      {children ? <button type="button" className="btn quiet" aria-expanded={open} onClick={() => {
        const next = new Set(folded);
        if (open) next.add(row.id); else next.delete(row.id);
        fold(next);
      }}>{open ? "▾" : "▸"} {row.title}</button> : <strong>{row.title}</strong>}
      <Readings row={row} titles={titles} />
      {children && open && <ul>{children.map(branch)}</ul>}
    </li>;
  }
  return <ul className="released-projects" aria-label={t("hierarchy.hierarchy")}>{groups.get(null)?.map(branch)}</ul>;
}
