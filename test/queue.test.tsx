import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createClient, newRequestId, type Fetch } from "@desk/client";
import { QueueContext } from "../src/ui/cards/act";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { buildQueue, EMPTY_SESSION, pin, skip } from "../src/ui/queue/order";
import { taskCard } from "../src/ui/queue/around";
import { QueueBody } from "../src/ui/queue/queue-view";
import { loadDesk } from "../src/ui/queue/use-desk";
import { STARTED, DAY, item, NOW, studio, thread, view } from "./fixtures/desk";

const HOUR = 60 * 60 * 1000;

describe("buildQueue", () => {
  const desk = view({
    items: [
      item({ key: "old", kind: "reminder", score: 9, since: NOW - 48 * HOUR }),
      item({ key: "fresh", kind: "sensor", score: 2, since: NOW - HOUR }),
      item({ key: "agent", kind: "agent-blocked", score: 1 }),
    ],
    myDay: { ...STARTED, date: DAY, items: [{ task: { id: "t1", title: "Write the report" }, areaTitle: "Work" }] },
  });

  test("orders waiting agents, waiting threads, fresh items, other items, then today's list", () => {
    const queue = buildQueue(desk, studio(thread("s1", true), thread("s2", false, true)), EMPTY_SESSION, NOW);
    expect(queue.map((e) => e.k)).toEqual(["i:agent", "t:s1", "i:fresh", "i:old", "d:t1", "day:close"]);
  });

  test("a proposed day is one entry where the tasks start; a started day ends with the close card; a closed day adds none", () => {
    const items = [{ task: { id: "t1", title: "Write the report" }, areaTitle: "Work" }, { task: { id: "t2", title: "Call the bank" }, areaTitle: "Home" }];
    const withDay = (phase: "proposed" | "started" | "closed") => buildQueue({ ...desk, myDay: { ...STARTED, phase, date: DAY, items } }, null, EMPTY_SESSION, NOW).map((e) => e.k);
    expect(withDay("proposed")).toEqual(["i:agent", "i:fresh", "i:old", "day:proposal"]);
    expect(withDay("started")).toEqual(["i:agent", "i:fresh", "i:old", "d:t1", "d:t2", "day:close"]);
    expect(withDay("closed")).toEqual(["i:agent", "i:fresh", "i:old"]);
    expect(buildQueue({ ...desk, myDay: { ...STARTED, date: DAY, items: [] } }, null, EMPTY_SESSION, NOW).map((e) => e.k)).toEqual(["i:agent", "i:fresh", "i:old", "day:close"]);
    expect(buildQueue({ ...desk, myDay: { ...STARTED, phase: "later" as never, date: DAY, items } }, null, EMPTY_SESSION, NOW).map((e) => e.k)).toEqual(["i:agent", "i:fresh", "i:old"]);
    const proposed = buildQueue({ ...desk, myDay: { ...STARTED, phase: "proposed", date: DAY, items } }, null, EMPTY_SESSION, NOW);
    expect(taskCard(proposed, "t2")?.k).toBe("day:proposal");
    expect(buildQueue({ ...desk, myDay: { ...STARTED, phase: "proposed", date: DAY, items: [] } }, null, EMPTY_SESSION, NOW).map((e) => e.k)).toEqual(["i:agent", "i:fresh", "i:old"]);
  });

  test("a mail hand-off sits right after waiting agents and before mail sweeps and mail", () => {
    const queue = buildQueue(
      view({
        items: [
          item({ key: "mail:1", kind: "mail", score: 90 }),
          item({ key: "assistant:h1", kind: "mail-handoff", score: 60 }),
          item({ key: "agent", kind: "agent-blocked", score: 1 }),
          item({ key: "old", kind: "reminder", score: 9 }),
        ],
        mailSweeps: [{ id: "news", kind: "sweep", basis: "list", target: "archive", title: "", why: "", mails: [{ key: "m1", from: "A", subject: "S" }] }],
      }),
      null,
      EMPTY_SESSION,
      NOW,
    );
    expect(queue.map((e) => `${e.type}:${e.k}`)).toEqual(["agent:i:agent", "handoff:i:assistant:h1", "sweep:s:news", "mail:i:mail:1", "item:i:old"]);
  });

  test("a thread joins the queue only when Cortex marks it as waiting", () => {
    const waiting = thread("a", true);
    const answered = { ...thread("b", false, true), notes: waiting.notes };
    const queue = buildQueue(view(), studio(waiting, answered), EMPTY_SESSION, NOW);
    expect(queue.map((e) => e.k)).toEqual(["t:a"]);
  });

  test("skip moves an entry to the end and pin brings one to the front", () => {
    const skipped = buildQueue(desk, null, skip(EMPTY_SESSION, "i:agent"), NOW);
    expect(skipped.at(-1)?.k).toBe("i:agent");
    const pinned = buildQueue(desk, null, pin(EMPTY_SESSION, "d:t1"), NOW);
    expect(pinned[0]?.k).toBe("d:t1");
  });
});

