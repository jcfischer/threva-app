# Run a Strategic Wall demonstration

Use the [synthetic sample](../scripts/wall-sample.ts) for a walkthrough before you pair a room. It runs a disposable Cortex test server with separate loopback addresses for Day and Wall, a new Soma profile, a temporary database and its own authenticator. It never needs your running stack. The screenshots contain made-up work.

## Repeat the browser check

Use trusted local source checkouts with Bun dependencies installed in each. The reference run used Bun 1.4.4, Playwright 1.58.2 with Chromium 145.0.7632.6, [Cortex v6.55.0](https://github.com/the-metafactory/cortex/releases/tag/v6.55.0) at `74875421` (Desk 2.7.0, Wall 1), and Soma `4a26c47` (package 0.31.0). The Cortex checkout must contain its Wall test server and the Soma CLI must support the goal catalog with wording. A relative Soma path resolves from the Cortex checkout.

From Threva, with the matching Chromium installed, run

```sh
bun run check
bun run build
export CORTEX_DIR=/path/to/cortex
export WALL_PROBE_SOMA=/path/to/soma/src/cli.ts
bun scripts/verify-strategic-wall.ts .verify/strategic
```

The [browser check](../scripts/verify-strategic-wall.ts) opens Day, types an unsent draft, opens Wall and registers a synthetic Personal display through Day's authorized API. It uses the actual pairing form and a second Day window for layout editing. The server restarts during the check. Allow time for the 15-second reconnect. The script shuts the server down and removes the sample home. Keep screenshots outside version control.

## Walk through the results

1. Start with `overview-1280x720.png`. Three waiting runs create two rows in **Needs you**. Two different titles share one attention key. Two different keys have the same title. **Survey design** is dormant. Open a waiting run and expand **Criteria** for its verified review link. The check inspects the link target and its opener and referrer protections without contacting GitHub. It also checks exactly which two waits survived deduplication.
2. Compare `panels-1280x720.png` and `panels-1920x1080.png`. Scroll within a panel to see later readings. The operator assessed **Reduce response time** as on track. Latency rose from 10 to 12 minutes, crossing an approved limit. Expand the rule. The stale survey retains its last reading of 3.125 minutes and its timestamp. The audit sensor is unavailable and has never returned a sample. The goal review is overdue. In the synthetic Day window the check opens **Settings → Portfolio → Open portfolio**, selects the goal and opens **Review schedule**. Recording the completed review clears the overdue one-off date and starts a new monthly cycle. The check compares the effective dates returned by Desk with the dates on Wall. Desk only supplies review destinations for verified Live work evidence.
3. In **Hierarchy** and **Graph**, choose **Other contributions**. The dashed line leads to **Internal planning**. **Field study** stands alone. Select the goal to see three explicitly linked sessions. **Survey design** stays out of the selection even though its source project ID matches the portfolio project. Only the relationships supplied by Cortex count. Press Escape to clear the selection. Use **Current work** to compare Today with Now, This week and Next 30 days. Switch to **Exceptions** to filter by severity. Changing the comparison period can leave too little history for a trend.
4. Compare `office-1920x1080.png`. Office retains **Service desk** and its authorized path, masks the reading and loses the private mission, project and all operational work. Public receives just **Field study** and no edges or measurements. Neither shared audience receives rules, work or decisions. The probe pauses reauthorization to verify that the previous view disappears, then waits for Office to appear without a reload. Recording starts before the display opens. The probe checks sample identifiers and readings in scoped responses, decoded URLs, console text, page markup, accessibility snapshots and browser storage. It rejects duplicate, encoded and unknown filter values. It checks that a source outage preserves projects and that restoring Soma restores the goal.
5. Try Tab, Enter, **Fullscreen** and **P**. Reveal requires a new read. With storage blocked the display starts hidden. Loss of access clears the panels and expansions. Revoke the pairing and confirm that the Day draft survives. A separate cold window simulates an older server with a 404 on capabilities. It must show the upgrade notice with no other API read or socket.

## Pair and release

Deploy the compatible Cortex release first. Follow [Cortex display setup](https://github.com/the-metafactory/cortex/blob/v6.55.0/docs/wall-displays.md) to configure a single principal, Desk, step-up enrollment and the dedicated Wall port. Keep Day on its own address. Verify the new display origin advertises Wall v1, then deploy the matching Threva build. Record the exact revisions, check results and screenshots with the release.

In Day, choose **Account → Settings → Wall displays → Manage displays**. Register a display with a neutral name, a conservative default and a ceiling appropriate to the room. Use **Issue pairing code** for an existing profile. Confirm in Day with your authenticator. Enter the one-time code under **Pair display** on the intended screen within two minutes. Keep codes out of logs, screenshots and URLs.

Choose **Edit layouts** in Day and authenticate to load the collection. Duplicate the active layout, give it a neutral name and make it active. Choose Strategic or Overview and **Reset to preset**. Use the checkboxes and number fields or drag and resize. Only **Save** with fresh approval publishes the draft. On conflict, reload and reapply the intended edits. See the [layout contract](design/wall-layout.md). Verify the audience on the screen before sharing. Hide Day and any separate evidence tabs independently.

## Roll back

If a shared screen shows unexpected data, hide it immediately. In Day choose **Revoke access** for each affected display before disabling Wall. Disabling the listener alone preserves registrations. Close display windows, disable the Wall listener and restart Cortex. Keep Day available on its own origin. Restore the last verified compatible build pair if necessary, preserving the database and configuration for recovery. Keep Wall disabled on any release lacking the dedicated capability. Never reopen an old shared Day bookmark as a fallback. Repeat the isolated check before re-enabling Wall, issue fresh pairing codes and confirm Public and Office visibility again.
