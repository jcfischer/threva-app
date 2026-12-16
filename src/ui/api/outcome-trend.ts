import type { OutcomeCounterevidence, OutcomeMaturity, OutcomeOpening, OutcomeOpeningScore, OutcomeTrendWorkspace } from "@the-metafactory/cortex/desk-api";
import type { RequestId } from "./request-id";
import { arrayOf, checkedResult, id, oneOf, optional, time } from "./validation";
import { shape } from "./wall-strategy";

export type { OutcomeTrendRequest, OutcomeTrendWorkspace } from "@the-metafactory/cortex/desk-api";

export const issueRepository = /[A-Za-z0-9][A-Za-z\-0-9]{0,38}\/(?!\.{1,2}$)[A-Za-z\-0-9_.]{1,100}/;
export const scores = { helped: true, missed: true, unknown: true } as const satisfies Record<OutcomeOpeningScore, true>;
const maturities = { provisional: true, advanced: true } as const satisfies Record<OutcomeMaturity, true>;
type Trend = OutcomeTrendWorkspace["trend"];

const date = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const instant = (value: unknown) => time(value) && value <= 8640000000000000;
const count = (value: unknown) => value === null || time(value);
const bool = (value: unknown) => typeof value === "boolean";
const opening = shape<OutcomeOpening>({
  id, at: instant, score: oneOf(scores), upkeepMinutes: count, unsupportedClaim: bool,
});
const issue = shape<OutcomeCounterevidence>({
  repository: value => typeof value === "string" && issueRepository.exec(value)?.[0] === value,
  number: value => time(value) && value > 0, day: date, at: instant,
});
const proposal = shape<NonNullable<Trend["proposal"]>>({ id, target: oneOf(maturities) });
const trend = shape<Trend>({
  outcome: value => value === "situational-awareness", goal: value => value === "G11",
  maturity: oneOf(maturities), openings: arrayOf(opening), counterevidence: arrayOf(issue),
  helped: count, missed: count, unknown: count, upkeepMinutes: count,
  proposal: value => value === null || proposal(value),
});
const workspace = shape<OutcomeTrendWorkspace>({
  version: value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value),
  day: date, dayStartedAt: instant, canRecord: bool, trend,
  receipt: optional(shape({ requestId: id, replayed: bool })),
});

export function outcomeTrendResult(value: unknown, requestId?: RequestId) {
  const result = checkedResult(value, (data): data is OutcomeTrendWorkspace => workspace(data) &&
    (requestId === undefined ? data.receipt === undefined : data.receipt?.requestId === requestId));
  return !result.ok && result.status === 200 ? { ...result, status: 0 } : result;
}
