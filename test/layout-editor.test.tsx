import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { act, Profiler } from "react";
import { LayoutEditor } from "../src/ui/settings/layout-editor";
import { firstSpace, gridError, type WallRectangle } from "@desk/wall-grid";
import { requestLayouts, validDraft, type WallLayoutResponse } from "@desk/wall-layout";
import { DisplaySettings } from "../src/ui/settings/displays";
import { inputText, mountDom, type MountedDom } from "./fixtures/dom";

const origin = "http://wall-8768.localhost:8768";
const display = { displayId: "lobby", name: "Lobby", configured: 1, status: "active", current: "personal",
  ceiling: "personal", audience: "personal", expires: null };
const active = "a".repeat(32);
const panels: WallRectangle[] = [{ id: "now", x: 0, y: 0, w: 4, h: 2 }, { id: "live-work", x: 5, y: 0, w: 6, h: 3 }];
const fixture: WallLayoutResponse = {
  document: { version: 1, revision: "b".repeat(32), active, layouts: [{ id: active, name: "Morning", preset: "operational", panels }] },
  presets: { operational: panels, strategic: [{ id: "missions", x: 0, y: 0, w: 12, h: 6 }], overview: panels },
};
const ok = (data: unknown) => Response.json(data, { headers: { "X-Desk-Api-Version": "2.6.0" } });
let dom: MountedDom;
let answer: () => Response | Promise<Response>;
let calls: RequestInit[];
function navigate(url: string) {
  (window as any).happyDOM.setURL(url);
}
beforeEach(() => {
  dom = mountDom();
  navigate("http://127.0.0.1:8767");
  calls = [];
  answer = () => ok(fixture);
  Object.defineProperty(window, "fetch", { value: async (path: string, init: RequestInit) => {
    if (path === "/api/desk/wall/v1/displays") return ok({ origin, displays: [display] });
    expect(path).toBe("/api/desk/wall/v1/layouts");
    calls.push(init);
    return answer();
  } });
});
afterEach(async () => { await dom.cleanup(); });

const button = (text: string) => Array.from(dom.container.querySelectorAll("button")).find(b => b.textContent === text)!;
async function press(text: string) {
  await act(async () => { button(text).click(); });
}
async function approve(text: string) {
  const field = dom.container.querySelector<HTMLInputElement>("input[type=password]")!;
  field.value = "123456";
  await press(text);
  expect(field.value).toBe("");
}
async function load() {
  await press("Manage displays");
  await press("Edit layouts");
  await approve("Load layouts");
}

test("grid rejects invalid saves and searches in reading order", () => {
  expect(gridError([])).toBe("empty");
  expect(gridError([...panels].reverse())).toBe("overlap");
  expect(gridError([{ ...panels[0], x: 0.1 }])).toBe("bounds");
  expect(gridError([{ ...panels[0], w: 13 }])).toBe("bounds");
  expect(firstSpace(panels, "projects")?.[2]).toEqual({ id: "projects", x: 0, y: 2, w: 3, h: 2 });
  expect(firstSpace(fixture.presets.strategic, "projects")).toBeUndefined();
  const doc = fixture.document;
  expect(validDraft({ ...doc, layouts: [...doc.layouts, { ...doc.layouts[0], id: "new:2", name: "MORNING" }] })).toBe(false);
  expect(validDraft({ ...doc, work: "private" })).toBe(false);
});

test("only authorized Day reads return usable layout documents", async () => {
  const read = () => requestLayouts({ op: "read", displayId: "lobby" }, "123456", new AbortController().signal);
  navigate(origin);
  expect((await read()).state).toBe("denied");
  expect(calls.length).toBe(0);
  navigate("http://127.0.0.1:8767");
  for (const data of [{ ...fixture, document: { ...fixture.document, version: 2 } }, { ...fixture, work: [] }]) {
    answer = () => ok(data);
    expect((await read()).state).toBe("upgrade");
  }
});

