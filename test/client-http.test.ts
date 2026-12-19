import { previewFixture } from "./fixtures/week-preview";
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { conversationStreamPath, createClient, newRequestId, type DeskClient, type RequestId } from "@desk/client";
import { sameDeskApiMajor } from "@desk/desk-version";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import { cortexUrl } from "../src/cortex-origin";
import { setup } from "../src/cli/setup";
import { harness, KEY } from "./fixtures/setup";
import { DATE, outlineFixture } from "./fixtures/outline";
import { served } from "./fixtures/desk";

interface Sent {
  url: string;
  method: string;
  body: Record<string, unknown> | undefined;
}

function stub(respond: () => Response = () => Response.json({ ok: true })) {
  const sent: Sent[] = [];
  const client = createClient(async (url, init) => {
    sent.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    return respond();
  });
  return { client, sent };
}

const DASHED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const act = { kind: "close", thread: "t", outcome: "done" } as never;
const ID = "11111111-2222-3333-4444-555555555555" as RequestId;
const HEX = "11111111222233334444555555555555";

type Case = [string, (c: DeskClient) => unknown, string, string, Record<string, unknown> | undefined];

const reads: Case[] = [
  ["search", (c) => c.search("word & phrase"), "GET", "/api/desk/search?q=word+%26+phrase&kinds=desk-note%2Cdesk-item%2Cstudio-capture%2Cstudio-thread", undefined],
  ["desk", (c) => c.desk(), "GET", "/api/desk", undefined],
  ["liveWork", (c) => c.liveWork(), "GET", "/api/desk/live-work", undefined],
  ["placement", (c) => c.placement(), "GET", "/api/desk/placement", undefined],
  ["queue.desk", (c) => c.queue.desk(), "GET", "/api/desk", undefined],
  ["trend.read", (c) => c.trend.read(), "GET", "/api/desk/portfolio/outcomes/trend", undefined],
  ["mail.detail", (c) => c.mail.detail("mail:reply@example.org"), "POST", "/api/desk/mail/detail", { key: "mail:reply@example.org" }],
  ["mail.rules", (c) => c.mail.rules(), "GET", "/api/desk/mail/rules", undefined],
  ["rules", (c) => c.rules(), "GET", "/api/desk/mail/rules", undefined],
  ["myDay", (c) => c.myDay(), "GET", "/api/desk/my-day", undefined],
  ["myDay.outline", (c) => c.myDay.outline(), "GET", "/api/desk/my-day", undefined],
  ["studio", (c) => c.studio(), "GET", "/api/desk/studio", undefined],
  ["studio.list", (c) => c.studio.list(), "GET", "/api/desk/studio", undefined],
  ["studio.draft", (c) => c.studio.draft("budget-next-year"), "GET", "/api/desk/studio/budget-next-year/draft", undefined],
  ["studio.draft.escaped", (c) => c.studio.draft("a slug/b?#1"), "GET", "/api/desk/studio/a%20slug%2Fb%3F%231/draft", undefined],
  ["contract", (c) => c.contract(), "GET", "/api/desk/contract", undefined],
  ["conversations.read", (c) => c.conversations.read("c-1"), "GET", "/api/conversations/c-1", undefined],
  ["conversations.read.escaped", (c) => c.conversations.read("a b/c"), "GET", "/api/conversations/a%20b%2Fc", undefined],
  ["conversations.entries", (c) => c.conversations.entries("c-1"), "GET", "/api/conversations/c-1/entries?limit=200", undefined],
  ["conversations.entries.next", (c) => c.conversations.entries("c-1", "40"), "GET", "/api/conversations/c-1/entries?limit=200&cursor=40", undefined],
  ["conversations.overview", (c) => c.conversations.overview({ state: "current" }), "GET", "/api/conversations/overview?state=current&limit=25", undefined],
  ["settings.vips", (c) => c.settings.vips(), "GET", "/api/desk/vips", undefined],
  ["settings.unimportant", (c) => c.settings.unimportant(), "GET", "/api/desk/unimportant", undefined],
  ["settings.calendars", (c) => c.settings.calendars(), "GET", "/api/desk/calendars", undefined],
  ["interruptions.list", (c) => c.interruptions.list(), "GET", "/api/desk/interruptions", undefined],
  ["conversations.overview.search", (c) => c.conversations.overview({ state: "archived", q: "budget plan", cursor: "abc" }), "GET", "/api/conversations/overview?state=archived&limit=25&q=budget+plan&cursor=abc", undefined],
];

