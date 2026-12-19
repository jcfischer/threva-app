import type { DESK_API_VERSION } from "@the-metafactory/cortex/desk-api";

type Major<V extends string> = V extends `${infer M}.${string}` ? M : never;

export const DESK_API_MAJOR: Major<typeof DESK_API_VERSION> = "2";

export const sameDeskApiMajor = (version: string): boolean => version.split(".")[0] === DESK_API_MAJOR;

export function supportsMinor(version: string, minimum: number): boolean {
  const match = /^\d+\.(\d+)\.\d+$/.exec(version);
  return sameDeskApiMajor(version) && match !== null && Number(match[1]) >= minimum;
}

export const supportsOutcomeTrend = (version: string): boolean => supportsMinor(version, 22);
export const supportsEvidenceChecks = (version: string): boolean => supportsMinor(version, 23);
