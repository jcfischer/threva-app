# Desk endpoint model slots

Node #229 supplies the Cortex prerequisite for setup decision #140 and ISC-8. The implementation landed in [Cortex PR #3874](https://github.com/the-metafactory/cortex/pull/3874), commit `876aa9943d70f42854b76077856ff951fbb5e7fd`. [Cortex node #3867](https://github.com/the-metafactory/cortex/issues/3867) completed checkpoint `desk-slot-claude-ready` on 2026-11-29, satisfying the dependency named in node #229's ruling.

## Endpoint behavior

The classifier, digest, waiting model, and Studio filer share the [Desk model-call implementation](https://github.com/the-metafactory/cortex/blob/876aa9943d70f42854b76077856ff951fbb5e7fd/src/surface/mc/desk/classify.ts). Endpoint calls append `/chat/completions` to `baseUrl` and send `model`, `messages`, and `max_tokens`. They omit `temperature` for every provider, including local servers. Sampling follows the provider's defaults.

On macOS, `apiKeyEnv` accepts a bare environment variable name or a `keychain:NAME` reference. For example:

```yaml
apiKeyEnv: keychain:threva-anthropic
```

Cortex resolves the reference at call time through the [shared inference secret resolver](https://github.com/the-metafactory/cortex/blob/876aa9943d70f42854b76077856ff951fbb5e7fd/src/common/inference/resolve-secret-ref.ts). The Keychain item uses service `ai.meta-factory.cortex.cortex.threva-anthropic` and the current OS account. Cortex sends the resolved key as `Authorization: Bearer <key>`.

A missing, unreadable, or empty Keychain item raises `MissingKey` with the reference before fetch runs. The same credential fields apply to each slot's `local` block. `apiKeyEnv` and `apiKeyFile` are mutually exclusive; `env:NAME` is not accepted in `apiKeyEnv`. The [Cortex Desk configuration reference](https://github.com/the-metafactory/cortex/blob/876aa9943d70f42854b76077856ff951fbb5e7fd/docs/desk/configuration.md#mail) defines the fields. Native Anthropic Messages requests remain outside this contract.

## Verification and delivery limits

The merged [endpoint regression tests](https://github.com/the-metafactory/cortex/blob/876aa9943d70f42854b76077856ff951fbb5e7fd/src/surface/mc/__tests__/desk-model-endpoint.test.ts) cover the node's criteria through `modelJson` with injected fetch and Keychain reads:

| Criterion | Upstream regression evidence |
| --- | --- |
| C1: No `temperature` | Exact request-body assertion requires only `model`, `messages`, and `max_tokens`. |
| C2: Keychain bearer authorization | Lookup assertion checks the Keychain service and account; request assertion checks `Bearer fixture-key`. Schema coverage accepts references in all four slots and their local forms. |
| C3: Missing reference prevents a model call | Missing, failed, and empty Keychain results each require an error naming the reference and zero fetch calls. |

Checked on 2026-11-29: PR #3874 is merged, node #3867 is closed, and [upstream CI's burn-in summary](https://github.com/the-metafactory/cortex/actions/runs/46292016482/job/141437578420) succeeded on PR head `c1152d1744b2df76593274443828b9249af77aff`.

These tests use a simulated endpoint. This handoff does not establish a successful live classification through `https://api.anthropic.com/v1` with `claude-haiku-5-5`; that probe remains unverified. The merged commit ships in Cortex [`v6.38.0`](https://github.com/the-metafactory/cortex/releases/tag/v6.38.0); node #232 raised Threva's dependency pin and dev-stack minimum to that release, so `threva setup` can write `keychain:` references into the four model slots.

Node #232 writes that Anthropic endpoint into all four slots for everyone who chooses the Anthropic key because setup decision #140's table fixes it there. Threva's setup tests assert the written JSON and the config Cortex validates, not that the endpoint answers, and `threva setup` calls no model. The first live classification through this route therefore happens in a person's installed stack, and nothing in this repository would catch it failing. The Cortex endpoint path posts to `<baseUrl>/chat/completions` as an OpenAI-compatible request, which is why the slots carry `/v1` in the base URL while the `inference` block uses `https://api.anthropic.com`.
