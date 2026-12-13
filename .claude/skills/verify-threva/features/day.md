# The Day

## Sub-features

The card queue with "Why now:", one open card with its actions (Join, Make it a task, Not now, Keep on top), the "Then" line, today's timeline on the right, the Inbox and Delegated lines, and the notification control.

## How to get to it (user POV)

Open the page. Day is the view that opens first; the "Day" button in the "View" group is pressed.

## Driving it with Playwright

`bun run verify:ui day`. Wait for "Loading your cards…" to disappear. The dev stack's sample calendar has a meeting about to start ("Budget call with Ada") and one that just ended, so the first card is that meeting with "Why now: A meeting is about to start." Buttons by role and name: `getByRole("button", { name: "Not now" })`, `"Keep on top"`, `"Make it a task"`.

## Gotchas

The sample calendar is written relative to the stack's start time, so after about half an hour the "about to start" meeting has started and the first card changes. Restart the stack for a known first card. Acting on a card writes to the stack's data.

## Keep in mind

The rail shows "Keep in mind" under the Delegated line when Cortex serves `notes`, each with "Put away" (accessible name "Put away {text}"), and a due reminder card has a primary "Done"; both send `POST /api/desk/notes/done`. Drive it with `bun run verify:ui keep-in-mind` (opt-in, it writes).

## Ranking

Every non-mail, non-read-only card in the queue has a quiet "Ranking" button that opens a menu: "Less like this", "Always show this first" and, when the item carries a `correction`, "Rank by the usual rules again" in place of the mode already set. They send `POST /api/desk/corrections` with the item's `kind` and `source`, or `DELETE /api/desk/corrections?kind=…&source=…`; Cortex's `message` shows in the status line above the card. The rail lists `corrections` from `GET /api/desk` under "Ranking", each row with "Undo" (accessible name "Undo {mode} for {label}"). Drive it with `bun run verify:ui ranking` (opt-in, it writes).

## Earlier today

`bun run verify:ui earlier` serves done entries through a route on `/api/desk` at 1280 px: a 120-character URL above the timeline and one under a meeting row, a line of ordinary words, and a win with an empty title, which renders neither time nor text. It checks that both boxes stay inside the Day column, that the URL stays inside its box and wraps, that the empty line is one line high, and screenshots `earlier-wraps`.

## Mail rounds

When Cortex sends `mailRound` (Cortex 6.38 and later always does), mail no longer gets one card per mail. A due round is one card with the eyebrow "Go through mail" and the pill "{count} left", placed where sweep cards stood. It shows the round's first sweep group (the sweep card, limited to the mails still in the round), then each mail as the usual mail card with "Put back" below its actions. Put back answers with the receipt "Put back. Next round at {time}." and Undo ("Back in this round." or "It stays first in the next round."). A mail that interrupts keeps its own card. When no round is open, the why line says "Next round at {time}". Lines under the card say how many mails wait for the next round and which sources could not be read; on the dev stack the sample mail source reports no capabilities, so Cortex lists it as an unreadable calendar and the calendar line always shows.

The dev stack sets `mc.desk.mailRounds.slots` to every full hour, so sample mail older than an hour sits in a due round whenever the stack starts. (A single `00:00` slot is not enough: the sample mail is written relative to the start time and is newer than midnight.)

Drive it with `bun run verify:ui mail-round` (opt-in, it writes). The meeting soon and the budget mail interrupt on the dev stack, and interrupting cards stay in front, so the journey drops `interrupt` from the served items through a route on `/api/desk`; the round itself and every write are Cortex's. It pulls the round from the Then line, puts the first mail back and checks the pill drops by one, undoes it and checks the pill is back, archives everything in the round, and screenshots the "Next round at" line. Run it on a fresh stack: after the default journeys the stack's undo lines and state differ.

## Mail hand-off

A mail card offers "Hand to {name}" when Cortex wires `mail.assistant` on it. The panel holds the line "{name} looks into this mail and drafts a reply. Nothing is sent.", an optional instruction box, the confirm button and Cancel. A `mail-handoff` item renders as its own card ("From {name}") with the findings, the read-only draft and Save as draft, Edit and Discard; a failed one shows why and "Ask {name} again".

Drive it with `bun run verify:ui mail-handoff` (opt-in). The dev stack has no hand-off set up and offers no `mail.assistant`, so the journey adds the wired action to a sample mail through a route on `/api/desk`, hands it over and expects Cortex's 409 "not set up" refusal in the card's error line with the button reading "Try again". It then serves a fixture `mail-handoff` card, opens Edit, and clicks Save as draft, which Cortex refuses because it never made that hand-off. On a stack with hand-off set up, the hand-off really files a task: run it only on an isolated stack.
