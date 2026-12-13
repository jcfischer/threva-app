import { Sharing } from "./release";
import { useState } from "react";
import type { Discovery, DiscoveryAction } from "@desk/discovery";
import type { HierarchyData } from "@desk/portfolio";
import { useI18n } from "../i18n";
import { dates, Health, thresholds } from "./health";

interface Props {
  portfolio: HierarchyData;
  discovery: Discovery;
  days: number;
  change: (days: number) => void;
  submit: (action: DiscoveryAction) => Promise<boolean>;
}
type Review = (action: DiscoveryAction) => void;
type Rule = Discovery["rules"][number];
function Description({ rule }: { rule: Rule }) {
  const { t } = useI18n();
  return <>{rule.source}
    {rule.map !== undefined && <> · {t("discovery.map")} {rule.map}</>}
    {rule.label && <> · {t("discovery.label")} <bdi>{rule.label}</bdi></>}
    {rule.pathPrefix && <> · {t("discovery.path")} <bdi>{rule.pathPrefix}</bdi></>}
    {" → "}{rule.project}
  </>;
}

function fieldText(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function Sources({ discovery, project, review }: Pick<Props, "discovery"> & { project: string; review: Review }) {
  const { t, locale } = useI18n();
  const [invalid, setInvalid] = useState(false);
  return <details open={!discovery.sources.length}><summary>{t("discovery.sources")}</summary>
    {discovery.sources.map(row => <p key={row.source}>{row.source} · {t(`discovery.${row.status}`)} · {new Date(row.observedAt).toLocaleString(locale)}
      {row.canContinue && <button type="button" className="btn quiet" onClick={() => {
        review({ kind: "refresh", repositories: [row.source], desk: false, more: true });
      }}>{t("discovery.more")}</button>}</p>)}
    <form className="project-fields" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const repositories = fieldText(data, "repositories").split(/\s+/).filter(Boolean);
      const desk = data.has("desk");
      if ((!desk && !repositories.length) || repositories.length > 4 || new Set(repositories).size !== repositories.length) {
        setInvalid(true);
        return;
      }
      review({ kind: "refresh", repositories, desk });
    }}>
      <label>{t("discovery.repos")}<textarea name="repositories" rows={3} placeholder="github:github.com/example/library" /></label>
      <label><input name="desk" type="checkbox" /> {t("discovery.desk")}</label>
      {invalid && <p role="alert">{t("discovery.chooseSources")}</p>}
      <button className="btn">{t("discovery.refresh")}</button>
    </form>
    <h4>{t("discovery.rule")}</h4>
    {discovery.rules.map(rule => <p key={JSON.stringify(rule)}><Description rule={rule} />
      <button type="button" className="btn quiet" onClick={() => { review({ kind: "rule", rule, enabled: false }); }}>{t("discovery.remove")}</button></p>)}
    {project && discovery.sources.length > 0 && <form className="project-fields" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const field = (key: string) => fieldText(data, key);
      const map = Number(field("map")), label = field("label"), pathPrefix = field("pathPrefix");
      review({ kind: "rule", enabled: true, rule: { project, source: field("source"),
        ...(map ? { map } : {}), ...(label ? { label } : {}), ...(pathPrefix ? { pathPrefix } : {}) } });
    }}>
      <label>{t("discovery.sources")}<select name="source">{discovery.sources.map(row => <option key={row.source}>{row.source}</option>)}</select></label>
      <small>{t("discovery.filter")}</small>
      <label>{t("discovery.map")}<input name="map" type="number" min="1" /></label>
      <label>{t("discovery.label")}<input name="label" /></label>
      <label>{t("discovery.path")}<input name="pathPrefix" /></label>
      <button className="btn">{t("discovery.add")} · {project}</button>
    </form>}
  </details>;
}

