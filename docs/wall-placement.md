# Placement on Wall

Open Wall in Day and look under **Live work**. An assignment shows where Ranger placed a job. Live work tells you whether the job is active. Only an explicit request for your input belongs in **Needs you**. A matching card and wait appear once.

Choose **Explore live work** to inspect the decision. A named target was requested explicitly. Automatic selection can show a chosen machine and reasons for skipping others. When every target refuses before launch there is no session to open. A reserved job that Ranger never sent can still have an assignment.

| What you see | What you can conclude |
| --- | --- |
| Disconnected | The outcome is unresolved. |
| Awaiting verification | Ranger received a receipt. The result still needs independent verification. |
| Cancelled | Check cleanup separately. A cancellation alone cannot confirm the machine is free. |
| Verified | The adopted revision passed verification. A retry has its own identity. |

Capacity age comes from the measurement. A reservation has a separate status. The budget covers the project period, so it cannot tell you the cost of a job. An expired sample cannot establish current availability or spend. Ranger can withhold machine aliases and resource details.

Wall reads the [Desk placement resource](https://github.com/the-metafactory/cortex/blob/v6.48.0/docs/desk/placement.md) on the same origin as Live work. Cortex v6.48.0 publishes both under Desk API 2.4.0. Wall can still read Live work v1 when placement is unavailable, including on v6.46.0. On v6.38.0 the three upper panels remain available.

Press **P** before sharing the screen. **Reveal** fetches current readings. Wall keeps work evidence out of browser storage and URLs.

## Browser evidence

Run `bun run build` and then `bun scripts/verify-wall-placement.ts /path/to/output` with Playwright Chromium installed. The journey serves the candidate assets with synthetic Desk responses, checks visibility and storage, switches detail levels and exercises Hide and Reveal. The disconnected example includes an expired budget and an expired capacity decision. The [Live work compatibility journey](wall-live.md) checks older servers separately.

| Scenario | English 1280 | English 1920 | German 1280 | German 1920 |
| --- | --- | --- | --- | --- |
| Two assignments | [Overview](wall-placement/en-1280-assigned-overview.png) · [Explore](wall-placement/en-1280-assigned-explore.png) | [Overview](wall-placement/en-1920-assigned-overview.png) · [Explore](wall-placement/en-1920-assigned-explore.png) | [Overview](wall-placement/de-1280-assigned-overview.png) · [Explore](wall-placement/de-1280-assigned-explore.png) | [Overview](wall-placement/de-1920-assigned-overview.png) · [Explore](wall-placement/de-1920-assigned-explore.png) |
| All refused | [Overview](wall-placement/en-1280-refused-overview.png) · [Explore](wall-placement/en-1280-refused-explore.png) | [Overview](wall-placement/en-1920-refused-overview.png) · [Explore](wall-placement/en-1920-refused-explore.png) | [Overview](wall-placement/de-1280-refused-overview.png) · [Explore](wall-placement/de-1280-refused-explore.png) | [Overview](wall-placement/de-1920-refused-overview.png) · [Explore](wall-placement/de-1920-refused-explore.png) |
| Disconnected | [Overview](wall-placement/en-1280-disconnected-overview.png) · [Explore](wall-placement/en-1280-disconnected-explore.png) | [Overview](wall-placement/en-1920-disconnected-overview.png) · [Explore](wall-placement/en-1920-disconnected-explore.png) | [Overview](wall-placement/de-1280-disconnected-overview.png) · [Explore](wall-placement/de-1280-disconnected-explore.png) | [Overview](wall-placement/de-1920-disconnected-overview.png) · [Explore](wall-placement/de-1920-disconnected-explore.png) |
| Awaiting verification | [Overview](wall-placement/en-1280-awaiting-verification-overview.png) · [Explore](wall-placement/en-1280-awaiting-verification-explore.png) | [Overview](wall-placement/en-1920-awaiting-verification-overview.png) · [Explore](wall-placement/en-1920-awaiting-verification-explore.png) | [Overview](wall-placement/de-1280-awaiting-verification-overview.png) · [Explore](wall-placement/de-1280-awaiting-verification-explore.png) | [Overview](wall-placement/de-1920-awaiting-verification-overview.png) · [Explore](wall-placement/de-1920-awaiting-verification-explore.png) |
| Cancelled | [Overview](wall-placement/en-1280-cancelled-overview.png) · [Explore](wall-placement/en-1280-cancelled-explore.png) | [Overview](wall-placement/en-1920-cancelled-overview.png) · [Explore](wall-placement/en-1920-cancelled-explore.png) | [Overview](wall-placement/de-1280-cancelled-overview.png) · [Explore](wall-placement/de-1280-cancelled-explore.png) | [Overview](wall-placement/de-1920-cancelled-overview.png) · [Explore](wall-placement/de-1920-cancelled-explore.png) |
| Verified | [Overview](wall-placement/en-1280-verified-overview.png) · [Explore](wall-placement/en-1280-verified-explore.png) | [Overview](wall-placement/en-1920-verified-overview.png) · [Explore](wall-placement/en-1920-verified-explore.png) | [Overview](wall-placement/de-1280-verified-overview.png) · [Explore](wall-placement/de-1280-verified-explore.png) | [Overview](wall-placement/de-1920-verified-overview.png) · [Explore](wall-placement/de-1920-verified-explore.png) |