const writes: Case[] = [
  ["queue.ruling", (c) => c.queue.ruling("k", "yes", ID), "POST", "/api/desk/ruling", { key: "k", text: "yes", requestId: HEX }],
  ["queue.action", (c) => c.queue.action("a", "k"), "POST", "/api/desk/action", { action: "a", key: "k" }],
  [
    "queue.interruptionFeedback",
    (c) => c.queue.interruptionFeedback({ key: "k", code: "vip", important: true }),
    "POST",
    "/api/desk/interruptions/feedback",
    { key: "k", code: "vip", important: true },
  ],
  ["mail.rule", (c) => c.mail.rule("p", "later"), "POST", "/api/desk/mail/rules", { op: "later", proposal: "p" }],
  ["mail.send", (c) => c.mail.send({ action: "move", key: "k", target: "archive" }), "POST", "/api/desk/mail", { action: "move", key: "k", target: "archive" }],
  [
    "mail.inviteReply",
    (c) => c.mail.inviteReply("k", "accept", ID),
    "POST",
    "/api/desk/mail",
    { action: "invite.reply", key: "k", reply: "accept", requestId: ID, commitment: null, confirmed: true },
  ],
  [
    "mail.studioAdd",
    (c) => c.mail.studioAdd("k", "slug", "why", ID),
    "POST",
    "/api/desk/mail",
    { action: "studio.add", key: "k", requestId: HEX, thread: "slug", includeText: false, reason: "why" },
  ],
  ["mail.hand", (c) => c.mail.hand("k", undefined, ID), "POST", "/api/desk/mail", { action: "assistant.hand", key: "k", requestId: HEX }],
  ["mail.hand.instruction", (c) => c.mail.hand("k", "Find the numbers.", ID), "POST", "/api/desk/mail", { action: "assistant.hand", key: "k", requestId: HEX, instruction: "Find the numbers." }],
  ["myDay.change", (c) => c.myDay.change("2026-11-16", { op: "todo", key: "k", fingerprint: "f" } as never, ID), "POST", "/api/desk/my-day", { date: "2026-11-16", requestId: ID, command: { op: "todo", key: "k", fingerprint: "f" } }],
  ["capture.ask", (c) => c.capture.ask("hi"), "POST", "/api/desk/ask", { text: "hi" }],
  ["capture.create", (c) => c.capture.create("capture", { text: "x" }, ID), "POST", "/api/desk/create", { requestId: HEX, kind: "capture", fields: { text: "x" } }],
  ["capture.undo", (c) => c.capture.undo({ id: "capture-1", requestId: ID }), "POST", "/api/desk/capture/undo", { id: "capture-1", requestId: HEX }],
  ["studio.act", (c) => c.studio.act(act, ID), "POST", "/api/desk/studio/act", { ...(act as object), requestId: HEX }],
  ["conversations.ask", (c) => c.conversations.ask("q", ID), "POST", "/api/conversations/asks", { text: "q", startId: ID }],
  ["conversations.ask.reference", (c) => c.conversations.ask("why", ID, { card: { kind: "desk-card", key: "k1", title: "Synthetic card" }, evidence: ["e1"] }), "POST", "/api/conversations/asks", { text: "why", startId: ID, reference: { card: { kind: "desk-card", key: "k1", title: "Synthetic card" }, evidence: ["e1"] }, localOnly: true }],
  ["conversations.send", (c) => c.conversations.send("c-1", "Thanks", ID), "POST", "/api/conversations/c-1/inputs", { inputId: ID, text: "Thanks", mode: "queue", transport: "web" }],
  ["conversations.organize.pin", (c) => c.conversations.organize("a b/c", { pinned: true }), "PATCH", "/api/conversations/a%20b%2Fc", { pinned: true }],
  ["conversations.organize.archive", (c) => c.conversations.organize("c-1", { state: "archived" }), "PATCH", "/api/conversations/c-1", { state: "archived" }],
  ["settings.addVip", (c) => c.settings.addVip("@example.ch", "Example"), "POST", "/api/desk/vips", { address: "@example.ch", label: "Example" }],
  ["settings.addVip.noLabel", (c) => c.settings.addVip("ada@example.org", null), "POST", "/api/desk/vips", { address: "ada@example.org", label: null }],
  ["settings.removeVip", (c) => c.settings.removeVip("ada@example.org"), "DELETE", "/api/desk/vips?address=ada%40example.org", undefined],
  ["settings.addUnimportant", (c) => c.settings.addUnimportant("@shop.example", null), "POST", "/api/desk/unimportant", { address: "@shop.example", label: null }],
  ["settings.removeUnimportant", (c) => c.settings.removeUnimportant("news+x@shop.example"), "DELETE", "/api/desk/unimportant?address=news%2Bx%40shop.example", undefined],
  ["settings.changeCalendar", (c) => c.settings.changeCalendar({ source: "calendar", name: "Work", calendarId: "w1", enabled: false }), "PATCH", "/api/desk/calendars", { source: "calendar", name: "Work", calendarId: "w1", enabled: false }],
  ["settings.changeCalendar.color", (c) => c.settings.changeCalendar({ source: "ical", name: "Home", color: "#ff0000" }), "PATCH", "/api/desk/calendars", { source: "ical", name: "Home", color: "#ff0000" }],
  ["interruptions.set", (c) => c.interruptions.set({ code: "reminder.due", on: true }), "POST", "/api/desk/interruptions", { code: "reminder.due", on: true }],
  ["interruptions.set.vip", (c) => c.interruptions.set({ code: "mail.vip", target: "ada@example.org", on: false }), "POST", "/api/desk/interruptions", { code: "mail.vip", target: "ada@example.org", on: false }],
  ["notes.done", (c) => c.notes.done(7), "POST", "/api/desk/notes/done", { id: 7 }],
  ["ranking.correct", (c) => c.ranking.correct("meeting", "calendar", "less"), "POST", "/api/desk/corrections", { kind: "meeting", source: "calendar", mode: "less" }],
  ["ranking.correct.always", (c) => c.ranking.correct("reminder", "tana", "always"), "POST", "/api/desk/corrections", { kind: "reminder", source: "tana", mode: "always" }],
  ["ranking.undo", (c) => c.ranking.undo("meeting", "calendar"), "DELETE", "/api/desk/corrections?kind=meeting&source=calendar", undefined],
  ["ranking.undo.escaped", (c) => c.ranking.undo("meeting", "ical:a&b c"), "DELETE", "/api/desk/corrections?kind=meeting&source=ical%3Aa%26b+c", undefined],
  ["outline.ask", (c) => c.outline.ask({ row: "r", kind: "answer", question: "q" }, ID), "POST", "/api/desk/outline/ask", { requestId: ID, row: "r", kind: "answer", question: "q" }],
  ["mail.roundPutBack", (c) => c.mail.roundPutBack({ roundId: "round-1", revision: 4, key: "mail:a" }, ID), "POST", "/api/desk/mail/round", { action: "put-back", roundId: "round-1", revision: 4, key: "mail:a", requestId: HEX }],
  ["mail.roundUndo", (c) => c.mail.roundUndo("tok-1", ID), "POST", "/api/desk/mail/round", { action: "undo", token: "tok-1", requestId: HEX }],
];

