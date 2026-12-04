// Checks the level graph and the Prim's rules. Usage: node tools/test-graph.js
import { DEMO, GRAND_TOUR, LEVELS, Prim, primMST, edgeName } from '../src/graph.js';
import { Run } from '../src/rules.js';
import { COURSES, ISLAND_R } from '../src/courses.js';
import { LavaBomb } from '../src/physics.js';
import { generate, backtracks, MAP_KINDS } from '../src/mapgen.js';

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  (${extra})` : ''}`);
  if (!ok) failures++;
};

// Brute force: the true minimum spanning tree weight, by trying every subset of n-1 edges.
function bruteForceMST(level) {
  const names = Object.keys(level.nodes), n = names.length, E = level.edges;
  let best = Infinity;
  const pick = (from, chosen) => {
    if (chosen.length === n - 1) {
      const parent = Object.fromEntries(names.map((v) => [v, v]));
      const find = (v) => (parent[v] === v ? v : (parent[v] = find(parent[v])));
      for (const [a, b] of chosen) {
        if (find(a) === find(b)) return;
        parent[find(a)] = find(b);
      }
      best = Math.min(best, chosen.reduce((s, e) => s + e[2], 0));
      return;
    }
    for (let i = from; i < E.length; ++i) pick(i + 1, [...chosen, E[i]]);
  };
  pick(0, []);
  return best;
}

// Every level: a valid, uniquely solvable graph that fits in the world.
for (const [key, level] of Object.entries(LEVELS)) {
  const mst = primMST(level), tag = `[${key}]`;
  console.log(`  ${tag} Prim order:`, mst.chosen.map((e) => `${edgeName(e)}(${e[2]})`).join(', '), '= total', mst.total);
  check(`${tag} Prim reaches every island`, mst.done);
  check(`${tag} Prim's total is the true minimum`, mst.total === bruteForceMST(level), `brute force ${bruteForceMST(level)}`);
  check(`${tag} weights are distinct (unique answer)`, new Set(level.edges.map((e) => e[2])).size === level.edges.length);
  check(`${tag} every bridge joins two real islands`, level.edges.every(([a, b]) => a in level.nodes && b in level.nodes));
  check(`${tag} every island has a course`, Object.keys(level.nodes).every((n) => level.courses[n] in COURSES));
  // Bridges must not pass through any island but their own two.
  const clear = level.edges.every(([a, b]) => Object.entries(level.nodes).every(([n, [x, z]]) => {
    if (n === a || n === b) return true;
    const [ax, az] = level.nodes[a], [bx, bz] = level.nodes[b], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - (ax + dx * t), z - (az + dz * t)) > ISLAND_R + 3;
  }));
  check(`${tag} no bridge passes through another island`, clear);
  check(`${tag} islands are well apart`, Object.entries(level.nodes).every(([n, p]) => Object.entries(level.nodes).every(([m, q]) => n === m || Math.hypot(p[0] - q[0], p[1] - q[1]) > 2 * ISLAND_R + 10)));
}

// The demo keeps every lesson in 5 steps.
{
  const run = new Run(DEMO);
  const top = (n) => ({ island: n, summit: true }), floor = (n) => ({ island: n, summit: false });
  const br = Object.fromEntries(DEMO.edges.map((e) => [e[0] + e[1], { edge: e, a: e[0], b: e[1] }]));
  const walk = (...path) => path.flatMap((x) => run.stand(x));
  let ev = walk(top('A'), br.AB);
  check('[demo] A–B is a trap at first', ev[0][0] === 'wrong-bridge');
  walk(top('A'), br.AC, floor('C'), top('C'), br.CD, floor('D'), top('D'));
  ev = walk(br.CD, top('C'), br.AC, top('A'), br.AB, floor('B'), top('B'));
  check('[demo] after C–D the cheapest is back at A', ev.some((e) => e[0] === 'joined' && e[1] === 'B'));
  ev = walk(br.BD);
  check('[demo] B–D would close a loop', ev[0][0] === 'wrong-bridge' && /loop/.test(ev[0][2]));
  ev = walk(top('B'), br.AB, top('A'), br.AC, top('C'), br.CE);
  check('[demo] C–E (9) is tempting but D–E (8) is cheaper', ev[0][0] === 'wrong-bridge' && /D–E costs 8/.test(ev[0][2]));
  ev = walk(top('C'), br.CD, top('D'), br.DE, floor('E'), top('E'), br.EF, floor('F'), top('F'));
  check('[demo] E–F (1) finishes it', ev.some((e) => e[0] === 'done') && run.prim.total === 18, `total ${run.prim.total}, mistakes ${run.mistakes}`);
}

