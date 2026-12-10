import { useEffect, useRef, useState } from "react";
import type { DeskClient } from "@desk/client";
import type { ConversationState, OverviewRow } from "@desk/types";
import type { Failure } from "./use-conversation";

export interface Overview {
  rows: OverviewRow[];
  next: string | null;
  loaded: boolean;
  loading: boolean;
  error: Failure;
  olderFailed: boolean;
}

const START: Overview = { rows: [], next: null, loaded: false, loading: true, error: null, olderFailed: false };

const unseen = (shown: readonly OverviewRow[], page: readonly OverviewRow[]): OverviewRow[] =>
  page.filter((row) => !shown.some((seen) => seen.conversation.id === row.conversation.id));

export function useOverview(client: DeskClient, shelf: ConversationState, query: string, revision: number) {
  const [state, setState] = useState<Overview>(START);
  const [retries, setRetries] = useState(0);
  const shown = useRef<string | null>(null);
  const asked = useRef("");
  const fail = (message: string | null) => { setState((s) => ({ ...s, loading: false, error: { message } })); };

  useEffect(() => {
    const key = `${shelf}\n${query}`;
    asked.current = key;
    let live = true;
    const same = shown.current === key;
    setState((s) => (same ? { ...s, loading: true, olderFailed: false } : START));
    void client.conversations.overview({ state: shelf, q: query }).then((reply) => {
      if (!live) return;
      if (!reply.ok) {
        fail(reply.message);
        return;
      }
      shown.current = key;
      setState({ rows: reply.data.rows, next: reply.data.next ?? null, loaded: true, loading: false, error: null, olderFailed: false });
    });
    return () => { live = false; };
  }, [client, shelf, query, revision, retries]);

  const more = async (): Promise<void> => {
    const cursor = state.next;
    if (!cursor || state.loading) return;
    const key = asked.current;
    setState((s) => ({ ...s, loading: true, olderFailed: false }));
    const reply = await client.conversations.overview({ state: shelf, q: query, cursor });
    if (asked.current !== key) return;
    if (!reply.ok) {
      setState((s) => ({ ...s, loading: false, olderFailed: true }));
      return;
    }
    setState((s) => ({ ...s, rows: [...s.rows, ...unseen(s.rows, reply.data.rows)], next: reply.data.next ?? null, loading: false, error: null, olderFailed: false }));
  };

  return { ...state, more, retry: () => { setRetries((n) => n + 1); } };
}
