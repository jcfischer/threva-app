# Live work on Wall

Choose **Open Wall** in Day and leave the two windows side by side. A request for your input stays in **Needs you** even when another run is pinned. When Cortex gives the request and a card the same attention key, Wall shows the card once. Choose **Explore live work**, filter by project and select a run to inspect it. **Back to overview** returns to the three panels.

Cortex marks a working run **Dormant** after five minutes without fresh evidence. An explicit wait can outlast that silence. A confirmed outcome stays visible for ten minutes, including failure or cancellation. Source loss means **Unavailable**. Wall refreshes when Cortex signals a change and checks every 15 seconds while visible, even through a socket outage.

Under **Operational** or **Rich**, choose **Criteria** for individual results and released evidence summaries. Dropped and deferred criteria stay in the total. Only verified passes count toward progress. Each child has its own results. A run without criteria has no progress bar. **Open evidence** and **Open session** appear only for supported destinations supplied by Cortex.

**Minimal** still shows project or worker names and counts. Before sharing a screen press **P** to hide the whole Wall, including expanded details. Close any separate tabs and hide Day independently. **Reveal** reads fresh data. If a pinned run disappears, Wall keeps only its ID and shows a placeholder.

See [Placement on Wall](wall-placement.md) for the separate Desk resource that supplies Ranger assignments, refusals and recovery.

## Repeat the browser check

Use fresh development stacks with sample data only. Run from the candidate Threva checkout in Bash with Bun, Git and access to the tagged repositories. Use two free loopback ports. The opt-in journey runs alone and requires the expected capability and an explicit URL. Never point it at an installed stack.

The journey first makes direct HTTP requests to each Cortex server. It checks the Desk contract, the three panel feeds (`/api/desk`, `/api/desk/studio` and `/api/desk/my-day`) and the Live work route. Expect a v1 snapshot on the newer server and HTTP 404 on the older one.

Chromium loads the candidate build from each server. For reproducible screenshots, Playwright supplies synthetic Desk, Studio and My Day responses on both versions and simulates the WebSocket. On v6.48.0 it replays [synthetic Live work snapshots](../test/fixtures/wall-live-work.ts), including the five- and ten-minute transitions. On v6.38.0 each Live work read reaches the actual server and must return HTTP 404.

To check the panels without Playwright fixtures, open the sample URL in a separate browser before stopping each stack. Type a draft in Day, choose **Open Wall** and confirm the three panels load alongside the expected Live work status. Return to Day and confirm the draft is still there.

### Prepare isolated checkouts

Set the two paths to local clones with the release tags fetched. Keep the same shell for both runs.

```bash
export CORTEX_DIR=/path/to/cortex
export CORTEX_ADAPTERS_DIR=/path/to/cortex-desk-adapters
unset THREVA_DEV_LANES THREVA_DEV_PARSER_ROUTING THREVA_DEV_STUDIO_FILER
unset THREVA_SOURCE_DIR THREVA_TAG CORTEX_TAG
lab=$(mktemp -d)
git -C "$CORTEX_DIR" worktree add --detach "$lab/current" v6.48.0
git -C "$CORTEX_DIR" worktree add --detach "$lab/legacy" v6.38.0
git -C "$CORTEX_ADAPTERS_DIR" worktree add --detach "$lab/adapters" v0.3.0
git worktree add --detach "$lab/old-app" 8ccd758
export CORTEX_ADAPTERS_DIR="$lab/adapters"
for dir in . "$lab/current" "$lab/legacy" "$lab/adapters" "$lab/old-app"; do
  (cd "$dir" && bun install --frozen-lockfile) || break
done
bunx playwright-core install chromium-headless-shell
git rev-parse HEAD
git -C "$lab/current" describe --tags --exact-match
git -C "$lab/legacy" describe --tags --exact-match
```

### Cortex v6.48.0

