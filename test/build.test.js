import test from "node:test";
import assert from "node:assert/strict";
import { planHouse, towerBrick, TOWER } from "../build.js";

const area = (p) => Math.abs(p.reduce((a, [x, y], i) => {
  const [u, v] = p[(i + 1) % p.length];
  return a + x * v - u * y;
}, 0)) / 2;

test("every goal from 1 to 1000 gets a house with exactly that many bricks", () => {
  for (let n = 1; n <= 1000; n++) {
    const h = planHouse(n);
    assert.equal(h.bricks.length, n);
    const sizes = h.bricks.map((b) => area(b.points));
    assert.ok(Math.min(...sizes) > 1, `sliver in ${n}`);
    // Bricks plus openings fill the outline with no gaps or overlaps.
    const holes = h.openings.reduce((a, o) => a + (o.r - o.l) * (o.bottom - o.top), 0);
    const total = sizes.reduce((a, b) => a + b, 0) + holes;
    assert.ok(Math.abs(total - area(h.outline)) < 1, `gap in ${n}: ${total} vs ${area(h.outline)}`);
  }
});

test("tower courses are always full width", () => {
  const widths = {};
  for (let i = 0; i < 900; i++) {
    const b = towerBrick(i);
    widths[b.course] = (widths[b.course] ?? 0) + b.w;
  }
  assert.equal(Object.keys(widths).length, 200);
  assert.ok(Object.values(widths).every((w) => w === TOWER.width));
});
