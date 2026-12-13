import type { DeskItem } from "@desk/types";
import { item } from "./desk";

const setup = item({
  key: "ranger:example/demo#4",
  kind: "agent-blocked",
  source: "ranger",
  title: "The export is blocked by a setup problem.",
  why: "The worker needs a working copy of the project.",
  suggestion: "Ask the workspace owner to restore the copy.",
  todoFingerprint: "b".repeat(64),
  actions: [{ id: "detail", role: "primary", wired: true }, { id: "snooze", role: "secondary", wired: true }],
  detail: { summary: "blocked: worktree not found at /tmp/demo", links: [{ kind: "issue", url: "https://github.com/example/demo/issues/4" }] },
});

const decision: DeskItem = {
  ...setup,
  key: "ranger:example/demo#5",
  title: "Choose an export format.",
  why: "The worker needs a decision.",
  suggestion: "Confirming records your answer and requests that the worker resume.",
  actions: [{ id: "ranger.rule", role: "primary", wired: true }],
  question: { condition: "Choose a format", reason: "CSV or JSON?" },
  detail: { summary: "blocked: format undecided", links: [] },
};

const conditional: DeskItem = {
  ...decision,
  key: "ranger:example/demo#6",
  title: "Check the project.",
  why: "Check whether the worker has a working copy. Which format?",
  whyContent: { reason: "Check whether the worker has a working copy. Which format?" },
  suggestion: "If required, ask the owner to prepare a working copy.",
  question: { condition: "Provision a worktree", reason: "Cannot find checkout." },
  detail: { summary: "blocked: original report", links: [] },
};

export const blockers = { setup, decision, conditional };