```bash
export CORTEX_DIR="$lab/current" THREVA_DEV_DIR="$lab/state-v1" THREVA_DEV_PORT=8791
bun run dev:stack
THREVA_WALL_LIVE=v1 bun run verify:ui wall-live --url http://127.0.0.1:8791/ --out "$lab/report-v1"
bun run dev:stack stop
```

### Cortex v6.38.0

The current launcher requires v6.54.1. To reproduce the historical runs on v6.48.0 and v6.38.0, use the corresponding Threva launcher for each stack and serve the same candidate build from both temporary checkouts. Cortex reads them on each request. Run verification from the candidate checkout.

```bash
export CORTEX_DIR="$lab/legacy" THREVA_DEV_DIR="$lab/state-legacy" THREVA_DEV_PORT=8792
(cd "$lab/old-app" && bun run dev:stack)
mv "$lab/old-app/dist/ui" "$lab/old-app/dist/original"
cp -R dist/ui "$lab/old-app/dist/ui"
THREVA_WALL_LIVE=legacy bun run verify:ui wall-live --url http://127.0.0.1:8792/ --out "$lab/report-legacy"
(cd "$lab/old-app" && bun run dev:stack stop)
```

### Review the results

Expect `PASS wall-live` twice. Inspect `report.json` and the 1280×720 and 1920×1080 screenshots in each output directory. On v1, compare the overview and expanded evidence, including the separate parent and child counts. On the older stack, check that **Live work** is unavailable and **Needs you**, **Now** and **Coming up** remain usable. Keep machine paths, raw logs and stack state out of shared evidence.

Run `bun test test/wall-live-acceptance.test.tsx` to check access loss and recovery with a delayed response. Run `bun run check` for the project checks. After stopping both stacks, remove the disposable worktrees with `git worktree remove` in their respective repositories. Keep any reports you need before discarding the temporary directory.

## Verification results

Chromium passed both sizes on both development stacks with Threva `2f67a06` and adapters `v0.3.0`. The actual Live work request returned HTTP 200 with snapshot v1 on Cortex v6.46.0 (Desk 2.3.0). All five sources reported unavailable on that sample stack. On Cortex v6.38.0 (Desk 2.2.0), the route returned HTTP 404. The screenshots show the three original panels with synthetic data.

| Display | v6.46.0 with synthetic runs | v6.38.0 without the route |
| --- | --- | --- |
| 1280×720 | [Overview](wall-live/1280-overview.png) · [Evidence](wall-live/1280-evidence.png) | [Wall](wall-live/1280-legacy.png) |
| 1920×1080 | [Overview](wall-live/1920-overview.png) · [Evidence](wall-live/1920-evidence.png) | [Wall](wall-live/1920-legacy.png) |

The browser used synthetic snapshots and a mocked WebSocket to repeat changes and disconnects. The table counts allowlisted browser requests and socket attempts across both sizes, including simulated traffic. It excludes the direct HTTP checks. Wall made no work writes.

| Request | v6.46.0 | v6.38.0 |
| --- | ---: | ---: |
| `GET /api/desk/contract` | 5 | 3 |
| `GET /api/desk` | 25 | 3 |
| `GET /api/desk/studio` | 25 | 3 |
| `GET /api/desk/my-day` | 25 | 3 |
| `GET /api/desk/live-work` | 32 | 4 |
| `WS /ws/desk/live-work` | 12 | 2 |

A separate HTTP check exercised the isolated v6.46.0 projection with synthetic observations and a controlled clock. It distinguished Ranger-only coverage from five ready sources with no runs and showed Claude recovering. At 300,000 ms without fresh evidence, alpha became dormant and the spotlight moved to beta. The failed run retained its outcome through 599,999 ms and disappeared at 600,000 ms. This checks the projection at supplied times. Live producers and real-time timer delivery remain outside the demonstration.

[Threva #312](https://github.com/jcfischer/threva-app/pull/312) covers the real socket separately. The [Cortex v6.46.0 compatibility guide](https://github.com/the-metafactory/cortex/blob/v6.46.0/docs/desk/live-work-compatibility.md) gives commands for the upstream checks.
