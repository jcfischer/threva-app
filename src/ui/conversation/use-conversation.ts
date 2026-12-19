import { useEffect, useReducer, useRef, useState } from "react";
import type { DeskClient, OrganizeChange, Result } from "@desk/client";
import type { ConversationDetail, ConversationEntry, SubmissionView } from "@desk/types";
import { useDeskAct } from "../act/use-act";
import { conversationStreamPath } from "@desk/client";
import { EMPTY_STREAM, eventSource, parseUpdate, streamReducer, type OpenStream } from "./stream";

export const BUSY_MS = 2_000;
export const IDLE_MS = 15_000;
export const MAX_PAGES = 25;

export type Schedule = (ms: number, run: () => void) => () => void;

export const timeout: Schedule = (ms, run) => {
  const handle = setTimeout(run, ms);
  return () => { clearTimeout(handle); };
};

export interface Sent {
  inputId: string;
  text: string;
  status: SubmissionView["status"];
  before: number;
  since: number;
}

export type Failure = { message: string | null } | null;

export async function readAllEntries(client: DeskClient, id: string): Promise<Result<{ entries: ConversationEntry[]; complete: boolean }>> {
  const all: ConversationEntry[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const reply = await client.conversations.entries(id, cursor);
    if (!reply.ok) return reply;
    all.push(...reply.data.entries);
    cursor = reply.data.next;
    if (!cursor) break;
  }
  return { ok: true, data: { entries: all, complete: !cursor } };
}

export const isPending = (status: SubmissionView["status"]): boolean => status === "queued" || status === "placed";

export const isBusy = (detail: ConversationDetail): boolean =>
  detail.conversation.activity.status === "working" || detail.pending.some((p) => isPending(p.status));

const refused = (status: number): boolean => status === 503 || (status >= 400 && status < 500);

const signatureOf = (detail: ConversationDetail): string =>
  JSON.stringify([detail.conversation.id, detail.conversation.activity, detail.pending.map((p) => [p.inputId, p.status])]);

export const saidCount = (entries: readonly ConversationEntry[], text: string): number =>
  entries.filter((entry) => entry.role === "user" && entry.text === text).length;

export function useConversation(client: DeskClient, id: string, schedule: Schedule = timeout, openStream: OpenStream = eventSource) {
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [history, setHistory] = useState("");
  const [stream, dispatch] = useReducer(streamReducer, EMPTY_STREAM);
  const { entries } = stream;
  const [readError, setReadError] = useState<Failure>(null);
  const [sendError, setSendError] = useState<Failure>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  const [organizing, setOrganizing] = useState(false);
  const [organizeFailed, setOrganizeFailed] = useState(false);
  const kick = useRef<() => void>(() => { return; });
  const reads = useRef(0);
  const { act, busy: sending } = useDeskAct(() => { kick.current(); });

  useEffect(() => {
    dispatch({ type: "reset" });
    let streaming = false;
    const close = openStream(conversationStreamPath(id), {
      update: (data) => {
        const update = parseUpdate(data);
        if (!update) return;
        streaming = true;
        dispatch({ type: "update", update });
      },
      lost: () => {
        dispatch({ type: "lost" });
        if (streaming) kick.current();
        streaming = false;
      },
    });
    return close;
  }, [id, openStream]);

  useEffect(() => {
    const run = { live: true };
    let cancel = () => { return; };
    let seen = "";
    const tick = async (full: boolean): Promise<void> => {
      cancel();
      reads.current += 1;
      const mine = reads.current;
      const gone = () => !run.live || mine !== reads.current;
      const read = await client.conversations.read(id);
      if (gone()) return;
      if (!read.ok) {
        setReadError({ message: read.message });
        if (!refused(read.status)) cancel = schedule(IDLE_MS, () => { void tick(false); });
        return;
      }
      const next = read.data;
      setReadError(null);
      setDetail(next);
      const signature = signatureOf(next);
      let list: ConversationEntry[] | null = null;
      if (full || signature !== seen) {
        const listed = await readAllEntries(client, id);
        if (gone()) return;
        if (listed.ok) {
          list = listed.data.entries;
          setHistory(listed.data.complete ? signature : "");
          seen = signature;
        } else {
          seen = "";
          setHistory("");
        }
      }
      if (list) {
        const recorded = list;
        dispatch({ type: "history", entries: recorded });
        setSent((current) => current
          .map((item) => (item.since < mine ? { ...item, status: next.pending.find((p) => p.inputId === item.inputId)?.status ?? "done" } : item))
          .filter((item) => isPending(item.status) || saidCount(recorded, item.text) <= item.before));
      }
      cancel = schedule(isBusy(next) ? BUSY_MS : IDLE_MS, () => { void tick(false); });
    };
    kick.current = () => { void tick(true); };
    void tick(true);
    return () => {
      run.live = false;
      cancel();
      kick.current = () => { return; };
    };
  }, [client, id, schedule]);

  const send = async (text: string): Promise<boolean> => {
    const typed = text.trim();
    if (!typed) return false;
    setSendError(null);
    const before = saidCount(entries, typed);
    const since = reads.current;
    const result = await act({ conversation: id, text: typed }, (inputId) => client.conversations.send(id, typed, inputId));
    if (!result.ok) {
      setSendError({ message: result.message });
      return false;
    }
    const { submission } = result.data;
    setSent((current) => [...current.filter((item) => item.inputId !== submission.inputId), { inputId: submission.inputId, text: typed, status: submission.status, before, since }]);
    return true;
  };

  const retry = async (failedEntry: string): Promise<void> => {
    const failedAt = entries.findIndex((entry) => entry.id === failedEntry);
    const said = entries.slice(0, failedAt < 0 ? entries.length : failedAt).filter((entry) => entry.role === "user" && entry.text).at(-1)?.text;
    if (!said) return;
    setSendError(null);
    const result = await act({ conversation: id, retry: failedEntry }, (inputId) => client.conversations.send(id, said, inputId));
    if (!result.ok) setSendError({ message: result.message });
  };

  const organize = async (change: OrganizeChange): Promise<void> => {
    if (organizing) return;
    setOrganizing(true);
    setOrganizeFailed(false);
    const result = await client.conversations.organize(id, change);
    setOrganizing(false);
    if (!result.ok) {
      setOrganizeFailed(true);
      return;
    }
    const { conversation } = result.data;
    setDetail((current) => (current ? { ...current, conversation } : current));
    kick.current();
  };

  const currentHistory = detail !== null && history === signatureOf(detail) && !isBusy(detail);
  return { detail, currentHistory, entries, live: stream.liveText === "" ? null : stream.liveText, working: stream.working && !stream.liveText, readError, sendError, sent, sending, send, retry, organize, organizing, organizeFailed };
}
