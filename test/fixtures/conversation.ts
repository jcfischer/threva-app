import type { ConversationDetail, ConversationEntry, ConversationMeta } from "@desk/types";

export const CONVERSATION_ID = "c-1";

export const meta = (extra: Partial<ConversationMeta> = {}): ConversationMeta => ({
  id: CONVERSATION_ID,
  stack: "default",
  title: "Is the workshop done?",
  links: [],
  policy: "local",
  state: "current",
  pinned: false,
  activity: { lastAt: "2026-12-10T08:00:00Z", status: "idle" },
  origin: { kind: "web" },
  ...extra,
});

export const detail = (extra: Partial<ConversationMeta> = {}, pending: ConversationDetail["pending"] = []): ConversationDetail => ({
  conversation: meta(extra),
  models: { cloud: [], chosen: null, using: null },
  sources: [],
  draft: "",
  pending,
  studio: null,
});

export const said = (id: string, text: string): ConversationEntry => ({ id, kind: "message", role: "user", text });
export const answered = (id: string, text: string): ConversationEntry => ({ id, kind: "message", role: "assistant", text });
