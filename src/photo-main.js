// Class Photo: the game loop. Ties the courtyard, the player and the bubble sort rules together.
// Seven ducklings must line up shortest to tallest for the class photo. You walk along the
// spots in front of them comparing neighbours: walking on to the next spot keeps a pair,
// running (or gliding) into the taller duckling shoves it past its neighbour (a swap).
import * as THREE from 'three';
import { PHOTOS, SortRun, breaks } from './sort.js';
import { PhotoWorld, SPOT_Z, CAMERA_AT, GAP } from './photo.js';
import { Bean, FollowCamera } from './player.js';
import { Controls } from './input.js';
import { toast, showLeaderboard } from './ui.js';
import { sfx, unlock } from './sound.js';
import { sortScore, leaderboard } from './scores.js';

// ?level=full plays the whole class; the demo is the default.
const levelKey = new URLSearchParams(location.search).get('level') === 'full' ? 'full' : 'demo';
const photo = PHOTOS[levelKey];
const $ = (id) => document.getElementById(id);
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---- Scene ----
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 700);
scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x7c9a5a, 1.7));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 120 });
sun.position.set(12, 30, 22);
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

const world = new PhotoWorld(scene, photo);
const bean = new Bean(scene);
const follow = new FollowCamera(camera);

// ---- Game state ----
let run, elapsed, playing = false, hints = true;
let pendingReturn = null;  // { t }: walking on past an out-of-order pair puts you back
let shoot = null;          // the photo: { t, reason, broken, shot, perfect }
let shoveCool = 0;
const RETURN_DELAY = 0.5;

function reset() {
  run = new SortRun({ ships: photo.kids });
  elapsed = 0;
  pendingReturn = shoot = null;
  world.reset();
  camera.fov = 55; camera.updateProjectionMatrix();
  toSpot(run.lead);
}

// Puts you on a spot, facing the class, with the camera behind you.
function toSpot(slot) {
  bean.respawnAt(world.spotX(slot), SPOT_Z, Math.PI, 0);
  follow.yaw = 0; follow.pitch = 0.42; follow.dist = 13;
  run.placed(slot);
}

const busy = () => !!pendingReturn;
const heights = (s) => `<b>${s.a[s.j]} cm</b> and <b>${s.a[s.j + 1]} cm</b>`;

// Bubble sort's own events: a duckling locking in, a new pass, the end.
function sortEvents(events) {
  const s = run.sort;
  for (const [kind, a] of events) {
    if (kind === 'locked') {
      setTimeout(() => { world.lock(a); sfx.joined(); }, 700);
    } else if (kind === 'pass') {
      toast(`<b>Pass ${a} done!</b> The ${s.a[s.end + 1]} cm duckling bubbled all the way to the right end and gets a gold star: it's in its place. `
        + `Walk back to the first spot (it's glowing green) for pass ${a + 1}, which needs one comparison fewer.`, 'good');
    } else if (kind === 'done') {
      startPhoto(a ? 'clean' : 'sorted');
    }
  }
}

// You reached a spot: walking on from the compared spot to the next one is a "keep".
function onBoard(slot) {
  const ev = run.board(slot);
  if (!ev.length) return;
  if (ev[0][0] === 'wrong') {
    sfx.crack();
    const t = run.sort, [x, y] = [t.a[t.j], t.a[t.j + 1]];
    toast(slot === t.j + 1
      ? `<b>Wait!</b> The ${x} cm duckling is taller than the ${y} cm one on its right, so they're out of order. Bubble sort swaps them: run into the ${x} cm duckling to shove it along.`
      : `<b>Wait!</b> Don't skip ahead: bubble sort compares neighbours in order. The ${x} cm and ${y} cm ducklings are next.`, 'bad');
    world.wobble(t.j);
    pendingReturn = { t: RETURN_DELAY };
    return;
  }
  const [, x, y] = ev[0];
  sfx.good();
  toast(`<b>${x} cm, then ${y} cm</b>: shorter on the left, so bubble sort keeps them. Now compare the ${y} cm duckling with the next one.`, 'good');
  sortEvents(ev.slice(1));
}

