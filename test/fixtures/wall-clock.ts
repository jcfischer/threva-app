import { spyOn } from "bun:test";

export function fakeClock(start: number) {
  let now = start;
  let nextId = 0;
  const timers = new Map<number, { task: () => void; at: number; interval?: number }>();
  function schedule(task: () => void, delay: number, interval?: number) {
    const id = ++nextId;
    timers.set(id, { task, at: now + delay, interval });
    return id;
  }
  function clear(id: number) { timers.delete(id); }
  const spies = [
    spyOn(Date, "now").mockImplementation(() => now),
    spyOn(globalThis, "setTimeout").mockImplementation(((task: () => void, delay: number) => schedule(task, delay)) as typeof setTimeout),
    spyOn(globalThis, "setInterval").mockImplementation(((task: () => void, delay: number) => schedule(task, delay, delay)) as typeof setInterval),
    spyOn(globalThis, "clearTimeout").mockImplementation(clear as typeof clearTimeout),
    spyOn(globalThis, "clearInterval").mockImplementation(clear as typeof clearInterval),
  ];
  return {
    advance(ms: number) {
      const end = now + ms;
      while (true) {
        const job = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!job || job[1].at > end) break;
        const [id, timer] = job;
        now = Math.max(now, timer.at);
        if (timer.interval === undefined) timers.delete(id);
        else timer.at += timer.interval;
        timer.task();
      }
      now = end;
    },
    sleep(ms: number) { now += ms; },
    get pending() { return timers.size; },
    restore() { for (const spy of spies) spy.mockRestore(); },
  };
}
