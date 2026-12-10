import type { DeskAction, DeskItem, StudioProposal } from "@desk/types";

export const OUTCOMES = ["archive", "attach", "draft", "ask"] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type MoveTarget = "archive" | "junk" | "trash";
export type InviteReply = "accept" | "decline";

export const MAIL_ACTIONS = ["mail.spam", "mail.trash", "invite.accept", "invite.decline"] as const;
export type MailAction = (typeof MAIL_ACTIONS)[number];
export const MAIL_ACTION_DOES: Record<MailAction, { move: MoveTarget } | { invite: InviteReply }> = {
  "mail.spam": { move: "junk" },
  "mail.trash": { move: "trash" },
  "invite.accept": { invite: "accept" },
  "invite.decline": { invite: "decline" },
};

export const SENDER_MOVES = ["mail.unimportant", "mail.unsubscribe", "mail.unsubscribe.page", "mail.unsubscribe.rule", "mail.trust", "mail.report"] as const;
export type SenderMove = (typeof SENDER_MOVES)[number];
export type SenderRequestMove = Exclude<SenderMove, "mail.unsubscribe.page">;
const SENDER_REQUEST: Record<SenderRequestMove, string> = {
  "mail.unimportant": "unimportant",
  "mail.unsubscribe": "unsubscribe",
  "mail.unsubscribe.rule": "unsubscribe.rule",
  "mail.trust": "not-phishing",
  "mail.report": "report",
};
export const CONFIRMED_MOVES: ReadonlySet<SenderMove> = new Set<SenderMove>(["mail.trust", "mail.unsubscribe"]);

export const HAND_TO_ASSISTANT = "mail.assistant";

export const HANDOFF_ACTIONS = ["assistant.approve", "assistant.edit", "assistant.discard", "assistant.retry"] as const;
export type HandoffAction = (typeof HANDOFF_ACTIONS)[number];
export type HandoffOp = Exclude<HandoffAction, "assistant.edit">;

export const WAITING_ACTIONS = ["waiting.snooze", "waiting.done"] as const;
export type WaitingAction = (typeof WAITING_ACTIONS)[number];

export function wiredActions<T extends string>(item: DeskItem, ids: readonly T[]): T[] {
  const listed = [...item.actions, ...(item.more ?? [])];
  return ids.filter((id) => listed.some((a) => a.id === id && a.wired));
}

export function listedAction(item: DeskItem, id: string): DeskAction | undefined {
  return [...item.actions, ...(item.more ?? [])].find((a) => a.id === id && a.wired);
}

export const SNOOZE_TIMES = ["later", "tomorrow", "next-week"] as const;
export type SnoozeTime = (typeof SNOOZE_TIMES)[number];

export function proposedThread(proposal: StudioProposal): StudioProposal["threads"][number] | null {
  return proposal.thread ? (proposal.threads.find((th) => th.slug === proposal.thread) ?? null) : null;
}

export const requests = {
  move: (key: string, target: MoveTarget) => ({ action: "move", key, target }),
  sender: (key: string, move: SenderRequestMove) => ({ action: SENDER_REQUEST[move], key }),
  trustUndo: (trust: string) => ({ action: "not-phishing.undo", trust }),
  block: (move: string) => ({ action: "block", move }),
  waiting: (key: string, action: WaitingAction) => ({ action, key }),
  propose: (key: string) => ({ action: "studio.propose", key }),
  draft: (key: string, body: string) => ({ action: "draft", key, body }),
  snooze: (key: string, kind: SnoozeTime) => ({ action: "snooze", key, until: { kind } }),
  rule: (proposal: string, op: "approve" | "later" | "never") => ({ op, proposal }),
  handoff: (key: string, op: HandoffOp) => ({ action: op, key }),
};

export function isRuleOffer(item: DeskItem): boolean {
  return item.kind === "mail-rule" && item.actions.some((a) => a.id === "mailrule.approve");
}
