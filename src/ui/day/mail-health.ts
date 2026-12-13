import type { DeskView } from "@desk/types";
import { isMailItem } from "../queue/order";

export function mailProblems(view: DeskView) {
  const failed = new Set(view.mailRound?.unavailable.mail);
  const mail = view.items.filter(isMailItem);
  const known = new Set(mail.map(item => item.source));
  for (const source of view.sources ?? []) {
    if (!source.ok && (known.has(source.id) || source.id === "mail" || source.id.startsWith("mail-") || source.id.endsWith("-mail"))) {
      failed.add(source.id);
    }
  }
  const saved = new Set<string>();
  for (const item of mail) {
    if (item.freshness === "stale") saved.add(item.source);
    if (item.freshness === "unavailable" || item.freshness === "stale") failed.add(item.source);
  }
  return [...failed].map(source => ({ source, cached: saved.has(source) }));
}