// The Grand Tour, step by step.
const LEVEL_1 = GRAND_TOUR;
// The level teaches the key idea: the cheapest bridge isn't always next to you.
const p = new Prim(LEVEL_1);
const find = (a, b) => LEVEL_1.edges.find((e) => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a));
check('A–B is a trap at first (A–C is cheaper)', p.classify(find('A', 'B')) === 'frontier');
check('E–F is out of reach at first', p.classify(find('E', 'F')) === 'outside');
p.choose(find('A', 'C'));
check('after A–C, B–C leaves the tree but is not the cheapest', p.classify(find('B', 'C')) === 'frontier');
p.choose(find('C', 'D'));
check('after C–D, the cheapest bridge is back at A (A–B)', p.classify(find('A', 'B')) === 'best');
p.choose(find('A', 'B'));
check('then B–C would close a loop', p.classify(find('B', 'C')) === 'cycle');
check('the explanation names the loop', /loop/.test(p.explain(find('B', 'C'))));
check('the explanation names the cheaper bridge', /D–F costs 7/.test(p.explain(find('D', 'E'))));
let threw = false;
try { p.choose(find('D', 'E')); } catch (e) { threw = true; }
check('a wrong bridge can never be added', threw);

// A whole run, as the game sees it: platforms and bridges the bean stands on.
const run = new Run(LEVEL_1);
// Each island as two surfaces: its course floor and its summit (where the flag is).
const floorOf = Object.fromEntries(Object.keys(LEVEL_1.nodes).map((n) => [n, { island: n, summit: false }]));
const plat = Object.fromEntries(Object.keys(LEVEL_1.nodes).map((n) => [n, { island: n, summit: true }]));
const bridge = Object.fromEntries(LEVEL_1.edges.map((e) => [e[0] + e[1], { edge: e, a: e[0], b: e[1] }]));
const walk = (...path) => path.flatMap((s) => run.stand(s));
let ev = walk(plat.A, bridge.AB);
check('run: stepping on A–B is a mistake', ev[0][0] === 'wrong-bridge' && run.mistakes === 1);
ev = walk(plat.A, bridge.AC, floorOf.C);
check("run: reaching C's course does not claim it yet", ev.some((e) => e[0] === 'arrived') && !run.prim.inTree.has('C'));
ev = walk(floorOf.C, plat.C);
check("run: reaching C's summit claims it", ev.some((e) => e[0] === 'joined' && e[1] === 'C'));
walk(bridge.CD, floorOf.D);
ev = walk(bridge.DE);
check('run: leaving an unclaimed island is a mistake that says to claim it', ev[0][0] === 'wrong-bridge' && /Claim D/.test(ev[0][2]));
walk(floorOf.D, plat.D);
ev = walk(bridge.CD, plat.C, bridge.AC, plat.A, bridge.AB, plat.B);  // walk back across the tree to A
check('run: walking back over tree bridges is free, then A–B is right', ev.some((e) => e[0] === 'joined' && e[1] === 'B') && run.mistakes === 2);
ev = walk(bridge.BC);
check('run: B–C would close a loop', ev[0][0] === 'wrong-bridge' && /loop/.test(ev[0][2]));
walk(plat.B, bridge.BD);  // D is in the tree: B–D is a loop too
ev = walk(plat.D, bridge.DF, plat.F, bridge.EF, plat.E);
check('run: once F is in, E–F (2) is the cheapest', ev.some((e) => e[0] === 'joined' && e[1] === 'E'));
walk(bridge.EF, plat.F, bridge.DF, plat.D, bridge.DG, plat.G, bridge.GH, plat.H, bridge.HJ, plat.J);
ev = walk(bridge.IJ);
check('run: I–J (18) is not the way to I', ev[0][0] === 'wrong-bridge' && /F–I costs 16/.test(ev[0][2]));
ev = walk(plat.J, bridge.HJ, plat.H, bridge.GH, plat.G, bridge.DG, plat.D, bridge.DF, plat.F, bridge.FI, plat.I);
check('run: finishing all islands ends the run', ev.some((e) => e[0] === 'done') && run.prim.total === 60, `total ${run.prim.total}, mistakes ${run.mistakes}`);
check('run: respawn point follows the tree', run.lastTreeNode === 'I');