describe("HTTP adapter sends what the call sites send", () => {
  for (const [name, run, method, url, body] of [...reads, ...writes]) {
    test(name, async () => {
      const { client, sent } = stub();
      await run(client);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.method).toBe(method);
      expect(sent[0]?.url).toBe(url);
      if (body) expect(sent[0]?.body).toEqual(body);
      else expect(sent[0]?.body).toBeUndefined();
    });
  }
});

test("trend changes carry the request UUID in the portfolio header and require a matching receipt", async () => {
  const input = { approved: true, expectedVersion: "a".repeat(64), action: { kind: "open", openingId: ID } } as const;
  const snapshot = {
    version: input.expectedVersion, day: "2026-12-15", dayStartedAt: 1797292800000, canRecord: true,
    trend: { outcome: "situational-awareness", goal: "G11", maturity: "provisional",
      openings: [], counterevidence: [], helped: null, missed: null, unknown: null, upkeepMinutes: null, proposal: null },
  };
  const write = (receipt: { requestId: string; replayed: boolean }) => createClient(async (url, request) => {
    expect(url).toBe("/api/desk/portfolio/outcomes/trend");
    expect(request).toMatchObject({ method: "POST", mode: "same-origin", cache: "no-store", redirect: "error" });
    expect(new Headers(request?.headers).get("X-Request-Id")).toBe(ID);
    expect(typeof request?.body === "string" ? JSON.parse(request.body) : null).toEqual(input);
    return Response.json({ ...snapshot, receipt });
  }).trend.write(input, ID);

  expect((await write({ requestId: ID, replayed: true })).ok).toBeTrue();
  expect((await write({ requestId: newRequestId(), replayed: false })).ok).toBeFalse();
});

