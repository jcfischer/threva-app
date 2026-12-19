import type { AttentionFrame as Frame, AttentionRequest, AttentionResponse as AttentionReply } from "@the-metafactory/cortex/desk-api";
import { arrayOf, checkedResult, oneOf, time } from "./validation";
import { shape, text } from "./wall-strategy";

export type { AttentionReply, AttentionRequest, Frame };

const phase = oneOf({ personal: true, work: true });

export function validZone(value: unknown): value is string {
  if (!text(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

export const isFrame = shape<Frame>({
  phase, until: value => time(value) && value <= 8640000000000000, timeZone: validZone,
  held: arrayOf(shape({ key: text, reason: phase })),
  commitments: arrayOf(text),
  shares: arrayOf(shape({ title: text, weight: value => typeof value === "number" && value >= 0 && value <= 100 })),
  gaps: arrayOf(text),
});

const isReply = shape<AttentionReply>({
  frame: isFrame, version: text, confirmed: value => typeof value === "boolean",
});

export function attentionResult(value: unknown, request: AttentionRequest) {
  return checkedResult(value, (data): data is AttentionReply => isReply(data) &&
    data.confirmed === (request.version !== undefined) &&
    data.frame.phase === request.phase && data.frame.until === request.until);
}
