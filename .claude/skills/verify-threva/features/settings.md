# Settings

## Sub-features

VIPs and unimportant senders (list, add, remove), and calendars (switch one on or off, change its colour). The Account menu in the header also holds About.

## How to get to it (user POV)

Press "Account" at the end of the header, then "Settings". "Back" returns to the view you came from. Settings is not in the "View" group.

## Driving it with Playwright

`bun run verify:ui settings --out "$SCRATCH/evidence"` (opt-in, because it writes to the stack). Each section is a region named by its heading ("VIPs", "Unimportant senders", "Calendars"). The fields are textboxes "Address or @domain" and "Name (optional)", the buttons "Add" and "Remove {address}", and each calendar a checkbox "Show {name} ({source})" with a colour input "Colour for {name} ({source})". The journey adds and removes probe@example.org as a VIP and @probe.example as unimportant, switches the sample calendar off, checks that Today loses "Design review" and "Budget call with Ada", and switches it back on.

## Gotchas

Every write changes the stack's data, and the calendar switch changes what Day shows: run it only on an isolated stack. The colour input writes when the picker closes (the `change` event), not while you drag.