describe("request ids", () => {
  test("newRequestId mints a fresh UUID each time", () => {
    const [a, b] = [newRequestId(), newRequestId()];
    expect(a).toMatch(DASHED);
    expect(b).toMatch(DASHED);
    expect(a).not.toBe(b);
  });
});

describe("failures", () => {
  test("a rejected fetch is a status 0 error", async () => {
    const client = createClient(async () => {
      throw new Error("down");
    });
    expect(await client.queue.desk()).toEqual({ ok: false, message: null, status: 0 });
    expect(await client.capture.ask("x")).toEqual({ ok: false, message: null, status: 0 });
  });

  test("a response that is not JSON keeps its status", async () => {
    const { client } = stub(() => new Response("<html>", { status: 200 }));
    expect(await client.mail.rules()).toEqual({ ok: false, message: null, status: 200 });
  });

  test("an error response carries Cortex's text", async () => {
    const { client } = stub(() => Response.json({ error: "No." }, { status: 503 }));
    expect(await client.conversations.ask("x", ID)).toMatchObject({ ok: false, message: "No.", status: 503 });
  });
});

describe("memory adapter", () => {
  test("a seeded call answers and is logged", async () => {
    const memory = createMemoryClient();
    memory.seed("queue.action", { ok: true, data: { done: 1 } });
    expect(await memory.queue.action("a", "k")).toEqual({ ok: true, data: { done: 1 } });
    expect(memory.calls).toEqual([{ name: "queue.action", args: ["a", "k"] }]);
  });

  test("an unseeded call fails visibly and is still logged", async () => {
    const memory = createMemoryClient();
    memory.seed("queue.action", { ok: true, data: {} });
    expect(await memory.capture.ask("x")).toEqual({ ok: false, message: null, status: 0 });
    expect(await memory.myDay()).toEqual({ ok: false, message: null, status: 0 });
    expect(memory.calls.map((c) => c.name)).toEqual(["capture.ask", "myDay"]);
  });

  test("a seeded function sees the arguments", async () => {
    const memory = createMemoryClient();
    memory.seed("conversations.ask", (text: string) => ({ ok: false, message: text, status: 404 }));
    expect(await memory.conversations.ask("c9", ID)).toEqual({ ok: false, message: "c9", status: 404 });
  });
});

test("builds a URL on the local Mission Control origin", () => {
  expect(cortexUrl("/api/desk")).toBe("http://127.0.0.1:8767/api/desk");
});

const fixture = served(outlineFixture());

test("write client sends UUID, date, revision and the command over HTTP, and preserves Cortex refusals", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const client = createClient(async (url, init) => {
    calls.push({ url, init });
    return init ? Response.json({ error: "The outline changed. Your draft is kept." }, { status: 409 }) : Response.json(fixture);
  });
  expect(await client.myDay()).toEqual({ ok: true, data: fixture });
  for (const command of [
    { op: "outline-add", revision: 12, parent: "project", title: "New" } as const,
    { op: "outline-move", revision: 12, id: "plain", parent: "area:me", index: 0 } as const,
    { op: "outline-complete", revision: 12, id: "due", confirm: true } as const,
    { op: "outline-reopen", revision: 12, id: "done", confirm: true } as const,
  ]) {
    expect(await client.myDay.change(DATE, command, ID)).toMatchObject({ ok: false, status: 409, message: "The outline changed. Your draft is kept." });
    const call = calls.at(-1)!;
    expect(call.url).toBe("/api/desk/my-day");
    expect(call.init?.method).toBe("POST");
    const body = JSON.parse(call.init!.body as string);
    expect(body).toMatchObject({ date: DATE, command });
    expect(body.requestId).toBe(ID);
  }
});

