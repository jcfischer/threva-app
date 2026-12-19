import type { DeskView } from "@desk/types";
import type { Entry } from "./order";

type Order = NonNullable<DeskView["dayOff"]>;
type Reference = Order["primary"][number];

export interface DayRow {
  k: string;
  title: string;
  reason: Reference["reason"];
  inspect: boolean;
  proposed: boolean;
}

export interface DayOrder {
  date: string;
  primary: DayRow[];
  setAside: DayRow[];
}

export function dayOrder(view: DeskView, pin: string | null): DayOrder | undefined {
  const order = view.dayOff;
  if (!order || order.date !== view.myDay?.date || view.myDay.phase === "closed") return;
  const proposed = view.myDay.phase === "proposed";
  const items = new Map(view.items.map(item => [item.key, item]));
  const grouped = new Set(view.mailRound?.mails.map(mail => mail.key));
  const seen = new Set<string>();
  const rows = (refs: Reference[]) => refs.flatMap((ref): DayRow[] => {
    const k = ref.kind === "task" ? `d:${ref.id}` : `i:${ref.key}`;
    const item = ref.kind === "item" ? items.get(ref.key) : undefined;
    if (item?.lane === "development") return [];
    if (ref.reason === "unclassified" && item?.kind === "mail" && grouped.has(item.key) && !item.interrupt?.reason) return [];
    const title = ref.kind === "task" ? ref.title : item?.title;
    if (title === undefined || seen.has(k)) return [];
    seen.add(k);
    const urgent = item?.urgency === "now" || (item?.interrupt?.reason && item.interrupt.delivery !== "held");
    const reason = urgent && ref.reason === "stale" ? "urgent" : ref.reason;
    return [{ k, title, reason: pin === k ? "pinned" : reason, inspect: ref.kind === "task" && !ref.inPlan, proposed: proposed && ref.kind === "task" && ref.inPlan }];
  });
  const primary = rows(order.primary);
  const deferred = rows(order.setAside);
  const canWait = (row: DayRow) => row.reason === "routine" || row.reason === "stale";
  primary.push(...deferred.filter(row => !canWait(row)));
  const setAside = deferred.filter(canWait);
  const pinned = primary.find(row => row.k === pin);
  if (pinned) return { date: order.date, primary: [pinned, ...primary.filter(row => row !== pinned)], setAside };
  return { date: order.date, primary, setAside };
}

export function orderCards(queue: Entry[], order: DayOrder, all: boolean): Entry[] {
  const cards = new Map(queue.map(entry => [entry.k, entry]));
  const proposal = queue.find(entry => entry.type === "proposal");
  const take = (row: DayRow) => {
    const key = proposal && row.proposed ? proposal.k : row.k;
    const entry = cards.get(key);
    cards.delete(key);
    return entry ? [entry] : [];
  };
  const primary = order.primary.flatMap(take);
  const setAside = order.setAside.flatMap(row => row.proposed ? [] : take(row));
  const remaining = [...cards.values()];
  return [...primary, ...remaining.filter(entry => entry.type !== "close"), ...(all ? setAside : []), ...remaining.filter(entry => entry.type === "close")];
}
