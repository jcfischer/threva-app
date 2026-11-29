import { expect, test } from "bun:test";
import { act } from "react";
import { createClient } from "@desk/client";
import type { MyDayOutline, OutlineCommand } from "@desk/types";
import { pathTo } from "../src/ui/everything/moves";
import { EverythingView } from "../src/ui/everything/view";
import { renderToStaticMarkup } from "react-dom/server";
import { createI18n, I18nProvider } from "../src/ui/i18n";
import { outlineFixture, row } from "./fixtures/outline";
import { mountDom } from "./fixtures/dom";

const withInbox = (): MyDayOutline => ({ ...outlineFixture(), inbox: [row("todo:mail", { title: "Answer the venue mail" })] });

function inboxClient(seed: MyDayOutline) {
  let saved = seed;
  const commands: OutlineCommand[] = [];
  const client = createClient(async (_url, init) => {
    if (!init) return Response.json(saved);
    const { command } = JSON.parse(init.body as string) as { date: string; command: OutlineCommand };
    commands.push(command);
    const inbox = saved.inbox ?? [];
    const moving = inbox.find(node => "id" in command && node.id === command.id)!;
    if (command.op === "outline-file") pathTo(saved.outline, command.parent)!.at(-1)!.children.push(moving);
    saved = { ...saved, revision: saved.revision + 1, inbox: inbox.filter(node => node !== moving) };
    return Response.json({ view: saved });
  });
  return { client, commands };
}

async function mounted(client: ReturnType<typeof createClient>, day: MyDayOutline, run: (container: HTMLElement) => Promise<void>) {
  const { root, container, cleanup } = mountDom();
  try {
    await act(async () => root.render(<EverythingView client={client} initialDay={day} />));
    await run(container);
  } finally {
    await cleanup();
  }
}

test("a task Cortex put in the Inbox shows on the Everything page and files into an area", async () => {
  const { client, commands } = inboxClient(withInbox());
  await mounted(client, withInbox(), async container => {
    const inbox = container.querySelector<HTMLElement>('[aria-label="Inbox"]');
    expect(inbox?.textContent).toContain("Answer the venue mail");
    const select = inbox!.querySelector<HTMLSelectElement>('[data-row="todo:mail"] select')!;
    expect(Array.from(select.options).map(option => option.value)).toContain("area:me");
    await act(async () => {
      select.value = "area:me";
      select.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    expect(commands).toEqual([{ op: "outline-file", revision: 12, id: "todo:mail", parent: "area:me" }]);
    expect(container.querySelector('[aria-label="Inbox"]')).toBeNull();
  });
});

test("an Inbox task can be deleted, and the Inbox stays off area pages", async () => {
  const { client, commands } = inboxClient(withInbox());
  await mounted(client, withInbox(), async container => {
    window.confirm = () => true;
    const remove = Array.from(container.querySelectorAll<HTMLButtonElement>('[aria-label="Inbox"] button')).find(button => button.textContent === "Delete")!;
    await act(async () => remove.click());
    expect(commands).toEqual([{ op: "outline-remove", revision: 12, id: "todo:mail", confirm: true }]);
  });
  await mounted(createClient(), withInbox(), async container => {
    const area = Array.from(container.querySelectorAll("button")).find(button => button.textContent === "Work")!;
    await act(async () => area.click());
    expect(container.querySelector('[aria-label="Inbox"]')).toBeNull();
  });
});

test("the Inbox is translated", () => {
  const html = renderToStaticMarkup(<I18nProvider value={createI18n("de")}><EverythingView client={createClient()} initialDay={withInbox()} /></I18nProvider>);
  expect(html).toContain("Ablegen in");
  expect(html).toContain("Löschen");
});
