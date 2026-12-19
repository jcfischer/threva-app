# What survives a conversation resume

This is the conversation evidence for [Threva #361](https://github.com/jcfischer/threva-app/issues/361) and the [Cortex #3708 parity review](https://github.com/the-metafactory/cortex/issues/3708). The principal still owns sign-off. Neither search nor reopening a transcript establishes feature parity.

## Observed in Chromium

In the original comparison on 13 December 2026, the built Threva UI and the installed Mission Control dashboard from Cortex v6.62.1 and v6.62.2 read the same synthetic local conversation. Its history contains a question and answer about a workshop. The detail grants access to one source and withholds another. The fixture advertises Balance task creation and two draft connections. The table includes the follow-up for [#423](https://github.com/jcfischer/threva-app/issues/423) and [#424](https://github.com/jcfischer/threva-app/issues/424) at 390 and 1440 pixels.

| Task | Threva | Mission Control, bundled Desk | Evidence and next priority |
| --- | --- | --- | --- |
| Resume with context | Available for saved messages. | Available for saved messages. | Both opened **Plan the workshop** from Conversations, read the question and answer from `GET /api/conversations/c-1/entries` and enabled the composer. The overview had no message preview. See [#239](https://github.com/jcfischer/threva-app/issues/239) and [#240](https://github.com/jcfischer/threva-app/issues/240). |
| Follow a linked source | Available under **Linked work**. | Available under **Linked work**. | P1. Both read `GET /api/conversations/c-1`. Both render the supplied context and link to the record. The probe checks the link without navigating. |
| See why a second source is missing | The unavailable notice omits the denied record ID. | Denied by the fixture. **Unavailable** appears beside the accessible record. | P1. The second source has `reason: unauthorized`. Neither client needs access to the withheld record to display the limitation. |
| Start creating a Balance task | Available for an exchange with a ready local capability. | Available as **Create from this exchange → Balance task**. | Both clients read `GET /api/conversations/capabilities` and `GET /api/conversations/c-1/proposals` and enable the button. The test stops before proposing or confirming. See [Cortex #3030](https://github.com/the-metafactory/cortex/issues/3030). |
| Choose a draft destination | Available when Cortex supplies draft destinations. | Available under **Make → What to make**. | Both clients read `GET /api/desk/drafts`, select South from the two connections and enable Make. This tests a connection choice only. The later area and parent project picker is separate work covered by [Cortex #3063](https://github.com/the-metafactory/cortex/issues/3063). |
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

Both commands require all five capabilities. The older strict flag is optional. For either client to pass as offering both controls, Balance task must be enabled, South must be selectable and Make must be enabled after that selection. Synthetic negative controls check these conditions before the comparison. Both runs intercept all browser requests, serve local assets and fixture reads, block writes and external traffic, and never connect to a live account. An unrelated Studio session request is blocked during dashboard startup.

## Asking about a Day card (#370)

From a briefing item, Day attaches one reference to the existing conversation bar. Opening the item selects its card and shows a chip named "Asking about" with the card title, a "Remove reference" button and the cited deadline evidence as links. Nothing is sent when the card is selected or when the question is typed. Sending the question is the consent: the request to `/api/conversations/asks` then carries `reference` (Cortex's `conversationSource` of the card and the ids of its `deadlineEvidence`) and `localOnly: true`. Both come from Desk API 2.17.0, which Cortex v6.65.0 serves. Removing the chip before sending leaves both out, and the request is the plain question.

Cortex decides what is sent and answers refusals. It re-checks the card and its evidence at send time and refuses a missing or revoked card or evidence (409) or an absent local model (503) before any model sees the question. There is no cloud fallback. The bar shows Cortex's reason as an alert, keeps the typed words and keeps the chip, so the person can remove it or try again. A sent reference is spent: the bar shows the cited evidence from Cortex's answer, "Open the conversation", and "Back to the card", which selects the same card in Day and moves keyboard focus to it.

The synthetic browser probe covers the whole journey at 390px and 1440px with intercepted requests only: select with Tab and Enter, see the chip, send, open the evidence, open the conversation and come back, remove the chip and send, and the revoked, missing and local-unavailable refusals. Responses are simulated, so it proves neither model execution nor Cortex's local-only guarantee, which Cortex's own tests cover.

```sh
bun run build
bun scripts/verify-briefing-evidence.ts
```

The probe is separate from `bun run check` because it needs Playwright Chromium and built assets.

## Using the follow-up controls

Open a current conversation with a complete, settled history. Under **Create from this exchange**, **Balance task** opens a title and area form. Check both before submitting. A standing grant can create the task immediately. If Cortex returns a proposal, review the sentence before confirming. A pending or unverified response leaves creation unconfirmed.

**What to make** lists the destinations offered by Cortex. Select a connection and choose **Make** to save or reopen a draft. If several drafts match, choose the one to reopen. The read-only preview displays permitted field values and flags withheld fields or stale context. This action does not deliver the draft. When Cortex offers no destinations, the conversation explains that condition. Configuring a connection or granting access remains separate.

Separate isolated integration checks at 390 and 1440 pixels exercised the Cortex writer with synthetic area choices and a scratch database. Without a standing grant, the proposal left Balance unchanged until confirmation, then created one task and a matching receipt. A synthetic drafting service persisted the second destination across restart and reopened the selected draft without regeneration or delivery.
