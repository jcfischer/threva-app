import type { DESK_API_VERSION } from "@the-metafactory/cortex/desk-api";

type Major<V extends string> = V extends `${infer M}.${string}` ? M : never;

export const DESK_API_MAJOR: Major<typeof DESK_API_VERSION> = "2";

export const supportsOutcomeTrend = (version: string): boolean => {
  const match = /^2\.(\d+)\.\d+$/.exec(version);
  return match !== null && Number(match[1]) >= 22;
};

export const sameDeskApiMajor = (version: string): boolean => version.split(".")[0] === DESK_API_MAJOR;
