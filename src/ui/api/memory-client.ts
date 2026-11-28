import type { DeskClient, Result } from "./client";
import { DESK_API_MAJOR } from "./desk-version";

export interface LoggedCall {
  name: string;
  args: unknown[];
}

type Fn = (...args: never[]) => Promise<Result<unknown>>;
type Calls<G> = { [K in keyof G & string]: G[K] extends Fn ? K : never }[keyof G & string];
type Grouped<P extends string, G> = { [K in Calls<G>]: `${P}.${K}` }[Calls<G>];
type Groups = keyof typeof GROUPS | keyof typeof CALLABLE_GROUPS;
type Bare = (typeof FLAT)[number] | keyof typeof CALLABLE_GROUPS;
export type CallName = Bare | { [G in Groups]: Grouped<G, DeskClient[G]> }[Groups];

type CallOf<N extends CallName> =
  N extends `${infer G extends Groups}.${infer K}` ? K extends keyof DeskClient[G] ? DeskClient[G][K] : never
  : N extends keyof DeskClient ? DeskClient[N] : never;

type Reply<F> = F extends (...args: never[]) => Promise<infer R> ? R : never;
type Params<F> = F extends (...args: infer A) => unknown ? A : never;

export type ReplyOf<N extends CallName> = Reply<CallOf<N>>;

export type Answer<N extends CallName = CallName> = Reply<CallOf<N>> | ((...args: Params<CallOf<N>>) => Reply<CallOf<N>> | Promise<Reply<CallOf<N>>>);

export interface MemoryClient extends DeskClient {
  calls: LoggedCall[];
  seed<N extends CallName>(name: N, answer: Answer<N>): void;
  seedOffContract(name: CallName, answer: unknown): void;
}

const UNSEEDED: Result<never> = { ok: false, message: null, status: 0 };

type CallLists = { readonly [G in keyof DeskClient]?: readonly (keyof DeskClient[G] & string)[] };

const GROUPS = {
  queue: ["desk", "ruling", "action", "interruptionFeedback"],
  mail: ["rules", "rule", "send", "inviteReply", "studioAdd"],
  capture: ["ask", "create", "undo"],
  conversations: ["ask"],
  outline: ["ask"],
} as const satisfies CallLists;

const CALLABLE_GROUPS = { myDay: ["outline", "change"], studio: ["list", "draft", "act"] } as const satisfies CallLists;
const FLAT = ["desk", "rules", "contract", "search"] as const satisfies readonly (keyof DeskClient)[];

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
  for (const [group, names] of Object.entries(GROUPS)) {
    client[group] = Object.fromEntries(names.map((name) => [name, named(`${group}.${name}`)]));
  }
  for (const [group, names] of Object.entries(CALLABLE_GROUPS)) {
    client[group] = Object.assign(named(group), Object.fromEntries(names.map((name) => [name, named(`${group}.${name}`)])));
  }
  return Object.assign(client as unknown as DeskClient, { calls, seed: ((name: CallName, answer: Answer) => void answers.set(name, answer)) as MemoryClient["seed"],
    seedOffContract: (name: CallName, answer: unknown) => void answers.set(name, answer as Answer) });
}
