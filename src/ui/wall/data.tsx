import type { DeskClient } from "@desk/client";
import { useI18n } from "../i18n";
import { useWallData } from "./use-wall-data";

const SOURCES = ["desk", "studio", "myDay"] as const;

export function WallData({ client }: { client: DeskClient }) {
  const { t, time } = useI18n();
  const data = useWallData(client);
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
