import type { DeskClient, Result } from "@desk/client";
import type { StudioAct } from "@desk/types";

type RevisionAct = Extract<StudioAct, { act: "park" | "close" }>;

export interface DraftConflict {
  text: string;
  revision: string;
}

export const carriesDraftRevision = (act: StudioAct): act is RevisionAct => act.act === "park" || act.act === "close";

export async function readDraftRevision(client: DeskClient, thread: string): Promise<string | null> {
  const read = await client.studio.draft(thread);
  return read.ok && typeof read.data.revision === "string" ? read.data.revision : null;
}

export function draftConflict(body: unknown): DraftConflict | null {
  if (!body || typeof body !== "object") return null;
  const fields = body as { text?: unknown; revision?: unknown };
  if (typeof fields.text !== "string" || typeof fields.revision !== "string") return null;
  return { text: fields.text, revision: fields.revision };
}

export function refusedRevision(result: Result<unknown>): string | null {
  return result.ok ? null : draftConflict(result.body)?.revision ?? null;
}

export function withDraftRevision(act: StudioAct, revision: string | null): StudioAct {
  return carriesDraftRevision(act) && revision !== null ? { ...act, draftRevision: revision } : act;
}
