import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { newRequestId } from "@desk/request-id";
import { outcomesClient } from "@desk/outcomes";
import type { OutcomeWorkspace, OutcomeRequest } from "@the-metafactory/cortex/desk-api";
import { Strategy, TrialNow, useTrialDrafts } from "../src/ui/portfolio/strategy";
import type { Window as HappyWindow } from "happy-dom";
import { App } from "../src/ui/app";
import { createMemoryClient } from "@desk/memory-client";
import { inputText, mountDom, type MountedDom } from "./fixtures/dom";
import { item, seededApp, view } from "./fixtures/desk";
import { buildQueue, EMPTY_SESSION } from "../src/ui/queue/order";

const path = "/api/desk/portfolio/outcomes";
const version = "a".repeat(64);
const first = { id: "garden", goal: "G1", title: "Garden", trial: "Try a drip feed", criterion: "Soil stays moist", provisional: true } as const;
const second = { ...first, id: "kitchen", title: "Kitchen", trial: "Label jars", criterion: "Find spices faster" };
const base: OutcomeWorkspace = { version, outcomes: [first, second], reviews: [] };
const review = { outcome: "kitchen", result: "mixed", note: "Labels helped", savedMinutes: 0, upkeepMinutes: null } as const;

test("private outcome reads accept empty records and reject malformed evidence", async () => {
  const read = (data: unknown) => outcomesClient(async (url, init) => {
    expect(url).toBe(path);
    expect(init).toMatchObject({ method: "GET", mode: "same-origin", cache: "no-store", redirect: "error" });
    return Response.json(data);
  }).read();
  expect((await read({ ...base, outcomes: [] })).ok).toBeTrue();
  for (const bad of [
    { outcomes: [first, first] }, { outcomes: [{ ...first, provisional: false }] },
    { receipt: { requestId: newRequestId(), replayed: false } },
    { reviews: [{ ...review, at: 1, outcome: "absent" }] }, { reviews: [{ ...review, at: 1, savedMinutes: -1 }] },
    { reviews: [{ ...review, at: 1, result: "confirmed" }] },
  ]) expect((await read({ ...base, ...bad })).ok).toBeFalse();
});

test("fresh writes require a matching request receipt and the actual saved evidence", async () => {
  const id = newRequestId();
  const input: OutcomeRequest = { expectedVersion: version, approved: true, action: { kind: "review", review } };
  const receipt = { requestId: id, replayed: false };
  const submit = (patch: object) => outcomesClient(async (url, init) => {
    expect(url).toBe(path);
    expect(init).toMatchObject({ method: "POST", mode: "same-origin", redirect: "error", cache: "no-store" });
    expect(new Headers(init?.headers).get("X-Request-Id")).toBe(id);
    expect(JSON.parse(init?.body as string)).toEqual(input);
    return Response.json({ ...base, version: "b".repeat(64), receipt, reviews: [{ ...review, at: 1 }], ...patch });
  }).submit(input, id);
  expect((await submit({})).ok).toBeTrue();
  expect((await submit({ receipt: { ...receipt, requestId: newRequestId() } })).ok).toBeFalse();
  expect((await submit({ reviews: [] })).ok).toBeFalse();
  expect((await submit({ reviews: [{ ...review, savedMinutes: null, at: 1 }] })).ok).toBeFalse();
  expect((await submit({ reviews: [], receipt: { ...receipt, replayed: true } })).ok).toBeTrue();
});

let dom: MountedDom;
beforeEach(() => { dom = mountDom(["FormData"]); });
afterEach(async () => { await dom.cleanup(); });

async function click(name: string) {
  const button = Array.from(dom.container.querySelectorAll("button")).find(b => b.textContent === name);
  if (!button) throw Error(name);
  await act(async () => { button.click(); });
}

async function mount(client: ReturnType<typeof outcomesClient>, jump = (_key: string) => {}) {
  const items = [
    item({ kind: "mail", key: "one", urgency: "today", title: "First", why: "First reason", score: 1 }),
    item({ kind: "mail", key: "later", urgency: "waiting", title: "Other" }),
    item({ kind: "mail", key: "two", urgency: "today", title: "Second", score: 100 }),
  ];
  const queue = buildQueue(view({ items }), null, EMPTY_SESSION, Date.now());
  function Example({ visit }: { visit: number }) {
    return <Strategy key={visit} drafts={useTrialDrafts()} client={client} items={items} queue={queue} selected="kitchen" choose={() => {}} openDay={jump} />;
  }
  let visit = 0;
  const open = async () => { await act(async () => { dom.root.render(<Example visit={++visit} />); }); };
  await open();
  return open;
}

