// Bubble Fleet: the game loop. Ties the fleet, the bean and the bubble sort rules together.
import * as THREE from 'three';
import { FLEETS, SortRun, breaks } from './sort.js';
import { FleetWorld, SPAWN, SPACING } from './fleet.js';
import { Bean, FollowCamera } from './player.js';
import { Controls } from './input.js';
import { toast, showLeaderboard } from './ui.js';
import { sfx, unlock } from './sound.js';
import { sortScore, leaderboard } from './scores.js';

// ?level=full plays the Full Battle; the demo is the default.
const levelKey = new URLSearchParams(location.search).get('level') === 'full' ? 'full' : 'demo';
const fleet = FLEETS[levelKey];
const $ = (id) => document.getElementById(id);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---- Scene ----
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 700);
scene.add(new THREE.HemisphereLight(0xdff3ff, 0x6b8aa6, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 });
scene.add(sun, sun.target);

const view = $('view');
function resize() {
  const w = Math.max(1, view.clientWidth), h = Math.max(1, view.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
new ResizeObserver(resize).observe(view);
resize();

const world = new FleetWorld(scene, fleet);
const bean = new Bean(scene);
const follow = new FollowCamera(camera);

// ---- Game state ----
let run, elapsed, playing = false, hints = true;
let pendingReturn = null;  // { t }: a wrong jump sends you back to the compared ship
let passWait = null;       // { t }: a pass just ended; then you're taken to the back of the line
let battle = null;         // { phase: form | fight | over | card, t, reason, result }
const RETURN_DELAY = 0.5;
const HELM_DWELL = 0.25;   // s standing still on a helm to take the wheel
let helmT = 0, atWheel = false, helmReady = true;

function reset() {
  run = new SortRun(fleet);
  elapsed = 0;
  pendingReturn = passWait = battle = null;
  world.reset();
  world.unlockLooks();
  follow.dist = 19; follow.pitch = 0.62;
  toLead();
}

// Behind a ship, looking along its bow.
const behind = (ship) => Math.atan2(-Math.cos(ship.yaw), -Math.sin(ship.yaw));

// Puts the bean on the ship being compared, at the stern, facing the bow.
function toLead() {
  const ship = world.shipByValue(run.sort.a[run.lead]), [x, z] = ship.toWorld(...SPAWN);
  bean.respawnAt(x, z, Math.PI / 2 - ship.yaw, 0);
  follow.yaw = behind(ship);
  run.placed(run.lead);
}

const busy = () => !!(pendingReturn || passWait);

// Handles bubble sort's own events: a ship locking in, a new pass, the end.
function sortEvents(events) {
  const s = run.sort;
  for (const [kind, a] of events) {
    if (kind === 'locked') {
      world.lock(a);
      setTimeout(sfx.joined, 100);
    } else if (kind === 'pass') {
      passWait = { t: 1.2 };
      const gold = s.a.slice(s.end + 1).join(', ');
      toast(`<b>Pass ${a} done.</b> The ${s.a[s.end + 1]} bubbled all the way up the line and is locked in gold (locked so far: ${gold}). `
        + `Back to the rear for pass ${a + 1}: it needs one comparison fewer, because the end of the line is already sorted.`, 'good');
    } else if (kind === 'done') {
      startBattle(a ? 'clean' : 'sorted');
    }
  }
}

// The bean landed on a moored ship: jumping from the compared ship to the next one is a "keep".
function onBoard(slot) {
  const ev = run.board(slot);
  if (!ev.length) return;
  if (ev[0][0] === 'wrong') {
    sfx.crack();
    toast(`<b>Not that way!</b> ${ev[0][1]}`, 'bad');
    pendingReturn = { t: RETURN_DELAY };
    return;
  }
  const [, x, y] = ev[0];
  sfx.good();
  toast(`<b>${x} &lt; ${y}</b>: already in order, so bubble sort keeps them. Now compare the ${y} you're standing on with the ship ahead.`, 'good');
  sortEvents(ev.slice(1));
}

// Every berth is full again, in a new order: the compared pair changing places is a "swap".
function onRearranged(line) {
  const ev = run.rearranged(line);
  if (ev[0]?.[0] === 'wrong') {
    sfx.crack();
    toast(`<b>Wrong ships!</b> ${ev[0][1]}`, 'bad');
    world.restore(run.sort.a);
    return;
  }
  if (ev[0]?.[0] !== 'swapped') return;
  const [, x, y] = ev[0];
  sfx.good();
  toast(`<b>Swap!</b> ${x} guns is more than ${y}, so they've changed places. The ${x} carries on up the line: compare it with the ship ahead. (To sail again, step off the helm and back on.)`, 'good');
  sortEvents(ev.slice(1));
}

function onKnock(a, b) {
  sfx.ram();
  if (!playing) return;
  const s = run.sort, partner = a.lastBerth === s.j && b.value === s.a[s.j + 1];
  toast(partner
    ? `<b>Knocked aside!</b> The ${b.value} is out of its place. Park the ${a.value} in berth ${s.j + 2} (stop there, lined up) and the ${b.value} will take your old berth.`
    : `<b>Bump!</b> You knocked the ${b.value} out of its place. With nobody sailing it, it's towed back to a free berth.`, partner ? 'info' : 'bad');
}

// ---- The battle: when the line is sorted, when the pirates arrive, or when you signal ----
function startBattle(reason) {
  if (battle) return;
  playing = false;
  pendingReturn = passWait = null;
  world.steer(null);
  world.setPair(null, 0, '', false);
  battle = { phase: 'form', t: 0, reason, result: null };
  world.restore(run.sort.a);  // everyone back to their places in the line first
  sfx.horn();
  const sorted = reason === 'clean' || reason === 'sorted';
  toast(reason === 'clean' ? '<b>A whole pass with no swaps: the fleet is sorted!</b> Bubble sort can stop early when nothing moves. <b>Battle stations!</b>'
    : reason === 'sorted' ? '<b>Every ship is locked in: the fleet is sorted!</b> <b>Battle stations!</b>'
      : reason === 'time' ? '<b>The pirates are here!</b> The line fights as it stands. Is it in order?'
        : '<b>You signal the attack!</b> The line fights as it stands. Is it in order?', sorted ? 'good' : 'info');
}

function updateBattle(dt) {
  battle.t += dt;
  if (battle.phase === 'form' && (world.stable() || battle.t > 6)) {
    if (!world.stable()) world.snapAll(run.sort.a);
    // Watch from beside the line, looking out at the pirates.
    const mid = world.shipAt(Math.floor(world.n / 2)), [x, z] = mid.toWorld(...SPAWN);
    bean.respawnAt(x, z, Math.PI, 0);
    // Far enough back that the whole line fits across the screen, whatever its shape.
    const halfFov = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
    follow.yaw = 0; follow.pitch = 0.3;
    follow.dist = THREE.MathUtils.clamp((SPACING * (world.n - 1) / 2 + 16) / Math.tan(halfFov), 70, 230);
    world.startBattle(run.sort.a, breaks(run.sort.a));
    battle.phase = 'fight';
  }
  if (battle.phase === 'over' && battle.t - battle.overAt > 3.2) { battle.phase = 'card'; finish(); }
}

function battleOver(result) {
  battle.result = result;
  battle.phase = 'over';
  battle.overAt = battle.t;
  const br = breaks(run.sort.a), a = run.sort.a;
  if (result === 'victory') {
    setTimeout(sfx.done, 300);
    toast('<b>Perfect volley!</b> Every ship had more guns than the one behind it, so the broadside built all the way up the line. The pirates are sinking!', 'good');
  } else {
    toast(`<b>The line broke!</b> ${br.map((i) => `The ${a[i]} has fewer guns than the ${a[i - 1]} behind it`).join('; ')}, so the volley fell short there and the pirates fired back.`, 'bad');
  }
}

// ---- Input ----
const controls = new Controls(follow, renderer.domElement, {
  hint() { hints = !hints; },
  quack() { bean.quack(); sfx.quack(); },
  respawn() { if (playing && !passWait) { pendingReturn = null; toLead(); sfx.respawn(); } },
  key(code) { if (code === 'KeyB' && playing) startBattle('signal'); },
});
$('attack').addEventListener('click', () => { if (playing) startBattle('signal'); });

// ---- Sidebar ----
const cells = $('cells');
cells.style.gridTemplateColumns = `repeat(${fleet.ships.length}, 1fr)`;
cells.innerHTML = fleet.ships.map(() => '<div class="cell"><span class="bar"></span><span class="v"></span></div>').join('');
const name = fleet.name.split(': ')[1];
$('level-name').textContent = name;
$('switch').innerHTML = levelKey === 'full'
  ? `Short on time? <a href="?level=demo">Play the Demo (the pirates attack after ${clock(FLEETS.demo.pirateTime)})</a>`
  : `Want a real battle? <a href="?level=full">Try the Full Battle (${clock(FLEETS.full.pirateTime)} until the pirates attack)</a>`;

function currentScore(won) {
  return sortScore({ comparisons: run.sort.comparisons, seconds: elapsed, mistakes: run.mistakes, falls: run.falls, finished: won }).total;
}

function updateHud() {
  const s = run.sort, you = bean.surface?.ship;
  $('step').textContent = s.done ? `Sorted! · ${name}` : `Pass ${s.pass + 1} · comparison ${s.j + 1} of ${s.end} · ${name}`;
  $('compare').innerHTML = s.done ? 'all done' : `<b>${s.a[s.j]}</b> vs <b>${s.a[s.j + 1]}</b>`;
  $('score').textContent = currentScore(battle?.result === 'victory').toLocaleString();
  $('comparisons').textContent = s.comparisons;
  $('swaps').textContent = s.swaps;
  $('pirates').textContent = battle ? 'in battle!' : `attack in ${clock(Math.max(0, fleet.pirateTime - elapsed))}`;
  $('attack').disabled = !playing;
  const max = Math.max(...s.a);
  [...cells.children].forEach((c, i) => {
    const pair = !s.done && !battle && (i === s.j || i === s.j + 1);
    c.className = `cell${pair ? ' pair' : ''}${s.locked.has(i) ? ' locked' : ''}${you && you.mode === 'moored' && you.berth === i ? ' you' : ''}`;
    c.querySelector('.v').textContent = s.a[i];
    c.querySelector('.bar').style.height = `${4 + (s.a[i] / max) * 26}px`;
  });
}

// ---- Cards ----
$('play').addEventListener('click', () => {
  unlock();
  sfx.good();
  $('intro').classList.remove('open');
  reset();
  playing = true;
  const s = run.sort;
  toast(`You're on the <b>${s.a[0]}</b> at the back of the line. Compare it with the <b>${s.a[1]}</b> ahead: more guns means <b>swap</b> (take the helm, knock it aside and park in its berth), fewer means <b>keep</b> (jump across).`, 'info');
});
$('again').addEventListener('click', () => {
  sfx.good();
  $('finish').classList.remove('open');
  reset();
  playing = true;
});

function finish() {
  const s = run.sort, won = battle.result === 'victory', br = new Set(breaks(s.a));
  $('final-title').textContent = won ? 'Pirates sunk!' : 'The pirates got through!';
  $('final-sub').textContent = won ? 'Your battle line was in perfect order' : `Your battle line broke in ${br.size} place${br.size > 1 ? 's' : ''}`;
  $('final-score').textContent = currentScore(won).toLocaleString();
  $('final-line').innerHTML = s.a.map((v, i) => (br.has(i) ? `<b class="broke">${v} ✗</b>` : v)).join(' → ');
  $('final-comparisons').textContent = s.comparisons;
  $('final-swaps').textContent = s.swaps;
  $('final-passes').textContent = s.pass + 1;
  $('final-mistakes').textContent = run.mistakes;
  $('final-falls').textContent = run.falls;
  $('final-time').textContent = clock(elapsed);
  const n = s.n, worst = (n * (n - 1)) / 2;
  $('final-why').textContent = !won
    ? `Bubble sort would have fixed it: keep comparing neighbours and swapping any pair that's out of order, pass after pass, until a whole pass needs no swaps. You'd made ${s.comparisons} comparisons when the battle began.`
    : battle.reason === 'clean' || battle.reason === 'sorted'
      ? `Why it works: each pass carries the biggest unsorted ship to the front, like a bubble rising, so after k passes the last k ships are in place. With ${n} ships that's at most ${worst} comparisons. You needed ${s.comparisons}, because a pass with no swaps proves the line is sorted.`
      : 'The line happened to be in order, but you called the battle before bubble sort could know it: only a whole pass with no swaps proves the line is sorted.';
  $('submit-row').hidden = false;
  $('board').hidden = true;
  $('finish').classList.add('open');
}

const nameInput = $('name');
try { nameInput.value = localStorage.getItem('prims-isles.name') || ''; } catch (e) { /* private mode */ }
$('submit').addEventListener('click', async () => {
  const who = nameInput.value.trim().slice(0, 16) || 'Bean';
  try { localStorage.setItem('prims-isles.name', who); } catch (e) { /* private mode */ }
  const id = await leaderboard.submit({ level: fleet.name, name: who, score: currentScore(battle?.result === 'victory'), seconds: Math.round(elapsed), mistakes: run.mistakes, falls: run.falls, at: Date.now() });
  showLeaderboard(await leaderboard.top(fleet.name), id);
  sfx.good();
});
nameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('submit').click(); });

