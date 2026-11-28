import { createClient, newRequestId, type RequestId } from "@desk/client";

const client = createClient(async () => Response.json({}));
const act = <T>(_identity: unknown, call: (requestId: RequestId) => Promise<T>): Promise<T> => call(newRequestId());
const card = { act };

export const mintedOutside = () => {
  const id = newRequestId();
  return act({ ruling: "k" }, () => client.queue.ruling("k", "t", id));
};

export const mintedInside = () => card.act({ ruling: "k" }, () => client.queue.ruling("k", "t", newRequestId()));

export const heldInRef = (held: { current: RequestId }) => act({ ruling: "k" }, async () => client.queue.ruling("k", "t", held.current));

export const handedOver = () => act({ ruling: "k" }, (requestId) => client.queue.ruling("k", "t", requestId));

export const handedOverNamedOtherwise = () => card.act({ ruling: "k" }, async (id) => client.mail.inviteReply("k", "accept", id));

export const noIdNeeded = () => act({ action: "a" }, () => client.queue.action("a", "k"));

export const freshOutsideAnAct = () => client.myDay.change("2026-11-28", { op: "done", id: "t" }, newRequestId());