test("the chosen trial shows today's items in server order and pins the requested Day entry", async () => {
  const opened: string[] = [];
  await mount(outcomesClient(async () => Response.json(base)), key => opened.push(key));
  const section = dom.container.querySelector(".trial-now")!;
  expect(dom.container.textContent).toContain("Label jars");
  expect(dom.container.textContent).toContain("Find spices faster");
  expect(section.textContent).toContain("First reason");
  expect(section.textContent.indexOf("First")).toBeLessThan(section.textContent.indexOf("Second"));
  expect(section.textContent).not.toContain("Other");
  await click("Open in Day");
  expect(opened).toEqual(["i:one"]);
});

async function fillReview() {
  const note = dom.container.querySelector<HTMLTextAreaElement>("textarea[name=note]")!;
  const saved = dom.container.querySelector<HTMLInputElement>("input[name=savedMinutes]")!;
  await act(async () => {
    dom.container.querySelector<HTMLInputElement>("input[value=mixed]")!.click();
  });
  await inputText(note, review.note);
  await inputText(saved, "0");
}

test.each([403, 404])("private trials fail closed for HTTP %i", async status => {
  await mount(outcomesClient(async () => new Response(null, { status })));
  expect(dom.container.querySelector('[role="alert"]')?.textContent).toContain("Private trials are unavailable");
  expect(dom.container.querySelector("form")).toBeNull();
  expect(dom.container.querySelector(".trial-now")).toBeNull();
});

test("a denied write clears private data and the draft", async () => {
  await mount(outcomesClient(async (_, init) => init?.method === "POST" ? new Response(null, { status: 403 }) : Response.json(base)));
  await fillReview();
  await click("Save review");
  expect(dom.container.textContent).not.toContain("Label jars");
  await click("Reload");
  expect(dom.container.querySelector("textarea")?.value).toBe("");
});

test("a conflict requires fresh confirmation and preserves the draft through reload", async () => {
  const writes: OutcomeRequest[] = [];
  const next = "c".repeat(64);
  await mount(outcomesClient(async (_, init) => {
    if (init?.method !== "POST") return Response.json({ ...base, version: writes.length ? next : version });
    writes.push(JSON.parse(init.body as string));
    if (writes.length === 1) return new Response(null, { status: 409 });
    return Response.json({ ...base, version: "e".repeat(64), reviews: [{ ...review, at: 1 }],
      receipt: { requestId: new Headers(init.headers).get("X-Request-Id"), replayed: false } });
  }));
  await fillReview();
  await click("Save review");
  expect(dom.container.textContent).toContain("The trials changed");
  expect(writes).toEqual([{ approved: true, expectedVersion: version, action: { kind: "review", review } }]);
  await click("Reload");
  expect(writes.length).toBe(1);
  expect(dom.container.querySelector("textarea")?.value).toBe(review.note);
  await click("Save review");
  expect(writes[1]).toEqual({ ...writes[0], expectedVersion: next });
  expect(dom.container.querySelector("textarea")?.value).toBe("");
  expect(dom.container.querySelector(".trial-history")?.textContent).toContain("Minutes saved · 0 · Upkeep (min) · Unknown");
});

test("an ambiguous save retries the same body and UUID", async () => {
  const calls: { id: string | null; body: unknown }[] = [];
  await mount(outcomesClient(async (_, init) => {
    if (init?.method !== "POST") return Response.json(base);
    const id = new Headers(init.headers).get("X-Request-Id");
    calls.push({ id, body: init.body });
    return calls.length === 1 ? new Response(null, { status: 503 })
      : Response.json({ ...base, reviews: [{ ...review, at: 1 }], receipt: { requestId: id, replayed: true } });
  }));
  await fillReview();
  await click("Save review");
  await click("Retry save");
  expect(calls[0].id).toBeTruthy();
  expect(calls[1]).toEqual(calls[0]);
  expect(dom.container.textContent).toContain("Saved privately.");
});

