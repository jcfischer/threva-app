import type { DeskClient, Result } from "./client";
import { placementResult } from "./placement";
import { liveWorkResult } from "./live-work";
import { DESK_API_MAJOR } from "./desk-version";

export interface LoggedCall {
  name: string;
  args: unknown[];
}

type Fn = (...args: never[]) => Promise<Result<unknown>>;
type Calls<G> = { [K in keyof G & string]: G[K] extends Fn ? K : never }[keyof G & string];
type Groups = keyof typeof GROUPS | keyof typeof CALLABLE_GROUPS;
type Bare = (typeof FLAT)[number] | keyof typeof CALLABLE_GROUPS;
type Lists = typeof GROUPS & typeof CALLABLE_GROUPS;
export type CallName = Bare | { [G in Groups]: `${G}.${Lists[G][number]}` }[Groups];

type CallOf<N extends CallName> =
  N extends `${infer G extends Groups}.${infer K}` ? K extends keyof DeskClient[G] ? DeskClient[G][K] : never
  : N extends keyof DeskClient ? DeskClient[N] : never;

type Reply<F> = F extends (...args: never[]) => Promise<infer R> ? R : never;
type Params<F> = F extends (...args: infer A) => unknown ? A : never;

export type ReplyOf<N extends CallName> = Reply<CallOf<N>>;

export type Answer<N extends CallName = CallName> = ReplyOf<N> | ((...args: Params<CallOf<N>>) => ReplyOf<N> | Promise<ReplyOf<N>>);

export interface MemoryClient extends DeskClient {
  calls: LoggedCall[];
  seed<N extends CallName>(name: N, answer: Answer<N>): void;
  seedOffContract(name: CallName, answer: unknown): void;
}

const UNSEEDED: Result<never> = { ok: false, message: null, status: 0 };

type CallLists = { readonly [G in keyof DeskClient]?: readonly (keyof DeskClient[G] & string)[] };

const GROUPS = {
  trend: ["read", "write"],
  queue: ["desk", "ruling", "action", "interruptionFeedback"],
  mail: ["detail", "rules", "rule", "send", "inviteReply", "studioAdd", "hand", "roundPutBack", "roundUndo"],
  capture: ["ask", "create", "undo"],
  conversations: ["capabilities", "proposals", "areas", "targets", "propose", "confirm", "make", "ask", "read", "entries", "send", "overview", "organize"],
  outline: ["ask"],
  notes: ["done"],
  ranking: ["correct", "undo"],
  settings: ["vips", "addVip", "removeVip", "unimportant", "addUnimportant", "removeUnimportant", "calendars", "changeCalendar"],
  interruptions: ["list", "set"],
} as const satisfies CallLists;

const CALLABLE_GROUPS = { myDay: ["outline", "change"], studio: ["list", "draft", "act"] } as const satisfies CallLists;
type UnlistedCalls = Exclude<keyof DeskClient, Bare | Groups | "subscribeLiveWork">;
type UnlistedGroupCalls = { [G in Groups]: `${G}.${Exclude<Calls<DeskClient[G]>, Lists[G][number]>}` }[Groups];
export const everyCallListed: [UnlistedCalls, UnlistedGroupCalls] extends [never, never] ? true : [UnlistedCalls, UnlistedGroupCalls] = true;

const FLAT = ["weekPreview", "evening", "carry", "follow", "receipts", "attention", "desk", "rules", "contract", "search", "liveWork", "placement"] as const satisfies readonly (keyof DeskClient)[];

export function createMemoryClient(): MemoryClient {
  const calls: LoggedCall[] = [];
  const answers = new Map<string, Answer>([["contract", { ok: true, data: { version: `${DESK_API_MAJOR}.0.0` } }]]);
  const named = (name: string) => (...args: unknown[]) => {
    calls.push({ name, args });
    const answer = answers.get(name);
    return Promise.resolve(typeof answer === "function" ? (answer as (...args: unknown[]) => Result<unknown> | Promise<Result<unknown>>)(...args) : (answer ?? UNSEEDED));
  };
  const client: Record<string, unknown> = {};
  for (const name of FLAT) client[name] = named(name);
  client.subscribeLiveWork = () => () => undefined;
  const liveWork = named("liveWork");
  client.liveWork = async (signal?: AbortSignal) =>
    liveWorkResult(signal?.aborted ? UNSEEDED : await liveWork(...(signal ? [signal] : [])), signal);
  const placement = named("placement");
  client.placement = async (signal?: AbortSignal) =>
    placementResult(signal?.aborted ? UNSEEDED : await placement(...(signal ? [signal] : [])), signal);
  for (const [group, names] of Object.entries(GROUPS)) {
    client[group] = Object.fromEntries(names.map((name) => [name, named(`${group}.${name}`)]));
  }
  for (const [group, names] of Object.entries(CALLABLE_GROUPS)) {
    client[group] = Object.assign(named(group), Object.fromEntries(names.map((name) => [name, named(`${group}.${name}`)])));
  }
  return Object.assign(client as unknown as DeskClient, { calls, seed: ((name: CallName, answer: Answer) => void answers.set(name, answer)) as MemoryClient["seed"],
    seedOffContract: (name: CallName, answer: unknown) => void answers.set(name, answer as Answer) });
}
