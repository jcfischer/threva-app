# One layout for Wall

Implementation decision for [#317](https://github.com/jcfischer/threva-app/issues/317), pending pull request review. The [Strategic Wall agreement](https://github.com/jcfischer/threva-app/issues/290) sets the privacy and product requirements. The fields, limits, grid and conflict behavior below remain open to feedback during review.

| Owner | Responsibility |
| --- | --- |
| [Threva #324](https://github.com/jcfischer/threva-app/issues/324) | The sole editor, shared between local and remote management, and the responsive renderer. Consume the Desk types released through [Cortex #3920](https://github.com/the-metafactory/cortex/issues/3920) and [Threva #318](https://github.com/jcfischer/threva-app/issues/318). |
| [Cortex #3919](https://github.com/the-metafactory/cortex/issues/3919) | The sole versioned schema, published Desk types, validation, preset definitions, authorization, migration and durable per-display storage. |
| [Ranger #316](https://github.com/jcfischer/threva-app/issues/316) | Assignment inside Live work and details in Explore. Both use the stable `live-work` slot. Placement has no separate slot, editor or storage. |

The [coordination request](https://github.com/jcfischer/threva-app/issues/316#issuecomment-7650316144), [merged #326](https://github.com/jcfischer/threva-app/pull/326) and [ownership update](https://github.com/jcfischer/threva-app/issues/317#issuecomment-7655416294) identify placement work only. No second editor artefact or proposer surfaced there. The comparison possible today is slot continuity with [shipped placement](../wall-placement.md). There is no companion grid to measure. If a proposal surfaces, run the same fixture against it and reconcile differences here before changing the contract.

## Version 1

[Morning](wall-layout.json) is one synthetic saved management document. The authorized management target selects the registered display. The document contains a major version, opaque server revision covering the whole collection, active layout ID and one or more layouts. Cortex assigns opaque IDs, requires a unique active match and rejects duplicate layout IDs or names. Use trimmed, case-insensitively unique names of 1–40 characters with no controls. Treat names as private management labels. Use neutral names and render as text. For create or duplicate, send temporary references within the save request, including for activation. Cortex resolves them atomically and returns the canonical document. A preset records the reset target. Its customized panel array is authoritative.

Each allowed ID occurs at most once per layout. Omission hides a panel. Require at least one panel. Array order follows ascending row then column and determines reading, keyboard and stacked order. The table lists every v1 ID and each preset's rectangles as zero-based **x, y, width, height**. An empty cell omits the panel.

| ID | Operational (`operational`) | Strategic (`strategic`) | Overview (`overview`) |
| --- | --- | --- | --- |
| needs-you | 0,0,4,3 | | 0,0,4,2 |
| now | 4,0,4,3 | | 4,0,4,2 |
| coming-up | 8,0,4,3 | | 8,0,4,2 |
| live-work | 0,3,12,3 | | 0,2,6,2 |
| exceptions | | 0,3,12,3 | 6,2,6,2 |
| missions | | 0,0,4,3 | 0,4,4,2 |
| goals | | 4,0,4,3 | 4,4,4,2 |
| projects | | 8,0,4,3 | 8,4,4,2 |

Start with Operational. Independent panels are the default. Hierarchy, graph, Explore and selections are temporary views. Reject unknown fields and panel IDs. Exclude work values, record IDs, links, credentials, filters, pin targets, evidence and source status. Keep settings and drafts out of URLs and browser storage.

## Geometry and input

At 1280×720 CSS pixels or larger in both dimensions, reserve 18 px outer margins and a 60 px toolbar above the grid. Divide the remaining rectangle into 12 equal columns and 6 equal rows with 12 px gutters. The origin is (18, 78). Column pitch is (viewport width − 24) / 12 and row pitch is (viewport height − 84) / 6. Multiply the coordinates by pitch, add the origin and subtract one gutter from each scaled span. Preserve fractional pixels. Allow integer rectangles only, at least 3×2, fully inside the grid with no overlaps. A panel scrolls internally for excess content, keeping its heading and source state visible. An unavailable source retains its slot and says unavailable.

Below either threshold, stack full-width panels in array order with 18 px margins, 12 px gaps and 200 px minimum outer height. Scroll the page vertically. A resize or zoom never saves a change. Keep grid coordinates editable through settings at every size.

- Snap drag and resize to the nearest cell. Settings exposes the same visibility toggles, position and span number fields with arrow steps, and Move earlier/later to swap rectangles with a neighbor. Sort after movement. Adding a panel suggests the first free 3×2 area in reading order. If none fits, explain how to free space.
- Preview changes in memory. Reject invalid moves with an announced reason and retain focus and the last valid rectangle. Announce valid position and dimensions. Tab reaches every control, Enter or Space activates buttons, Escape cancels the current operation and returns focus. Use catalog labels in the product.
- Provide create, rename, duplicate, activate and delete with a replacement active layout selected before deleting the active one. Reset previews a fresh selected preset for this layout while retaining its ID and name. Only explicit Save submits changes.

## Trust and concurrency

Personal Threva management selects the registered display remotely. Local editing requires a fresh, separate management session scoped to that display. Check authority and display policy on every read and write. Allow full-document management only with authority for the whole target document, rechecked at commit. Presentation credentials have no write or Day privileges. Anonymous Public receives only explicitly published content. Apply Office masking and Personal authorization before projection. Serve presentation only the effective panel rectangles via the scoped snapshot. Omit names, layout IDs, presets, revisions, inactive layouts and hidden metadata. Always project an audience-safe arrangement. Only a full panel allowlist can receive the saved rectangles. For any restricted panel allowlist, always repack allowed selected panels in order, even if nothing was removed. Fill bands of three then a final remainder, distributing each band’s width equally and dividing six rows equally among bands. Return a neutral empty view if none are allowed. Never write that projection back.

Save, activation and reset use the current revision and a request ID retained on retry. Cortex checks policy, validates the full candidate and atomically compares and advances the revision. If policy changed, reject unauthorized writes and discard the draft before any conflict review. Reject a stale authorized edit with 409. Offer reload or review the fresh authorized document and explicitly reapply changes. Never auto-overwrite. After durable success send a content-free invalidation. Refetch on signal, reconnect and 15-second reconciliation. Verify restart replay in #3919.

On hide (P), downgrade, revocation, lost authorization or lease expiry, clear content, expansions and drafts, cancel reads and ignore late replies. Revalidate before showing anything again. Unsupported Wall capability or future settings version shows an upgrade notice and disables saves. Never fall back to unscoped Day requests. Initialize missing settings for a new display from Operational. Cortex migrates known older documents atomically after validation and advances the revision once. Preserve rejected documents for authorized recovery. Never import browser preferences. [#320](https://github.com/jcfischer/threva-app/issues/320) must retire the legacy `threva.wall.pin` preference and keep any selected run in memory only.

## Repeat the geometry check

With Bun dependencies and Playwright Chromium installed, run from the repository root.

```sh
bun scripts/verify-wall-layout.ts /tmp/threva-layout
```

The [offline probe](../../scripts/verify-wall-layout.ts) opens the same Morning revision r7 in a fresh page per size. It shifts one Overview column from Exceptions to Live work. Chromium 145.0.7632.6 measured the following CSS pixels, rounded to two decimals.

| Viewport | Live work origin | Live work size | Exceptions size | Result |
| --- | --- | --- | --- | --- |
| 1280×720 | 18, 290 | 720.66 × 200 | 511.33 × 200 | Eight panels fit |
| 1920×1080 | 18, 410 | 1094 × 320 | 778 × 320 | Eight panels fit |
| 1279×720 | 18, 714 | 1243 × 200 | 1243 × 200 | Width alone triggers stacking |
| 1280×719 | 18, 714 | 1244 × 200 | 1244 × 200 | Height alone triggers stacking |
| 800×600 | 18, 714 | 764 × 200 | 764 × 200 | Eight stacked panels |

The command writes one `layout-WIDTHxHEIGHT.png` per viewport and prints all rectangles. It checks order, bounds, overlap, label fit and measured geometry to 0.1 px. This wireframe uses slot IDs and a synthetic management label. Real panel content, keyboard interaction, policy enforcement, remote saves, conflict handling and restart remain for #324 and #3919.
