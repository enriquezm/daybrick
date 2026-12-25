// Geometry for the things trackers build. Pure functions: no DOM.
// The ground is y = 0 and up is negative, as in SVG.

const WIDTH = 200; // house width between its outer walls
const RATIO = 2.2; // brick width / height

// Bigger goals build bigger houses. Openings are [kind, left, right, bottom, top].
const DESIGNS = [
  { from: 200, wall: 140, roof: 66, eave: 12, chimney: true, openings: [
    ["door", 84, 116, 0, 46],
    ["window", 24, 60, 18, 48], ["window", 140, 176, 18, 48],
    ["window", 24, 60, 84, 116], ["window", 82, 118, 84, 116], ["window", 140, 176, 84, 116]] },
  { from: 70, wall: 92, roof: 70, eave: 12, chimney: true, openings: [
    ["door", 84, 116, 0, 56], ["window", 24, 60, 26, 60], ["window", 140, 176, 26, 60]] },
  { from: 18, wall: 90, roof: 70, eave: 12, chimney: true, openings: [
    ["door", 34, 74, 0, 58], ["window", 112, 160, 28, 60]] },
  { from: 5, wall: 90, roof: 70, eave: 12, chimney: true, openings: [["door", 75, 125, 0, 45]] },
  { from: 2, wall: 90, roof: 70, eave: 12, chimney: false, openings: [] },
  { from: 1, wall: 90, roof: 70, eave: 0, chimney: false, openings: [] },
];

const cache = new Map();

// A house made of exactly `n` bricks, listed in the order they are laid.
export function planHouse(n) {
  if (!cache.has(n)) {
    for (const design of DESIGNS) {
      const plan = n >= design.from && tryDesign(design, n);
      if (plan) { cache.set(n, plan); break; }
    }
  }
  return cache.get(n);
}

function tryDesign({ wall, roof, eave, chimney, openings }, n) {
  const mid = WIDTH / 2;
  const half = mid + eave;
  const apex = -(wall + roof);
  const slope = (x) => -wall - roof * (1 - Math.abs(x - mid) / half);

  const holes = openings.reduce((a, [, l, r, b, t]) => a + (r - l) * (t - b), 0);
  const height = Math.sqrt((WIDTH * wall + half * roof - holes) / n / RATIO);

  // Courses, bottom to top, each split into segments by the door and windows.
  const segments = [];
  const placed = [];
  if (n === 1) {
    segments.push({ l: 0, r: WIDTH, bottom: 0, top: apex, course: 0, roof: false });
  } else {
    const walls = Math.max(1, Math.round(wall / height));
    const roofs = Math.max(1, Math.round(roof / height));
    const wh = wall / walls;
    const rh = roof / roofs;
    for (const [kind, l, r, b, t] of openings) {
      const first = Math.round(b / wh);
      const end = Math.max(first + 1, Math.round(t / wh));
      if (end >= walls) return null; // needs a course above it
      placed.push({ kind, l, r, first, end, bottom: -first * wh, top: -end * wh });
    }
    placed.sort((a, b) => a.l - b.l);
    for (let c = 0; c < walls; c++) {
      let x = 0;
      const add = (r) => segments.push({ l: x, r, bottom: -c * wh, top: -(c + 1) * wh, course: c, roof: false });
      for (const o of placed) {
        if (c < o.first || c >= o.end) continue;
        add(o.l);
        x = o.r;
      }
      add(WIDTH);
    }
    for (let c = 0; c < roofs; c++) {
      const inset = (half * (c + 0.5)) / roofs; // measured halfway up the course
      segments.push({
        l: mid - half + inset, r: mid + half - inset,
        bottom: -wall - c * rh, top: -wall - (c + 1) * rh, course: walls + c, roof: true,
      });
    }
  }
  if (segments.length > n) return null;

  // Hand out the bricks so their widths come out as even as possible.
  for (const s of segments) s.count = 1;
  for (let i = segments.length; i < n; i++) {
    let best = segments[0];
    for (const s of segments) {
      if ((s.r - s.l) / (s.count + 0.5) > (best.r - best.l) / (best.count + 0.5)) best = s;
    }
    best.count++;
  }

  const bricks = segments.flatMap((s) => {
    const xs = joints(s);
    if (s.roof) { // outer bricks run out to the sloping edge
      const inset = (half * (-s.bottom - wall)) / roof;
      xs[0] = mid - half + inset;
      xs[xs.length - 1] = mid + half - inset;
    }
    return xs.slice(1).map((b, i) => ({
      points: brick(xs[i], b, s, slope, mid, half, wall, roof), roof: s.roof, course: s.course,
    }));
  });

  return {
    bricks,
    outline: eave
      ? [[0, 0], [0, -wall], [-eave, -wall], [mid, apex], [WIDTH + eave, -wall], [WIDTH, -wall], [WIDTH, 0]]
      : [[0, 0], [0, -wall], [mid, apex], [WIDTH, -wall], [WIDTH, 0]],
    openings: placed.map((o) => ({
      ...o, at: bricks.filter((b) => b.course < o.end).length, // framed once the wall reaches its top
    })),
    chimney: chimney
      ? [[148, slope(148)], [148, apex - 4], [170, apex - 4], [170, slope(170)]] : null,
    box: { x: -16, y: apex - 8, w: WIDTH + 32, h: -apex + 8 },
  };
}

// Every second wall course starts and ends with a half brick, so the joints are staggered.
function joints({ l, r, count, course, roof }) {
  if (!roof && course % 2 && count >= 3) {
    const unit = (r - l) / (count - 1);
    return [l, ...Array.from({ length: count - 1 }, (_, i) => l + unit * (i + 0.5)), r];
  }
  return Array.from({ length: count + 1 }, (_, i) => l + ((r - l) * i) / count);
}

// A vertical slice of a course, cut off by the roof line where they meet.
function brick(a, b, { bottom, top }, slope, mid, half, wall, roof) {
  const y = (x) => Math.min(bottom, Math.max(top, slope(x)));
  const reach = half * (1 - (-top - wall) / roof); // half-width of the roof at `top`
  const bends = [mid + reach, mid - reach]
    .filter((x, i, all) => x > a + 0.01 && x < b - 0.01 && all.indexOf(x) === i);
  return [[a, bottom], [b, bottom], [b, y(b)], ...bends.map((x) => [x, y(x)]), [a, y(a)]];
}

/* ---------- tower ---------- */

export const TOWER = { width: 160, course: 16, visible: 14 };

// Courses alternate between 4 whole bricks and 3 whole bricks with a half at each end.
export function towerBrick(i) {
  const pair = Math.floor(i / 9);
  const k = i % 9;
  const odd = k >= 4;
  const course = pair * 2 + (odd ? 1 : 0);
  const unit = TOWER.width / 4;
  const j = odd ? k - 4 : k;
  const x = odd ? Math.max(0, (j - 0.5) * unit) : j * unit;
  const end = odd ? Math.min(TOWER.width, (j + 0.5) * unit) : x + unit;
  return { course, x, w: end - x };
}
