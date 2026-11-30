import type { SetupDeps } from "./setup";

export async function askUntil(deps: Pick<SetupDeps, "ask" | "say">, question: string, valid: (answer: string) => boolean, hint: string, secret = false): Promise<string> {
  for (;;) {
    const answer = (await deps.ask(question, { secret })).trim();
    if (valid(answer)) return answer;
    deps.say(hint);
  }
}

const MODEL_NAME = /^\S+$/;

export function askModelName(deps: Pick<SetupDeps, "ask" | "say">, question: string): Promise<string> {
  return askUntil(deps, question, (answer) => MODEL_NAME.test(answer), "Type the model name on one line.");
}

export async function askOptionalModelName(deps: Pick<SetupDeps, "ask" | "say">, question: string): Promise<string | null> {
  const answer = await askUntil(deps, question, (value) => value === "" || MODEL_NAME.test(value), "Type the model name on one line, or leave it empty.");
  return answer === "" ? null : answer;
}
