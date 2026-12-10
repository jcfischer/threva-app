import type { ConversationEntry, ConversationResponseUpdate } from "@desk/types";

export interface StreamState {
  entries: ConversationEntry[];
  liveText: string | null;
  generation: string | null;
  since: number | null;
  closed: string | null;
  cursor: number | null;
  working: boolean;
  connected: boolean;
}

export type StreamAction =
  | { type: "update"; update: ConversationResponseUpdate }
  | { type: "history"; entries: ConversationEntry[] }
  | { type: "lost" }
  | { type: "reset" };

export const EMPTY_STREAM: StreamState = { entries: [], liveText: null, generation: null, since: null, closed: null, cursor: null, working: false, connected: false };

function merge(current: readonly ConversationEntry[], incoming: readonly ConversationEntry[]): ConversationEntry[] {
  if (incoming.length === 0) return [...current];
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  for (const entry of incoming) byId.set(entry.id, entry);
  return [...byId.values()];
}

const answeredAfter = (entries: readonly ConversationEntry[], since: number | null): boolean =>
  entries.some((entry) => entry.role === "assistant" && Number(entry.id) > (since ?? -1));

function replaced(state: StreamState, saved: readonly ConversationEntry[]): StreamState {
  if (state.liveText === null || !answeredAfter(saved, state.since)) return state;
  return { ...state, liveText: null, closed: state.generation };
}

function applyText(state: StreamState, update: ConversationResponseUpdate): StreamState {
  const { generation } = update;
  if (update.text === undefined && update.append === undefined) return state;
  if (generation === null || generation === state.closed) return { ...state, liveText: null, generation };
  const continuing = generation === state.generation && state.liveText !== null;
  const next = update.text !== undefined ? update.text : (continuing ? state.liveText ?? "" : "") + (update.append ?? "");
  if (next === null) return { ...state, liveText: null, generation };
  if (!continuing && !update.working) return { ...state, liveText: null, generation, closed: generation };
  return { ...state, liveText: next, generation, since: continuing ? state.since : update.cursor };
}

export function streamReducer(state: StreamState, action: StreamAction): StreamState {
  switch (action.type) {
    case "reset":
      return EMPTY_STREAM;
    case "lost":
      return { ...state, connected: false, working: false };
    case "history": {
      const known = new Set(action.entries.map((entry) => entry.id));
      const entries = merge(action.entries, state.entries.filter((entry) => !known.has(entry.id)));
      return replaced({ ...state, entries }, action.entries);
    }
    case "update": {
      const { update } = action;
      const saved = update.entries ?? [];
      const cursor = Math.max(state.cursor ?? 0, update.cursor ?? 0) || null;
      const stale = (update.cursor ?? 0) < (state.cursor ?? 0);
      const base: StreamState = { ...state, entries: merge(state.entries, saved), cursor, working: stale ? state.working : update.working, connected: true };
      return applyText(replaced(base, saved), update);
    }
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const optional = (value: unknown, type: "string"): boolean => value === undefined || typeof value === type;
const ROLES = new Set(["user", "assistant", "tool", "system"]);

function isEntry(value: unknown): value is ConversationEntry {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.kind !== "string") return false;
  if (value.role !== undefined && !(typeof value.role === "string" && ROLES.has(value.role))) return false;
  return optional(value.text, "string") && optional(value.error, "string") && optional(value.model, "string") && (value.at === undefined || typeof value.at === "number");
}

export function parseUpdate(data: string): ConversationResponseUpdate | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { cursor, generation, working, text, append, entries } = value;
  if (cursor !== null && !(typeof cursor === "number" && Number.isInteger(cursor) && cursor >= 0)) return null;
  if (generation !== null && typeof generation !== "string") return null;
  if (typeof working !== "boolean") return null;
  if (text !== undefined && text !== null && typeof text !== "string") return null;
  if (!optional(append, "string")) return null;
  if (text !== undefined && append !== undefined) return null;
  if (entries !== undefined && !(Array.isArray(entries) && entries.every(isEntry))) return null;
  return value as unknown as ConversationResponseUpdate;
}

export interface StreamHandlers {
  update: (data: string) => void;
  lost: () => void;
}

export type OpenStream = (path: string, handlers: StreamHandlers) => () => void;

export const eventSource: OpenStream = (path, handlers) => {
  if (typeof EventSource === "undefined") return () => { return; };
  const source = new EventSource(path);
  source.addEventListener("response", (event: MessageEvent<string>) => { handlers.update(event.data); });
  source.onerror = () => { handlers.lost(); };
  return () => { source.close(); };
};
