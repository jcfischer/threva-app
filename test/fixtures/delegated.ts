import type { LiveWorkSnapshot } from "@desk/types";
import { item, NOW, view } from "./desk";
import { readyEmptySnapshot } from "./wall-live-work";

const attentionKey = "ranger:example/demo#24";
export const delegatedDesk = view({ items: [item({
  key: attentionKey, source: "ranger", kind: "agent-blocked", title: "Prepare the preview",
  why: "The checkout is missing.", suggestion: "Ask the owner to restore the checkout.",
  detail: { summary: "No workspace found", links: [{ kind: "issue", url: "https://github.com/example/demo/issues/24" }, { kind: "source", url: "javascript:void(0)" }] },
})] });

export const delegatedWork: LiveWorkSnapshot = {
  ...readyEmptySnapshot, observedAt: NOW,
  runs: [
    { id: "a", sessionId: "aa", source: "ranger", state: "waiting", waitingOn: "principal", attentionKey, lastEvidenceAt: NOW - 60000 },
    { id: "b", sessionId: "bb", source: "codex", state: "working", worker: "Demo worker", title: "Check layout", lastEvidenceAt: NOW },
    { id: "c", sessionId: "cc", source: "cortex", state: "completed", outcome: "failed", endedAt: NOW, title: "Build images" },
    { id: "d", sessionId: "dd", source: "soma", state: "dormant", title: "Earlier attempt" },
  ],
};
