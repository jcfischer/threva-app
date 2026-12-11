import { useI18n } from "../i18n";
import type { useWallData } from "./use-wall-data";

export function WallNow({ myDay }: { myDay: ReturnType<typeof useWallData>["myDay"] }) {
  const { t } = useI18n();
  if (myDay.status !== "ready") {
    return <p className="wall-now-state">{t(myDay.status === "checking" ? "wall.now.checking" : "wall.now.offline")}</p>;
  }

  const { selection } = myDay.data.work;
  if (selection.kind === "automatic") {
    return <p className="wall-now-state">{t("wall.now.empty")}</p>;
  }

  const current = selection.kind === "manual"
    ? myDay.data.items?.find(item => item.task.id === selection.id)
    : undefined;
  if (!current) return <p className="wall-now-state">{t("wall.now.unavailable")}</p>;

  const context = [current.areaTitle, ...current.path].filter(Boolean).join(" · ");
  return <>
    <h3 className="wall-now-title">{current.task.title}</h3>
    {context && <p className="wall-now-context">{context}</p>}
  </>;
}
