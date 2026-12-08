# A local model behind Threva

Threva itself never calls a model. Cortex's four Desk model slots (mail classifier, digest, waiting model and Studio filer) and the bar parser `desk-parse` call an OpenAI-compatible `/chat/completions` endpoint that `threva setup` writes into the stack.

## Setting it up

Run `threva setup` (or `threva setup --reconfigure`), choose the OpenAI-compatible endpoint and give the local server's base URL, for example `http://127.0.0.1:8300/v1`. For a base URL on `127.0.0.1`, `localhost` or `[::1]`, the key may be left empty. Setup then:

- writes the four slots as `{ baseUrl, model }` without `apiKeyEnv`, so Cortex sends no authorization header;
- runs `desk-parse --base-url <url> --model <model>` without `--key-env`;
- writes no `inference` provider into `system.yaml`, because Cortex's provider schema requires a key reference;
- stores nothing in the Keychain.

Cortex routes an endpoint on a loopback address as local, so content Cortex keeps local may reach it. A remote endpoint still needs a key.

## What the endpoint must do

- Answer `POST /chat/completions` with the answer in `choices[0].message.content`. A reasoning model must keep its reasoning out of `content`.
- Fit a classification into `max_tokens: 600`, which the slots send. The parser sends no limit and waits up to 120 seconds.
- Serve `/embeddings` only if an embedding model is named for similar mail. inferd does not serve embeddings.

## Live check

`test/local-model.live.test.ts` runs Cortex's own classifier and parser prompts against the endpoint, through Cortex and `desk-parse` as separate processes. It is skipped unless all four variables are set:

```sh
THREVA_LOCAL_MODEL_URL=http://127.0.0.1:8300/v1 THREVA_LOCAL_MODEL=qwen4-35b-a3b \
CORTEX_DIR=/path/to/cortex CORTEX_ADAPTERS_DIR=/path/to/cortex-desk-adapters \
bun test test/local-model.live.test.ts
```

On 2026-12-08 it passed four times against Qwen4-35B-A3B (UD-IQ4_XS) with the DFlash2 drafter on inferd 0.7.2, with Cortex `v6.38.0` and cortex-desk-adapters `v0.3.0`, in 20 to 84 seconds. The same keyless stack passed `cortex config validate` at `v6.38.0`.
