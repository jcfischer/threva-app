import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { createMemoryClient, type MemoryClient } from "@desk/memory-client";
import type { Result } from "@desk/client";
import type { DeskCalendar, InterruptReasonView, SenderRow } from "@desk/types";
import { sweep, view } from "./fixtures/desk";
import { App } from "../src/ui/app";
import { SettingsView } from "../src/ui/settings/view";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { inputText, mountDom, type MountedDom } from "./fixtures/dom";

let dom: MountedDom;
let client: MemoryClient;
let changes: number;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const ADA: SenderRow = { address: "ada@example.org", label: "Ada" };
const WORK: DeskCalendar = { source: "calendar", name: "Work", calendarId: "w1", enabled: true, color: "#2563eb" };
const HOME: DeskCalendar = { source: "ical", name: "Home", enabled: false, color: "#16a34a" };
const NETWORK = "Cortex is not reachable. Threva keeps what it last saw and tries again.";

beforeEach(() => {
  dom = mountDom(["Element", "HTMLElement"]);
  client = createMemoryClient();
  changes = 0;
  client.seed("settings.vips", { ok: true, data: { vips: [ADA] } });
  client.seed("settings.unimportant", { ok: true, data: { unimportant: [] } });
  client.seed("settings.calendars", { ok: true, data: { calendars: [WORK, HOME] } });
  client.seed("interruptions.list", { ok: true, data: { reasons: [] } });
});
afterEach(async () => {
  await dom.cleanup();
});

async function render() {
  await act(async () => {
    dom.root.render(
      <I18nProvider value={createI18n("en")}>
        <SettingsView client={client} onChange={() => { changes += 1; }} />
      </I18nProvider>,
    );
    await settle();
  });
}

const section = (name: string) => {
  const found = Array.from(dom.container.querySelectorAll("section")).find((s) => s.querySelector("h2")?.textContent === name);
  if (!found) throw new Error(`No section "${name}".`);
  return found;
};
const named = (root: Element, label: string) => {
  const found = Array.from(root.querySelectorAll<HTMLElement>("button, input")).find((el) => (el.getAttribute("aria-label") ?? el.textContent) === label);
  if (!found) throw new Error(`No control "${label}".`);
  return found;
};
const field = (root: Element, label: string) => {
  const found = Array.from(root.querySelectorAll("label")).find((l) => l.textContent === label)?.querySelector("input");
  if (!found) throw new Error(`No field "${label}".`);
  return found;
};
const press = async (el: HTMLElement) => { await act(async () => { el.click(); await settle(); }); };
const calls = (name: string) => client.calls.filter((c) => c.name === name).map((c) => c.args);
const items = (root: Element) => Array.from(root.querySelectorAll("li")).map((li) => li.querySelector("span")?.textContent);
const alertIn = (root: Element) => root.querySelector('[role="alert"]')?.textContent;

