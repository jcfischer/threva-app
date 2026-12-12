import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import saved from "../docs/design/wall-layout.json" with { type: "json" };

const output = process.argv[2];
assert(output, "Pass a screenshot directory");
await mkdir(output, { recursive: true });
const layout = saved.layouts.find(item => item.id === saved.active);
assert(layout && saved.version === 1 && layout.preset === "overview");
const slots = layout.panels;
assert.equal(new Set(slots.map(slot => slot.id)).size, 8);
assert.equal(slots.length, 8);
assert.deepEqual(slots, slots.toSorted((a, b) => a.y - b.y || a.x - b.x));
assert(slots.some(slot => slot.id === "live-work"));

const browser = await chromium.launch();
try {
  for (const [width, height] of [[1280, 720], [1920, 1080], [1279, 720], [1280, 719], [800, 600]]) {
    const page = await browser.newPage({ viewport: { width, height }, offline: true });
    await page.setContent(`<!doctype html><style>
      body { margin: 18px; background: #f3f2ec; color: #163e38; font: 20px system-ui }
      header { height: 60px; font-size: 26px; font-weight: 600 }
      main { display: grid; gap: 12px; height: calc(100vh - 96px);
        grid-template: repeat(6, minmax(0, 1fr)) / repeat(12, minmax(0, 1fr)) }
      section { background: white; padding: 16px; border-radius: 12px; overflow: auto }
      section[data-slot="live-work"] { background: #174e47; color: white }
      small { display: block; margin-top: 12px }
      @media (width < 1280px), (height < 720px) {
        main { display: flex; flex-direction: column; height: auto }
        section { min-height: 168px }
      }
    </style><header></header><main></main>`);
    await page.evaluate(({ name, panels }) => {
      const main = document.getElementsByTagName("main")[0];
      document.getElementsByTagName("header")[0].textContent = name;
      for (const { id, x, y, w, h } of panels) {
        const section = document.createElement("section");
        section.dataset.slot = id;
        section.textContent = id;
        section.style.gridArea = `${y + 1} / ${x + 1} / span ${h} / span ${w}`;
        const dimensions = document.createElement("small");
        dimensions.textContent = `${w} × ${h}`;
        section.append(dimensions);
        main.append(section);
      }
    }, layout);
    const boxes = await page.locator("section").evaluateAll(elements => elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { id: element.getAttribute("data-slot"), x, y, width, height,
        fits: element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight };
    }));
    assert.deepEqual(boxes.map(box => box.id), slots.map(slot => slot.id));
    const stacked = width < 1280 || height < 720;
    const column = (width - 24) / 12;
    const row = (height - 84) / 6;
    for (const [i, box] of boxes.entries()) {
      const { x, y, w, h } = slots[i];
      const expected = stacked ? [18, 78 + i * 212, width - 36, 200]
        : [18 + x * column, 78 + y * row, w * column - 12, h * row - 12];
      assert([box.x, box.y, box.width, box.height].every((n, j) => Math.abs(n - expected[j]) < 0.1), box.id ?? "");
      assert(box.fits && box.x >= 18 && box.x + box.width <= width - 17.9 && box.y >= 78);
      assert(stacked || box.y + box.height <= height - 17.9);
      for (const other of boxes.slice(0, i)) {
        assert(other.x + other.width <= box.x || box.x + box.width <= other.x || other.y + other.height <= box.y);
      }
    }
    await page.screenshot({ path: join(output, `layout-${width}x${height}.png`), fullPage: true });
    console.log(JSON.stringify({ chromium: browser.version(), width, height, revision: saved.revision, boxes }));
    await page.close();
  }
} finally {
  await browser.close();
}