for (const port of [8767, 8795]) {
  test(`setup disables ranked mail over HTTP on port ${port}`, async () => {
    const h = harness({ answers: ["1", KEY, ""] });
    expect(await setup(["--port", String(port)], h.deps)).toBe(0);
    expect(h.posts).toEqual([{ url: `http://127.0.0.1:${port}/api/desk/interruptions`, body: JSON.stringify({ code: "mail.ranked", on: false }) }]);
  });
}

test("both adapters expose only named calls", () => {
  const deskHasOnlyNamedCalls: Extract<keyof DeskClient, "get" | "post"> extends never ? true : false = true;
  const memoryHasOnlyNamedCalls: Extract<keyof MemoryClient, "get" | "post"> extends never ? true : false = true;
  expect(deskHasOnlyNamedCalls && memoryHasOnlyNamedCalls).toBe(true);
  for (const client of [createClient(), createMemoryClient()]) {
    expect("get" in client).toBe(false);
    expect("post" in client).toBe(false);
  }
});

test("the conversation stream path is the conversation's /stream, with the id encoded", () => {
  expect(conversationStreamPath("c-1")).toBe("/api/conversations/c-1/stream");
  expect(conversationStreamPath("a b/c")).toBe("/api/conversations/a%20b%2Fc/stream");
});

test("the Desk, Studio and My Day GETs pass optional cancellation signals to fetch", async () => {
  const signals: (AbortSignal | null | undefined)[] = [];
  const client = createClient(async (_path, init) => {
    signals.push(init?.signal);
    return Response.json({});
  });
  const desk = new AbortController();
  const studio = new AbortController();
  const myDay = new AbortController();
  await Promise.all([client.desk(desk.signal), client.studio(studio.signal), client.myDay(myDay.signal)]);
  expect(signals).toEqual([desk.signal, studio.signal, myDay.signal]);
});