describe("client", () => {
  test("returns Cortex's error text on a failed write", async () => {
    const fetchStub: Fetch = async () => new Response(JSON.stringify({ ok: false, error: "Ranger actions are not set up on this stack." }), { status: 409 });
    const result = await createClient(fetchStub).queue.action("ranger.approve", "k");
    expect(result).toMatchObject({ ok: false, message: "Ranger actions are not set up on this stack.", status: 409 });
  });

  test("reports a network failure without a message", async () => {
    const fetchStub: Fetch = async () => {
      throw new TypeError("offline");
    };
    expect(await createClient(fetchStub).desk()).toEqual({ ok: false, message: null, status: 0 });
  });

  test("sends writes as same-origin JSON", async () => {
    let seen: RequestInit | undefined;
    const fetchStub: Fetch = async (_input, init) => {
      seen = init;
      return new Response("{}");
    };
    await createClient(fetchStub).queue.ruling("k", "Use SQLite.", newRequestId());
    expect(seen?.method).toBe("POST");
    expect(new Headers(seen?.headers).get("content-type")).toBe("application/json");
  });

  test("a failed poll keeps the last good data", async () => {
    const good = view({ items: [item({ key: "x", kind: "sensor" })] });
    const failing: Fetch = async () => new Response("", { status: 502 });
    const next = await loadDesk(createClient(failing), { view: good, studio: null, error: null });
    expect(next.view).toBe(good);
    expect(next.error).toEqual({ message: null });
  });
});

describe("queue rendering", () => {
  const render = (state: Parameters<typeof QueueBody>[0]["state"], locale: "en" | "de" = "en") =>
    renderToStaticMarkup(
      <I18nProvider value={createI18n(locale)}>
        <QueueContext.Provider value={{ client: createClient(async () => new Response("{}")), refresh: () => {} }}>
          <QueueBody state={state} session={EMPTY_SESSION} setSession={() => {}} now={NOW} />
        </QueueContext.Provider>
      </I18nProvider>,
    );

  test("shows the first card with the agent's choices", () => {
    const html = render({
      view: view({
        items: [
          item({
            key: "a",
            kind: "decision",
            title: "Which database?",
            actions: [{ id: "ranger.rule", role: "primary", wired: true }],
            explanation: { sentence: "The agent needs a database choice.", choices: [{ label: "SQLite", consequence: "Simple, local.", ruling: "Use SQLite." }] },
          }),
        ],
      }),
      studio: null,
      error: null,
    });
    expect(html).toContain("Which database?");
    expect(html).toContain("SQLite");
    expect(html).toContain("Decide and tell the agent");
    expect(html).toContain("1 card");
  });

  test("renders a task-handoff item as a card", () => {
    const html = render({
      view: view({
        items: [
          item({
            key: "handoff:h1",
            kind: "task-handoff",
            title: "Codex finished “Draft the memo”",
            actions: [{ id: "task.done", role: "primary", wired: true }],
            handoff: { id: "h1", state: "ready", line: "Done", since: NOW, result: "The memo." },
          }),
        ],
      }),
      studio: null,
      error: null,
    });
    expect(html).toContain("Codex finished “Draft the memo”");
    expect(html).toContain("1 card");
  });

  test("renders a front mail hand-off as the hand-off card, named after Cortex's assistant", () => {
    const html = render({
      view: view({
        assistantName: "Ivy",
        items: [
          item({
            key: "assistant:h1",
            kind: "mail-handoff",
            title: "Ivy drafted a reply to Ada",
            actions: [{ id: "assistant.approve", role: "primary", wired: true }],
            handoff: { id: "h1", state: "ready", line: "Ready.", since: NOW, findings: ["Found it."], draft: "Hi Ada" },
          }),
        ],
      }),
      studio: null,
      error: null,
    });
    expect(html).toContain("From Ivy");
    expect(html).toContain("Save as draft");
    expect(html).toContain("Hi Ada");
  });

  test("shows the empty state in German", () => {
    expect(render({ view: view(), studio: null, error: null }, "de")).toContain("Nichts braucht dich gerade.");
  });

  test("shows Cortex's error and keeps the cards", () => {
    const html = render({ view: view({ items: [item({ key: "x", kind: "sensor", title: "Still here" })] }), studio: null, error: { message: "Desk is busy." } });
    expect(html).toContain("Desk is busy.");
    expect(html).toContain("Still here");
  });
});

