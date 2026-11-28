---
name: verify-studio-act
description: Check a change to the Studio act lifecycle (useStudioAct, useDeskAct, the draft revision on park and close, retry request ids) against a model that tries every order of events. Use before merging any change to src/ui/studio/act.ts, src/ui/studio/draft.ts or src/ui/act/use-act.ts, or when a review finds a stale revision, a lost retry id or a double send.
---

# Verify the Studio act lifecycle

`test/studio-act.model.test.tsx` drives the real `useStudioAct` hook, and the `useDeskAct` lifecycle under it, through every sequence of up to 7 events. It is not a hand model: it renders the hook in happy-dom with a memory client whose draft reads and park replies settle only when the explorer says so.

## The property, and the harm

After every park the hook sends, four things hold:

1. The draft revision is the one the topic showed when the user clicked: the read started when the topic opened, or the revision of a 409 received for that topic in the same showing. A read made after the click does not count. Harm: a park passes Cortex's conflict guard over an edit the user never saw.
2. The revision was served for that topic. Harm: a park carries another topic's revision.
3. At most one park is in flight. Harm: a double write.
4. A park reuses the previous request id exactly when it retries a park of the same topic whose reply was lost (status 0). Any other park sends a new id. Harm: Cortex cannot deduplicate a retry (#166), or it merges two separate acts.

Events: open topic a or b (at most 3 opens), a pending draft read returns or fails, park the shown topic, Cortex answers parked, no reply or 409 with the current revision, and one outside edit of the shown draft. The `shared` mode runs a hook with no topic and parks both topics through it.

## Run it

```bash
bun test test/studio-act.model.test.tsx
ACT_MODEL_DEPTH=8 bun test test/studio-act.model.test.tsx
```

The default depth is 7: about 97,000 runs in topic mode, around 3 s. Depth 8 takes about 15 s. `bun run check` runs the default, so CI does too.

## Read a failure

A failure prints the shortest sequence that breaks a property, in plain steps, and what broke:

```
steps: [ "draft read #1 returns", "the user parks a", "the user opens topic b", "Cortex answers the park: 409, the draft changed", "the user parks b" ]
violations: [ "park b carried revision a1, which Cortex never served for b" ]
```

Before calling it a product bug, check two things. Is the sequence possible in the app? Does the oracle in `World.expected` and `World.check` say what the product should do? If you changed the intended behaviour, change the oracle in the same pull request and say so. Never raise the bound or drop an event to make a failure go away.

## Prove the model still catches the old bugs

After changing the model, replay the merged bugs from #217. Each one must fail, and the current code must pass:

```bash
git fetch origin pull/217/head:refs/remotes/origin/pr-217
for c in 6c89667 f0355f5 4d571e3 f0a6a18; do
  git show "${c}:src/ui/studio/act.ts" > src/ui/studio/act.ts
  git show "${c}:src/ui/studio/draft.ts" > src/ui/studio/draft.ts
  echo "== ${c}"
  bun test test/studio-act.model.test.tsx -t topic 2>&1 | grep -E "violations:" || echo "NOT CAUGHT: no violation reported"
done
git checkout -- src/ui/studio/act.ts src/ui/studio/draft.ts
```

Each commit must print a `violations:` line. A plain failure is not enough, because an import or runtime error against the newer code also fails the test without the model catching anything. `6c89667` read the revision at the act, `f0355f5` resent a stale revision after a 409, `4d571e3` let a late 409 overwrite the next topic's revision, and `f0a6a18` read the draft again at the act. The shared mode catches the topic-less leak: drop `&& studio.thread === thread` from `src/ui/studio/act.ts` and run `-t shared`.

## What it does not cover

- Close goes through the same path as park, but the model only sends park.
- It does not cover status codes other than 0 and 409. `test/use-act.test.tsx` covers 400, 500 and 503.
- It does not cover the desk's wiring of the hook to its buttons. `test/desk-topic-acts.test.tsx` covers that.
- It does not cover Cortex itself. A real Cortex dev stack is the job of `bun run verify:ui`.
- Results hold up to the depth bound and for two topics.

## Coverage record

| Covered code | Functions |
| --- | --- |
| `src/ui/studio/act.ts` | `useStudioAct` |
| `src/ui/studio/draft.ts` | `readDraftRevision`, `refusedRevision`, `withDraftRevision` |
| `src/ui/act/use-act.ts` | `useDeskAct` |

Last confirmed true to the code at commit `2f11757`. When `git log 2f11757.. -- src/ui/studio/act.ts src/ui/studio/draft.ts src/ui/act/use-act.ts` shows commits, read them, update the model if the behaviour changed, rerun the replay above, and only then move this commit forward.
