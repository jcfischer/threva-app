import { useId, useMemo, useRef } from "react";
import type { MyDayOutline, OutlineRow } from "@desk/types";
import { useI18n } from "../i18n";
import { SourceMark } from "../source-mark";
import { rowState, rowTime } from "./time";

const reasonKeys = {
  manual: "everything.priorityManual",
  due: "everything.priorityDue",
  focus: "everything.priorityFocus",
  balance: "everything.priorityBalance",
} as const;

function fold(value: string, locale: string) {
  return value.normalize().toLocaleLowerCase(locale);
}

function openTasks(day: MyDayOutline, locale: string) {
  const projects = new Map(day.studioProjects?.map(project => [project.id, project.state]));
  const unavailable = new Set(day.studioStatus === "unavailable" ? day.studioTasks?.map(task => task.id) : []);
  const handoffs = new Map(Object.entries(day.handoffs ?? {}));
  const tasks = new Map<string, { row: OutlineRow; path: string; text: string; handoff?: NonNullable<MyDayOutline["handoffs"]>[string] }>();
  function visit(row: OutlineRow, path: string) {
    if (unavailable.has(row.id)) return;
    if (projects.has(row.id) ? projects.get(row.id) !== "active" : rowState(row, day.date).state !== "open") return;
    if (row.children.length) {
      for (const child of row.children) visit(child, `${path} › ${row.title}`);
    } else if (!projects.has(row.id) && !tasks.has(row.id)) {
      tasks.set(row.id, { row, path, handoff: handoffs.get(row.id), text: fold(row.title + " " + path, locale) });
    }
  }
  for (const area of day.outline.children) {
    for (const child of area.children) visit(child, area.title);
  }
  return [...tasks.values()];
}

export function OpenTasks({ day, stale, byPriority, onOrder, query, onQuery, onOpen }: {
  day: MyDayOutline;
  stale: boolean;
  byPriority: boolean;
  onOrder: (byPriority: boolean) => void;
  query: string;
  onQuery: (value: string) => void;
  onOpen: (id: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const i18n = useI18n();
  const { t, tn, locale } = i18n;
  const tasks = useMemo(() => openTasks(day, locale), [day, locale]);
  const priority = !stale && day.priority?.date === day.date && day.priority.revision === day.revision ? day.priority : undefined;
  const ranks = useMemo(() => byPriority && priority
    ? new Map(priority.items.map(({ id, reason }, index) => [id, { reason, index }]))
    : null, [byPriority, priority]);
  const ordered = useMemo(() => {
    if (!ranks) return tasks;
    const position = (id: string) => ranks.get(id)?.index ?? Number.MAX_SAFE_INTEGER;
    return [...tasks].sort((a, b) => position(a.row.id) - position(b.row.id));
  }, [tasks, ranks]);
  const words = fold(query, locale).split(/\s+/).filter(Boolean);
  const matches = words.length ? ordered.filter(({ text }) => words.every(word => text.includes(word))) : ordered;
  const missing = day.studioStatus === "unavailable" || day.studioProjects?.some(project => project.state === null);
  const personal = matches.filter(task => task.handoff?.state !== "working");
  const delegated = matches.filter(task => task.handoff?.state === "working");
  function renderTask({ row, path, handoff }: typeof matches[number]) {
    const reason = ranks?.get(row.id)?.reason;
    const time = rowTime(row, day.date, i18n);
    return <button key={row.id} type="button" className="open-task" data-open-task={row.id} onClick={() => { onOpen(row.id); }}>
      <span>{row.title}{row.external && <SourceMark external={row.external} />}</span>
      <span className="faint">{path}</span>
      {ranks && <span className="faint">{t(reason ? reasonKeys[reason] : "everything.unranked")}</span>}
      {handoff?.state === "ready" && <strong>{t("everything.review")}</strong>}
      {handoff?.state === "failed" && <strong className="outline-warning">{t("everything.failed")}</strong>}
      {handoff && (handoff.state === "ready" || handoff.state === "failed" || handoff.state === "working") && <span>{handoff.line}</span>}
      {time.margin && <span className={time.warning ? "outline-warning" : "faint"}>{time.margin}</span>}
    </button>;
  }
  return <div className="cur">
    <h2>{t("everything.tasks")}{!stale && !missing && ` · ${tn("everything.openCount", tasks.length)}`}</h2>
    {missing && <p role="alert">{t("everything.partial")}</p>}
    <div className="seg task-order" role="group" aria-label={t("everything.taskOrder")}>
      <button type="button" aria-pressed={!!ranks} disabled={!priority} onClick={() => { onOrder(true); }}>{t("everything.priority")}</button>
      <button type="button" aria-pressed={!ranks} onClick={() => { onOrder(false); }}>{t("everything.outlineOrder")}</button>
    </div>
    {!priority && <p className="faint">{t("everything.priorityMissing")}</p>}
    {ranks && priority?.coverage === "partial" && <p role="alert">{t("everything.priorityPartial")}</p>}
    <label htmlFor={id}>{t("everything.filter")}</label>
    <div className="row task-filter">
      <input ref={field} id={id} type="search" autoComplete="off" value={query} onInput={event => { onQuery(event.currentTarget.value); }} />
      {query && <button type="button" className="btn quiet" onClick={() => { onQuery(""); field.current?.focus(); }}>{t("everything.clear")}</button>}
    </div>
    <div role="status">{words.length
      ? matches.length ? tn("everything.matches", matches.length) : t("everything.noMatches")
      : !stale && !missing && !tasks.length && t("everything.noTasks")}</div>
    {personal.map(renderTask)}
    {delegated.length > 0 && <section className="delegated-tasks" aria-label={t("footer.delegated")}>
      <h3>{t("footer.delegated")}</h3>
      {delegated.map(renderTask)}
    </section>}
  </div>;
}