// You ran (or glided) into a duckling: shoving the taller one of the pair is a "swap".
function onShove(slot) {
  const ev = run.shove(slot);
  shoveCool = 1;
  if (ev[0]?.[0] === 'wrong') {
    world.wobble(slot);
    sfx.boing();
    toast(`<b>Hey!</b> ${ev[0][1]}`, 'bad');
    return;
  }
  if (ev[0]?.[0] !== 'swapped') return;
  const [, x, y] = ev[0];
  world.swap(slot);
  sfx.boing();
  setTimeout(sfx.quack, 150);
  toast(`<b>Swap!</b> The ${x} cm duckling tumbles over the ${y} cm one: taller to the right. Step along to the next spot and keep comparing the ${x} cm duckling.`, 'good');
  sortEvents(ev.slice(1));
}

// ---- The photo: when bubble sort finishes, or when you call it early ----
function startPhoto(reason) {
  if (shoot) return;
  playing = false;
  pendingReturn = null;
  world.setPair(null, '', false);
  shoot = { t: 0, reason, broken: new Set(breaks(run.sort.a)), shot: false, said: 0 };
  // You hop out of the picture, next to the photographer.
  bean.respawnAt(CAMERA_AT[0] + 3, CAMERA_AT[2] - 1, Math.PI, 0);
  toast(reason === 'clean' ? '<b>A whole pass with no swaps: everyone is in order!</b> Bubble sort can stop early when nothing moves. <b>Places, everyone!</b>'
    : reason === 'sorted' ? '<b>Every duckling has a gold star!</b> <b>Places, everyone!</b>'
      : '<b>You call the photographer over.</b> Is the class in order?', reason === 'signal' ? 'info' : 'good');
}

function updatePhoto(dt) {
  shoot.t += dt;
  const count = ['3…', '2…', '1…', 'Say <b>QUACK!</b>'];
  const n = Math.floor(shoot.t / 0.7);
  if (n >= 1 && n <= 4 && shoot.said < n) {
    shoot.said = n;
    toast(`<span style="font-size:28px">${count[n - 1]}</span>`, 'info');
    sfx.click();
  }
  if (!shoot.shot && shoot.t >= 3.1) {
    shoot.shot = true;
    world.pose(shoot.broken);
    world.flash(true);
    sfx.shutter();
    setTimeout(sfx.quack, 80);
    shoot.wantShot = true;  // draw() saves the frame as the photo
    const fl = $('flash');
    fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
  }
  if (shoot.shot && shoot.t >= 3.3) world.flash(false);
  if (shoot.shot && !shoot.judged && shoot.t >= 3.6) {
    shoot.judged = true;
    const a = run.sort.a, br = [...shoot.broken];
    if (!br.length) {
      setTimeout(sfx.done, 200);
      world.burst(new THREE.Vector3(0, 4, 0), 80);
      toast('<b>Perfect class photo!</b> Shortest on the left, tallest on the right: everyone can be seen, and everyone is smiling.', 'good');
    } else {
      sfx.crack();
      br.forEach((_, i) => { setTimeout(sfx.squawk, 300 + i * 450); setTimeout(sfx.squawk, 1700 + i * 380); });
      toast(`<b>Oh no, the photo's ruined!</b> ${br.map((i) => `The ${a[i]} cm duckling is shorter than the ${a[i - 1]} cm one on its left`).join('; ')}. They're furious!`, 'bad');
    }
  }
  if (shoot.t >= 6.5 && !shoot.carded) { shoot.carded = true; finish(); }
}

// The photographer's view: from the tripod, wide enough for the whole class.
function photoCamera() {
  const [x, y, z] = CAMERA_AT, half = (GAP * world.n) / 2 + 1.2;
  camera.position.set(x, y, z - 0.6);
  camera.lookAt(0, 1.7, 0);
  const hTan = half / (z - 0.6), vFov = THREE.MathUtils.radToDeg(2 * Math.atan(hTan / camera.aspect));
  camera.fov = Math.min(80, Math.max(30, vFov));
  camera.updateProjectionMatrix();
}

