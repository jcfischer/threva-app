import type { DeskView } from "@desk/types";
import { isMailItem } from "../queue/order";

export function mailHealth(view: DeskView) {
  const failed = new Set(view.sources?.filter(source => !source.ok).map(source => source.id));
  const unavailable = new Set(view.mailRound?.unavailable.mail);
  const saved = new Set<string>();
  for (const item of view.items) {
    if (!isMailItem(item)) continue;
    if (item.freshness === "stale") saved.add(item.source);
    if ((!view.mailRound && failed.has(item.source)) || item.freshness === "unavailable" || item.freshness === "stale") unavailable.add(item.source);
  }
  return {
    problems: [...unavailable].map(source => ({ source, cached: saved.has(source) })),
    unknown: !view.mailRound && failed.size > 0 && unavailable.size === 0,
  };
}
