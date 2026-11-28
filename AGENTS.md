# Working in threva-app

Read `README.md` first. These rules hold for every change.

1. Threva reaches Cortex only over HTTP and WebSocket on the local Mission Control server. Never import Cortex's runtime from `@the-metafactory/cortex` or copy Cortex source into this repository. A types-only import of its published `desk-api` is allowed: it disappears from the build. Lint rejects a runtime import from that package.
2. Cortex answers every fact about the user's work: what waits on them, how cards rank, which notes count, how a mail is sorted, and what they have dismissed. The UI only arranges what Cortex sends. It may sort, group or filter by a field Cortex sent, and it keeps view state such as skip, pin or a collapsed section. When the UI needs a fact the API does not return, file it as a gap against Cortex instead of computing it here. Browser storage holds view preferences only, never something the user did to their work.
3. The UX reference is the clickable prototype in the private `jcfischer/threva` repository: `try/proto` and `try/page` at commit `3816c84`.
4. Use TypeScript and Bun. `bun run check` must pass before a pull request.
5. Reference work-graph nodes with `Refs #N` in commits and pull request text, never `closes`, `fixes` or `resolves`.
6. User-facing text is English first, written plainly, in the voice of the prototype. Every string the UI shows comes from the typed message catalog, so German and other languages can be added without touching components. Text that Cortex returns is shown as Cortex sends it.
7. `bun run lint` (part of `bun run check`) runs ESLint with `threva/no-comments`. Inline `eslint-disable` does nothing. Existing violations live in `eslint-suppressions.json`, which may only shrink: after fixing one, run `bun run lint --prune-suppressions`.

## Rules and what enforces them

| Rule | Enforced by | Proven on |
| --- | --- | --- |
| Every Desk write carries a request id, and the client writes it in the form its route takes. | `RequestId` in `src/ui/api/client.ts` is required on every write; `test/client-http.test.ts` pins each route's form. | #178 (a hex id sent where Cortex takes a UUID): a call site that reformats the id fails `tsc`. |
| A retried act resends its first request id. | `threva/act-retry-id` (`eslint/act-retry-id.ts`, type-aware): inside the call passed to `act`, a `RequestId` argument must be the call's own parameter. The id is also a required argument. | #166 (queue cards minted an id per call; the My Day change dropped the retained id): an id minted inside or outside the call, held in a ref or nested in an object argument fails lint, and so does a named function passed to `act` (the lint cannot see into it). A helper called inside the call that mints its own id is not caught. A dropped id fails `tsc`. |
| A URL from Cortex or the user reaches a navigation target only after `safeHref`. | `SafeHref` in `src/ui/api/safe-link.ts`; `threva/safe-href` (`eslint/safe-href.ts`, type-aware) refuses an unchecked `href`, `formAction`, `action`, frame `src`, `open`, `location` or `.href` target, and any cast that makes a `SafeHref`. | #42 and #46 (Studio and card data straight into `href`): reapplied in `open-card.tsx`, it fails lint. |
