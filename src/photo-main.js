// Class Photo: the game loop. Ties the courtyard, the player and bubble sort together.
// Seven ducklings must line up shortest to tallest for the class photo, the bubble sort way,
// with the pseudocode and its variables live in the sidebar (see BubbleWalk in sort.js):
// stand on the pad between two ducklings to compare them, quack to swap them, walk right past
// the right-hand one to move j on. A pass with swaps goes round again; a pass with none ends it.
// Straying from bubble sort costs a heart; with none left the photo is taken there and then.
import * as THREE from 'three';
import { PHOTOS, BubbleWalk, HEARTS, breaks } from './sort.js';
import { PhotoWorld, SPOT_Z, CAMERA_AT, GAP } from './photo.js';
import { Bean, FollowCamera } from './player.js';
import { Controls } from './input.js';
import { toast, showLeaderboard } from './ui.js';
import { sfx, unlock } from './sound.js';
import { photoScore, leaderboard } from './scores.js';

// ?level=full is Hard: a different class and no help at all (nothing is highlighted, no
// spotlight, no worked comparison, no stars, and mistakes aren't explained). The Demo helps.
const levelKey = new URLSearchParams(location.search).get('level') === 'full' ? 'full' : 'demo';
const photo = PHOTOS[levelKey];
const hard = levelKey === 'full';
if (hard) document.body.classList.add('hard');
const $ = (id) => document.getElementById(id);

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
world.quiet = hard;
const bean = new Bean(scene);
const follow = new FollowCamera(camera);

// ---- Game state ----
let run, elapsed, playing = false, hints = !hard;
let shoot = null;          // the photo: { t, reason, broken, shot }
let photoWait = null;      // { t, reason }: done, or out of hearts; the photo follows
let lastX = 0, lastPad = null;

function reset() {
  run = new BubbleWalk(photo.kids);
  elapsed = 0;
  shoot = photoWait = null;
  world.reset();
  updateStars();
  camera.fov = 55; camera.updateProjectionMatrix();
  toPad(0);
}

// Puts you on a pad, facing the class, with the camera behind you.
function toPad(k) {
  bean.respawnAt(world.padX(k), SPOT_Z, Math.PI, 0);
  follow.yaw = 0; follow.pitch = 0.42; follow.dist = 13;
  lastX = bean.pos.x;
  lastPad = null;
}

// Gold stars: the ducklings bubble sort has locked in (slots n − pass and up), while they
// really are in their final places.
function updateStars() {
  const locked = new Set();
  if (hard && !run.done) return world.setStars(locked);  // no clues in Hard
  for (let i = run.n - run.pass; i < run.n; ++i) if (run.a[i] === run.final[i]) locked.add(i);
  if (run.done) for (let i = 0; i < run.n; ++i) locked.add(i);
  world.setStars(locked);
}

function heartLost() {
  setTimeout(sfx.heartLost, 120);
  world.popHeart(bean.pos);
  const el = $('hearts');
  el.classList.remove('lost'); void el.offsetWidth; el.classList.add('lost');
}

// What each bubble sort step means for the player: a sound and a few words, no more.
function handle(events) {
  for (const [kind, a, b, why] of events) {
    if (kind === 'swap') { sfx.boing(); toast(`${a} ⇄ ${b}`, 'good'); }
    if (kind === 'wrong') { heartLost(); toast(hard ? '💔' : why === 'in-order' ? `💔 ${a} &lt; ${b}: no swap needed` : "💔 not this step's pair", 'bad'); }
    if (kind === 'missed') { heartLost(); if (!hard) world.wobble(run.j); toast(hard ? '💔' : `💔 ${a} &gt; ${b}: swap first!`, 'bad'); }
    if (kind === 'next') sfx.click();
    if (kind === 'pass') { sfx.good(); toast(`🔁 swapped = ${bool(true)} → pass ${a}, back to step 0`, 'info'); }
    if (kind === 'start') { sfx.click(); toast(`pass ${a}`, 'info'); }
    if (kind === 'done') { sfx.joined(); toast(`✅ swapped = ${bool(false)} → break`, 'good'); photoWait = { t: 1.4, reason: 'sorted' }; }
    if (kind === 'hearts') photoWait = { t: 1.2, reason: 'hearts' };
  }
  if (events.length) setTimeout(updateStars, 750);  // once any swap has landed
}

