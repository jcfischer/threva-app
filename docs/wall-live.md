# Live work and display checks

**Live work** follows the spotlight Cortex selects. Choose **Pin** to hold a run or **Unpin** to resume automatic selection. If the run disappears, the spotlight reports it as unavailable. A pin stays in memory during refreshes. Hiding the display, losing access or reloading clears it.

**Idle** means a source reported no runs. **Unavailable** means the source could not report. A missing source can leave an otherwise useful display incomplete. On connection loss the display clears and retries. Wall checks its dedicated capability, listens for content-free changes, reconciles every 15 seconds and honors the authorization lease.

**Explore live work** groups runs by project or session. Expand a run to see its children. Each set of **Criteria** and its evidence belongs to that run. An authorized evidence link opens in a separate tab. **Minimal** hides run titles and evidence but can still show project or worker names. **Operational** adds activity and phase. **Rich** can include tools and file names. Before sharing, close detail tabs and press **P** to hide the whole display. While typing a pairing code use **Hide**.

## Browser checks

With Playwright Chromium installed, build the candidate and run the offline journey.

```sh
bun run build
bun run verify:ui wall-acceptance --out /tmp/threva-wall
bun scripts/verify-wall-placement.ts /tmp/threva-placement
```

Playwright serves synthetic Day and Wall responses on separate origins. The journey checks the Day draft, inline details, keyboard navigation, fullscreen, evidence, privacy, source failure, refresh, revocation and an unsupported capability at both target sizes. The placement check repeats six scenarios in English and German. Run `bun test test/wall-client.test.ts test/wall-acceptance.test.tsx` for late replies, lease expiry and audience changes.

For an additional server check, use only fresh isolated sample stacks running the candidate assets. Supply the Day address explicitly. The current launcher requires Cortex v6.73.0. Enable the dedicated Wall listener on the v1 stack. Use the corresponding historical launcher for an older stack. The legacy stack lacks the Wall directory.

```sh
THREVA_WALL_LIVE=v1 bun run verify:ui wall-live --url http://127.0.0.1:18790/ --out /tmp/threva-v1
THREVA_WALL_LIVE=legacy bun run verify:ui wall-live --url http://127.0.0.1:18791/ --out /tmp/threva-legacy
```

The v1 check follows the validated display origin in a fresh browser and confirms that an unpaired display receives no operational panels. The legacy check requires HTTP 404 or a successful HTML fallback from the display directory route. Server errors fail the check. Both then run the same synthetic journey. These checks leave display registration untouched. Before switching screens, pair the intended display through Day and verify its audience. Revoke access from Day and confirm the screen clears before issuing a replacement code.
