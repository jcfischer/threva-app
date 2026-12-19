import type { FollowRequest, FollowPreview, FollowReceipt } from "@the-metafactory/cortex/desk-api";
import { validZone } from "./attention";
import { arrayOf, checkedResult, oneOf, optional, time } from "./validation";
import { date, shape, text } from "./wall-strategy";

export type { FollowRequest, FollowPreview, FollowReceipt };
export type FollowAnswer = { preview: FollowPreview } | { receipt: FollowReceipt };

const instant = (value: unknown) => time(value) && value <= 8640000000000000;
const bool = (value: unknown) => typeof value === "boolean";
const uuid = (value: unknown) => text(value) && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const preview = shape<{ preview: FollowPreview }>({
  preview: shape<FollowPreview>({
    version: value => text(value) && /^[a-f0-9]{64}$/.test(value), title: text, dueDate: optional(date),
    checkAt: instant, timeZone: validZone, destination: value => value === "inbox",
    authority: value => value === "my-day", existing: bool,
  }),
});
const fields = shape<FollowReceipt>({
  requestId: uuid, conversationId: uuid, taskId: optional(text), verifiedAt: optional(instant), checkAt: instant,
  status: oneOf({ created: true, existing: true, pending: true, unknown: true }), due: bool,
});

export function validReceipt(value: unknown): value is FollowReceipt {
  if (!fields(value)) return false;
  return value.status === "created" || value.status === "existing"
    ? value.verifiedAt !== undefined && !!value.taskId && !value.due
    : value.verifiedAt === undefined;
}

const confirmation = shape<{ receipt: FollowReceipt }>({ receipt: validReceipt });
const listing = shape<{ receipts: FollowReceipt[] }>({ receipts: arrayOf(validReceipt) });

export function receiptsResult(result: unknown) {
  return checkedResult(result, listing);
}

export function matchesReceipt(row: FollowReceipt, input: Pick<FollowRequest, "checkAt" | "conversationId">, requestId: string) {
  return row.requestId === requestId && row.conversationId === input.conversationId && row.checkAt === input.checkAt;
}

export function followResult(result: unknown, input: FollowRequest, requestId: string) {
  return checkedResult(result, (value): value is FollowAnswer => input.version === undefined
    ? preview(value) && value.preview.checkAt === input.checkAt
    : confirmation(value) && matchesReceipt(value.receipt, input, requestId));
}
