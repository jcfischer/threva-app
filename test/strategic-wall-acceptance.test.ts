import { expect, test } from "bun:test";
import { api, checkShared, checkStorage, checkWaits, cleanSample, displayRequest, sampleRuns } from "../scripts/wall-sample";
import { mountDom } from "./fixtures/dom";
import { serviceWall } from "./fixtures/wall-strategy";

test("the acceptance sample contains both a repeated wait key and a title collision with a different key", () => {
  const [first, duplicate, distinct, dormant] = sampleRuns();
  if (!("attentionKey" in first && "attentionKey" in duplicate && "attentionKey" in distinct)) throw Error("Missing waits");
  expect(first.title).not.toBe(duplicate.title);
  expect(first.attentionKey).toBe(duplicate.attentionKey);
  expect(first.title).toBe(distinct.title);
  expect(first.attentionKey).not.toBe(distinct.attentionKey);
  expect(first.projectId).toBe("service");
  expect(dormant.projectId).toBe("Pprivate");
  expect(dormant.state).toBe("dormant");
  expect("attentionKey" in dormant).toBe(false);
});

test("the sample guard catches hidden edges, labels and data even without their visible titles", () => {
  for (const sample of ['{"from":"Pprivate"}', '{"to":"M2"}', "Morning sample", "12 min", "decision:120", "Survey design"]) {
    expect(() => cleanSample(sample)).toThrow();
  }
  cleanSample("Field study · Service desk · Reading hidden");
  cleanSample("%cDownload browser tools");
  expect(() => cleanSample("%cDownload Pp%72ivate")).toThrow();
});

test("the acceptance recorder rejects Day reads, audience overrides and writes outside pairing", () => {
  const origin = "http://wall-4400.localhost:4400";
  const base = origin + api;
  expect(displayRequest(origin, base + "snapshot?view=current&horizon=now", "GET")).toBe(true);
  expect(displayRequest(origin, base + "pair", "POST")).toBe(true);
  expect(displayRequest(origin, base + "snapshot?audience=personal", "GET")).toBe(false);
  expect(displayRequest(origin, base + "layouts", "POST")).toBe(false);
  expect(displayRequest(origin, base + "displays", "GET")).toBe(false);
  expect(displayRequest(origin, "http://127.0.0.1:8767" + api + "snapshot", "GET")).toBe(false);
});

test("two rows alone do not prove deduplication by exact key", () => {
  const waits = (ids: string[]) => ids.map(id => ({ kind: "run" as const, id, title: "Review service plan" }));
  checkWaits(waits(["Rprivate0", "Rprivate2"]));
  expect(() => checkWaits(waits(["Rprivate0", "Rprivate1"]))).toThrow();
  expect(() => checkWaits(waits(["Rprivate0", "Rprivate0"]))).toThrow();
});

test("display filters allow canonical enumerated selections exactly once", () => {
  const origin = "http://wall-4400.localhost:4400";
  for (const route of ["snapshot", "changes"]) {
    const accepts = (query: string) => displayRequest(origin, origin + api + route + "?" + query, "GET");
    expect(accepts("view=exceptions&severity=attention&comparison=previous-month")).toBe(true);
    for (const query of ["view=secret", "view=%63urrent", "%76iew=current", "view=current&view=current",
      "comparison=today", "horizon=baseline", "severity=all", "horizon=now&horizon=today", "view=portfolio&"]) {
      expect(accepts(query)).toBe(false);
    }
  }
});

test("the sample guard rejects the actual criterion id, label and evidence summary independently", () => {
  const [run] = sampleRuns();
  if (!("criteria" in run)) throw Error("Missing sample criteria");
  const [criterion] = run.criteria;
  for (const marker of [criterion.id, criterion.label, criterion.evidence.summary]) {
    expect(() => cleanSample(marker)).toThrow("Restricted sample data");
    expect(() => cleanSample(encodeURIComponent(marker.toUpperCase()))).toThrow("Restricted sample data");
  }
});

test("decoded console and storage output cannot disclose measurements or pairing codes", () => {
  for (const sample of ["3.125",
    '{"value":12}', '{"threshold":10}', "Internal+planning", "P%2570rivate", "sample-code"]) {
    expect(() => cleanSample(encodeURIComponent(sample), "sample-code")).toThrow();
  }
});

test("Office permits just the masked metric, Public has one released project and no measures or decisions", () => {
  const sample = serviceWall();
  const strategy = sample.strategy!;
  const [mission, goal, , office, field] = strategy.records;
  strategy.records = [{ ...mission, id: "M1" }, goal, { ...office, id: "Poffice" }, { ...field, id: "Popen" }];
  strategy.links = [
    { from: goal.id, to: "M1", primary: true, origin: "native" },
    { from: "Poffice", to: goal.id, primary: true, origin: "confirmed" },
  ];
  strategy.rules = [];
  strategy.exceptions = [];
  const masked = { id: "latency", goal: goal.id, masked: true as const };
  strategy.measurements = [masked];
  sample.audience = "office";
  checkShared(sample, "office");
  Object.assign(masked, { value: 7 });
  expect(() => checkShared(sample, "office")).toThrow();
  sample.audience = "public";
  strategy.records = [field];
  strategy.links = [];
  expect(() => checkShared(sample, "public")).toThrow();
  strategy.measurements = [];
  checkShared(sample, "public");
  for (const key of ["work", "rules", "needsYou"]) {
    expect(() => checkShared({ ...sample, strategy: { ...strategy, [key]: [{ id: "unexpected" }] } }, "public")).toThrow();
  }
});

test("the browser storage check rejects a retained pairing code in keys, values and cookies", async () => {
  const dom = mountDom();
  const page = { evaluate: (read: () => string) => Promise.resolve(read()) };
  const challenge = "demo-onetime-code";
  try {
    window.localStorage.setItem("detail", "rich");
    await checkStorage(page, challenge);
    window.localStorage.setItem("last", challenge);
    await expect(checkStorage(page, challenge)).rejects.toThrow("Restricted sample data");
    window.localStorage.clear();
    window.sessionStorage.setItem("demo%2Donetime-code", "1");
    await expect(checkStorage(page, challenge)).rejects.toThrow("Restricted sample data");
    window.sessionStorage.clear();
    document.cookie = "retained=" + challenge;
    await expect(checkStorage(page, challenge)).rejects.toThrow("Restricted sample data");
  } finally {
    await dom.cleanup();
  }
});
