import { item, view } from "./desk";
import { blockers } from "./blocked";

export function waitingDesk() {
  return view({
    agents: { working: [], waiting: 3, line: "0 agents working, 3 waiting on you" },
    items: [
      blockers.setup,
      item({ key: "worker:failed", kind: "agent-failed", title: "Check invoices", source: "ranger", why: "The import failed." }),
      item({ key: "policy:review", kind: "escalation", title: "Check invoices", source: "vigil", why: "A ruling is needed." }),
      item({ key: "ordinary", kind: "decision", title: "Pick a color" }),
    ],
  });
}
