import { useI18n } from "../i18n";
import type { WallReadings } from "./use-wall-data";

const SOURCES = ["desk", "studio", "myDay"] as const;

export function WallData({ data }: { data: WallReadings }) {
  const { t, time } = useI18n();
  return <div>
    {SOURCES.map(source => {
      const read = data[source];
      const vars = { source: t(`wall.source.${source}`) };
      return <p className="wall-status" role="status" data-wall-source={source} data-state={read.status} key={source}>
        {read.status === "ready"
          ? t("wall.source.ready", { ...vars, time: time(new Date(read.lastSuccess)) })
          : t(`wall.source.${read.status}`, vars)}
      </p>;
    })}
  </div>;
}
