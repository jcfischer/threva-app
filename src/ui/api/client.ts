import type { CreationCalls } from "./conversation-actions";
import { validWeekRevision, weekPreviewResult, type WeekPreview } from "./week-preview";
import { eveningResult, carryResult, type EveningRequest, type EveningReceipt, type EveningReview } from "./evening";
import { followResult, receiptsResult, type FollowRequest, type FollowReceipt, type FollowAnswer } from "./follow";
import { attentionResult, type AttentionReply, type AttentionRequest } from "./attention";
import { outcomeTrendResult, type OutcomeTrendRequest, type OutcomeTrendWorkspace } from "./outcome-trend";
import type { RequestId } from "./request-id";
export { newRequestId, type RequestId } from "./request-id";
import type { CalendarChange, DeskCalendar, DeskCorrection, DeskCorrectionMode, DeskItemKind, InterruptReasonView, LiveWorkSnapshot, PlacementSnapshot, SenderRow, DeskView, MailRoundAnswer, MailRules, MyDayChange, MyDayCommand, MyDayOutline, MyDayRead, StudioAct, StudioDraft, StudioList } from "./types";

import type { DeskMailDetailRequest, DeskMailDetailResponse, DeskSearchResponse } from "@the-metafactory/cortex/desk-api";
import type { AskCardReference, ConversationAskResponse, ConversationDetail, ConversationEntriesResponse, ConversationInputResponse, ConversationState, ConversationWrittenResponse, Organize, OverviewPage } from "./types";
import { placementResult } from "./placement";
import { liveWorkResult } from "./live-work";
import { subscribeLiveWork } from "./live-work-socket";
export type { DeskSearchHit } from "@the-metafactory/cortex/desk-api";

export type Result<T> = { ok: true; data: T } | { ok: false; message: string | null; status: number; body?: unknown };

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

interface Failure {
  message: string | null;
  body: unknown;
}

async function readFailure(res: Response): Promise<Failure> {
  try {
    const body: unknown = await res.json();
    const fields = body as { error?: unknown; message?: unknown };
    if (typeof fields.error === "string") return { message: fields.error, body };
    if (typeof fields.message === "string") return { message: fields.message, body };
    return { message: null, body };
  } catch {}
  return { message: null, body: null };
}

async function call<T>(fetchImpl: Fetch, path: string, init?: RequestInit): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetchImpl(path, init);
  } catch {
    return { ok: false, message: null, status: 0 };
  }
  if (!res.ok) return { ok: false, status: res.status, ...(await readFailure(res)) };
  try {
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, message: null, status: res.status };
  }
}

const hex = (id: RequestId): string => id.replaceAll("-", "");