// Quacking on a pad swaps the two ducklings either side of it.
function onQuack() {
  if (!playing || photoWait) return;
  const k = world.padUnder(bean.pos.x, bean.pos.z);
  if (k === null || world.kidAt(k).anim || world.kidAt(k + 1).anim) return;
  const ev = run.quack(k);
  world.swap(k);
  handle(ev);
}

// ---- The photo: when bubble sort is done, or when the hearts run out ----
function startPhoto(reason) {
  if (shoot) return;
  playing = false;
  photoWait = null;
  world.setPair(null, '', false);
  world.setStars(new Set());
  shoot = { t: 0, reason, broken: new Set(breaks(run.a)), shot: false, said: 0 };
  // You hop out of the picture, next to the photographer.
  bean.respawnAt(CAMERA_AT[0] + 3, CAMERA_AT[2] - 1, Math.PI, 0);
  if (reason === 'hearts') toast('💔💔💔 out of hearts!', 'bad');
}

function updatePhoto(dt) {
  shoot.t += dt;
  const count = ['3', '2', '1', 'QUACK!'];
  const n = Math.floor(shoot.t / 0.7);
  if (n >= 1 && n <= 4 && shoot.said < n) {
    shoot.said = n;
    toast(`<span style="font-size:28px">📸 ${count[n - 1]}</span>`, 'info');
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
    if (!shoot.broken.size) {
      setTimeout(sfx.done, 200);
      world.burst(new THREE.Vector3(0, 4, 0), 80);
      toast('🎉 Perfect!', 'good');
    } else {
      sfx.aww();
      toast('😡 Ruined!', 'bad');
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
  hint() { if (!hard) hints = !hints; },
  quack() { bean.quack(); sfx.quack(); onQuack(); },
  respawn() { if (playing) { toPad(run.back ? 0 : Math.min(run.j, run.n - 2)); sfx.respawn(); } },
});

// ---- Sidebar ----
const cells = $('cells');
cells.style.gridTemplateColumns = `repeat(${photo.kids.length}, 1fr)`;
cells.innerHTML = photo.kids.map((_, i) => `<div class="cell"><span class="tag"></span><span class="bar"></span><span class="v"></span><span class="i">${i}</span></div>`).join('');
const name = photo.name.split(': ')[1];
$('level-name').textContent = name;
$('switch').innerHTML = hard
  ? '<a href="?level=demo">Easier: the Demo, with hints</a>'
  : '<a href="?level=full">Hard: a new class, no hints 🙈</a>';

// The code, in Python, Java or C++ (the bar above it switches; the choice is remembered).
let lang = 'py';
try { lang = localStorage.getItem('class-photo.lang') || 'py'; } catch (e) { /* private mode */ }
function showLang(l) {
  lang = l;
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.lang === l);
  for (const d of document.querySelectorAll('#pseudo .lang')) d.classList.toggle('shown', d.dataset.lang === l);
  try { localStorage.setItem('class-photo.lang', l); } catch (e) { /* private mode */ }
  shown['v-swapped'] = null;  // redraw it in this language's spelling
}
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => { showLang(b.dataset.lang); sfx.click(); });
const bool = (v) => (lang === 'py' ? (v ? 'True' : 'False') : String(v));

