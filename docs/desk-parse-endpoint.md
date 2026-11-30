# Desk parser endpoint prerequisite

Node #231 supplies the adapter prerequisite for setup decision #140 (Q8) and ISC-7. [Adapter node #71](https://github.com/the-metafactory/cortex-desk-adapters/issues/71) completed checkpoint `adapters-desk-parse-endpoint` through [PR #73](https://github.com/the-metafactory/cortex-desk-adapters/pull/73), merged as `1d4e3616b0908352973a9d97ee1662b43d4df6e6`.

The implementation ships in [cortex-desk-adapters v0.3.0](https://github.com/the-metafactory/cortex-desk-adapters/releases/tag/v0.3.0), published on 2026-11-29 at 21:45 UTC.

| Release fact | Value |
| --- | --- |
| Tag commit | `45e7ecf7bc5dad0d7b85fea1bc23c9a3ed8d934a` |
| Source archive | `https://github.com/the-metafactory/cortex-desk-adapters/archive/refs/tags/v0.3.0.tar.gz` |
| Archive SHA-256 | `7189a09369fc65e203e3f8b7d2290b1042322abcd1e2d41f9af93b2a232416dc` |
| Package bin | `desk-parse` → `bin/desk-parse.ts` |

## Command contract

```sh
desk-parse --base-url http://localhost:11434/v1 --model inkling-2-mini:26b-a5b-nvfp4
desk-parse --base-url https://endpoint.example/v1 --model model-name --key-env DESK_PARSER_KEY
```

The [tagged CLI](https://github.com/the-metafactory/cortex-desk-adapters/blob/v0.3.0/bin/desk-parse.ts) reads Cortex's parser request from stdin. The request includes `text`, `now`, `timeZone`, allowed `kinds`, offered `maps`, and system and user `messages`. Cortex owns the prompt and validates the returned proposal.

With `--base-url`, the [endpoint parser](https://github.com/the-metafactory/cortex-desk-adapters/blob/v0.3.0/src/endpoint-parse.ts) posts to `<base-url>/chat/completions`. Trailing slashes are removed before appending the path. The JSON body contains only `model` and the two `messages`; it omits `temperature`. Endpoint mode requires an explicit `--model`, including the `--model=NAME` form.

`--key-env NAME` reads that environment variable and sends `Authorization: Bearer <value>`. An unset or empty variable fails before fetch. Without the flag, the command sends no authorization header, even when a key exists in its environment. Bearer tokens require HTTPS except on loopback HTTP: `localhost`, IPv4 `127.0.0.0/8`, or IPv6 `::1`. Redirects are refused. The request timeout is 120 seconds.

The parser reads `choices[0].message.content`, extracts a JSON object, and applies the same validation as the Claude path. Success prints one parse object and a newline, such as `{"kind":"note","fields":{"text":"The demo room has a blue door."}}`.

An HTTP error, invalid response JSON, missing message content, or unusable parse exits 1 with empty stdout and a `desk-parse:` error on stderr. Cortex's [Desk ask handler](https://github.com/the-metafactory/cortex/blob/v6.37.0/src/surface/mc/api/desk-ask.ts) falls back to rules when the parser returns no result.

Without `--base-url`, the command still invokes `claude` with model `haiku` by default and the existing tools-disabled arguments. `--claude` and `--model` retain their previous behavior. Endpoint mode does not use `--routing-config`; routing remains outside this prerequisite.

## Verification

Checked on the mini on 2026-11-30 with Bun 1.4.4 against the downloaded `v0.3.0` archive. Its SHA-256 matched the value above.

| Criterion | Evidence |
| --- | --- |
| C1: Endpoint request and parse shape | The [endpoint tests](https://github.com/the-metafactory/cortex-desk-adapters/blob/v0.3.0/test/endpoint-parse.test.ts) exercise injected fetch and the CLI. Exact assertions cover the URL, both messages, model, omitted temperature, and returned parse. |
| C2: Explicit bearer token | The same tests check `--key-env` authorization and no header without the flag, including when the variable is set. Transport tests cover remote HTTP refusal, permitted loopback hosts, and refused redirects. |
| C3: Nonzero failures | Separate local HTTP fixtures drove the tagged CLI with HTTP 503, invalid response JSON, and non-JSON model content. Each exited 1 with empty stdout and one stderr line. |
| C4: Default Claude behavior | The [message tests](https://github.com/the-metafactory/cortex-desk-adapters/blob/v0.3.0/test/parse-messages.test.ts) exercise the default Claude provider and confirm its system prompt and stdin. The live comparison below also omits all flags for the Claude path. |

The focused commands passed: `bun test test/endpoint-parse.test.ts test/parse.test.ts test/routed-parse.test.ts` (41 tests) and `bun test test/parse-messages.test.ts` (3 tests). They ran on the host against the release archive.

### Live comparison

The tagged CLI parsed three synthetic inputs through local Ollama `inkling-2-mini:26b-a5b-nvfp4` at `http://localhost:11434/v1`, then through its default Claude `haiku` path. Each provider received the same request and Cortex-generated messages from [`parserMessages` at v6.37.0](https://github.com/the-metafactory/cortex/blob/v6.37.0/src/surface/mc/desk/parser-prompt.ts). The context was `now: "2026-11-30T09:00:00+01:00"`, `timeZone: "Europe/Zurich"`, all six parser kinds, and one synthetic map `{ "ref": "example/demo#1", "label": "Demo" }`.

| Input | Ollama parse | Claude parse |
| --- | --- | --- |
| `Note: The demo room has a blue door.` | `{"kind":"note","fields":{"text":"The demo room has a blue door."}}` | Identical |
| `Create a task in Demo: prepare the launch checklist by 4 December 2026.` | `{"kind":"task","fields":{"title":"prepare the launch checklist","details":"by 4 December 2026","map":"example/demo#1"}}` | `{"kind":"task","fields":{"title":"Prepare the launch checklist","details":"Due by 4 December 2026","map":"example/demo#1"}}` |
| `What should I consider when planning a launch?` | `{"kind":"conversation","fields":{"text":"What should I consider when planning a launch?"}}` | Identical |

All six invocations exited zero with empty stderr. The note and question matched exactly. Both task parses selected the offered map and retained the date in `details`; the parser's task contract has no dedicated due-date field. The comparison checks these inputs, rather than general model accuracy.

Ollama used the endpoint command above without `--key-env`. Claude used `desk-parse` without flags through the existing Claude Code login. API-key, auth-token, and base-URL environment overrides were removed from the child processes. No real mail, account values, or personal bar input was sent.

## Setup handoff

Setup decision #140 can use the released command for its endpoint parser route. The process receives Cortex's parser request on stdin and needs the selected model at the configured endpoint. For authenticated endpoints, the launcher supplies the key through the variable named by `--key-env`.

Node #232 raised the bundle's documented adapter pin to `v0.3.0` (`CORTEX_ADAPTERS_TAG` in `scripts/dev-stack-lib.ts`) and wires endpoint mode into the bar parser for the Anthropic key and OpenAI-compatible providers. The resource bump in the Homebrew formula of `jcfischer/homebrew-threva` to the archive above remains part of the consuming bundle work, and that formula lives outside this repository. `threva setup` therefore refuses a bundle that lacks `src/endpoint-parse.ts`, which is the file this release adds, before it writes any config.