function jsonPost<T>(fetchImpl: Fetch, path: string, body: unknown): Promise<Result<T>> {
  return call<T>(fetchImpl, path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

const PATHS = {
  desk: "/api/desk",
  placement: "/api/desk/placement",
  weekPreview: "/api/desk/week/preview",
  evening: "/api/desk/evening",
  follow: "/api/desk/follow",
  attention: "/api/desk/attention",
  outcomeTrend: "/api/desk/portfolio/outcomes/trend",
  liveWork: "/api/desk/live-work",
  action: "/api/desk/action",
  search: "/api/desk/search",
  ruling: "/api/desk/ruling",
  interruptionFeedback: "/api/desk/interruptions/feedback",
  interruptions: "/api/desk/interruptions",
  mail: "/api/desk/mail",
  mailDetail: "/api/desk/mail/detail",
  mailRules: "/api/desk/mail/rules",
  mailRound: "/api/desk/mail/round",
  myDay: "/api/desk/my-day",
  ask: "/api/desk/ask",
  create: "/api/desk/create",
  captureUndo: "/api/desk/capture/undo",
  studio: "/api/desk/studio",
  studioAct: "/api/desk/studio/act",
  outlineAsk: "/api/desk/outline/ask",
  contract: "/api/desk/contract",
  drafts: "/api/desk/drafts",
  balanceAreas: "/api/desk/balance-surfaces/destinations",
  conversationAsks: "/api/conversations/asks",
  conversations: "/api/conversations",
  conversationOverview: "/api/conversations/overview",
  vips: "/api/desk/vips",
  unimportant: "/api/desk/unimportant",
  calendars: "/api/desk/calendars",
  notesDone: "/api/desk/notes/done",
  corrections: "/api/desk/corrections",
} as const;

const ENTRY_PAGE = 200;
export const OVERVIEW_PAGE = 25;

const conversationPath = (id: string) => `${PATHS.conversations}/${encodeURIComponent(id)}`;

export const conversationStreamPath = (id: string): string => `${conversationPath(id)}/stream`;

type Json = Record<string, unknown>;
type Call<T> = Promise<Result<T>>;
type MailReply = "accept" | "decline" | "tentative" | (string & {});

export interface QueueCalls {
  desk(): Call<DeskView>;
  ruling(key: string, text: string, requestId: RequestId): Call<Json>;
  action(action: string, key: string): Call<Json>;
  interruptionFeedback(body: { key: string; code: string; target?: unknown; important: boolean }): Call<Json>;
}

export interface MailCalls {
  detail(key: string, signal?: AbortSignal): Call<DeskMailDetailResponse>;
  rules(): Call<MailRules>;
  rule(proposal: string, op: "approve" | "later" | "never"): Call<Json>;
  send<T = Json>(body: Json): Call<T>;
  inviteReply(key: string, reply: MailReply, requestId: RequestId): Call<{ message?: string }>;
  studioAdd(key: string, thread: string | null, reason: string | undefined, requestId: RequestId): Call<{ message?: string }>;
  hand(key: string, instruction: string | undefined, requestId: RequestId): Call<{ message?: string }>;
  roundPutBack(put: RoundPutBack, requestId: RequestId): Call<MailRoundAnswer>;
  roundUndo(token: string, requestId: RequestId): Call<MailRoundAnswer>;
}

export interface RoundPutBack {
  roundId: string;
  revision: number;
  key: string;
}

export interface MyDayCalls {
  (signal?: AbortSignal): Call<MyDayRead>;
  outline(): Call<MyDayOutline>;
  change(date: string, command: MyDayCommand, requestId: RequestId): Call<MyDayChange>;
}

export interface CaptureCalls {
  ask<T = Json>(text: string): Call<T>;
  create<T = Json>(kind: string, fields: Json, requestId: RequestId): Call<T>;
  undo(undo: { id: string; requestId: RequestId }): Call<Json>;
}

export interface StudioCalls {
  (signal?: AbortSignal): Call<StudioList>;
  list(): Call<StudioList>;
  draft(thread: string): Call<StudioDraft>;
  act(act: StudioAct, requestId: RequestId): Call<{ message?: string }>;
}

export interface ConversationCalls extends CreationCalls {
  ask(text: string, startId: RequestId, reference?: AskCardReference): Call<ConversationAskResponse>;
  read(id: string): Call<ConversationDetail>;
  entries(id: string, cursor?: string): Call<ConversationEntriesResponse>;
  send(id: string, text: string, inputId: RequestId): Call<ConversationInputResponse>;
  overview(query: OverviewQuery): Call<OverviewPage>;
  organize(id: string, change: OrganizeChange): Call<ConversationWrittenResponse>;
}

export interface OverviewQuery {
  state: ConversationState;
  q?: string;
  cursor?: string;
}

export type OrganizeChange = Required<Pick<Organize, "pinned">> | Required<Pick<Organize, "state">>;

export interface SettingsCalls {
  vips(): Call<{ vips: SenderRow[] }>;
  addVip(address: string, label: string | null): Call<{ vips: SenderRow[] }>;
  removeVip(address: string): Call<{ vips: SenderRow[] }>;
  unimportant(): Call<{ unimportant: SenderRow[] }>;
  addUnimportant(address: string, label: string | null): Call<{ unimportant: SenderRow[] }>;
  removeUnimportant(address: string): Call<{ unimportant: SenderRow[] }>;
  calendars(): Call<{ calendars: DeskCalendar[] }>;
  changeCalendar(change: CalendarChange): Call<{ calendars: DeskCalendar[] }>;
}

export interface InterruptionSwitch {
  code: string;
  target?: string;
  on: boolean;
}

export interface InterruptionCalls {
  list(): Call<{ reasons: InterruptReasonView[] }>;
  set(change: InterruptionSwitch): Call<{ message?: string; reasons: InterruptReasonView[] }>;
}

export interface RankingAnswer {
  message?: string;
  corrections?: DeskCorrection[];
}

export interface RankingCalls {
  correct(kind: DeskItemKind, source: string, mode: DeskCorrectionMode): Call<RankingAnswer>;
  undo(kind: DeskItemKind, source: string): Call<RankingAnswer>;
}

export interface NoteCalls {
  done(id: number): Call<{ ok: true }>;
}

export interface OutlineCalls {
  ask<T = Json>(body: Json, requestId: RequestId): Call<T>;
}

export interface DeskContract {
  version: string;
}

export type ContractCalls = () => Call<DeskContract>;

export interface DeskClient {
  weekPreview(revision: string, signal?: AbortSignal): Call<WeekPreview>;
  evening(): Call<EveningReview>;
  carry(input: EveningRequest, requestId: RequestId): Call<EveningReceipt>;
  receipts(): Call<{ receipts: FollowReceipt[] }>;
  follow(input: FollowRequest, requestId: RequestId): Call<FollowAnswer>;
  attention(input: AttentionRequest, requestId: RequestId): Call<AttentionReply>;
  search(query: string): Call<DeskSearchResponse>;
  desk(signal?: AbortSignal): Call<DeskView>;
  placement(signal?: AbortSignal): Call<PlacementSnapshot>;
  liveWork(signal?: AbortSignal): Call<LiveWorkSnapshot>;
  subscribeLiveWork: typeof subscribeLiveWork;
  rules(): Call<MailRules>;
  trend: { read(): Call<OutcomeTrendWorkspace>; write(input: OutcomeTrendRequest, requestId: RequestId): Call<OutcomeTrendWorkspace> };
  queue: QueueCalls;
  mail: MailCalls;
  myDay: MyDayCalls;
  capture: CaptureCalls;
  studio: StudioCalls;
  conversations: ConversationCalls;
  outline: OutlineCalls;
  notes: NoteCalls;
  ranking: RankingCalls;
  settings: SettingsCalls;
  interruptions: InterruptionCalls;
  contract: ContractCalls;
}

export function createClient(fetchImpl: Fetch = (input, init) => fetch(input, init)): DeskClient {
  const creation = <T,>(path: string, requestId?: RequestId, body?: object) => call<T>(fetchImpl, path, {
    mode: "same-origin", cache: "no-store", redirect: "error",
    ...(requestId ? { method: "POST", headers: { "content-type": "application/json", "X-Request-Id": requestId }, body: JSON.stringify(body) } : {}),
  });
  const read = <T,>(path: string, signal?: AbortSignal) => call<T>(fetchImpl, path, signal ? { signal } : undefined);
  const write = <T,>(path: string, body: unknown) => jsonPost<T>(fetchImpl, path, body);
  const send = <T,>(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) =>
    call<T>(fetchImpl, path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const patch = <T,>(path: string, body: unknown) => send<T>("PATCH", path, body);
  const remove = <T,>(path: string, address: string) => send<T>("DELETE", `${path}?${new URLSearchParams({ address })}`);
  const outline = (signal?: AbortSignal) => read<MyDayRead>(PATHS.myDay, signal);
  const change = (date: string, command: MyDayCommand, requestId: RequestId) => write<MyDayChange>(PATHS.myDay, { date, requestId, command });
  const list = (signal?: AbortSignal) => read<StudioList>(PATHS.studio, signal);
  const desk = (signal?: AbortSignal) => read<DeskView>(PATHS.desk, signal);
  const rules = () => read<MailRules>(PATHS.mailRules);
  return {
    search: (query) => read(`${PATHS.search}?${new URLSearchParams({ q: query, kinds: "desk-note,desk-item,studio-capture,studio-thread" })}`),
    desk,
    subscribeLiveWork,
    liveWork: async (signal) => liveWorkResult(
      signal?.aborted ? { ok: false, message: null, status: 0 } : await call<unknown>(fetchImpl, PATHS.liveWork, { cache: "no-store", signal }),
      signal,
    ),
    placement: async (signal) => placementResult(
      signal?.aborted ? { ok: false, message: null, status: 0 } : await call<unknown>(fetchImpl, PATHS.placement, { cache: "no-store", redirect: "error", signal }),
      signal,
    ),
    rules,
    weekPreview: async (revision, signal) => weekPreviewResult(
      signal?.aborted || !validWeekRevision(revision) ? null : await call<unknown>(fetchImpl, PATHS.weekPreview + "?revision=" + revision, {
        cache: "no-store", mode: "same-origin", redirect: "error", signal,
      }), revision, signal,
    ),
    evening: async () => eveningResult(await call<unknown>(fetchImpl, PATHS.evening, {
      cache: "no-store", mode: "same-origin", redirect: "error",
    })),
    carry: async (input, requestId) => carryResult(await call<unknown>(fetchImpl, PATHS.evening, {
      method: "POST", cache: "no-store", mode: "same-origin", redirect: "error",
      headers: { "content-type": "application/json", "X-Request-Id": requestId }, body: JSON.stringify(input),
    }), input, requestId),
    receipts: async () => receiptsResult(await call<unknown>(fetchImpl, PATHS.follow, {
      cache: "no-store", mode: "same-origin", redirect: "error",
    })),
    follow: async (input, requestId) => followResult(await call<unknown>(fetchImpl, PATHS.follow, {
      method: "POST", cache: "no-store", mode: "same-origin", redirect: "error",
      headers: { "content-type": "application/json", "X-Request-Id": requestId }, body: JSON.stringify(input),
    }), input, requestId),
    attention: async (input, requestId) => attentionResult(await call<unknown>(fetchImpl, PATHS.attention, {
      method: "POST", cache: "no-store", mode: "same-origin", redirect: "error",
      headers: { "content-type": "application/json", "X-Request-Id": requestId }, body: JSON.stringify(input),
    }), input),
    trend: {
      read: async () => outcomeTrendResult(await call<unknown>(fetchImpl, PATHS.outcomeTrend, {
        cache: "no-store", mode: "same-origin", redirect: "error",
      })),
      write: async (input, requestId) => outcomeTrendResult(await call<unknown>(fetchImpl, PATHS.outcomeTrend, {
        method: "POST", cache: "no-store", mode: "same-origin", redirect: "error",
        headers: { "content-type": "application/json", "X-Request-Id": requestId }, body: JSON.stringify(input),
      }), requestId),
    },
    queue: {
      desk,
      ruling: (key, text, requestId) => write(PATHS.ruling, { key, text, requestId: hex(requestId) }),
      action: (action, key) => write(PATHS.action, { action, key }),
      interruptionFeedback: (body) => write(PATHS.interruptionFeedback, body),
    },
    mail: {
      detail: (key, signal) => call(fetchImpl, PATHS.mailDetail, {
        method: "POST", headers: { "content-type": "application/json" }, cache: "no-store", signal,
        body: JSON.stringify({ key } satisfies DeskMailDetailRequest),
      }),
      rules,
      rule: (proposal, op) => write(PATHS.mailRules, { op, proposal }),
      send: (body) => write(PATHS.mail, body),
      inviteReply: (key, reply, requestId) =>
        write(PATHS.mail, { action: "invite.reply", key, reply, requestId, commitment: null, confirmed: true }),
      studioAdd: (key, thread, reason, requestId) =>
        write(PATHS.mail, { action: "studio.add", key, requestId: hex(requestId), thread, includeText: false, ...(reason ? { reason } : {}) }),
      hand: (key, instruction, requestId) =>
        write(PATHS.mail, { action: "assistant.hand", key, requestId: hex(requestId), ...(instruction ? { instruction } : {}) }),
      roundPutBack: ({ roundId, revision, key }, requestId) =>
        write(PATHS.mailRound, { action: "put-back", roundId, revision, key, requestId: hex(requestId) }),
      roundUndo: (token, requestId) => write(PATHS.mailRound, { action: "undo", token, requestId: hex(requestId) }),
    },
    myDay: Object.assign(outline, { outline, change }),
    capture: {
      ask: (text) => write(PATHS.ask, { text }),
      create: (kind, fields, requestId) => write(PATHS.create, { requestId: hex(requestId), kind, fields }),
      undo: ({ id, requestId }) => write(PATHS.captureUndo, { id, requestId: hex(requestId) }),
    },
    studio: Object.assign(list, {
      list,
      draft: (thread: string) => read<StudioDraft>(`${PATHS.studio}/${encodeURIComponent(thread)}/draft`),
      act: (act: StudioAct, requestId: RequestId) => write<{ message?: string }>(PATHS.studioAct, { ...act, requestId: hex(requestId) }),
    }),
    conversations: {
      capabilities: () => creation(`${PATHS.conversations}/capabilities`),
      proposals: id => creation(`${conversationPath(id)}/proposals`),
      areas: () => creation(PATHS.balanceAreas),
      targets: () => creation(PATHS.drafts),
      propose: (id, entryId, fields, proposalId) => creation(`${conversationPath(id)}/proposals`, proposalId, { proposalId, entryId, type: "balance-task", fields }),
      confirm: (id, proposalId, revision, digest, requestId) => creation(`${conversationPath(id)}/proposals/${encodeURIComponent(proposalId)}/confirm`, requestId, { revision, digest }),
      make: (conversationId, entryId, { capabilityId, connectionId }, requestId, selectDraftId) =>
        creation(PATHS.drafts, requestId, { conversationId, entryId, capabilityId, connectionId, selectDraftId }),
      ask: (text, startId, reference) => write(PATHS.conversationAsks, { text, startId, ...(reference ? { reference, localOnly: true } : {}) }),
      read: (id) => read(conversationPath(id)),
      entries: (id, cursor) => read(`${conversationPath(id)}/entries?${new URLSearchParams({ limit: String(ENTRY_PAGE), ...(cursor ? { cursor } : {}) })}`),
      send: (id, text, inputId) => write(`${conversationPath(id)}/inputs`, { inputId, text, mode: "queue", transport: "web" }),
      overview: ({ state, q, cursor }) => read(`${PATHS.conversationOverview}?${new URLSearchParams({ state, limit: String(OVERVIEW_PAGE), ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) })}`),
      organize: (id, change) => patch(conversationPath(id), change),
    },
    outline: {
      ask: (body, requestId) => write(PATHS.outlineAsk, { requestId, ...body }),
    },
    notes: {
      done: (id) => write(PATHS.notesDone, { id }),
    },
    ranking: {
      correct: (kind, source, mode) => send("POST", PATHS.corrections, { kind, source, mode }),
      undo: (kind, source) => send("DELETE", `${PATHS.corrections}?${new URLSearchParams({ kind, source })}`),
    },
    settings: {
      vips: () => read(PATHS.vips),
      addVip: (address, label) => write(PATHS.vips, { address, label }),
      removeVip: (address) => remove(PATHS.vips, address),
      unimportant: () => read(PATHS.unimportant),
      addUnimportant: (address, label) => write(PATHS.unimportant, { address, label }),
      removeUnimportant: (address) => remove(PATHS.unimportant, address),
      calendars: () => read(PATHS.calendars),
      changeCalendar: (change) => patch(PATHS.calendars, change),
    },
    interruptions: {
      list: () => read(PATHS.interruptions),
      set: ({ code, target, on }) => write(PATHS.interruptions, { code, ...(target !== undefined ? { target } : {}), on }),
    },
    contract: () => read<DeskContract>(PATHS.contract),
  };
}