test("number fields and order controls edit the named draft with no writes until save, retry preserves identity", async () => {
  await act(async () => { dom.root.render(<DisplaySettings />); });
  await load();
  expect(JSON.parse(calls[0].body as string)).toEqual({ op: "read", displayId: "lobby" });
  const width = dom.container.querySelector<HTMLInputElement>("[data-width]")!;
  width.focus();
  await inputText(width, "6");
  expect(dom.container.textContent).toContain("Another panel");
  expect(document.activeElement).toBe(width);
  await inputText(width, "5");
  await press("Move later");
  const name = dom.container.querySelector<HTMLInputElement>("input[aria-invalid]")!;
  await inputText(name, "Evening");
  await press("Duplicate");
  await press("Make active");
  expect(calls.length).toBe(1);
  answer = () => new Response(null, { status: 500 });
  await approve("Save");
  const save = JSON.parse(calls[1].body as string);
  expect(save.requestId).toMatch(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  expect(save.document.layouts[1].name).toBe("Evening");
  expect(save.document.active).toBe(save.document.layouts[1].id);
  expect(save.document.layouts[1].panels[0]).toEqual({ ...panels[0], w: 5, id: "live-work" });
  expect(new Headers(calls[1].headers).get("X-Cortex-Step-Up-Otp")).toBe("123456");
  expect(calls[1].cache).toBe("no-store");
  answer = () => new Response(null, { status: 409 });
  await approve("Save");
  expect(calls[2].body).toBe(calls[1].body);
  expect(button("Save")).toBeUndefined();
  expect(dom.container.textContent).not.toContain("Evening");
  answer = () => ok(fixture);
  await approve("Load layouts");
  await press("Reset to preset");
  answer = () => new Response(null, { status: 403 });
  await approve("Save");
  expect(dom.container.textContent).not.toContain("Morning");
  expect(dom.container.textContent).toContain("Access denied");
  expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
});

test("privacy hide aborts pending reads and drops late responses", async () => {
  await act(async () => { dom.root.render(<DisplaySettings />); });
  const pending = Promise.withResolvers<Response>();
  answer = () => pending.promise;
  await load();
  await act(async () => { window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })); });
  expect(calls[0].signal?.aborted).toBe(true);
  await act(async () => { pending.resolve(ok(fixture)); });
  expect(dom.container.textContent).not.toContain("Morning");
  expect(document.activeElement).toBe(button("Edit layouts"));
});

test("reset previews a different preset, preserving the named layout, and canonical saves reopen with no pending write", async () => {
  await act(async () => { dom.root.render(<DisplaySettings />); });
  await load();
  const preset = dom.container.querySelectorAll("select")[1];
  await act(async () => {
    preset.value = "strategic";
    preset.dispatchEvent(new window.Event("change", { bubbles: true }));
  });
  await press("Reset to preset");
  expect(calls).toHaveLength(1);
  expect(dom.container.querySelectorAll(".layout-tile")).toHaveLength(1);
  const next = { ...fixture.document.layouts[0], preset: "strategic", panels: fixture.presets.strategic };
  answer = () => ok({ ...fixture, document: { ...fixture.document, layouts: [next], revision: "c".repeat(32) } });
  await approve("Save");
  expect(JSON.parse(calls[1].body as string).document).toEqual({ ...fixture.document, layouts: [next] });
  expect(button("Save")).toBeUndefined();
  expect(dom.container.textContent).toContain("Layouts saved");
});

