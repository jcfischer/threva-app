# What survives a conversation resume

This is the conversation evidence for [Threva #361](https://github.com/jcfischer/threva-app/issues/361) and the [Cortex #3708 parity review](https://github.com/the-metafactory/cortex/issues/3708). The principal still owns sign-off. Neither search nor reopening a transcript establishes feature parity.

## Observed in Chromium

On 13 December 2026, the built Threva UI and the installed Mission Control dashboard from Cortex v6.62.1 and v6.62.2 read the same synthetic local conversation. Its history contains a question and answer about a workshop. The detail grants access to one source and withholds another. The fixture advertises Balance task creation and two draft connections. The priorities below are suggestions for review.

| Task | Threva | Mission Control, bundled Desk | Evidence and next priority |
| --- | --- | --- | --- |
| Resume with context | Available for saved messages. | Available for saved messages. | Both opened **Plan the workshop** from Conversations, read the question and answer from `GET /api/conversations/c-1/entries` and enabled the composer. The overview had no message preview. See [#239](https://github.com/jcfischer/threva-app/issues/239) and [#240](https://github.com/jcfischer/threva-app/issues/240). |
| Follow a linked source | Absent in the resumed view. | Available under **Linked work**. | P1. Both read `GET /api/conversations/c-1`. Only Mission Control rendered the supplied context and link to the record. The probe checks the link without navigating. |
| See why a second source is missing | Denied by the fixture. Notice absent. | Denied by the fixture. **Unavailable** appears beside the accessible record. | P1. The second source has `reason: unauthorized`. Preserve that boundary and show the limitation with the history. No new permission is needed to display the unavailable state. |
| Start creating a Balance task | Absent in the resumed view. | Available as **Create from this exchange → Balance task**. | P1. Mission Control reads `GET /api/conversations/capabilities` and `GET /api/conversations/c-1/proposals` and enables the button. The test stops before proposing or confirming. See [Cortex #3030](https://github.com/the-metafactory/cortex/issues/3030). |
| Choose a draft destination | Absent in the resumed view. | Available under **Make → What to make**. | P1, with task creation. Mission Control reads `GET /api/desk/drafts`, selects the South connection instead of North and enables Make. This tests a connection choice only. The later area and parent project picker is separate work covered by [Cortex #3063](https://github.com/the-metafactory/cortex/issues/3063). |
| Reply while archived | Unsupported until restored. | Unsupported until restored. | Both reopened **Earlier workshop** on the Archived shelf with history visible, the composer and Send disabled, and Restore enabled. This is an intentional state restriction. |

## Linking and authority

Following the existing record and attaching a new source are different tasks. Neither resumed conversation presents a control to attach another record in this fixture. Mission Control supports a source-first workflow in `desk-source-conversations.tsx` using `POST /api/conversations/starts` ([Cortex #2967](https://github.com/the-metafactory/cortex/issues/2967)). Threva's bar in `src/ui/bar/bar.tsx` submits text to `POST /api/conversations/asks`. Its named client in `src/ui/api/client.ts` lacks a source-start call. Review source-first linking at P1. These start routes were inspected in code only.

No creation, grant, model call, delivery or restore ran. The test compares the steps available before submission. It cannot establish whether a model can draft successfully, whether a principal could confirm a proposal, or whether a record would be saved. A missing control is insufficient evidence of a permission denial.

## Reproduce

From this checkout with Bun dependencies and Playwright Chromium installed, point the probe at built dashboard assets. It does not need a running stack.

```sh
export MC_UI_DIR=/path/to/cortex/dist/dashboard-v2
bun run build
bun scripts/verify-conversation-parity.ts
bun scripts/verify-conversation-parity.ts --require-parity
```

The first probe checks the recorded matrix. For either client to pass as offering both controls, Balance task must be enabled, South must be selectable and Make must be enabled after that selection. Synthetic negative controls check these conditions before the comparison. The stricter comparison fails while the linked record, source context, denial notice, task button and destination picker differ. Revisit the matrix as controls change. Both runs intercept all browser requests, serve local assets and fixture reads, block writes and external traffic, and never connect to a live account. An unrelated Studio session request is blocked during dashboard startup.

## Day reference prerequisite (#370)

The pinned Cortex v6.64.0 contract cannot attach a generic Day briefing card to a locally restricted question. `ConversationAskStart` accepts `text`, optional `area` and `startId`. `AskStartSchema` is strict. `startFromAsk` creates an empty `links` array and chooses cloud policy when no area is supplied. An arbitrary reference field would be refused; putting card evidence into the question text would hide the context and lose its reference semantics.

The existing `/api/conversations/starts` route accepts a source `ObjectRef`. Its implementation supports Studio threads and notes, Balance tasks and projects, and graph questions. A generic Desk item supplies a card key, optional adapter destination and evidence descriptors, not a conversation source reference. Its evidence descriptor also does not attest that it supports the particular deadline. The UI cannot infer that mapping or source authority.

Cortex would need to supply the card's canonical conversation reference, the evidence supporting its deadline, their current availability and a contract for submitting a question with that reference under local-only processing. It must reject missing or revoked context and unavailable local processing before model forwarding. This is a capability gap, not an implemented route or proposed field name. Day remains independently usable while contextual sending is blocked.

The synthetic browser probe starts the #370 journey at 390px and 1440px. It fails at the missing removable reference before sending anything. The Day-only mode verifies the explicit noon deadline, Tab/Enter selection, focus after selection, no submission on selection or typing, the actual text-only request body and, after Back from the existing conversation workspace, that the selected card is still the only front card, the other card is absent and the why line shows the selected card's reason. Day exposes no `aria-current` or `aria-selected` for the selected card, so selection is verified by the front card and why line, not by an accessibility state. Focus after returning is not asserted. It does not establish evidence navigation, focus after returning from evidence, chip removal or failure behavior for unavailable context and local processing.

```sh
bun run build
bun scripts/verify-briefing-evidence.ts            # Fails at the missing reference control
bun scripts/verify-briefing-evidence.ts --day-only # Independent Day regression
```

Both modes intercept every browser request, close WebSockets, block external traffic and use synthetic fixtures. The text-only conversation response is simulated; it proves neither model execution nor a local-only processing guarantee. The strict probe is separate from `bun run check` because the requested contextual workflow remains blocked by the API contract.