test("direct Strategy entry can pin a Day item and return to the chosen trial with its draft", async () => {
  const api = createMemoryClient();
  seededApp(api, { desk: view({ items: [
    item({ kind: "mail", key: "one", title: "Read this", score: 1 }),
    item({ kind: "mail", key: "two", title: "Higher rank", score: 20 }),
  ] }) });
  const saved = globalThis.fetch;
  const methods: string[] = [];
  try {
    globalThis.fetch = Object.assign(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (url !== path) return new Response(null, { status: 404 });
      methods.push(init?.method ?? "GET");
      return Response.json(base);
    }, { preconnect: saved.preconnect });
    (window as unknown as HappyWindow).happyDOM.setURL("http://localhost/?view=strategy");
    await act(async () => { dom.root.render(<App client={api} />); });
    const select = dom.container.querySelector<HTMLSelectElement>("select[name=outcome]")!;
    await act(async () => {
      select.value = second.id;
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    await fillReview();
    await click("Open in Day");
    expect(dom.container.querySelector(".cards .card .q")?.textContent).toBe("Read this");
    await click("Back to trial");
    expect(dom.container.querySelector<HTMLSelectElement>("select[name=outcome]")?.value).toBe(second.id);
    expect(dom.container.querySelector<HTMLTextAreaElement>("textarea[name=note]")?.value).toBe(review.note);
    expect(dom.container.querySelector<HTMLInputElement>("input[name=savedMinutes]")?.value).toBe("0");
    expect(dom.container.querySelector<HTMLInputElement>("input[value=mixed]")?.checked).toBeTrue();
    expect(methods).toEqual(["GET", "GET"]);
  } finally {
    globalThis.fetch = saved;
  }
});

test("Day falls back to its first entry and never offers a jump for items outside the queue", async () => {
  const waiting = item({ key: "later", kind: "mail", title: "Read later", urgency: "waiting" });
  const queue = buildQueue(view({ items: [waiting] }), null, EMPTY_SESSION, Date.now());
  const opened: string[] = [];
  const openDay = (key: string) => { opened.push(key); };
  await act(async () => { dom.root.render(<TrialNow items={[waiting]} queue={queue} openDay={openDay} />); });
  expect(dom.container.textContent).toContain("Read later");
  await click("Open in Day");
  expect(opened).toEqual(["i:later"]);
  await act(async () => { dom.root.render(<TrialNow items={[{ ...waiting, urgency: "today" }]} queue={[]} openDay={openDay} />); });
  expect(dom.container.textContent).toContain("Outside the Day queue");
  expect(dom.container.querySelector("button")).toBeNull();
  await act(async () => { dom.root.render(<TrialNow items={[]} queue={[]} openDay={openDay} />); });
  expect(dom.container.textContent).toContain("Nothing in Day yet");
});

test("adding an outcome needs an exact saved provisional outcome attached to its goal", async () => {
  const id = newRequestId();
  const add = (data: unknown[]) => outcomesClient(async () => Response.json({
    ...base, outcomes: data, receipt: { requestId: id, replayed: false },
  })).submit({ approved: true, expectedVersion: version, action: { kind: "add", outcomes: [first] } }, id);
  expect((await add([first])).ok).toBeTrue();
  expect((await add([{ ...first, goal: "G2" }])).ok).toBeFalse();
  expect((await add([])).ok).toBeFalse();
});

test("a failed read hides the workspace without losing unsaved evidence", async () => {
  let reads = 0;
  const reopen = await mount(outcomesClient(async () => ++reads === 2
    ? new Response(null, { status: 503 }) : Response.json(base)));
  await fillReview();
  await reopen();
  expect(dom.container.querySelector("textarea")).toBeNull();
  await click("Reload");
  expect(dom.container.querySelector("textarea")?.value).toBe(review.note);
});

test("an older save response cannot erase a newer draft on return", async () => {
  const pending = Promise.withResolvers<Response>();
  let requestId: string | null = null;
  const reopen = await mount(outcomesClient(async (_, init) => {
    if (init?.method !== "POST") return Response.json(base);
    requestId = new Headers(init.headers).get("X-Request-Id");
    return pending.promise;
  }));
  await fillReview();
  await click("Save review");
  await reopen();
  await inputText(dom.container.querySelector("textarea")!, "A second observation");
  await act(async () => {
    pending.resolve(Response.json({ ...base, reviews: [{ ...review, at: 1 }], receipt: { requestId, replayed: false } }));
  });
  expect(dom.container.querySelector("textarea")?.value).toBe("A second observation");
});

test("the empty review message accounts for the cross-outcome history limit", async () => {
  const reviews = Array.from({ length: 100 }, (_, at) => ({ ...review, at, outcome: first.id }));
  await mount(outcomesClient(async () => Response.json({ ...base, reviews })));
  expect(dom.container.querySelector(".trial-history")?.textContent).toContain("latest 100 reviews");
});
