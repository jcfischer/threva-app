import type { Result } from "./client";

export type Validator = (value: unknown) => boolean;
export type Fields<T> = { [K in keyof T]-?: Validator };

export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasFields(value: Record<string, unknown>, fields: Record<string, Validator>): boolean {
  return Object.keys(value).every(key => Object.hasOwn(fields, key)) &&
    Object.entries(fields).every(([key, validate]) => validate(value[key]));
}

export const oneOf = (values: Record<string, true>): Validator => value => typeof value === "string" && Object.hasOwn(values, value);
export const optional = (validate: Validator): Validator => value => value === undefined || validate(value);
export const arrayOf = (validate: Validator): Validator => value => Array.isArray(value) && Array.from(value).every(validate);

export const id = (value: unknown): boolean => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
export const time = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function rangerKey(key: unknown): boolean {
  if (typeof key !== "string" || key.length > 256 || /\s/.test(key)) return false;
  const github = /^ranger:(?:github:github\.com\/)?([\w.-]+\/[\w.-]+)#[1-9]\d*$/.exec(key);
  const gitlab = /^ranger:gitlab:[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::\d{1,5})?\/([\w.-]+(?:\/[\w.-]+)+)#[1-9]\d*$/.exec(key);
  const repo = github?.[1] ?? gitlab?.[1];
  return repo?.split("/").every(segment => segment !== "." && segment !== "..") ?? false;
}

export function checkedResult<T>(reply: unknown, check: (value: unknown) => value is T, signal?: AbortSignal): Result<T> {
  if (signal?.aborted || !object(reply) || typeof reply.ok !== "boolean") return { ok: false, message: null, status: 0 };
  if (!reply.ok) return { ok: false, message: null, status: time(reply.status) ? reply.status : 0 };
  return check(reply.data)
    ? { ok: true, data: reply.data }
    : { ok: false, message: null, status: 200 };
}

export function validChallenge(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{22}$/.test(value);
}