test("pointer changes snap to cells, cancel with Escape and preserve the last valid rectangle", async () => {
  let commits = 0;
  await act(async () => {
    dom.root.render(<Profiler id="grid" onRender={() => { commits++; }}><DisplaySettings /></Profiler>);
  });
  await load();
  const canvas = dom.container.querySelector<HTMLElement>(".layout-canvas")!;
  canvas.getBoundingClientRect = () => new window.DOMRect(0, 0, 1200, 600);
  const [move, resize] = Array.from(canvas.querySelectorAll("button"));
  const pointer = async (target: Element, kind: string, x = 0) => {
    await act(async () => {
      target.dispatchEvent(new window.PointerEvent("pointer" + kind, { pointerId: 1, clientX: x, bubbles: true, button: 0 }));
    });
  };
  move.setPointerCapture = resize.setPointerCapture = () => {};
  await pointer(move, "down");
  await pointer(canvas, "move", 80);
  await act(async () => { move.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await pointer(canvas, "up", 80);
  expect(button("Save")).toBeUndefined();
  await pointer(resize, "down");
  await pointer(canvas, "move", 60);
  const count = commits;
  await pointer(canvas, "move", 75);
  expect(commits).toBe(count);
  await pointer(canvas, "up", 75);
  expect(dom.container.querySelector<HTMLInputElement>("[data-width]")!.value).toBe("5");
  await pointer(move, "down");
  await pointer(canvas, "up", 120);
  await act(async () => { move.dispatchEvent(new window.MouseEvent("click", { bubbles: true, detail: 1 })); });
  expect(dom.container.textContent).toContain("Another panel");
  expect(calls).toHaveLength(1);
});

test("a thirty-day pairing stays editable beyond the browser timer limit and closes on expiry", async () => {
  const start = Date.now();
  const expires = start + 30 * 86400000;
  const limit = 2_147_483_647;
  let closed = false;
  const ticks: { callback: () => void; delay: number }[] = [];
  Object.defineProperty(window, "setTimeout", { value: (callback: () => void, delay: number) => ticks.push({ callback, delay }) });
  try {
    setSystemTime(start);
    await act(async () => { dom.root.render(<LayoutEditor display={{ ...display, configured: 0, status: "active",
      current: "personal", audience: "personal", ceiling: "personal", expires }} close={() => { closed = true; }} />); });
    expect(ticks[0].delay).toBe(limit);
    setSystemTime(start + limit);
    ticks[0].callback();
    expect(closed).toBe(false);
    expect(ticks[1].delay).toBe(expires - start - limit);
    setSystemTime(expires);
    ticks[1].callback();
    expect(closed).toBe(true);
  } finally {
    setSystemTime();
  }
});

test("select typeahead and print shortcuts preserve a draft, and a partial width can become twelve", async () => {
  await act(async () => { dom.root.render(<DisplaySettings />); });
  await load();
  const live = dom.container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[3];
  await act(async () => { live.click(); });
  const select = dom.container.querySelector("select")!;
  await act(async () => {
    select.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p", bubbles: true }));
    for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p", ...modifier }));
    }
  });
  const width = dom.container.querySelector<HTMLInputElement>("[data-width]")!;
  width.focus();
  await inputText(width, "1");
  expect(width.value).toBe("1");
  expect(width.getAttribute("aria-invalid")).toBe("true");
  await inputText(width, "12");
  expect(width.value).toBe("12");
  await inputText(width, "13");
  await act(async () => { width.blur(); });
  expect(width.value).toBe("12");
  await approve("Save");
  expect(JSON.parse(calls[1].body as string).document.layouts[0].panels).toEqual([{ ...panels[0], w: 12 }]);
});

for (const current of ["public", "office"] as const) {
  test(current + " identifies panels outside the snapshot format without changing management geometry", async () => {
    await act(async () => { dom.root.render(<LayoutEditor display={{ ...display, configured: 0, status: "active",
      current, audience: current, ceiling: "personal" }} close={() => {}} />); });
    await approve("Load layouts");
    expect(dom.container.textContent).toContain("Now, Live work");
    expect(dom.container.textContent).toContain("has no panels in scope");
    const missions = dom.container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")[4];
    await act(async () => { missions.click(); });
    expect(dom.container.textContent).not.toContain("has no panels in scope");
    expect(dom.container.textContent).toContain("Now, Live work");
    await approve("Save");
    expect(JSON.parse(calls[1].body as string).document.layouts[0].panels.slice(0, 2)).toEqual(panels);
  });
}

test("an Office Projects layout fits the snapshot format even with a Missions-only Strategic preset", async () => {
  const projects = { ...fixture.document.layouts[0], panels: [{ ...panels[0], id: "projects" }] };
  answer = () => ok({ ...fixture, document: { ...fixture.document, layouts: [projects] } });
  await act(async () => { dom.root.render(<LayoutEditor display={{ ...display, configured: 0, status: "active",
    current: "office", audience: "office", ceiling: "personal" }} close={() => {}} />); });
  await approve("Load layouts");
  expect(dom.container.querySelector(".layout-tile")?.textContent).toContain("Projects");
  expect(dom.container.textContent).not.toContain("Outside the Wall format");
  expect(dom.container.textContent).not.toContain("has no panels in scope");
  expect(dom.container.textContent).toContain("Cortex decides");
});

test("discard is disabled while saving and privacy hide warns of an unconfirmed save without retaining the draft", async () => {
  await act(async () => { dom.root.render(<DisplaySettings />); });
  await load();
  await press("Move later");
  const pending = Promise.withResolvers<Response>();
  answer = () => pending.promise;
  await approve("Save");
  expect(button("Discard changes").disabled).toBe(true);
  await press("Discard changes");
  expect(calls[1].signal?.aborted).toBe(false);
  expect(dom.container.textContent).toContain("Closing the editor cannot undo");
  await act(async () => { window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "p" })); });
  expect(calls[1].signal?.aborted).toBe(true);
  await act(async () => { pending.resolve(ok(fixture)); });
  expect(dom.container.textContent).toContain("Save unconfirmed");
  expect(dom.container.textContent).not.toContain("Morning");
  expect(dom.container.textContent).not.toContain("Layouts saved");
});
