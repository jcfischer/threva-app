import type { MyDayOutline, OutlineRow } from "@desk/types";
import { useI18n } from "../i18n";
import { SourceMark } from "../source-mark";
import { rowState, rowTime } from "./time";

function openTasks(day: MyDayOutline) {
  const projects = new Map(day.studioProjects?.map(project => [project.id, project.state]));
  const unavailable = new Set(day.studioStatus === "unavailable" ? day.studioTasks?.map(task => task.id) : []);
  const tasks = new Map<string, { row: OutlineRow; path: string }>();
  function visit(row: OutlineRow, path: string) {
    if (unavailable.has(row.id)) return;
    if (projects.has(row.id) ? projects.get(row.id) !== "active" : rowState(row, day.date).state !== "open") return;
    if (row.children.length) {
      for (const child of row.children) visit(child, `${path} › ${row.title}`);
    } else if (!projects.has(row.id) && !tasks.has(row.id)) {
      tasks.set(row.id, { row, path });
    }
  }
  for (const area of day.outline.children) {
    for (const child of area.children) visit(child, area.title);
  }
  return [...tasks.values()];
}

export function OpenTasks({ day, stale, onOpen }: { day: MyDayOutline; stale: boolean; onOpen: (id: string) => void }) {
  const i18n = useI18n();
  const { t, tn } = i18n;
  const tasks = openTasks(day);
  const missing = day.studioStatus === "unavailable" || day.studioProjects?.some(project => project.state === null);
  return <div className="cur">
    <h2>{t("everything.tasks")}{!stale && !missing && ` · ${tn("everything.openCount", tasks.length)}`}</h2>
    {missing && <p role="alert">{t("everything.partial")}</p>}
    {!stale && !missing && !tasks.length && <p>{t("everything.noTasks")}</p>}
    {tasks.map(({ row, path }) => {
      const time = rowTime(row, day.date, i18n);
      return <button key={row.id} type="button" className="open-task" data-open-task={row.id} onClick={() => { onOpen(row.id); }}>
        <span>{row.title}{row.external && <SourceMark external={row.external} />}</span>
        <span className="faint">{path}</span>
        {time.margin && <span className={time.warning ? "outline-warning" : "faint"}>{time.margin}</span>}
      </button>;
    })}
  </div>;
}