describe("Settings", () => {
  test("shows the settings sections and reads each list", async () => {
    await render();
    expect(Array.from(dom.container.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["VIPs", "Unimportant senders", "Calendars", "Portfolio", "Interruptions", "Wall displays"]);
    expect(client.calls.map((c) => c.name).sort()).toEqual(["interruptions.list", "settings.calendars", "settings.unimportant", "settings.vips", "settings.vips"]);
  });

  test("a VIP shows its name and address, and Remove sends the address and shows the reply", async () => {
    client.seed("settings.removeVip", { ok: true, data: { vips: [{ address: "@example.ch", label: null }] } });
    await render();
    const vips = section("VIPs");
    expect(items(vips)).toEqual(["Adaada@example.org"]);
    await press(named(vips, "Remove ada@example.org"));
    expect(calls("settings.removeVip")).toEqual([["ada@example.org"]]);
    expect(items(vips)).toEqual(["@example.ch"]);
    expect(changes).toBe(1);
  });

  test("Add sends the trimmed address and the name, shows the reply and clears both fields", async () => {
    client.seed("settings.addVip", { ok: true, data: { vips: [ADA, { address: "@example.ch", label: "Example" }] } });
    await render();
    const vips = section("VIPs");
    await inputText(field(vips, "Address or @domain"), "  @example.ch ");
    await inputText(field(vips, "Name (optional)"), "Example");
    await press(named(vips, "Add"));
    expect(calls("settings.addVip")).toEqual([["@example.ch", "Example"]]);
    expect(items(vips)).toEqual(["Adaada@example.org", "Example@example.ch"]);
    expect(field(vips, "Address or @domain").value).toBe("");
    expect(field(vips, "Name (optional)").value).toBe("");
  });

  test("the unimportant list adds with an empty name as null and removes against its own calls", async () => {
    client.seed("settings.addUnimportant", { ok: true, data: { unimportant: [{ address: "news@shop.example", label: null }] } });
    client.seed("settings.removeUnimportant", { ok: true, data: { unimportant: [] } });
    await render();
    const list = section("Unimportant senders");
    expect(list.textContent).toContain("No one yet.");
    await inputText(field(list, "Address or @domain"), "news@shop.example");
    await press(named(list, "Add"));
    expect(calls("settings.addUnimportant")).toEqual([["news@shop.example", null]]);
    expect(items(list)).toEqual(["news@shop.example"]);
    await press(named(list, "Remove news@shop.example"));
    expect(calls("settings.removeUnimportant")).toEqual([["news@shop.example"]]);
    expect(list.textContent).toContain("No one yet.");
    expect(calls("settings.addVip")).toEqual([]);
  });

  test("a refused address shows Cortex's text, keeps what was typed and leaves the list", async () => {
    const error = "address must be an email address or a domain such as @example.ch";
    client.seed("settings.addVip", { ok: false, status: 400, message: error });
    await render();
    const vips = section("VIPs");
    await inputText(field(vips, "Address or @domain"), "not an address");
    await press(named(vips, "Add"));
    expect(alertIn(vips)).toBe(error);
    expect(field(vips, "Address or @domain").value).toBe("not an address");
    expect(items(vips)).toEqual(["Adaada@example.org"]);
    expect(changes).toBe(0);
  });

  test("a calendar row is a checked switch with a colour; unchecking sends exactly its identity and enabled", async () => {
    client.seed("settings.changeCalendar", { ok: true, data: { calendars: [{ ...WORK, enabled: false }, HOME] } });
    await render();
    const calendars = section("Calendars");
    const work = named(calendars, "Show Work (calendar)") as HTMLInputElement;
    expect(work.checked).toBe(true);
    expect((named(calendars, "Colour for Work (calendar)") as HTMLInputElement).type).toBe("color");
    await press(work);
    expect(calls("settings.changeCalendar")).toEqual([[{ source: "calendar", name: "Work", calendarId: "w1", enabled: false }]]);
    expect((named(calendars, "Show Work (calendar)") as HTMLInputElement).checked).toBe(false);
    expect(changes).toBe(1);
  });

  test("a row without calendarId leaves the field out, and a picked colour sends on change", async () => {
    client.seed("settings.changeCalendar", (change) => ({ ok: true, data: { calendars: [WORK, { ...HOME, ...change }] } }));
    await render();
    const calendars = section("Calendars");
    await press(named(calendars, "Show Home (ical)"));
    const colour = named(calendars, "Colour for Home (ical)") as HTMLInputElement;
    await act(async () => {
      colour.value = "#ff0000";
      colour.dispatchEvent(new window.Event("input", { bubbles: true }));
      await settle();
    });
    expect(calls("settings.changeCalendar")).toHaveLength(1);
    await act(async () => {
      colour.dispatchEvent(new window.Event("change", { bubbles: true }));
      await settle();
    });
    expect(calls("settings.changeCalendar")).toEqual([
      [{ source: "ical", name: "Home", enabled: true }],
      [{ source: "ical", name: "Home", color: "#ff0000" }],
    ]);
    expect((named(calendars, "Colour for Home (ical)") as HTMLInputElement).value).toBe("#ff0000");
  });

  test("a refused calendar change shows the error and the switch goes back to the served state", async () => {
    const error = "This calendar has not been reported by a source.";
    client.seed("settings.changeCalendar", { ok: false, status: 404, message: error });
    await render();
    const calendars = section("Calendars");
    await press(named(calendars, "Show Work (calendar)"));
    expect(alertIn(calendars)).toBe(error);
    expect((named(calendars, "Show Work (calendar)") as HTMLInputElement).checked).toBe(true);
    expect(changes).toBe(0);
  });

  test("a failed read shows its error in that section only", async () => {
    client.seed("settings.vips", { ok: false, status: 503, message: "The Desk database is busy." });
    client.seed("settings.calendars", { ok: false, status: 0, message: null });
    client.seed("settings.addUnimportant", { ok: true, data: { unimportant: [{ address: "@shop.example", label: null }] } });
    await render();
    expect(alertIn(section("VIPs"))).toBe("The Desk database is busy.");
    expect(alertIn(section("Calendars"))).toBe(NETWORK);
    const list = section("Unimportant senders");
    expect(alertIn(list)).toBeUndefined();
    await inputText(field(list, "Address or @domain"), "@shop.example");
    await press(named(list, "Add"));
    expect(items(list)).toEqual(["@shop.example"]);
  });

  test("a section's controls stay disabled while its write is in flight", async () => {
    let answer: (r: Result<{ vips: SenderRow[] }>) => void = () => undefined;
    client.seed("settings.removeVip", () => new Promise((resolve) => { answer = resolve; }));
    await render();
    const vips = section("VIPs");
    await press(named(vips, "Remove ada@example.org"));
    const controls = () => Array.from(vips.querySelectorAll<HTMLInputElement | HTMLButtonElement>("button, input"));
    expect(controls().every((c) => c.disabled)).toBe(true);
    expect((named(section("Calendars"), "Show Work (calendar)") as HTMLInputElement).disabled).toBe(false);
    await act(async () => { answer({ ok: true, data: { vips: [ADA] } }); await settle(); });
    expect((named(vips, "Remove ada@example.org") as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("Interruptions", () => {
  const REMINDER: InterruptReasonView = { code: "reminder.due", on: false, available: true, setBy: "feedback", changedAt: 1_765_000_000_000 };
  const ADA_MAIL: InterruptReasonView = { code: "mail.vip", target: "ada@example.org", on: true, available: true, setBy: "default" };
  const BOB_MAIL: InterruptReasonView = { code: "mail.vip", target: "bob@example.org", on: true, available: true, setBy: "default" };
  const MEETING: InterruptReasonView = { code: "meeting.soon", on: false, available: false, setBy: "default" };
  const box = (root: Element, text: string) => {
    const found = Array.from(root.querySelectorAll("li")).find((li) => li.querySelector("span")?.firstChild?.textContent === text);
    const input = found?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!found || !input) throw new Error(`No switch "${text}".`);
    return { row: found, input };
  };
  const statusIn = (root: Element) => root.querySelector('[role="status"]')?.textContent;

  test("a reason switched off by feedback shows an unchecked switch with its note", async () => {
    client.seed("interruptions.list", { ok: true, data: { reasons: [REMINDER] } });
    await render();
    const { row, input } = box(section("Interruptions"), "A reminder is due");
    expect(input.checked).toBe(false);
    expect(input.disabled).toBe(false);
    expect(row.querySelector("small")?.textContent).toBe("Switched off when you answered No.");
  });

  test("checking it sends exactly code and on, shows Cortex's message and the replied reasons", async () => {
    const message = '"A reminder is due" interrupts you from now on.';
    client.seed("interruptions.list", { ok: true, data: { reasons: [REMINDER] } });
    client.seed("interruptions.set", { ok: true, data: { message, reasons: [{ ...REMINDER, on: true, setBy: "default" }, BOB_MAIL] } });
    await render();
    const list = section("Interruptions");
    await press(box(list, "A reminder is due").input);
    expect(calls("interruptions.set")).toEqual([[{ code: "reminder.due", on: true }]]);
    const after = box(list, "A reminder is due");
    expect(after.input.checked).toBe(true);
    expect(after.row.querySelector("small")).toBeNull();
    expect(statusIn(list)).toBe(message);
    expect(box(list, "Mail from bob@example.org").input.checked).toBe(true);
    expect(changes).toBe(1);
  });

  test("a VIP reason reads the VIP's name, falls back to the address, and switches per target", async () => {
    client.seed("interruptions.list", { ok: true, data: { reasons: [ADA_MAIL, BOB_MAIL] } });
    client.seed("interruptions.set", { ok: true, data: { reasons: [{ ...ADA_MAIL, on: false, setBy: "switch" }, BOB_MAIL] } });
    await render();
    const list = section("Interruptions");
    expect(Array.from(list.querySelectorAll("li span")).map((s) => s.firstChild?.textContent)).toEqual(["Mail from Ada", "Mail from bob@example.org"]);
    await press(box(list, "Mail from Ada").input);
    expect(calls("interruptions.set")).toEqual([[{ code: "mail.vip", target: "ada@example.org", on: false }]]);
    expect(box(list, "Mail from Ada").input.checked).toBe(false);
  });

  test("an unavailable reason is disabled and says it is not set up; an unknown code shows as sent", async () => {
    client.seed("interruptions.list", { ok: true, data: { reasons: [MEETING, { code: "future.reason", on: true, available: true, setBy: "default" }] } });
    await render();
    const list = section("Interruptions");
    const meeting = box(list, "A meeting is about to start");
    expect(meeting.input.disabled).toBe(true);
    expect(meeting.row.querySelector("small")?.textContent).toBe("Not set up on this stack.");
    expect(box(list, "future.reason").input.checked).toBe(true);
  });

  for (const status of [409, 400, 404]) test(`a ${status} refusal shows under its row, the switch goes back, and other rows still work`, async () => {
    const error = "Mail interruptions are turned off for this stack (mc.desk.interruptions.mail).";
    client.seed("interruptions.list", { ok: true, data: { reasons: [REMINDER, ADA_MAIL] } });
    client.seed("interruptions.set", (change) => change.code === "mail.vip"
      ? { ok: false, status, message: error, body: { ok: false, error } }
      : { ok: true, data: { reasons: [{ ...REMINDER, on: true, setBy: "default" }, ADA_MAIL] } });
    await render();
    const list = section("Interruptions");
    await press(box(list, "Mail from Ada").input);
    const ada = box(list, "Mail from Ada");
    expect(ada.row.querySelector('[role="alert"]')?.textContent).toBe(error);
    expect(ada.input.checked).toBe(true);
    expect(ada.input.disabled).toBe(false);
    expect(box(list, "A reminder is due").row.querySelector('[role="alert"]')).toBeNull();
    expect(changes).toBe(0);
    await press(box(list, "A reminder is due").input);
    expect(box(list, "A reminder is due").input.checked).toBe(true);
    expect(calls("interruptions.set")).toEqual([[{ code: "mail.vip", target: "ada@example.org", on: false }], [{ code: "reminder.due", on: true }]]);
  });

  test("every switch stays disabled while one write is in flight, and the reply settles them", async () => {
    let answer: (r: Result<{ reasons: InterruptReasonView[] }>) => void = () => undefined;
    client.seed("interruptions.list", { ok: true, data: { reasons: [REMINDER, ADA_MAIL] } });
    client.seed("interruptions.set", () => new Promise((resolve) => { answer = resolve; }));
    await render();
    const list = section("Interruptions");
    await press(box(list, "A reminder is due").input);
    expect(box(list, "A reminder is due").input.checked).toBe(true);
    expect(Array.from(list.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).every((c) => c.disabled)).toBe(true);
    await act(async () => { answer({ ok: true, data: { reasons: [{ ...REMINDER, on: true, setBy: "default" }, ADA_MAIL] } }); await settle(); });
    expect(Array.from(list.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).every((c) => !c.disabled)).toBe(true);
    expect(box(list, "A reminder is due").input.checked).toBe(true);
  });

  test("a failed read shows the error and no switches", async () => {
    client.seed("interruptions.list", { ok: false, status: 503, message: "The Desk database is busy." });
    await render();
    const list = section("Interruptions");
    expect(alertIn(list)).toBe("The Desk database is busy.");
    expect(list.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
  });

  test("adding a VIP reads the interruptions again so the new VIP gets a switch", async () => {
    client.seed("interruptions.list", { ok: true, data: { reasons: [] } });
    client.seed("settings.addVip", { ok: true, data: { vips: [ADA, { address: "bob@example.org", label: "Bob" }] } });
    await render();
    client.seed("interruptions.list", { ok: true, data: { reasons: [ADA_MAIL, BOB_MAIL] } });
    client.seed("settings.vips", { ok: true, data: { vips: [ADA, { address: "bob@example.org", label: "Bob" }] } });
    const vips = section("VIPs");
    await inputText(field(vips, "Address or @domain"), "bob@example.org");
    await inputText(field(vips, "Name (optional)"), "Bob");
    await press(named(vips, "Add"));
    await act(async () => { await settle(); });
    expect(Array.from(section("Interruptions").querySelectorAll("li span")).map((s) => s.firstChild?.textContent)).toEqual(["Mail from Ada", "Mail from Bob"]);
  });

  test("German labels and notes come from the catalog", async () => {
    client.seed("interruptions.list", { ok: true, data: { reasons: [REMINDER, ADA_MAIL, MEETING] } });
    await act(async () => {
      dom.root.render(<I18nProvider value={createI18n("de")}><SettingsView client={client} onChange={() => undefined} /></I18nProvider>);
      await settle();
    });
    const list = section("Unterbrechungen");
    expect(box(list, "Eine Erinnerung ist fällig").row.querySelector("small")?.textContent).toBe("Ausgeschaltet, als du Nein geantwortet hast.");
    expect(box(list, "Mail von Ada").input.checked).toBe(true);
    expect(box(list, "Ein Termin beginnt gleich").row.querySelector("small")?.textContent).toBe("Auf diesem Stack nicht eingerichtet.");
  });
});

describe("the account menu", () => {
  async function app() {
    await act(async () => {
      dom.root.render(<I18nProvider value={createI18n("en")}><App client={client} /></I18nProvider>);
      await settle();
    });
  }
  const button = (label: string) => named(dom.container, label);

  test("Settings opens from the Account menu, not the View switch, and Back returns", async () => {
    await app();
    const views = dom.container.querySelector('[role="group"][aria-label="View"]');
    expect(views?.textContent).not.toContain("Settings");
    await press(button("Account"));
    await press(button("Settings"));
    expect(Array.from(dom.container.querySelectorAll("h2")).map((h) => h.textContent)).toEqual(["VIPs", "Unimportant senders", "Calendars", "Portfolio", "Interruptions", "Wall displays"]);
    expect(client.calls.map((c) => c.name)).toEqual(expect.arrayContaining(["settings.vips", "settings.unimportant", "settings.calendars"]));
    expect(dom.container.querySelector(".wrap-body")?.hasAttribute("hidden")).toBe(true);
    await press(button("Back"));
    expect(dom.container.querySelector(".settings")).toBeNull();
    expect(dom.container.querySelector(".wrap-body")?.hasAttribute("hidden")).toBe(false);
  });

  test("Settings owns Enter and Escape until Back restores Day shortcuts", async () => {
    client.seed("desk", { ok: true, data: view({ mailSweeps: [sweep()] }) });
    await app();
    await press(button("Account"));
    await press(button("Settings"));
    async function key(target: Element, key: string) {
      const event = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      await act(async () => { target.dispatchEvent(event); });
      return event.defaultPrevented;
    }
    expect(await key(document.body, "Enter")).toBe(false);
    expect(await key(button("Back"), "Escape")).toBe(false);
    expect(calls("mail.send")).toHaveLength(0);
    await press(button("Back"));
    expect(await key(document.body, "Enter")).toBe(true);
    expect(calls("mail.send")).toHaveLength(1);
  });

  test("About moved into the Account menu and Escape closes it", async () => {
    await app();
    expect(dom.container.querySelector(".about-panel")).toBeNull();
    await press(button("Account"));
    await press(button("About"));
    expect(dom.container.querySelector(".about-panel")).not.toBeNull();
    await act(async () => { document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" })); await settle(); });
    expect(dom.container.querySelector(".about-panel")).toBeNull();
  });

  test("a successful write in Settings reads the Desk again", async () => {
    client.seed("settings.removeVip", { ok: true, data: { vips: [] } });
    await app();
    await press(button("Account"));
    await press(button("Settings"));
    const before = client.calls.filter((c) => c.name === "queue.desk" || c.name === "desk").length;
    await press(button("Remove ada@example.org"));
    expect(client.calls.filter((c) => c.name === "queue.desk" || c.name === "desk").length).toBeGreaterThan(before);
  });
});
