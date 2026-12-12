import { type ReactNode, useState } from "react";
import type { WallSnapshot } from "@desk/wall";
import { useI18n } from "../i18n";
import { RunDetails, RunDisclosure, useRunTitle } from "./live-detail";
import { LiveOverview } from "./live-overview";
import { usePlacement } from "./use-placement";

type Data = WallSnapshot["operational"];
type Source = keyof Data["coverage"];
type Task = NonNullable<Data["now"]>;

function Panel({ name, data, sources, children }: {
  name: "needs" | "now" | "next";
  data: Data;
  sources: Source[];
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const problems = sources.filter(key => data.coverage[key] !== "ready");
  return <section className="wall-panel" aria-labelledby={`wall-${name}`}>
    <h2 id={`wall-${name}`}>{t(`wall.panel.${name}`)}</h2>
    {problems.map(key => <p className="wall-panel-note" role="status" data-state={data.coverage[key]} key={key}>
      {t(data.coverage[key] === "partial" ? "wall.source.partial" : "wall.source.unavailable", { source: t(`wall.source.${key}`) })}
    </p>)}
    {children ?? (problems.length === 0 && <p className="wall-panel-note">
      {t(name === "needs" ? "wall.attention.empty" : name === "now" ? "wall.now.empty" : "wall.schedule.empty")}
    </p>)}
  </section>;
}

function Preview<T>({ rows, className, render }: {
  rows: readonly T[];
  className: string;
  render: (row: T) => ReactNode;
}) {
  const { t } = useI18n();
  const [expanded, expand] = useState(false);
  const count = rows.length - 3;
  const visible = expanded ? rows : rows.slice(0, 3);
  return <>
    <ul className={className} data-expanded={expanded}>{visible.map(render)}</ul>
    {count > 0 && <button className="btn wall-panel-note" type="button" aria-expanded={expanded}
      onClick={() => { expand(!expanded); }}>
      {expanded ? t("wall.attention.less") : t("wall.attention.more", { count })}
    </button>}
  </>;
}

function TaskDetails({ task }: { task: Pick<Task, "context" | "dueDate"> }) {
  const { t } = useI18n();
  return <div className="wall-now-context">
    <p>{task.context.join(" · ") || t("link.task")}</p>
    {task.dueDate && <p>{t("wall.task.due", { date: task.dueDate })}</p>}
  </div>;
}

function Schedule({ data }: { data: Data }) {
  const { t, time, date, locale } = useI18n();
  return <Panel name="next" data={data} sources={["calendar", "myDay"]}>
    {data.comingUp.length ? <Preview className="wall-next-list" rows={data.comingUp} render={row => {
      const meeting = row.kind === "meeting";
      const label = meeting ? t("meeting.span", { from: time(new Date(row.start)), to: time(new Date(row.end)) }) : t("link.task");
      return <li className="wall-next-row" key={row.id}>
        <RunDisclosure summary={<span className="wall-next-content">
          <span className="wall-next-time">{meeting ? t("wall.next.datedSpan", { date: date(new Date(row.start)), span: label }) : label}</span>
          <strong className="wall-next-title">{row.title}</strong>
        </span>}>
          {meeting ? <p>{new Date(row.start).toLocaleString(locale)} – {new Date(row.end).toLocaleString(locale)}</p>
            : <TaskDetails task={row} />}
        </RunDisclosure>
      </li>;
    }} /> : null}
  </Panel>;
}

function Attention({ data }: { data: Data }) {
  const { t } = useI18n();
  const title = useRunTitle();
  const runs = new Map(data.liveWork?.runs.map(run => [run.id, run]));
  return <Panel name="needs" data={data} sources={["desk", "studio", "live"]}>
    {data.needsYou.length ? <Preview className="wall-attention" rows={data.needsYou} render={row => {
      const run = row.kind === "run" && runs.get(row.id);
      return <li key={row.id}>
        {run && data.liveWork ? <RunDisclosure summary={title(run)}><RunDetails run={run} observedAt={data.liveWork.observedAt} /></RunDisclosure>
          : row.kind !== "run" && <RunDisclosure summary={row.title}><p>{t(`wall.kind.${row.kind}`)}</p></RunDisclosure>}
      </li>;
    }} /> : null}
  </Panel>;
}

interface Props {
  id: WallSnapshot["panels"][number]["id"];
  snapshot: WallSnapshot;
  exploring: boolean;
  navigate: (exploring: boolean) => void;
}

function Live({ snapshot: { operational }, exploring, navigate }: Props) {
  const placement = usePlacement(operational.placement);
  return <LiveOverview snapshot={operational.liveWork} placement={placement} exploring={exploring} navigate={navigate} />;
}

export function OperationalPanel(props: Props) {
  const { t } = useI18n();
  const { id, snapshot: { operational: data } } = props;
  const { now } = data;
  switch (id) {
    case "needs-you": return <Attention data={data} />;
    case "coming-up": return <Schedule data={data} />;
    case "live-work": return <Live {...props} />;
    case "now": return <Panel name="now" data={data} sources={["myDay"]}>
      {now && <>
        <p className="wall-now-state">{t(now.selection === "manual" ? "wall.now.manual" : "wall.now.suggested")}</p>
        <RunDisclosure key={now.id} summary={<strong className="wall-now-title">{now.title}</strong>}><TaskDetails task={now} /></RunDisclosure>
        {now.selection === "unverified" && <p className="wall-now-state">{t("wall.now.calendarUnknown")}</p>}
      </>}
    </Panel>;
    default: return null;
  }
}
