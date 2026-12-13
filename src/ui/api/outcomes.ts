import type { DeskApiRouteTypes, OutcomeReview, StrategyOutcome } from "@the-metafactory/cortex/desk-api";
import type { Fetch, Result } from "./client";
import type { RequestId } from "./request-id";
import { arrayOf, oneOf, optional, time } from "./validation";
import { shape } from "./wall-strategy";

const path = "/api/desk/portfolio/outcomes";
type Route = DeskApiRouteTypes[`POST ${typeof path}`];
type Input = Route["request"];
type Snapshot = Route["response"];
interface Write { input: Input; id: RequestId }
const line = (limit: number) => (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= limit;
const slug = (v: unknown) => typeof v === "string" && v.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
const minutes = (v: unknown) => v === null || time(v) && v <= 1440;
const outcome = shape<StrategyOutcome>({
  id: slug, goal: v => typeof v === "string" && /^G[0-9]{1,127}$/.test(v),
  title: line(120), trial: line(500), criterion: line(500), provisional: v => v === true,
});
export const results = { helped: true, mixed: true, missed: true } as const;
const evidence = shape<OutcomeReview>({
  outcome: slug, at: v => time(v) && v <= 8640000000000000, result: oneOf(results),
  note: line(1000), savedMinutes: minutes, upkeepMinutes: minutes,
});
const snapshot = shape<Snapshot>({
  version: v => typeof v === "string" && /^[0-9a-f]{64}$/.test(v),
  outcomes: arrayOf(outcome), reviews: arrayOf(evidence),
  receipt: optional(shape({ requestId: line(36), replayed: v => typeof v === "boolean" })),
});

function consistent(data: Snapshot, write?: Write) {
  const byId = new Map(data.outcomes.map(row => [row.id, row]));
  if (byId.size !== data.outcomes.length || data.reviews.length > 100 ||
      data.reviews.some(row => !byId.has(row.outcome))) return false;
  if (!write) return !data.receipt;
  if (data.receipt?.requestId !== write.id) return false;
  const { action } = write.input;
  if (action.kind === "add") return action.outcomes.every(row => {
    const saved = byId.get(row.id);
    return saved && saved.goal === row.goal && saved.title === row.title &&
      saved.trial === row.trial && saved.criterion === row.criterion;
  });
  const saved = data.reviews.at(0);
  const proposed = action.review;
  return byId.has(proposed.outcome) && (data.receipt.replayed || !!saved &&
    saved.outcome === proposed.outcome && saved.result === proposed.result && saved.note === proposed.note &&
    saved.savedMinutes === proposed.savedMinutes && saved.upkeepMinutes === proposed.upkeepMinutes);
}

export function outcomesClient(send: Fetch) {
  async function request(write?: Write): Promise<Result<Snapshot>> {
    try {
      const response = await send(path, {
        mode: "same-origin", cache: "no-store", redirect: "error",
        ...(write ? { method: "POST", headers: { "content-type": "application/json", "X-Request-Id": write.id },
          body: JSON.stringify(write.input) } : { method: "GET" }),
      });
      if (!response.ok) return { ok: false, status: response.status, message: null };
      const data: unknown = await response.json();
      if (snapshot(data) && consistent(data, write)) return { ok: true, data };
    } catch (error) {
      if (!(error instanceof Error)) throw error;
    }
    return { ok: false, status: 0, message: null };
  }
  return { read: () => request(), submit: (input: Input, id: RequestId) => request({ input, id }) };
}
