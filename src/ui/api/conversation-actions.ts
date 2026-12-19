import type { RequestId } from "./request-id";
import type { Result } from "./client";

type Call<T> = Promise<Result<T | null>>;
export interface Area { ref: string; label: string }
export interface Target { connectionId: string; capabilityId: string; label: string }
export interface TaskFields { title: string; area: string; project?: string; note?: string; due?: string }
export interface Proposal {
  proposal: { proposalId: string; conversationId: string; entryId: string; type: string; revision: number; fields: TaskFields };
  digest: string;
  sentence: string;
  missing: string[];
  refusal: string | null;
  feedback: string;
  capability: Capability | null;
}
interface Capability { type: string; status: string; egress: string; reason?: string }
export interface SavedDraft {
  kind: "draft";
  reopened: boolean;
  fields?: ({ pointer: string; label: string } | null)[];
  view?: {
    draft?: {
      draftId: string; conversationId: string; entryId: string; capabilityId: string; connectionId: string;
      fields?: Partial<Record<string, { presence: string; value?: unknown }>>;
    };
    status?: string;
    withheld?: string[];
    outdated?: string[];
  };
}
type Draft = SavedDraft
  | { kind: "select"; candidates: { draftId: string; updatedAt: string }[] };

export interface CreationCalls {
  capabilities(): Call<{ types: Capability[] }>;
  proposals(id: string): Call<{ proposals: Proposal[] }>;
  areas(): Call<{ enabled: false } | { enabled: true; areas: Area[] }>;
  targets(): Call<{ targets: Target[] }>;
  propose(id: string, entryId: string, fields: TaskFields, proposalId: RequestId): Call<{ proposal: Proposal }>;
  confirm(id: string, proposalId: string, revision: number, digest: string, requestId: RequestId): Call<{ proposal: Proposal }>;
  make(id: string, entryId: string, target: Target, requestId: RequestId, selectDraftId?: string): Call<Draft>;
}

export function ready(capability: Capability | null | undefined) {
  return capability?.type === "balance-task" && capability.status === "ready" && capability.egress === "local";
}

export const targetId = (target: Target) => JSON.stringify([target.capabilityId, target.connectionId]);

export function validTargets(targets: Target[] | undefined): targets is Target[] {
  return Array.isArray(targets) && targets.every((target: Target | null) => target != null && [target.capabilityId, target.connectionId, target.label]
    .every(value => typeof value === "string" && value.trim())) && new Set(targets.map(targetId)).size === targets.length;
}
