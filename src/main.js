// Prim's Isles: the game loop. Ties the 3D world, the bean and the Prim's rules together.
import * as THREE from 'three';
import { edgeName } from './graph.js';
import { generate, randomSeed, MAP_KINDS } from './mapgen.js';
import { Run } from './rules.js';
import { World, ISLAND_R } from './world.js';
import { Bean, FollowCamera } from './player.js';
import { Hud } from './ui.js';
import { sfx, unlock } from './sound.js';
import { Controls } from './input.js';
import { score, leaderboard } from './scores.js';

// A new random map every game. ?level=tour plays the Grand Tour (the demo is the default),
// ?seed=N replays map N, and ?play=1 skips the start card (PLAY AGAIN uses it).
const params = new URLSearchParams(location.search);
const levelKey = params.get('level') in MAP_KINDS ? params.get('level') : 'demo';
const seed = Number(params.get('seed')) || randomSeed();
const level = generate(levelKey, seed);
const mapUrl = (key, s, play) => `?level=${key}${s ? `&seed=${s}` : ''}${play ? '&play=1' : ''}`;
history.replaceState(null, '', mapUrl(levelKey, seed, false));  // the address bar names this map

// ---- Scene ----
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('game'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
scene.add(new THREE.HemisphereLight(0xfff0e0, 0xff7a3c, 1.6));  // warm from below: the lava's glow
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 });
scene.add(sun, sun.target);

