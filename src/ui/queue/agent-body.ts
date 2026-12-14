import type { DeskItem } from "@desk/types";

export function agentBody(item: DeskItem): string {
  const blocked = item.kind === "agent-blocked" || item.kind === "agent-failed";
  const guidance = blocked && item.suggestion ? item.whyContent?.reason : undefined;
  const failure = item.kind === "agent-failed" && !item.suggestion && item.detail.summary ? item.detail.summary : undefined;
  return guidance ?? failure ?? item.explanation?.sentence ?? item.question?.reason ?? item.why;
}

export function agentShowsWhy(item: DeskItem): boolean {
  return agentBody(item) === item.why;
}
