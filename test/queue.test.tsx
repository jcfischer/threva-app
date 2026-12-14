import { describe, expect, test } from "bun:test";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createClient, newRequestId, type Fetch } from "@desk/client";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { DeskItem } from "@desk/types";
import { QueueContext } from "../src/ui/cards/act";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { buildQueue, EMPTY_SESSION, pin, skip, skipFront, type Session } from "../src/ui/queue/order";
import { taskCard } from "../src/ui/queue/around";
import { QueueBody, QueueView } from "../src/ui/queue/queue-view";
import { loadDesk } from "../src/ui/queue/use-desk";
import { STARTED, DAY, item, NOW, studio, thread, view } from "./fixtures/desk";
import { mountDom } from "./fixtures/dom";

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
    expect(render({ view: view(), studio: null, error: null }, "de")).toContain("Keine Karten in dieser Liste.");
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

  const front = (session: Session) => {
    const entry = buildQueue(view({ items, mailRound: round() }), null, session, NOW).find((e) => e.type === "round");
    if (entry?.type !== "round") throw new Error("no round entry");
    return entry;
  };
  const mailOf = (entry: ReturnType<typeof front>) => (entry.step.kind === "mail" ? entry.step.mail.key : entry.step.sweep.id);

  test("Not now on a round passes the mail it shows and keeps the round in place", () => {
    const session = skipFront(EMPTY_SESSION, front(EMPTY_SESSION));
    expect(mailOf(front(session))).toBe("mail:2");
    expect(buildQueue(view({ items, mailRound: round() }), null, session, NOW).at(-1)?.k).not.toBe("r:round-1");
  });

  test("Not now on the round's last mail not yet passed moves the round to the end, and it comes back with the first mail passed", () => {
    const once = skipFront(EMPTY_SESSION, front(EMPTY_SESSION));
    const twice = skipFront(once, front(once));
    expect(buildQueue(view({ items, mailRound: round() }), null, twice, NOW).at(-1)?.k).toBe("r:round-1");
    expect(mailOf(front(twice))).toBe("mail:1");
    expect(mailOf(front(pin(twice, "r:round-1")))).toBe("mail:1");
  });
});