// The canvas fills the game view (left of the sidebar), whatever size that is.
const view = document.getElementById('view');
function resize() {
  const w = Math.max(1, view.clientWidth), h = Math.max(1, view.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
new ResizeObserver(resize).observe(view);
resize();

const world = new World(scene, level);
const bean = new Bean(scene);
const follow = new FollowCamera(camera);
const hud = new Hud(level);

// ---- Game state ----
let run, prim, elapsed, playing = false, hints = true;
// Where a fall sends you: an island's summit (mouth null), or the mouth of the bridge
// towards `mouth` on that island's rim. `face` is 'in' (into the island) or 'out' (at the bridge).
let checkpoint, lastIsland = null, lastBridge = null, pendingReturn = null;
const MOUTH_R = ISLAND_R - 1.6;      // just inside the rim, clear of the bridge's fence
const RETURN_DELAY = 0.5;            // s from a wrong step to being put back

function reset() {
  run = new Run(level);
  prim = run.prim;
  elapsed = 0;
  world.resetLooks();
  world.setNodeInTree(level.start);
  checkpoint = { island: level.start, mouth: null };
  lastIsland = level.start;
  lastBridge = pendingReturn = null;
  respawn();
}

function respawn() {
  if (checkpoint.mouth) toMouth(checkpoint.island, checkpoint.mouth, checkpoint.face);
  else toSummit(checkpoint.island);
}

// Puts the bean on an island's rim at the mouth of the bridge to `toward`.
function toMouth(node, toward, face = 'in') {
  const isl = world.islands[node], [ox, oz] = level.nodes[toward];
  const l = Math.hypot(ox - isl.x, oz - isl.z), dx = (ox - isl.x) / l, dz = (oz - isl.z) / l;
  const fx = face === 'in' ? -dx : dx, fz = face === 'in' ? -dz : dz;
  bean.respawnAt(isl.x + dx * MOUTH_R, isl.z + dz * MOUTH_R, Math.atan2(fx, fz), 0);
  follow.yaw = Math.atan2(-fx, -fz);
  run.currentBridge = null;
}

// Tracks checkpoints as the bean moves between islands and bridges.
function updateCheckpoint() {
  const s = bean.surface;
  if (!s) return;
  if (s.edge) {
    if (s !== lastBridge && lastIsland && (s.a === lastIsland || s.b === lastIsland) && s.state !== 'cracking') {
      const k = prim.classify(s.edge);
      if (k === 'tree' || k === 'best' || s === run.selected) checkpoint = { island: lastIsland, mouth: s.a === lastIsland ? s.b : s.a, face: 'out' };
    }
    lastBridge = s;
    return;
  }
  if (lastBridge && (lastBridge.a === s.island || lastBridge.b === s.island) && lastIsland !== s.island) {
    checkpoint = { island: s.island, mouth: lastBridge.a === s.island ? lastBridge.b : lastBridge.a, face: 'in' };
  }
  if (s.summit && prim.inTree.has(s.island)) checkpoint = { island: s.island, mouth: null };
  lastIsland = s.island;
  lastBridge = null;
}

// Puts the bean on an island's safe spot (its summit, or the rim where the summit has a
// hazard), on the side of the bridge you came in by and facing it.
function toSummit(node) {
  const isl = world.islands[node], [r, h] = isl.course.spawn;
  const came = prim.chosen.find((e) => e[0] === node || e[1] === node);
  const towards = came ? [came[0] === node ? came[1] : came[0]]
    : level.edges.filter((e) => e[0] === node || e[1] === node).map((e) => (e[0] === node ? e[1] : e[0]));
  let dx = 0, dz = 0;
  for (const o of towards) {
    const [ox, oz] = level.nodes[o], l = Math.hypot(ox - isl.x, oz - isl.z);
    dx += (ox - isl.x) / l; dz += (oz - isl.z) / l;
  }
  const a = Math.atan2(dz, dx), fx = Math.cos(a), fz = Math.sin(a);
  bean.respawnAt(isl.x + fx * r, isl.z + fz * r, Math.atan2(fx, fz), h);
  follow.yaw = Math.atan2(-fx, -fz);
  run.currentBridge = null;
}

// Prim's rules, applied to wherever the bean is standing.
function applyRules() {
  for (const [kind, a, b] of run.stand(bean.surface)) {
    if (kind === 'good-bridge') {
      sfx.good();
      hud.toast(`<b>Yes!</b> ${edgeName(a.edge)} costs <b>${a.edge[2]}</b>, the cheapest bridge leaving your tree. Cross it, then run the island's course to its flag.`, 'good');
    } else if (kind === 'wrong-bridge') {
      world.crumble(a);
      // Back to the end you stepped on from, quickly, rather than a long fall.
      const from = a.a === lastIsland || a.b === lastIsland ? lastIsland : run.lastTreeNode;
      pendingReturn = { t: RETURN_DELAY, island: from, toward: a.a === from ? a.b : a.a };
      sfx.crack();
      setTimeout(sfx.collapse, 450);  // when it gives way
      hud.toast(`<b>Crack!</b> ${b}`, 'bad');
    } else if (kind === 'arrived') {
      hud.toast(`<b>You made it to ${a}!</b> Now run its course, <i>${world.islands[a].course.title}</i>, and touch the flag on top to claim it.`, 'info');
    } else if (kind === 'joined') {
      world.setNodeInTree(a);
      sfx.joined();
      if (!prim.done) hud.toast(`<b>${a} joins your tree</b> (+${b.edge[2]}, total ${prim.total}). Now find the cheapest bridge leaving <i>any</i> green island.`, 'good');
    } else if (kind === 'done') {
      playing = false;
      setTimeout(sfx.done, 300);
      hud.toast('<b>All islands connected!</b>', 'good');
      setTimeout(() => hud.finish(prim, run, elapsed, currentScore(true)), 1200);
    } else if (kind === 'respawn') {
      respawn();
    }
  }
}

function updateBridgeLooks() {
  for (const br of world.bridges) {
    const kind = prim.classify(br.edge);
    world.setBridgeLook(br, kind === 'tree' ? 'tree' : br === run.selected ? 'best' : hints && (kind === 'best' || kind === 'frontier') ? 'hint' : 'idle');
  }
}

// ---- Input ----
const controls = new Controls(follow, renderer.domElement, {
  hint() { hints = !hints; },
  quack() { bean.quack(); sfx.quack(); },
  respawn() { if (playing) { respawn(); sfx.respawn(); } },
});

// ---- Cards ----
// Offer the other level (switching reloads the page with ?level=).
document.getElementById('switch').innerHTML = (levelKey === 'tour'
  ? `Short on time? <a href="${mapUrl('demo')}">Play the Demo (6 islands, about 3 minutes)</a>`
  : `Want the full map? <a href="${mapUrl('tour')}">Try the Grand Tour (10 islands, about 7 minutes)</a>`)
  + `<br>Every game is a new map. <a href="${mapUrl(levelKey)}">Roll another map</a>`;
function start() {
  unlock();
  sfx.good();
  hud.hide('intro');
  reset();
  playing = true;
  hud.toast(`You start on top of <b>${level.start}</b>. Your tree is just this island. Run down its course and cross the <b>cheapest</b> bridge leaving it.`, 'info');
}
document.getElementById('play').addEventListener('click', start);
// PLAY AGAIN: a brand-new map (the finish card also offers this one again).
document.getElementById('again').addEventListener('click', () => { location.search = mapUrl(levelKey, null, true); });
document.getElementById('same-map').href = mapUrl(levelKey, seed, true);

// ---- Score and leaderboard ----
function currentScore(finished) {
  return score({ islands: prim.order.length - 1, seconds: elapsed, mistakes: run.mistakes, falls: run.falls, finished }).total;
}
const nameInput = document.getElementById('name');
try { nameInput.value = localStorage.getItem('prims-isles.name') || ''; } catch (e) { /* private mode */ }
document.getElementById('submit').addEventListener('click', async () => {
  const name = nameInput.value.trim().slice(0, 16) || 'Bean';
  try { localStorage.setItem('prims-isles.name', name); } catch (e) { /* private mode */ }
  const id = await leaderboard.submit({ level: level.name, map: seed, name, score: currentScore(true), seconds: Math.round(elapsed), mistakes: run.mistakes, falls: run.falls, at: Date.now() });
  hud.showLeaderboard(await leaderboard.top(level.name), id);
  sfx.good();
});
nameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') document.getElementById('submit').click(); });

// ---- Loop ----
reset();
if (params.get('play')) start();
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const events = [];
  const input = playing ? controls.read() : Controls.idle();
  if (playing) elapsed += dt;
  bean.update(dt, input, world, events);
  for (const [kind, a, b] of events) {
    if (kind === 'step') sfx.step(a, b);
    if (kind === 'jump') sfx.jump();
    if (kind === 'glide') sfx.glide();
    if (kind === 'land') sfx.land();
    if (kind === 'bonk') sfx.bonk();
    if (kind === 'boing') sfx.boing();
    if (kind === 'fall') {
      if (playing) run.falls++;
      world.burst(new THREE.Vector3(bean.pos.x, -10, bean.pos.z), 36, [0xffd23c, 0xff8a1f, 0xff3a00, 0x555555]);
      sfx.sizzle();
      setTimeout(sfx.respawn, 250);
      if (pendingReturn) {  // fell while a wrong bridge was sending us back anyway
        toMouth(pendingReturn.island, pendingReturn.toward, 'in');
        pendingReturn = null;
      } else {
        respawn();
        if (playing) hud.toast(`<b>Ouch, lava!</b> Back to ${checkpoint.mouth ? `the edge of ${checkpoint.island}` : `the top of ${checkpoint.island}`}. Keep going!`, 'info');
      }
    }
  }
  // Molten rocks: heard when they're near you.
  for (const [kind, x, z] of world.events) {
    const near = Math.hypot(x - bean.pos.x, z - bean.pos.z) < 45;
    if (kind === 'lava-launch' && near) sfx.erupt();
    if (kind === 'lava-impact' && near) sfx.splat();
  }
  world.events.length = 0;
  if (playing) {
    applyRules();
    updateCheckpoint();
    if (pendingReturn && (pendingReturn.t -= dt) <= 0) {
      toMouth(pendingReturn.island, pendingReturn.toward, 'in');
      pendingReturn = null;
      sfx.respawn();
    }
  }
  updateBridgeLooks();
  world.update(dt, bean.pos);
  follow.update(dt, bean);
  sun.position.set(bean.pos.x + 20, 40, bean.pos.z + 15);
  sun.target.position.set(bean.pos.x, 0, bean.pos.z);
  hud.update(prim, hints, bean.pos, currentScore(prim.done));
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Exposed for automated play-testing (tools/ and the browser console).
window.game = { world, bean, follow, get run() { return run; }, get prim() { return prim; } };