// Which code lines light up for the step that just ran (a line can belong to two steps).
const LIT = { reset: ['outer', 'reset'], for: ['for'], if: ['if'], swap: ['swap', 'flag'], break: ['check', 'break', 'return'] };
const codeLines = [...document.querySelectorAll('#pseudo [data-line]')];
const shown = {};  // last values shown, so a change can flash
function setVar(id, value) {
  if (shown[id] === value) return;
  shown[id] = value;
  const el = $(id);
  el.querySelector('span').textContent = value;
  if (hard) return;  // (no flashing in Hard)
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

function currentScore(perfect) {
  const inPlace = run.a.filter((v, i) => v === run.final[i]).length;
  return photoScore({ perfect, seconds: elapsed, hearts: run.hearts, inPlace }).total;
}

function updateHud() {
  $('hearts').textContent = '❤️'.repeat(run.hearts) + '🤍'.repeat(HEARTS - run.hearts);
  const lit = hard ? [] : LIT[run.line] || [];
  for (const el of codeLines) el.classList.toggle('on', el.dataset.line.split(' ').some((k) => lit.includes(k)));
  setVar('v-pass', String(run.pass));
  setVar('v-j', String(run.j));
  setVar('v-swapped', bool(run.swapped));
  const j = run.j, x = run.a[j], y = run.a[j + 1];
  if (!hard) $('test').innerHTML = run.done ? 'sorted ✓'
    : run.back ? 'walk back to step 0'
      : `a[${j}] &gt; a[${j + 1}] → ${x} &gt; ${y} → ${x > y ? `<span class="t">${bool(true)}</span>` : `<span class="f">${bool(false)}</span>`}`;
  const max = Math.max(...run.a), min = Math.min(...run.a), active = !run.done && !shoot && !hard;
  [...cells.children].forEach((c, i) => {
    const pair = active && (i === j || i === j + 1);
    c.className = `cell${pair ? ' pair' : ''}${world.kidAt(i)?.locked ? ' locked' : ''}`;
    c.querySelector('.tag').textContent = active ? (i === j ? 'step' : i === j + 1 ? 'step+1' : '') : '';
    c.querySelector('.v').textContent = run.a[i];
    c.querySelector('.bar').style.height = `${8 + ((run.a[i] - min) / (max - min)) * 26}px`;
  });
}

showLang(lang);

// ---- Cards ----
function begin() {
  unlock();
  sfx.good();
  $('intro').classList.remove('open');
  $('finish').classList.remove('open');
  reset();
  playing = true;
  toast(hard ? '🙈 Hard: no hints. Good luck!' : '🦆 between two ducks · <b>Q</b> = swap · walk on = next step', 'info');
}
$('play').addEventListener('click', begin);
$('again').addEventListener('click', begin);

function finish() {
  const perfect = !shoot.broken.size, out = shoot.reason === 'hearts';
  $('final-title').textContent = perfect ? 'Perfect class photo!' : out ? 'Out of hearts!' : 'Oops! Retake?';
  $('final-sub').textContent = perfect ? `${run.pass + 1} passes · ${run.swaps} swaps · ${run.comparisons} comparisons` : `${shoot.broken.size} out of order`;
  $('final-score').textContent = currentScore(perfect).toLocaleString();
  $('final-hearts').textContent = '❤️'.repeat(run.hearts) + '🤍'.repeat(HEARTS - run.hearts);
  $('final-line').innerHTML = run.a.map((v, i) => (shoot.broken.has(i) ? `<b class="broke">${v} ✗</b>` : v)).join(' → ');
  $('submit-row').hidden = false;
  $('board').hidden = true;
  $('finish').classList.add('open');
}

const nameInput = $('name');
try { nameInput.value = localStorage.getItem('prims-isles.name') || ''; } catch (e) { /* private mode */ }
$('submit').addEventListener('click', async () => {
  const who = nameInput.value.trim().slice(0, 16) || 'Duck';
  try { localStorage.setItem('prims-isles.name', who); } catch (e) { /* private mode */ }
  const id = await leaderboard.submit({ level: photo.name, name: who, score: currentScore(!shoot.broken.size), seconds: Math.round(elapsed), mistakes: HEARTS - run.hearts, falls: 0, at: Date.now() });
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

  const events = [];
  bean.update(dt, input, world, events);
  for (const [kind, a, b] of events) {
    if (kind === 'step') sfx.step(a, b);
    if (kind === 'jump') sfx.jump();
    if (kind === 'glide') sfx.glide();
    if (kind === 'land') sfx.land();
  }

  if (playing && !photoWait) {
    // Walking right past a duckling: the loop moving on (if it's duckling j + 1).
    for (let i = 0; i < run.n; ++i) {
      const kx = world.spotX(i);
      if (lastX < kx && bean.pos.x >= kx) handle(run.cross(i));
    }
    // Standing on a pad: the comparison (or, walking back, the start of the next pass).
    const pad = world.padUnder(bean.pos.x, bean.pos.z);
    if (pad !== lastPad) { lastPad = pad; if (pad !== null) handle(run.at(pad)); }
  }
  lastX = bean.pos.x;
  if (photoWait && (photoWait.t -= dt) <= 0) startPhoto(photoWait.reason);
  if (shoot) updatePhoto(dt);

  const on = !shoot && !run.done && hints;
  world.setPair(on ? (run.back ? 0 : run.j) : null, on && !run.back ? `${run.a[run.j]}  >  ${run.a[run.j + 1]} ?` : '', hints);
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
  startPhoto, draw, quack: () => controls.on.quack(),
  tick(dt, move = [0, 0], jumpPressed = false, jumpHeld = jumpPressed, glide = false) {
    tick(dt, { move: new THREE.Vector2(...move), jump: jumpHeld, jumpPressed, glidePressed: glide });
  },
};