test("UI and test API paths stay in their respective clients and HTTP contract tests", () => {
  const root = join(import.meta.dir, "..");
  const matches = ["src/ui", "test"].flatMap(dir =>
    readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
      .filter(file => /\.tsx?$/.test(file) && readFileSync(join(root, dir, file), "utf8").includes("/api/"))
      .map(file => join(dir, file)),
  );
  const catalog = ["/api/desk/wall/v1/catalog", "/api/desk/portfolio/projects"];
  const discovery = "/api/desk/portfolio/discovery";
  const plan = ["/api/desk/portfolio/plan"];
  const outcomes = ["/api/desk/portfolio/outcomes"];
  const exactPaths = {
    "test/conversation-actions.test.tsx": [
      "/api/conversations/c-1", "/api/conversations/capabilities", "/api/desk/drafts",
      "/api/desk/balance-surfaces/destinations", "/api/conversations/c-1/proposals/${id}/confirm",
    ],
    "src/ui/api/outcomes.ts": outcomes,
    "test/strategy.test.tsx": outcomes,
    "src/ui/api/planning.ts": plan,
    "test/portfolio-planning.test.ts": plan,
    "src/ui/api/portfolio.ts": catalog,
    "src/ui/api/discovery.ts": [discovery],
    "test/portfolio.test.tsx": [...catalog, discovery],
  };
  const wall = ["src/ui/api/wall.ts", "src/ui/api/displays.ts", "src/ui/api/wall-layout.ts", "test/layout-editor.test.tsx", "src/ui/api/wall-pair.ts", "test/displays.test.tsx", "test/wall-client.test.ts"];
  expect(matches.sort()).toEqual(["src/ui/api/client.ts", "test/client-http.test.ts", ...wall, ...Object.keys(exactPaths)].sort());
  for (const [file, paths] of Object.entries(exactPaths)) {
    const source = readFileSync(join(root, file), "utf8");
    const actual = source.match(/\/api\/[^"'`\s]*/g) ?? [];
    expect(new Set(actual)).toEqual(new Set(paths));
  }
  for (const file of wall) {
    expect(readFileSync(join(root, file), "utf8")).not.toMatch(/\/api\/(?!desk\/wall\/v1\/)/);
  }
});

test("no source file but the client names the My Day path", () => {
  const src = join(import.meta.dir, "../src");
  const matches = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter(file => /\.tsx?$/.test(file) && readFileSync(join(src, file), "utf8").includes("/api/desk/my-day"));
  expect(matches).toEqual(["ui/api/client.ts"]);
});

test("keeps the original panel reads independent on an older compatible Desk", async () => {
  const client = createClient(async path => {
    if (path === "/api/desk/contract") return Response.json({ version: "2.2.0" });
    if (path === "/api/desk/live-work") return new Response(null, { status: 404 });
    if (["/api/desk", "/api/desk/studio", "/api/desk/my-day"].includes(path)) return Response.json({});
    throw new Error(`Unexpected request ${path}`);
  });
  const contract = await client.contract();
  expect(contract.ok && sameDeskApiMajor(contract.data.version)).toBe(true);
  const [liveWork, desk, studio, myDay] = await Promise.all([client.liveWork(), client.desk(), client.studio(), client.myDay()]);
  expect(liveWork).toEqual({ ok: false, status: 404, message: null });
  expect([desk.ok, studio.ok, myDay.ok]).toEqual([true, true, true]);
});

test("attention posts exactly the requested intent, rejects mismatched previews and distinguishes stale confirmations", async () => {
  const id = newRequestId();
  const request = { phase: "work", until: 1000 } as const;
  const frame = { ...request, timeZone: "Europe/Zurich", commitments: [], gaps: [], shares: [], held: [] };
  const reply = { frame, version: "preview", confirmed: false };
  const calls: { path: string; init?: RequestInit }[] = [];
  const client = createClient(async (path, init) => {
    calls.push({ path, init });
    return calls.length === 3 ? Response.json({}, { status: 409 }) : Response.json(reply);
  });
  expect(await client.attention(request, id)).toEqual({ ok: true, data: reply });
  expect(calls[0].path).toBe("/api/desk/attention");
  expect(calls[0].init?.method).toBe("POST");
  expect(new Headers(calls[0].init?.headers).get("X-Request-Id")).toBe(id);
  expect(calls[0].init?.body).toBe(JSON.stringify(request));
  expect((await client.attention({ ...request, until: 999 }, newRequestId())).ok).toBe(false);
  expect(await client.attention({ ...request, version: "preview" }, newRequestId())).toMatchObject({ ok: false, status: 409 });
});

test("follow-up requests send the original confirmation UUID, then read the receipt without writing", async () => {
  const requestId = newRequestId();
  const input = { conversationId: crypto.randomUUID(), checkAt: 2000, version: "a".repeat(64) };
  const receipt = { requestId, conversationId: input.conversationId, checkAt: 2000, taskId: "task", status: "created", verifiedAt: 1500, due: false };
  const sent: RequestInit[] = [];
  const client = createClient(async (path, init) => {
    expect(path).toBe("/api/desk/follow");
    sent.push(init ?? {});
    if (sent.length === 1) throw new Error("response lost");
    return Response.json(init?.method === "POST" ? { receipt } : { receipts: [receipt] });
  });
  expect((await client.follow(input, requestId)).ok).toBe(false);
  expect((await client.follow(input, requestId)).ok).toBe(true);
  expect((await client.receipts()).ok).toBe(true);
  for (const call of sent.slice(0, 2)) {
    expect(new Headers(call.headers).get("X-Request-Id")).toBe(requestId);
    expect(call.body).toBe(JSON.stringify(input));
  }
  expect(sent[2]?.body).toBeUndefined();
  expect(sent[2]?.method ?? "GET").toBe("GET");
});

test("the preview reads the exact Week revision and rejects invalid or cancelled requests", async () => {
  const { preview } = previewFixture();
  const urls: string[] = [];
  const client = createClient(async (url, init) => {
    expect(init?.method ?? "GET").toBe("GET");
    expect(init?.cache).toBe("no-store");
    expect(init?.redirect).toBe("error");
    expect(init?.body).toBeUndefined();
    urls.push(url);
    return Response.json(preview);
  });
  expect(await client.weekPreview(preview.revision)).toEqual({ ok: true, data: preview });
  expect((await client.weekPreview("a&revision=b")).ok).toBe(false);
  expect((await client.weekPreview(preview.revision, AbortSignal.abort())).ok).toBe(false);
  expect(urls).toEqual(["/api/desk/week/preview?revision=" + preview.revision]);
});
