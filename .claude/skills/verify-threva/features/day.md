# The Day

## Sub-features

The card queue with "Why now:", one open card with its actions (Join, Make it a task, Not now, Keep on top), the "Then" line, today's timeline on the right, the Inbox and Delegated lines, and the notification control.

## How to get to it (user POV)

Open the page. Day is the view that opens first; the "Day" button in the "View" group is pressed.

## Driving it with Playwright

`bun run verify:ui day`. Wait for "Loading your cards…" to disappear. The dev stack's sample calendar has a meeting about to start ("Budget call with Ada") and one that just ended, so the first card is that meeting with "Why now: A meeting is about to start." Buttons by role and name: `getByRole("button", { name: "Not now" })`, `"Keep on top"`, `"Make it a task"`.

## Gotchas

The sample calendar is written relative to the stack's start time, so after about half an hour the "about to start" meeting has started and the first card changes. Restart the stack for a known first card. Acting on a card writes to the stack's data.

## Mail hand-off

A mail card offers "Hand to {name}" when Cortex wires `mail.assistant` on it. The panel holds the line "{name} looks into this mail and drafts a reply. Nothing is sent.", an optional instruction box, the confirm button and Cancel. A `mail-handoff` item renders as its own card ("From {name}") with the findings, the read-only draft and Save as draft, Edit and Discard; a failed one shows why and "Ask {name} again".

Drive it with `bun run verify:ui mail-handoff` (opt-in). The dev stack has no hand-off set up and offers no `mail.assistant`, so the journey adds the wired action to a sample mail through a route on `/api/desk`, hands it over and expects Cortex's 409 "not set up" refusal in the card's error line with the button reading "Try again". It then serves a fixture `mail-handoff` card, opens Edit, and clicks Save as draft, which Cortex refuses because it never made that hand-off. On a stack with hand-off set up, the hand-off really files a task: run it only on an isolated stack.