describe("ranking menu", () => {
  const meeting = (overrides: Partial<DeskItem> = {}) => item({ key: "calendar:budget", kind: "meeting", source: "calendar", title: "Budget call with Ada", ...overrides });
  const MESSAGE = '"Meetings, from calendar" rank lower from now on. You can undo this under Ranking in the margin.';

  async function mountQueue(client: MemoryClient, run: (scope: HTMLElement, sessions: Session[]) => Promise<void>) {
    const dom = mountDom(["Element", "HTMLElement", "Node"]);
    const sessions: Session[] = [];
    const render = async () => {
      const read = await client.queue.desk();
      dom.root.render(
        <I18nProvider value={createI18n("en")}>
          <QueueView client={client} state={{ view: read.ok ? read.data : view(), studio: null, error: null, refresh: () => void render() }}
            session={EMPTY_SESSION} setSession={(s) => { sessions.push(s); }} now={NOW} />
        </I18nProvider>,
      );
    };
    await act(async () => { await render(); });
    try {
      await run(dom.container, sessions);
    } finally {
      await dom.cleanup();
    }
  }

  const button = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll("button")).find((b) => b.textContent === text);
  const menuItems = (scope: ParentNode) => Array.from(scope.querySelectorAll('[role="menu"] [role="menuitem"]')).map((b) => b.textContent);
  const click = (el: Element | undefined) => act(async () => { (el as HTMLElement).click(); });
  const settle = () => act(async () => { await Promise.resolve(); });
  const reads = (client: MemoryClient) => client.calls.filter((c) => c.name === "queue.desk").length;
  const ranking = (client: MemoryClient) => client.calls.filter((c) => c.name.startsWith("ranking.")).map((c) => [c.name, ...c.args]);

  test("Less like this sends the item's kind and source, shows Cortex's message above the card and reads the Desk again", async () => {
    const client = createMemoryClient();
    client.seed("queue.desk", { ok: true, data: view({ items: [meeting()] }) });
    client.seed("ranking.correct", { ok: true, data: { message: MESSAGE } });
    await mountQueue(client, async (scope) => {
      expect(scope.querySelector('[role="menu"]')).toBeNull();
      await click(button(scope, "Change ranking"));
      expect(menuItems(scope)).toEqual(["Less like this", "Always show this first"]);
      const before = reads(client);
      await click(button(scope, "Less like this"));
      await settle();
      expect(ranking(client)).toEqual([["ranking.correct", "meeting", "calendar", "less"]]);
      expect(reads(client)).toBe(before + 1);
      const status = scope.querySelector('.toast[role="status"]');
      expect(status?.textContent).toBe(MESSAGE);
      expect(status!.compareDocumentPosition(scope.querySelector(".card")!) & 4).toBe(4);
      expect(scope.querySelector('[role="menu"]')).toBeNull();
    });
  });

  test("with a correction set the menu offers the other mode and a reset, and the reset sends the DELETE", async () => {
    const client = createMemoryClient();
    client.seed("queue.desk", { ok: true, data: view({ items: [meeting({ correction: "less" })] }) });
    client.seed("ranking.undo", { ok: true, data: { message: "The Desk ranks those items by its base rules again." } });
    await mountQueue(client, async (scope) => {
      await click(button(scope, "Change ranking"));
      expect(menuItems(scope)).toEqual(["Always show this first", "Rank by the usual rules again"]);
      await click(button(scope, "Rank by the usual rules again"));
      await settle();
      expect(ranking(client)).toEqual([["ranking.undo", "meeting", "calendar"]]);
      expect(scope.querySelector('.toast[role="status"]')?.textContent).toBe("The Desk ranks those items by its base rules again.");
    });
  });

  test("a mail card and a read-only card have no Ranking menu", async () => {
    for (const shown of [item({ key: "mail:1", kind: "mail", source: "mail", title: "Hello" }), meeting({ readOnly: true })]) {
      const client = createMemoryClient();
      client.seed("queue.desk", { ok: true, data: view({ items: [shown] }) });
      await mountQueue(client, async (scope) => {
        expect(scope.querySelector(".card")).not.toBeNull();
        expect(button(scope, "Change ranking")).toBeUndefined();
      });
    }
  });

  for (const [status, error] of [[400, "Mail is corrected one mail at a time."], [404, "There is no such correction."]] as const) {
    test(`a ${status} shows Cortex's error beside the menu, changes nothing and the menu works again`, async () => {
      const client = createMemoryClient();
      client.seed("queue.desk", { ok: true, data: view({ items: [meeting()] }) });
      client.seed("ranking.correct", { ok: false, status, message: error });
      await mountQueue(client, async (scope) => {
        const before = reads(client);
        await click(button(scope, "Change ranking"));
        await click(button(scope, "Always show this first"));
        await settle();
        expect(scope.querySelector('.ranking-menu [role="alert"]')?.textContent).toBe(error);
        expect(reads(client)).toBe(before);
        expect(scope.querySelector('.toast[role="status"]')).toBeNull();
        expect(button(scope, "Change ranking")?.disabled).toBe(false);
        client.seed("ranking.correct", { ok: true, data: { message: "ok" } });
        await click(button(scope, "Change ranking"));
        await click(button(scope, "Always show this first"));
        await settle();
        expect(ranking(client)).toEqual([["ranking.correct", "meeting", "calendar", "always"], ["ranking.correct", "meeting", "calendar", "always"]]);
        expect(scope.querySelector('.ranking-menu [role="alert"]')).toBeNull();
      });
    });
  }

  test("Escape or a click outside closes the menu without sending anything, and Escape does not skip the card", async () => {
    const client = createMemoryClient();
    client.seed("queue.desk", { ok: true, data: view({ items: [meeting(), item({ key: "other", kind: "reminder" })] }) });
    await mountQueue(client, async (scope, sessions) => {
      await click(button(scope, "Change ranking"));
      expect(scope.querySelector('[role="menu"]')).not.toBeNull();
      await act(async () => { button(scope, "Less like this")!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
      expect(scope.querySelector('[role="menu"]')).toBeNull();
      expect(sessions).toEqual([]);
      await click(button(scope, "Change ranking"));
      await act(async () => { document.body.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true })); });
      expect(scope.querySelector('[role="menu"]')).toBeNull();
      expect(ranking(client)).toEqual([]);
    });
  });
});