function Decision({ pending: action, discovery }: { pending: DiscoveryAction; discovery: Discovery }) {
  const { t, locale } = useI18n();
  switch (action.kind) {
    case "release": return <div>
      <h4>{t(action.fields.length ? "release.sharing" : "release.revoke")} · {action.project} → {t(`release.${action.audience}`)}</h4>
      <p>{action.fields.map(key => t(`release.${key}`)).join(" · ")}</p>
      {!!action.work.length && <p>{t("release.work")} · {action.work.join(", ")}</p>}
      <small>{t("release.notice")}</small>
    </div>;
    case "refresh": return <p>{t(action.more ? "discovery.more" : "discovery.refresh")} · {action.repositories.join(", ")} {action.desk && t("discovery.desk")}</p>;
    case "review": {
      const item = discovery.inbox.find(s => s.id === action.id);
      return <p>{t(`discovery.${action.decision}`)} · {item?.source} · {item?.title} {action.project && "→ " + action.project}
        {item?.kind !== "assignment" && <small> · {t("discovery.separate")}</small>}</p>;
    }
    case "override": return <p>{t(`discovery.${action.mode}`)} · {action.work} → {action.project}</p>;
    case "rule": return <p>{t(action.enabled ? "discovery.add" : "discovery.remove")} · <Description rule={action.rule} />
      {!action.rule.map && !action.rule.label && !action.rule.pathPrefix && <b> · {t("discovery.all")}</b>}</p>;
    case "health": {
      const p = action.preference;
      return <div>{p.project}
        {dates.map(key =>
          <p key={key}>{t(`discovery.${key}`)} · {p[key] === null ? t("discovery.unknown") : new Date(p[key]).toLocaleString(locale)}</p>)}
        <p>{t("discovery.blockers")} · {p.blockers ?? t("discovery.unknown")}</p>
        {thresholds.map(key => <p key={key}>{t(`discovery.${key}`)} · {p.thresholds[key]}</p>)}
      </div>;
    }
  }
}

export function WorkReview({ portfolio, discovery, days, change, submit }: Props) {
  const { t, locale } = useI18n();
  const [audience, choose] = useState<NonNullable<Discovery["releases"]>[number]["audience"]>("personal");
  const [chosen, select] = useState("");
  const [action, review] = useState<DiscoveryAction>();
  const target = portfolio.projects.find(p => p.id === chosen) ?? portfolio.projects.at(0);
  const project = target?.id ?? "";
  if (action) return <section className="project-preview">
    <h3>{t("discovery.pending")}</h3>
    <Decision pending={action} discovery={discovery} />
    <button type="button" className="btn quiet" onClick={() => { review(undefined); }}>{t("hierarchy.cancel")}</button>
    <button type="button" className="btn" onClick={() => {
      void submit(action).then(ok => { if (ok) review(undefined); });
    }}>{t("hierarchy.confirm")}</button>
  </section>;
  const overrides = new Map(discovery.overrides.filter(row => row.project === project).map(row => [row.work, row.mode]));
  return <section className="work-review">
    <label>{t("discovery.selected")} <select name="targetProject" value={project} onChange={event => { select(event.currentTarget.value); }}>
      {portfolio.projects.map(p => <option key={p.id} value={p.id}>{p.id} · {p.title}</option>)}
    </select></label>
    <div className="portfolio-grid">
      <div>
        <Sources discovery={discovery} project={project} review={review} />
        <h3>{t("discovery.inbox")} · {discovery.inbox.length}</h3>
        {!discovery.inbox.length && <p>{t("discovery.empty")}</p>}
        {discovery.inbox.map(row => <article key={row.id}>
          <small>{t(`discovery.${row.kind}`)} · {row.source} · {row.work ?? row.project}</small>
          <h4>{row.title}</h4>
          <button type="button" className="btn quiet" onClick={() => { review({ kind: "review", id: row.id, decision: "reject" }); }}>{t("discovery.reject")}</button>
          <button type="button" className="btn" disabled={row.kind === "assignment" && !project} onClick={() => {
            review({ kind: "review", id: row.id, decision: "accept", ...(row.kind === "assignment" ? { project } : {}) });
          }}>{t("discovery.accept")} {row.kind === "assignment" && project}</button>
        </article>)}
        <details><summary>{t("discovery.decisions")}</summary>
          {discovery.decisions.map(d => <p key={d.requestId}>{new Date(d.at).toLocaleString(locale)} · {t(`discovery.${d.decision}`)} · {d.suggestion.title} {d.project}</p>)}
        </details>
      </div>
      <div>
        {discovery.releases && target && <Sharing key={project} audience={audience} choose={choose}
          target={target} releases={discovery.releases} work={portfolio.work} review={review} />}
        {portfolio.health && project && <Health project={project} health={portfolio.health} days={days} change={change} review={review} />}
        <details><summary>{t("discovery.override")} · {portfolio.work?.length ?? t("discovery.unknown")}</summary>
          {!portfolio.work?.length && <p>{t(portfolio.work ? "discovery.none" : "portfolio.unavailable")}</p>}
          {portfolio.work?.map(row => {
            const override = overrides.get(row.id);
            return <article key={row.id}><small>{row.id}</small><h4>{row.title}</h4>
              <p>{row.projects.join(", ") || t("discovery.unassigned")}</p>
              {project && (["include", "exclude", "clear"] as const).map(mode =>
                <button type="button" key={mode} className="btn quiet" disabled={mode === "clear" ? !override : override === mode}
                  onClick={() => { review({ kind: "override", project, work: row.id, mode }); }}>{t(`discovery.${mode}`)} · {project}</button>)}
            </article>;
          })}
        </details>
      </div>
    </div>
  </section>;
}