describe("buildQueue with a mail round", () => {
  const round = (overrides: Partial<NonNullable<ReturnType<typeof view>["mailRound"]>> = {}) => ({
    id: "round-1",
    revision: 1,
    due: true,
    nextScheduledAt: "2026-11-13T12:30:00.000Z",
    waiting: 0,
    groups: [],
    mails: [{ key: "mail:1", from: "Ada", subject: "Budget" }, { key: "mail:2", from: "Grace", subject: "Offsite" }],
    unavailable: { mail: [], calendar: [] },
    ...overrides,
  });
  const items = [
    item({ key: "mail:1", kind: "mail", score: 90 }),
    item({ key: "mail:2", kind: "mail", score: 80 }),
    item({ key: "mail:vip", kind: "mail", score: 10, interrupt: { delivery: "pending", reason: { code: "mail.vip", target: "ada@example.org" } } }),
    item({ key: "waiting:1", kind: "mail-waiting", score: 5 }),
    item({ key: "assistant:h1", kind: "mail-handoff", score: 60 }),
    item({ key: "agent", kind: "agent-blocked", score: 1 }),
    item({ key: "old", kind: "reminder", score: 9 }),
  ];
  const sweeps = [{ id: "news", kind: "sweep" as const, basis: "list" as const, target: "archive" as const, title: "", why: "", mails: [{ key: "m1", from: "A", subject: "S" }] }];
  const keys = (mailRound?: ReturnType<typeof round>) => buildQueue(view({ items, mailSweeps: sweeps, ...(mailRound ? { mailRound } : {}) }), null, EMPTY_SESSION, NOW).map((e) => `${e.type}:${e.k}`);

  test("a due round is one entry where sweeps stood, and no mail or sweep entry is left but an interrupting mail", () => {
    expect(keys(round())).toEqual(["mail:i:mail:vip", "agent:i:agent", "handoff:i:assistant:h1", "round:r:round-1", "item:i:old", "item:i:waiting:1"]);
  });

  test("a round that is not due, or empty, adds no entry and still keeps mail and sweeps off the queue", () => {
    const without = ["mail:i:mail:vip", "agent:i:agent", "handoff:i:assistant:h1", "item:i:old", "item:i:waiting:1"];
    expect(keys(round({ due: false }))).toEqual(without);
    expect(keys(round({ mails: [] }))).toEqual(without);
  });

  test("without a round from Cortex the queue is as before", () => {
    expect(keys()).toEqual(["mail:i:mail:vip", "agent:i:agent", "handoff:i:assistant:h1", "sweep:s:news", "mail:i:mail:1", "mail:i:mail:2", "item:i:old", "item:i:waiting:1"]);
  });

  test("Skip moves the whole round to the end", () => {
    const queue = buildQueue(view({ items, mailRound: round() }), null, skip(EMPTY_SESSION, "r:round-1"), NOW);
    expect(queue.at(-1)?.k).toBe("r:round-1");
  });
});