// ---- Input ----
const controls = new Controls(follow, renderer.domElement, {
  hint() { hints = !hints; },
  quack() { bean.quack(); sfx.quack(); },
  respawn() { if (playing) { pendingReturn = null; toSpot(run.lead); sfx.respawn(); } },
  key(code) { if (code === 'KeyB' && playing) startPhoto('signal'); },
});
$('attack').addEventListener('click', () => { if (playing) startPhoto('signal'); });

// ---- Sidebar ----
const cells = $('cells');
cells.style.gridTemplateColumns = `repeat(${photo.kids.length}, 1fr)`;
cells.innerHTML = photo.kids.map(() => '<div class="cell"><span class="bar"></span><span class="v"></span></div>').join('');
const name = photo.name.split(': ')[1];
$('level-name').textContent = name;
$('switch').innerHTML = levelKey === 'full'
  ? 'Short on time? <a href="?level=demo">Play the Demo (3 passes)</a>'
  : 'Want a bigger challenge? <a href="?level=full">Try the Whole Class (5 passes)</a>';

function currentScore(perfect) {
  return sortScore({ comparisons: run.sort.comparisons, seconds: elapsed, mistakes: run.mistakes, falls: 0, finished: perfect }).total;
}

function updateHud() {
  const s = run.sort, here = world.spotUnder(bean.pos.x, bean.pos.z);
  $('step').textContent = s.done ? `Sorted! · ${name}` : `Pass ${s.pass + 1} · comparison ${s.j + 1} of ${s.end} · ${name}`;
  $('compare').innerHTML = s.done ? 'all done' : `${heights(s)}`;
  $('score').textContent = currentScore(shoot?.judged && !shoot.broken.size).toLocaleString();
  $('comparisons').textContent = s.comparisons;
  $('swaps').textContent = s.swaps;
  $('time').textContent = clock(elapsed);
  $('attack').disabled = !playing;
  const max = Math.max(...s.a), min = Math.min(...s.a);
  [...cells.children].forEach((c, i) => {
    const pair = !s.done && !shoot && (i === s.j || i === s.j + 1);
    c.className = `cell${pair ? ' pair' : ''}${s.locked.has(i) ? ' locked' : ''}${i === here ? ' you' : ''}`;
    c.querySelector('.v').textContent = s.a[i];
    c.querySelector('.bar').style.height = `${8 + ((s.a[i] - min) / (max - min)) * 26}px`;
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
  toast(`You're on the first spot, in front of the ${s.a[0]} cm duckling. Compare it with the ${s.a[1]} cm one on its right: if it's <b>taller</b>, run into it to shove it along (a swap). If it's <b>shorter</b>, just walk on to the next spot (keep).`, 'info');
});
$('again').addEventListener('click', () => {
  sfx.good();
  $('finish').classList.remove('open');
  reset();
  playing = true;
});

function finish() {
  const s = run.sort, perfect = !shoot.broken.size;
  $('final-title').textContent = perfect ? 'Perfect class photo!' : 'Oops! Retake?';
  $('final-sub').textContent = perfect ? 'Shortest to tallest, and everyone is smiling' : `${shoot.broken.size} duckling${shoot.broken.size > 1 ? 's are' : ' is'} out of order`;
  $('final-score').textContent = currentScore(perfect).toLocaleString();
  $('final-line').innerHTML = s.a.map((v, i) => (shoot.broken.has(i) ? `<b class="broke">${v} ✗</b>` : v)).join(' → ');
  $('final-comparisons').textContent = s.comparisons;
  $('final-swaps').textContent = s.swaps;
  $('final-passes').textContent = s.pass + 1;
  $('final-mistakes').textContent = run.mistakes;
  $('final-time').textContent = clock(elapsed);
  const n = s.n, worst = (n * (n - 1)) / 2;
  $('final-why').textContent = !perfect
    ? `Bubble sort would have fixed it: keep comparing neighbours, shoving the taller one to the right, pass after pass, until a whole pass needs no swaps. You'd made ${s.comparisons} comparisons when the photo was taken.`
    : shoot.reason === 'signal'
      ? 'The class happened to be in order, but you called the photographer before bubble sort could know it: only a whole pass with no swaps proves the line is sorted.'
      : `Why it works: each pass carries the tallest duckling still out of place to the right end, like a bubble rising, so after k passes the last k are in place. With ${n} ducklings that's at most ${worst} comparisons. You needed ${s.comparisons}, because a pass with no swaps proves the line is sorted.`;
  $('submit-row').hidden = false;
  $('board').hidden = true;
  $('finish').classList.add('open');
}

const nameInput = $('name');
try { nameInput.value = localStorage.getItem('prims-isles.name') || ''; } catch (e) { /* private mode */ }
$('submit').addEventListener('click', async () => {
  const who = nameInput.value.trim().slice(0, 16) || 'Duck';
  try { localStorage.setItem('prims-isles.name', who); } catch (e) { /* private mode */ }
  const id = await leaderboard.submit({ level: photo.name, name: who, score: currentScore(!shoot.broken.size), seconds: Math.round(elapsed), mistakes: run.mistakes, falls: 0, at: Date.now() });
  showLeaderboard(await leaderboard.top(photo.name), id);
  sfx.good();
});
nameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('submit').click(); });

