import { emptyPlacement } from "../test/fixtures/wall-placement";
import type { Journey } from "./verify-ui-lib";
import { POLL_MS } from "../src/ui/queue/use-desk";
import { item, studio, thread, view } from "../test/fixtures/desk";
import { decisionSnapshot } from "../test/fixtures/wall-live-work";
import { FIRST_CHOICE, LONG_CHOICE, wallDay } from "../test/fixtures/wall-now";

const initial = { id: "invite", choice: FIRST_CHOICE, question: "Which room?", meeting: "Planning" };
const updated = {
  id: "review", choice: LONG_CHOICE,
  question: "Which organizers can confirm the accessibility arrangements before the workshop invitations go out?",
  meeting: "Review the workshop schedule and confirm the final room assignments with the organizers",
};
const recovered = { id: "invite", choice: FIRST_CHOICE, question: "Approve the invitations?", meeting: "Room tour" };

function titleFitsPanel(element: Element): boolean {
  const range = document.createRange();
  range.selectNodeContents(element);
  const lines = [...range.getClientRects()];
  if (new Set(lines.map(line => line.top)).size < 2) return false;
  for (let box: Element | null = element; box; box = box.parentElement) {
    const bounds = box.getBoundingClientRect();
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1 ||
      lines.some(line => line.top < bounds.top - 1 || line.bottom > bounds.bottom + 1 ||
        line.left < bounds.left - 1 || line.right > bounds.right + 1)) return false;
    if (box.matches(".wall-panel")) return true;
  }
  return false;
}

export const wallAcceptance: Journey = async (day, shot) => {
  const context = day.context();
  const at = await day.evaluate(() => new Date().setHours(10, 0, 0, 0));
  await day.clock.install({ time: at });
  let sample = initial;
  let failed = false;
  await context.route("**/api/desk", route => route.fulfill({ json: view({
    items: sample === updated ? [item({
      key: "urgent", kind: "mail", title: "Synthetic urgent mail",
      interrupt: { delivery: "pending", reason: { code: "mail.vip", target: "ada@example.org" } },
    })] : [],
    today: [{ key: "session", kind: "meeting", title: sample.meeting, at: at + 300_000, end: at + 2_100_000 }],
  }) }));
  await context.route("**/api/desk/studio", route => failed && route.request().frame().page() !== day
    ? route.abort("failed")
    : route.fulfill({ json: studio({ ...thread("workshop", true), question: sample.question }) }));
  await context.route("**/api/desk/live-work", route => route.fulfill({ json: decisionSnapshot }));
  await context.route("**/api/desk/placement", route => route.fulfill({ json: emptyPlacement(at) }));
  await context.route("**/api/desk/my-day", route => route.fulfill({
    json: wallDay(at, { kind: "manual", id: sample.id }, sample === initial ? 1 : sample === updated ? 2 : 3),
  }));
  await day.reload();
  const bar = day.getByRole("textbox", { name: "Capture, or ask", exact: true });
  const draft = "Keep this unsent";
  await bar.fill(draft);
  const url = day.url();
  await context.addInitScript(() => {
    function FakeNotification() { document.documentElement.dataset.alerted = "yes"; }
    Object.defineProperty(window, "Notification", { value: Object.assign(FakeNotification, { permission: "granted" }) });
  });
  const requests: string[] = [];
  await context.route("**/api/**", route => {
    const request = route.request();
    if (request.frame().page() !== day && request.method() !== "GET") return route.abort();
    return route.fallback();
  });
  context.on("page", popup => {
    popup.on("request", request => requests.push(request.method() + " " + new URL(request.url()).pathname));
  });
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    sample = initial;
    const [wall] = await Promise.all([
      day.waitForEvent("popup"),
      day.getByRole("link", { name: "Open Wall" }).press("Enter"),
    ]);
    const capture = (name: string) => shot(`${width}-${name}`, { fullPage: false }, wall);
    const button = (name: string) => wall.getByRole("button", { name, exact: true });
    const panels = async () => {
      await wall.getByRole("region", { name: "Live work" }).getByText("Review layout", { exact: true }).waitFor({ timeout: 5000 });
      for (const [name, text] of [["Needs you", sample.question], ["Now", sample.choice], ["Coming up", sample.meeting]]) {
        const title = wall.getByRole("region", { name, exact: true }).getByText(text, { exact: true });
        await title.waitFor({ timeout: 5000 });
        if (sample !== updated) continue;
        const fits = await title.evaluate(titleFitsPanel);
        if (!fits) throw new Error(`${name} title did not wrap within its panel at ${width}.`);
      }
    };
    try {
      await wall.setViewportSize({ width, height });
      if (new URL(wall.url()).search !== "?view=wall") throw new Error("Expected the Wall popup.");
      await panels();
      await button("Fullscreen").press("Enter");
      await button("Exit fullscreen").waitFor();
      if (!await wall.getByRole("main").evaluate(element => document.fullscreenElement === element)) throw new Error("Fullscreen entry failed.");
      await button("Exit fullscreen").press("Enter");
      await button("Fullscreen").waitFor();
      if (await wall.evaluate(() => !!document.fullscreenElement)) throw new Error("Fullscreen exit failed.");
      sample = updated;
      await wall.clock.fastForward(POLL_MS + 1000);
      await panels();
      if (await wall.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1 ||
        document.documentElement.scrollWidth > innerWidth + 1)) {
        throw new Error(`Long panel titles overflow at ${width}`);
      }
      await capture("updated");
      failed = true;
      await wall.clock.fastForward(POLL_MS + 1000);
      await wall.locator('[data-wall-source="studio"][data-state="unavailable"]').waitFor();
      await wall.locator('.wall-panel-note[data-state="partial"]').waitFor();
      await capture("studio-offline");
      const hiddenReads = requests.length;
      await wall.keyboard.press("p");
      await button("Reveal").waitFor();
      await context.setOffline(true);
      await wall.waitForFunction(() => !navigator.onLine);
      await wall.clock.fastForward(POLL_MS + 1000);
      if (await wall.locator(".wall-panel").count()) throw new Error("Wall exposed data while offline.");
      failed = false;
      sample = recovered;
      await context.setOffline(false);
      await wall.waitForFunction(() => navigator.onLine);
      await wall.clock.fastForward(POLL_MS + 1000);
      if (await wall.locator(".wall-panel").count()) throw new Error("Wall exposed data before Reveal.");
      if (requests.length !== hiddenReads) throw new Error("Hidden Wall kept polling.");
      await capture("hidden");
      await button("Reveal").press("Enter");
      await panels();
      await capture("recovered");
      if (await wall.evaluate(() => document.documentElement.dataset.alerted)) throw new Error("Wall fired an alert.");
      const selectedDay = day.getByRole("group", { name: "View" }).getByRole("button", { name: "Day", exact: true });
      if (await selectedDay.getAttribute("aria-pressed") !== "true" || day.url() !== url || await bar.inputValue() !== draft) throw new Error("Day moved or lost its draft.");
    } finally {
      await wall.close();
    }
  }
  await shot("day-draft");
  console.log("Wall requests", requests);
  if (!requests.length || requests.some(request => !request.startsWith("GET "))) throw new Error("Expected read-only Wall requests.");
};