// ---- Loop ----
reset();
let last = performance.now();
// One step of the game. `scripted` replaces the controls (for automated play-testing).
function tick(dt, scripted) {
  const input = playing ? scripted || controls.read() : Controls.idle();
  const axes = playing ? (scripted ? scripted.axes : controls.axes()) : { x: 0, y: 0 };
  if (playing) elapsed += dt;

  // At a ship's helm the stick sails the ship instead of moving the bean: W/S throttle,
  // A/D rudder. You take the wheel by stopping on the helm for a moment, so running across
  // it never sails away by accident. When the ship moors you let go, and you take the wheel
  // again only by stepping off the helm and back on: after a swap, W walks you to the bow.
  // Jumping lets go too.
  const here = bean.surface, ship = here?.ship;
  if (!here?.helm) helmReady = true;
  const onPad = playing && !busy() && bean.onGround && here?.helm && !ship.locked && ship.mode !== 'tug';
  if (!onPad) { helmT = 0; atWheel = false; }
  else if (!atWheel && helmReady) {
    helmT = input.move.lengthSq() < 0.01 ? helmT + dt : 0;
    if (helmT >= HELM_DWELL) { atWheel = true; helmReady = false; }
  }
  const atHelm = onPad && atWheel;
  world.steer(atHelm ? ship : null, atHelm ? axes.y : 0, atHelm ? axes.x : 0);
  if (atHelm && !input.jumpPressed) {
    input.move.set(0, 0);
    bean.yaw = Math.PI / 2 - ship.yaw;
    follow.yaw += wrap(behind(ship) - follow.yaw) * Math.min(1, dt * 2.5);  // the camera swings round behind
  }

  world.update(dt);
  for (const [kind, a, b] of world.events) {
    if (kind === 'knock') onKnock(a, b);
    if (kind === 'moored' && a === bean.surface?.ship) sfx.click();
    if (kind === 'boom') sfx.boom();
    if (kind === 'hit') sfx.hit();
    if (kind === 'fizzle') sfx.splash();
    if (kind === 'battle-over') battleOver(a);
  }
  world.events.length = 0;

  const events = [];
  bean.update(dt, input, world, events);
  for (const [kind, a, b] of events) {
    if (kind === 'step') sfx.step(a, b);
    if (kind === 'jump') sfx.jump();
    if (kind === 'glide') sfx.glide();
    if (kind === 'land') sfx.land();
    if (kind === 'fall') {
      if (playing) run.falls++;
      world.burst(new THREE.Vector3(bean.pos.x, -1.5, bean.pos.z), 30, [0xffffff, 0x8fe3ff, 0x2fb7ff]);
      sfx.splash();
      setTimeout(sfx.respawn, 250);
      pendingReturn = null;
      toLead();
      if (playing && !passWait) toast(`<b>Splash!</b> Back on the ${run.sort.a[run.lead]}, the ship being compared.`, 'info');
    }
  }

  if (playing) {
    // The rules only read the line while every ship is moored.
    const line = world.stable();
    if (line && !busy()) {
      if (line.join() !== run.sort.a.join()) onRearranged(line);
      else if (bean.onGround && bean.surface?.ship) onBoard(bean.surface.ship.berth);
    }
    if (pendingReturn && (pendingReturn.t -= dt) <= 0) { pendingReturn = null; toLead(); sfx.respawn(); }
    if (passWait && (passWait.t -= dt) <= 0) { passWait = null; toLead(); sfx.respawn(); }
    world.setPirateDistance(160 - 110 * Math.min(1, elapsed / fleet.pirateTime));
    if (playing && elapsed >= fleet.pirateTime) startBattle('time');
  }
  if (battle) updateBattle(dt);
  const s = run.sort;
  if (!s.done && !battle) world.setPair(s.j, s.end, `${s.a[s.j]}  vs  ${s.a[s.j + 1]}`, hints);

  follow.update(dt, bean);
  world.fadeBadges(battle ? null : bean.surface?.ship, dt);
}

function draw() {
  sun.position.set(bean.pos.x + 20, 40, bean.pos.z + 15);
  sun.target.position.set(bean.pos.x, 0, bean.pos.z);
  updateHud();
  renderer.render(scene, camera);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  tick(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Exposed for automated play-testing (tools/ and the browser console).
window.game = {
  world, bean, follow, controls, get run() { return run; }, get playing() { return playing; }, get battle() { return battle; },
  startBattle, draw,
  // move: world-space [x, z] for the bean; axes: [rudder, throttle] at a helm.
  tick(dt, move = [0, 0], jumpPressed = false, jumpHeld = jumpPressed, axes = [0, 0]) {
    tick(dt, { move: new THREE.Vector2(...move), jump: jumpHeld, jumpPressed, glidePressed: false, axes: { x: axes[0], y: axes[1] } });
  },
};