// ---- Loop ----
reset();
let last = performance.now();
// One step of the game. `scripted` replaces the controls (for automated play-testing).
function tick(dt, scripted) {
  const input = playing ? scripted || controls.read() : Controls.idle();
  if (playing) elapsed += dt;
  shoveCool = Math.max(0, shoveCool - dt);

  const events = [];
  bean.update(dt, input, world, events);
  for (const [kind, a, b] of events) {
    if (kind === 'step') sfx.step(a, b);
    if (kind === 'jump') sfx.jump();
    if (kind === 'glide') sfx.glide();
    if (kind === 'land') sfx.land();
  }

  if (playing) {
    // Running or gliding into a duckling shoves it.
    if (!shoveCool) {
      for (const k of world.kids) {
        if (k.anim) continue;
        const dx = k.x - bean.pos.x, dz = -bean.pos.z, d = Math.hypot(dx, dz);
        const toward = (bean.vel.x * dx + bean.vel.z * dz) / (d || 1);
        if (d < k.shape.r + 0.8 && (bean.gliding || toward > 3)) { onShove(k.slot); break; }
      }
    }
    if (!busy() && bean.onGround) {
      const spot = world.spotUnder(bean.pos.x, bean.pos.z);
      if (spot !== null) onBoard(spot);
    }
    if (pendingReturn && (pendingReturn.t -= dt) <= 0) { pendingReturn = null; toSpot(run.lead); sfx.respawn(); }
  }
  if (shoot) updatePhoto(dt);
  const s = run.sort;
  if (!s.done && !shoot) world.setPair(s.j, `${s.a[s.j]}  vs  ${s.a[s.j + 1]}`, hints);
  world.update(dt, playing ? bean.pos : null);
  if (shoot) photoCamera(); else follow.update(dt, bean);
}

function draw() {
  updateHud();
  renderer.render(scene, camera);
  if (shoot?.wantShot) {  // the class photo: this very frame, saved as a picture
    shoot.wantShot = false;
    $('photo-img').src = renderer.domElement.toDataURL('image/jpeg', 0.9);
  }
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
  world, bean, follow, controls, get run() { return run; }, get playing() { return playing; }, get shoot() { return shoot; },
  startPhoto, draw,
  tick(dt, move = [0, 0], jumpPressed = false, jumpHeld = jumpPressed, glide = false) {
    tick(dt, { move: new THREE.Vector2(...move), jump: jumpHeld, jumpPressed, glidePressed: glide });
  },
};
