// Random maps for Prim's Isles: a fresh layout, fresh bridges and fresh costs every game.
// A map is drawn from a seed, so the same seed always gives the same map (to replay it,
// share it, or have a server hand every player the same one).
// Every map is checked before it's used:
//   - islands are well apart, and no bridge passes over another island or crosses a bridge
//   - bridges leave each island at clearly different angles (no two share a mouth)
//   - every cost is different, so the minimum spanning tree is unique
//   - Prim's order rarely sends you back: after claiming an island, the next cheapest bridge
//     almost always leaves from that island; at most `maxBack` times in a game it leaves
//     from somewhere else, and never more than one island away
import { Prim } from './graph.js';
import { ISLAND_R } from './courses.js';

export const MAP_KINDS = {
  demo: { name: 'Demo Isles', islands: 6, extra: 3, maxBack: 1, courses: ['bumpers', 'sweepers', 'moat', 'hammers'] },
  tour: { name: 'Grand Tour', islands: 10, extra: 7, maxBack: 2, courses: ['bumpers', 'sweepers', 'moat', 'hammers', 'turntable', 'maze', 'windmills', 'shuttle'] },
};

const MIN_GAP = 2 * ISLAND_R + 14;   // centre to centre: a 14 m bridge at the shortest
const MAX_GAP = 2 * ISLAND_R + 46;   // ...and 46 m at the longest when placing islands
const MAX_BRIDGE = 2 * ISLAND_R + 60;
const MIN_ANGLE = 28;                // degrees between two bridges leaving the same island
const NAMES = 'ABCDEFGHIJKLMNOP';

// A small, fast seeded random number generator (mulberry32): numbers in [0, 1).
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const randomSeed = () => 1 + Math.floor(Math.random() * 99999);

const shuffle = (arr, rand) => {
  for (let i = arr.length - 1; i > 0; --i) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
};

// Distance from point p to segment a-b.
function segDist([px, pz], [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

// Do segments a-b and c-d cross (sharing an end doesn't count)?
function crosses(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

const angleOf = (from, to) => (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
const angleGap = (x, y) => Math.abs(((x - y + 540) % 360) - 180);

// How often Prim's order sends you back: for each step, how many tree bridges you walk from
// the island you just claimed to the island the next cheapest bridge leaves from.
export function backtracks(level) {
  const p = new Prim(level), steps = [];
  let at = level.start;
  while (!p.done) {
    const e = p.frontier().find((x) => p.classify(x) === 'best'), from = p.inTree.has(e[0]) ? e[0] : e[1];
    // Hops along the tree from `at` to `from` (breadth-first over the chosen bridges).
    const dist = { [at]: 0 }, queue = [at];
    while (queue.length) {
      const v = queue.shift();
      for (const [a, b] of p.chosen) {
        const w = a === v ? b : b === v ? a : null;
        if (w && !(w in dist)) { dist[w] = dist[v] + 1; queue.push(w); }
      }
    }
    steps.push(dist[from]);
    at = p.choose(e);
  }
  return { steps, total: steps.reduce((s, x) => s + x, 0), worst: Math.max(...steps) };
}

function tryLayout(kind, rand) {
  const n = kind.islands, pts = [[0, 0]];
  // Grow outwards from the recent islands, so the map stretches away from the start.
  for (let tries = 0; pts.length < n && tries < 400; ++tries) {
    const base = pts[Math.max(0, pts.length - 1 - Math.floor(rand() * 3))];
    const a = rand() * Math.PI * 2, d = MIN_GAP + rand() * (MAX_GAP - MIN_GAP);
    const p = [Math.round(base[0] + Math.cos(a) * d), Math.round(base[1] + Math.sin(a) * d)];
    if (pts.every((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= MIN_GAP)) pts.push(p);
  }
  if (pts.length < n) return null;
  // Name them: A is the start; the rest by distance from it, so letters read outwards.
  const rest = pts.slice(1).sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
  const nodes = Object.fromEntries([pts[0], ...rest].map((p, i) => [NAMES[i], p]));

  // Bridges: shortest first, keeping any that clear every other island, cross no bridge
  // and leave both islands at a fresh angle.
  const names = Object.keys(nodes), cand = [];
  for (let i = 0; i < n; ++i) for (let j = i + 1; j < n; ++j) {
    const [a, b] = [names[i], names[j]], d = Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]);
    if (d <= MAX_BRIDGE) cand.push([a, b, d]);
  }
  cand.sort((x, y) => x[2] - y[2]);
  const edges = [], angles = Object.fromEntries(names.map((v) => [v, []]));
  for (const [a, b] of cand) {
    const pa = nodes[a], pb = nodes[b];
    if (names.some((v) => v !== a && v !== b && segDist(nodes[v], pa, pb) < ISLAND_R + 4)) continue;
    if (edges.some(([c, d]) => crosses(pa, pb, nodes[c], nodes[d]))) continue;
    const aa = angleOf(pa, pb), ab = angleOf(pb, pa);
    if (angles[a].some((x) => angleGap(x, aa) < MIN_ANGLE) || angles[b].some((x) => angleGap(x, ab) < MIN_ANGLE)) continue;
    edges.push([a, b]);
    angles[a].push(aa); angles[b].push(ab);
  }
  // Connected, with a few loops' worth of extra bridges to tempt you (but not a cobweb).
  const connected = (es) => {
    const seen = new Set(['A']), stack = ['A'];
    while (stack.length) { const v = stack.pop(); for (const [a, b] of es) { const w = a === v ? b : b === v ? a : null; if (w && !seen.has(w)) { seen.add(w); stack.push(w); } } }
    return seen.size === n;
  };
  if (!connected(edges)) return null;
  const want = n - 1 + kind.extra;
  for (const e of shuffle([...edges], rand)) {
    if (edges.length <= want) break;
    const without = edges.filter((x) => x !== e);
    if (connected(without)) edges.splice(edges.indexOf(e), 1);
  }
  if (edges.length < n - 1 + Math.min(2, kind.extra)) return null;
  return { nodes, edges };
}

// Draws a map. Tries layouts and costs from the seed until one passes every check.
export function generate(kindKey, seed) {
  const kind = MAP_KINDS[kindKey], rand = rng(seed);
  for (let attempt = 0; attempt < 200; ++attempt) {
    const layout = tryLayout(kind, rand);
    if (!layout) continue;
    const E = layout.edges.length;
    for (let w = 0; w < 300; ++w) {
      const costs = shuffle(Array.from({ length: E + 4 }, (_, i) => i + 1), rand).slice(0, E);
      const level = { name: kind.name, kind: kindKey, seed, start: 'A', nodes: layout.nodes, edges: layout.edges.map(([a, b], i) => [a, b, costs[i]]) };
      const back = backtracks(level);
      if (back.total > kind.maxBack || back.worst > 1) continue;
      // Courses: the warm-up at the start, the Spiral Climb on the last island you claim,
      // and the rest shuffled in between.
      const order = (() => { const p = new Prim(level); while (!p.done) p.choose(p.frontier().find((x) => p.classify(x) === 'best')); return p.order; })();
      const pool = shuffle([...kind.courses], rand);
      level.courses = Object.fromEntries(order.map((v, i) => [v, i === 0 ? 'warmup' : i === order.length - 1 ? 'spiral' : pool[(i - 1) % pool.length]]));
      level.title = `${kind.name} · map ${seed}`;
      return level;
    }
  }
  throw new Error(`no map for seed ${seed}`);
}
