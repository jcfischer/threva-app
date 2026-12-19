import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createClient } from "@desk/client";
import { ConversationScreen } from "../src/ui/conversation/screen";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { answered, detail, said } from "./fixtures/conversation";
import { mountDom, type MountedDom } from "./fixtures/dom";

let dom: MountedDom;
beforeEach(() => { dom = mountDom(); });
afterEach(async () => { await dom.cleanup(); });
const button = (label: string) => Array.from(dom.container.querySelectorAll("button")).find(b => b.textContent === label);
async function click(label: string, twice = false) {
  await act(async () => {
    const target = button(label);
    if (!target) throw new Error(label);
    target.click();
    if (twice) target.click();
    await Bun.sleep(1);
  });
}
async function select(label: string) {
  const option = Array.from(dom.container.querySelectorAll("option")).find(item => item.textContent === label);
  const field = option?.closest("select");
  if (!option || !field) throw new Error(label);
  await act(async () => {
    field.value = option.value;
    field.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
}

const capability = { type: "balance-task", status: "ready", egress: "local" };
const targets = ["North", "South"].map(label => ({ label, connectionId: label.toLowerCase(), capabilityId: "balance.task.create" }));
const digest = "a".repeat(64);

async function open(options: { archived?: boolean; denied?: boolean; stale?: boolean; mismatch?: boolean; retry?: boolean } = {}) {
  const writes: { path: string; body: Record<string, unknown>; request: string | null }[] = [];
  let reads = 0;
  let proposal = {};
  const client = createClient(async (path, init) => {
    if (init?.method === "POST") {
      if (typeof init.body !== "string") throw new Error("Missing JSON");
      const body = JSON.parse(init.body) as Record<string, unknown>;
      writes.push({ path, body, request: new Headers(init.headers).get("X-Request-Id") });
      if (options.retry && writes.length === 1) return Response.json({ error: "Not confirmed" }, { status: 503 });
      if (path === "/api/desk/drafts") return Response.json({ kind: "draft", reopened: false,
        fields: [{ pointer: "/title", label: "Headline" }],
        view: { withheld: [], draft: { fields: { "/title": { presence: "present", value: "South draft body" } },
        ...body, draftId: "saved", ...(options.mismatch ? { connectionId: "north" } : {}),
      } } });
      if (path.endsWith("/proposals")) proposal = { ...body, conversationId: "c-1", revision: 2 };
      return Response.json({ proposal: { proposal, sentence: "Workshop in Office", capability, digest,
        missing: [], refusal: null, feedback: path.endsWith("/confirm") ? "created" : "proposed" } });
    }
    if (path === "/api/conversations/c-1") return Response.json(detail({ state: options.archived ? "archived" : "current", title: "Workshop", activity: { status: "waiting", lastAt: "2026-12-10T08:00:00Z" } }));
    if (path.includes("/entries?")) return Response.json({ entries: [said("first", "Hello"), said("last", "Plan"), answered("reply", "Ready")] });
    if (path === "/api/conversations/capabilities") return Response.json({ types: [capability] });
    if (path.endsWith("/proposals")) return options.denied ? Response.json({ error: "Access denied" }, { status: 403 }) : Response.json({ proposals: [] });
    if (path === "/api/desk/drafts") return Response.json({ targets: options.denied || options.stale && reads++ > 0 ? [] : targets });
    if (path === "/api/desk/balance-surfaces/destinations") return Response.json({ enabled: true, areas: [{ ref: "area-1", label: "Office" }] });
    return Response.json({}, { status: 404 });
  });
  await act(async () => {
    dom.root.render(<I18nProvider value={createI18n("en")}><ConversationScreen id="c-1" client={client}
      schedule={() => () => undefined} openStream={() => () => undefined} onBack={() => undefined} /></I18nProvider>);
    await Bun.sleep(1);
  });
  return writes;
}

test("Balance requires explicit submission, retains a retry and confirms only the reviewed revision", async () => {
  const writes = await open({ retry: true });
  await click("Balance task");
  await select("Office");
  expect(writes).toHaveLength(0);
  await click("Submit task", true);
  expect(dom.container.textContent).toContain("Not confirmed");
  await click("Balance task");
  await click("Balance task");
  await click("Submit task");
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  const id = writes[0].request;
  expect(id).toBeTruthy();
  expect(writes[0].body).toEqual({ type: "balance-task", entryId: "last", proposalId: id, fields: { title: "Workshop", area: "area-1" } });
  await click("Confirm task", true);
  expect(writes).toHaveLength(3);
  expect(writes[2].path).toBe(`/api/conversations/c-1/proposals/${id}/confirm`);
  expect(writes[2].body).toEqual({ revision: 2, digest });
  expect(dom.container.textContent).toContain("Task created.");
});

test("draft chooses the exact connection, retries the same request and never delivers", async () => {
  const writes = await open({ retry: true });
  expect(button("Make")?.disabled).toBe(true);
  await select("South");
  expect(writes).toHaveLength(0);
  await click("Make", true);
  await click("Make");
  expect(writes).toHaveLength(2);
  expect(dom.container.textContent).toContain("South draft body");
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[0].request).toMatch(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  expect(writes[0].path).toBe("/api/desk/drafts");
  expect(writes[0].body).toEqual({ capabilityId: "balance.task.create", connectionId: "south", entryId: "last", conversationId: "c-1" });
  expect(button("Make")?.disabled).toBe(true);
  expect(dom.container.textContent).toContain("Draft saved. Nothing sent.");
});

test("refused proposals and absent draft connections cannot be submitted", async () => {
  await open({ denied: true });
  expect(button("Balance task")).toBeUndefined();
  expect(button("Make")).toBeUndefined();
  expect(dom.container.textContent).toContain("Access denied");
  expect(dom.container.textContent).toContain("No draft destinations");
});

test("archived history has no creation controls", async () => {
  await open({ archived: true });
  expect(button("Balance task")).toBeUndefined();
  expect(button("Make")).toBeUndefined();
});

test("a withdrawn target blocks the write", async () => {
  const writes = await open({ stale: true });
  await select("South");
  await click("Make");
  expect(writes).toHaveLength(0);
  expect(dom.container.textContent).toContain("unavailable");
});

test("a mismatched draft response is never a receipt", async () => {
  await open({ mismatch: true });
  await select("South");
  await click("Make");
  expect(dom.container.textContent).toContain("did not confirm");
});