// Random maps: hundreds of seeds, every rule checked on each.
for (const [key, kind] of Object.entries(MAP_KINDS)) {
  const tag = `[random ${key}]`, bad = {};
  const fail = (what, s) => { bad[what] ??= s; };
  const shapes = new Set();
  for (let s = 1; s <= 300; ++s) {
    const L = generate(key, s), names = Object.keys(L.nodes), mst = primMST(L);
    shapes.add(L.edges.map((e) => e.join()).join(';'));
    if (names.length !== kind.islands) fail('island count', s);
    if (!mst.done) fail('connected', s);
    if (mst.total !== bruteForceMST(L)) fail('Prim total is the true minimum', s);
    if (new Set(L.edges.map((e) => e[2])).size !== L.edges.length) fail('distinct costs', s);
    if (L.edges.length < kind.islands + 1) fail('has loops to tempt you', s);
    if (!names.every((n) => L.courses[n] in COURSES) || L.courses.A !== 'warmup') fail('courses', s);
    const back = backtracks(L);
    if (back.total > kind.maxBack || back.worst > 1) fail('little backtracking', s);
    for (const [a, b] of L.edges) for (const [n, p] of Object.entries(L.nodes)) {
      if (n === a || n === b) continue;
      const [ax, az] = L.nodes[a], [bx, bz] = L.nodes[b], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(p[0] - (ax + dx * t), p[1] - (az + dz * t)) <= ISLAND_R + 3) fail('bridges clear other islands', s);
    }
    for (const [n, p] of Object.entries(L.nodes)) for (const [m, q] of Object.entries(L.nodes)) {
      if (n !== m && Math.hypot(p[0] - q[0], p[1] - q[1]) <= 2 * ISLAND_R + 10) fail('islands well apart', s);
    }
    if (JSON.stringify(generate(key, s)) !== JSON.stringify(L)) fail('same seed, same map', s);
  }
  for (const what of ['island count', 'connected', 'Prim total is the true minimum', 'distinct costs', 'has loops to tempt you', 'courses', 'little backtracking', 'bridges clear other islands', 'islands well apart', 'same seed, same map']) {
    check(`${tag} ${what} (300 maps)`, !(what in bad), what in bad ? `fails on seed ${bad[what]}` : '');
  }
  check(`${tag} maps are all different`, shapes.size > 290, `${shapes.size} different`);
}

// Molten rocks: on the world clock, landing on the deck, hitting only as they land.
{
  const b = new LavaBomb(0, 0, 40, 0, 7, 0.2, 3), b2 = new LavaBomb(0, 0, 40, 0, 7, 0.2, 3);
  let onDeck = true, launches = 0, hitsOutside = 0, hitsAtLanding = 0;
  for (let t = 0; t < 700; t += 0.05) {
    b.update(t); b2.update(t);
    if (b.landed) {
      if (b.tx < 0 || b.tx > 40 || Math.abs(b.tz) > 1.01) onDeck = false;
      if (b.hit({ x: b.tx + 1, z: b.tz }, 0)) hitsAtLanding++;
    } else if (b.hit({ x: b.tx, z: b.tz }, 0)) hitsOutside++;
    if (b.active && b.local < 0.05) launches++;
    if (b.x !== b2.x || b.landed !== b2.landed) onDeck = false;  // same clock, same rock
  }
  check('lava: rocks always land on the deck', onDeck);
  check('lava: rocks only hit as they land', hitsOutside === 0 && hitsAtLanding > 0, `${hitsAtLanding} landing hits`);
  check('lava: it erupts sometimes, not every cycle', launches > 30 && launches < 100, `${launches} in 100 cycles`);
  b.update(0); while (!b.landed) b.update((b.cycle + b.local / b.period + 0.001) * b.period - b.phase * b.period + 0.01);
  const v = b.hit({ x: b.tx + 1, z: b.tz }, 0);
  check('lava: a hit knocks you up and away', v && v[1] > 0 && v[0] > 0);
  check('lava: standing well away is safe', !b.hit({ x: b.tx + 4, z: b.tz }, 0));
}

console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
