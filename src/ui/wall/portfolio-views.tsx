import { type ReactNode, useState } from "react";
import { useI18n } from "../i18n";
import { RunDetails, RunDisclosure, State, useRunTitle } from "./live-detail";
import { kinds, type Interaction, type Portfolio, type RecordRow, type Strategy } from "./portfolio";
import { Exceptions, Objective, Work } from "./strategy";

export const modes = ["panels", "hierarchy", "graph"] as const;
export type Mode = typeof modes[number];

export function RelatedSessions({ data }: { data: Portfolio }) {
  const { t } = useI18n();
  const title = useRunTitle();
  const { runs, live } = data;
  if (live === undefined) return null;
  return <div className="portfolio-sessions">
    <h3>{t("wall.portfolio.sessions")}</h3>
    {!live ? <p>{t("wall.live.unavailable")}</p> : !runs?.length ? <p>{t("wall.portfolio.noSessions")}</p> :
      runs.map(run => <RunDisclosure key={run.id} summary={<>{title(run)} · <State run={run} /></>}>
        <RunDetails run={run} observedAt={live.observedAt} />
      </RunDisclosure>)}
  </div>;
}

function Node({ row, interaction }: { row: RecordRow; interaction: Interaction }) {
  const { t } = useI18n();
  return <button type="button" className="portfolio-node" aria-pressed={interaction.data.selected?.id === row.id}
    title={row.title} onClick={() => { interaction.choose(row.id); }}>
    <small>{t(`wall.portfolio.${row.kind}`)}</small><strong>{row.title}</strong>
  </button>;
}

function Hierarchy({ interaction }: { interaction: Interaction }) {
  const { data } = interaction;
  const parent = new Map<string, string>();
  for (const { from, to, primary } of data.edges) {
    if (primary && (!parent.has(from) || data.nodes.get(to)?.kind === "goal")) parent.set(from, to);
  }
  const groups = Map.groupBy(data.records, row => parent.get(row.id));
  function branch(key?: string): ReactNode {
    const rows = groups.get(key);
    return rows && <ul>{rows.map(row => <li key={row.id}>
      <Node row={row} interaction={interaction} />
      {branch(row.id)}
    </li>)}</ul>;
  }
  return <div className="portfolio-tree">{branch()}</div>;
}

function Graph({ interaction, secondary }: { interaction: Interaction; secondary: boolean }) {
  const { data } = interaction;
  const columns = Object.values(kinds).map(kind => data.records.filter(row => row.kind === kind));
  const edges = data.edges.filter(edge => edge.primary || secondary);
  const direct = edges.filter(edge => data.nodes.get(edge.to)?.kind === "mission" && data.nodes.get(edge.from)?.kind === "project");
  const lanes = new Map(direct.map((edge, i) => [edge, (i + 1) / (direct.length + 1)]));
  const height = Math.max(...columns.map(rows => rows.length)) * 112 + 64;
  const points = columns.flatMap((rows, column) => rows.map((row, i) => ({
    row, x: 2 + column * 36, y: 32 + height / 2 + (i - (rows.length - 1) / 2) * 112,
  })));
  const byId = new Map(points.map(point => [point.row.id, point]));
  return <div className="portfolio-graph" style={{ height }}>
    <svg aria-hidden="true" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
      {edges.map(edge => {
        const { from, to, primary } = edge;
        const a = byId.get(to);
        const b = byId.get(from);
        if (!a || !b) return null;
        const x = a.x + 24;
        const lane = lanes.get(edge);
        const route = lane
          ? `H${28 + lane * 8} V${8 + lane * 48} H${72 - lane * 8} V${b.y} H${b.x}`
          : `C${x + 6} ${a.y} ${x + 6} ${b.y} ${b.x} ${b.y}`;
        return <path key={from + "/" + to} d={`M${x} ${a.y} ${route}`} vectorEffect="non-scaling-stroke"
          strokeDasharray={primary ? undefined : "6 4"} />;
      })}
    </svg>
    {points.map(({ row, x, y }) => <div key={row.id} style={{ left: `${x}%`, top: y }}>
      <Node row={row} interaction={interaction} />
    </div>)}
  </div>;
}

export function PortfolioView({ interaction, mode, strategy, tools }: {
  interaction: Interaction; mode: Mode; strategy: Strategy; tools: ReactNode;
}) {
  const { t } = useI18n();
  const { data } = interaction;
  const [secondary, expand] = useState(false);
  const { selected } = data;
  const other = data.edges.some(edge => !edge.primary);
  const edges = data.edges.filter(edge => edge.primary || secondary);
  const hasRecords = data.records.length > 0;
  const showWork = data.visible.has("projects") && strategy.view === "current" && strategy.work.length > 0;
  const showExceptions = data.visible.has("exceptions") && strategy.exceptions.length > 0;
  return <section className="wall-panel strategy-panel portfolio-view">
    <header className="strategy-heading">
      <h2>{t(`wall.strategy.${strategy.view}`)}</h2>{tools}
      {other && <button className="btn" type="button" aria-pressed={secondary} onClick={() => { expand(!secondary); }}>
        {t("wall.portfolio.other")}
      </button>}
      {data.visible.has("goals") && strategy.coverage.measurements !== "ready" &&
        <span>{t(strategy.coverage.measurements === "partial" ? "wall.strategy.partial" : "wall.strategy.missing")}</span>}
      {Object.keys(kinds).map(key => {
        const panel = key as keyof typeof kinds;
        return data.visible.has(panel) && strategy.coverage[panel] === "unavailable" &&
          <span key={key}>{t(`wall.strategy.${panel}`)} · {t("wall.strategy.unavailable")}</span>;
      })}
    </header>
    <div className="portfolio-body">
      {hasRecords && <div className="portfolio-map" role="region" aria-label={t(`wall.portfolio.${mode}`)} tabIndex={0}>
        {mode === "graph" ? <Graph interaction={interaction} secondary={secondary} /> : <Hierarchy interaction={interaction} />}
      </div>}
      <aside className="strategy-list" tabIndex={0}>
        {!hasRecords && !showWork && !showExceptions && <p>{t("wall.strategy.empty")}</p>}
        {hasRecords && !selected && <p>{t("wall.portfolio.hint")}</p>}
        {selected && <Objective key={selected.id} row={selected} strategy={strategy}
          readings={strategy.measurements.filter(row => row.goal === selected.id)} rules={new Map(strategy.rules.map(rule => [rule.id, rule]))} />}
        {[true, false].map(primary => {
          const rows = edges.filter(edge => edge.primary === primary);
          return rows.length > 0 && <div className="portfolio-links" key={String(primary)}>
            <h3>{t(primary ? "wall.portfolio.primary" : "wall.portfolio.other")}</h3>
            {rows.map(({ from, to }) => <p key={from + "/" + to}>
              <b>{data.nodes.get(from)?.title}</b> · {t("wall.portfolio.to")} · {data.nodes.get(to)?.title}
            </p>)}
          </div>;
        })}
        {selected && <RelatedSessions data={data} />}
        {showWork && <Work strategy={strategy} />}
        {showExceptions && <section>
          <h3>{t("wall.strategy.exceptions")}</h3>
          <Exceptions strategy={strategy} />
        </section>}
      </aside>
    </div>
  </section>;
}
