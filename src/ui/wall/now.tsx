import { WallLink } from "./item-link";
import { useI18n } from "../i18n";
import type { useWallData } from "./use-wall-data";

export function WallNow({ myDay }: { myDay: ReturnType<typeof useWallData>["myDay"] }) {
  const { t } = useI18n();
  if (myDay.status !== "ready") {
    return <p className="wall-now-state">{t(myDay.status === "checking" ? "wall.now.checking" : "wall.now.offline")}</p>;
  }

  const { items, now: { next }, work: { selection } } = myDay.data;
  const automatic = selection.kind === "automatic";
  const suggested = automatic && next.kind !== "none" ? next : null;
  const current = selection.kind === "manual"
    ? items.find(item => item.task.id === selection.id)
    : suggested?.item;
  if (!current) {
    return <p className="wall-now-state">{t(automatic ? "wall.now.empty" : "wall.now.unavailable")}</p>;
  }

  const context = [current.areaTitle, ...current.path].filter(Boolean).join(" · ");
  return <>
    {suggested && <p className="wall-now-state">{t("wall.now.suggested")}</p>}
    <h3 className="wall-now-title"><WallLink view="task" id={current.task.id}>{current.task.title}</WallLink></h3>
    {context && <p className="wall-now-context">{context}</p>}
    {suggested?.kind === "unverified" && <p className="wall-now-state">{t("wall.now.calendarUnknown")}</p>}
  </>;
}
