// Class Photo: the game loop. Ties the courtyard, the player and bubble sort together.
// Seven ducklings must line up shortest to tallest for the class photo. Stand on the pad
// between two neighbours and quack, and they swap. Swap whatever you like: nothing is ever
// refused or undone, but a swap that isn't bubble sort's next one (the spotlit pair) costs a
// heart, and with no hearts left the photo is taken there and then.
// Once the class is in order the photo is taken; or call it early, and see who's furious.
import * as THREE from 'three';
import { PHOTOS, FreeSort, HEARTS, breaks } from './sort.js';
import { PhotoWorld, SPOT_Z, CAMERA_AT, GAP } from './photo.js';
import { Bean, FollowCamera } from './player.js';
import { Controls } from './input.js';
import { toast, showLeaderboard } from './ui.js';
import { sfx, unlock } from './sound.js';
import { photoScore, leaderboard } from './scores.js';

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
let shoot = null;          // the photo: { t, reason, broken, shot, perfect }
let sortedWait = null;     // { t, reason }: sorted, or out of hearts; the photo follows

function reset() {
  run = new FreeSort(photo.kids);
  elapsed = 0;
  shoot = sortedWait = null;
  world.reset();
  world.setStars(run.starsFrom);
  camera.fov = 55; camera.updateProjectionMatrix();
  toPad(0);
}

// Puts you on a pad, facing the class, with the camera behind you.
function toPad(k) {
  bean.respawnAt(world.padX(k), SPOT_Z, Math.PI, 0);
  follow.yaw = 0; follow.pitch = 0.42; follow.dist = 13;
}

const cm = (v) => `<b>${v} cm</b>`;

// Quacking on a pad swaps the two ducklings either side of it.
function onQuack() {
  if (!playing || sortedWait) return;
  const k = world.padUnder(bean.pos.x, bean.pos.z);
  if (k === null || world.kidAt(k).anim || world.kidAt(k + 1).anim) return;
  const r = run.swap(k);
  world.swap(k);
  sfx.boing();
  const what = r.fixed ? `${cm(r.x)} ⇄ ${cm(r.y)}: now the taller one is on the right.`
    : `${cm(r.x)} ⇄ ${cm(r.y)}: now the taller one is on the <i>left</i>.`;
  if (r.heartLost) {
    setTimeout(sfx.heartLost, 120);
    world.popHeart(bean.pos);
    heartFlash();
    toast(`💔 ${what} That's not the swap bubble sort would make. ${r.hearts ? `${r.hearts} heart${r.hearts > 1 ? 's' : ''} left.` : '<b>No hearts left!</b>'}`, 'bad');
  } else {
    toast(what, 'info');
  }
  setTimeout(() => world.setStars(run.starsFrom), 750);  // once they've landed
  if (!r.sorted && !r.hearts) {
    sortedWait = { t: 1.4, reason: 'hearts' };
  } else if (r.sorted) {
    sortedWait = { t: 1.3, reason: 'sorted' };
    toast(`<b>Everyone's in order!</b> ${run.swaps} swap${run.swaps > 1 ? 's' : ''} (bubble sort needs ${run.minSwaps}, the fewest possible). <b>Places, everyone!</b>`, 'good');
  }
}

// ---- The photo: when bubble sort finishes, or when you call it early ----
function startPhoto(reason) {
  if (shoot) return;
  playing = false;
  sortedWait = null;
  world.setPair(null, '', false);
  world.setStars(run.n);  // (stars are hidden for the photo)
  shoot = { t: 0, reason, broken: new Set(breaks(run.a)), shot: false, said: 0 };
  // You hop out of the picture, next to the photographer.
  bean.respawnAt(CAMERA_AT[0] + 3, CAMERA_AT[2] - 1, Math.PI, 0);
  if (reason === 'signal') toast('<b>You call the photographer over.</b> Is the class in order?', 'info');
  if (reason === 'hearts') toast("<b>Out of hearts!</b> The photographer won't wait any longer: the photo is taken as the class stands.", 'bad');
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
    const a = run.a, br = [...shoot.broken];
    if (!br.length) {
      setTimeout(sfx.done, 200);
      world.burst(new THREE.Vector3(0, 4, 0), 80);
      toast('<b>Perfect class photo!</b> Shortest on the left, tallest on the right: everyone can be seen, and everyone is smiling.', 'good');
    } else {
      sfx.aww();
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
  quack() { bean.quack(); sfx.quack(); onQuack(); },
  respawn() { if (playing) { toPad(run.hint() ?? 0); sfx.respawn(); } },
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
  ? 'Short on time? <a href="?level=demo">Play the Demo (5 swaps to sort)</a>'
  : 'Want a bigger challenge? <a href="?level=full">Try the Whole Class (13 swaps to sort)</a>';

function currentScore(perfect) {
  const inPlace = run.a.filter((v, i) => v === run.final[i]).length;
  return photoScore({ perfect, seconds: elapsed, hearts: run.hearts, inPlace }).total;
}

// The hearts in the sidebar give a little shake when one is lost.
function heartFlash() {
  const el = $('hearts');
  el.classList.remove('lost'); void el.offsetWidth; el.classList.add('lost');
}

function updateHud() {
  const h = shoot ? null : run.hint(), pad = world.padUnder(bean.pos.x, bean.pos.z);
  $('step').textContent = run.sorted ? `In order! · ${name}` : `Bubble sort pass ${run.pass + 1} · ${name}`;
  $('compare').innerHTML = h === null ? 'everyone in order' : `${cm(run.a[h])} and ${cm(run.a[h + 1])}`;
  $('score').textContent = currentScore(!!shoot?.judged && !shoot.broken.size).toLocaleString();
  $('swaps').textContent = run.swaps;
  $('hearts').textContent = '❤️'.repeat(run.hearts) + '🤍'.repeat(HEARTS - run.hearts);
  $('fewest').textContent = run.minSwaps;
  $('time').textContent = clock(elapsed);
  $('attack').disabled = !playing;
  const max = Math.max(...run.a), min = Math.min(...run.a), stars = run.starsFrom;
  [...cells.children].forEach((c, i) => {
    const pair = h !== null && hints && (i === h || i === h + 1);
    c.className = `cell${pair ? ' pair' : ''}${i >= stars ? ' locked' : ''}${playing && pad !== null && (i === pad || i === pad + 1) ? ' you' : ''}`;
    c.querySelector('.v').textContent = run.a[i];
    c.querySelector('.bar').style.height = `${8 + ((run.a[i] - min) / (max - min)) * 26}px`;
  });
}

// ---- Cards ----
$('play').addEventListener('click', () => {
  unlock();
  sfx.good();
  $('intro').classList.remove('open');
  reset();
  playing = true;
  toast('Stand on a <b>⇄ pad</b> between two ducklings and <b>quack</b> (Q) to swap them. Shortest on the left, tallest on the right. Swap whichever you like!', 'info');
});
$('again').addEventListener('click', () => {
  sfx.good();
  $('finish').classList.remove('open');
  reset();
  playing = true;
});

function finish() {
  const perfect = !shoot.broken.size, lost = HEARTS - run.hearts, outOfHearts = shoot.reason === 'hearts';
  $('final-title').textContent = perfect ? 'Perfect class photo!' : outOfHearts ? 'Out of hearts!' : 'Oops! Retake?';
  $('final-sub').textContent = perfect ? 'Shortest to tallest, and everyone is smiling'
    : `${shoot.broken.size} duckling${shoot.broken.size > 1 ? 's are' : ' is'} out of order`;
  $('final-hearts').textContent = '❤️'.repeat(run.hearts) + '🤍'.repeat(lost);
  $('final-score').textContent = currentScore(perfect).toLocaleString();
  $('final-line').innerHTML = run.a.map((v, i) => (shoot.broken.has(i) ? `<b class="broke">${v} ✗</b>` : v)).join(' → ');
  $('final-swaps').textContent = run.swaps;
  $('final-fewest').textContent = run.minSwaps;
  $('final-time').textContent = clock(elapsed);
  $('final-why').textContent = outOfHearts
    ? "Bubble sort never jumps around: it compares neighbours from left to right and swaps only when the left one is taller, pass after pass. Every other swap cost a heart. Follow the spotlight if you get lost!"
    : !perfect
      ? 'Bubble sort would have got there: compare neighbours from left to right and swap whenever the left one is taller, pass after pass, until nothing is out of order. The spotlight always shows the pair it would swap next.'
      : lost === 0
        ? `Pure bubble sort, every heart kept! ${run.minSwaps} swaps is also the fewest possible: each swap of an out-of-order pair fixes exactly one pair that's the wrong way round, and there were ${run.minSwaps} of them.`
        : `In order, but ${lost} of your swaps weren't the ones bubble sort makes, and each cost a heart. Bubble sort compares neighbours left to right and swaps only when the left one is taller: ${run.minSwaps} swaps, no hearts lost.`;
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
  if (sortedWait && (sortedWait.t -= dt) <= 0) startPhoto(sortedWait.reason);
  if (shoot) updatePhoto(dt);
  const h = shoot ? null : run.hint();
  world.setPair(hints ? h : null, h === null ? '' : `${run.a[h]}  vs  ${run.a[h + 1]}`, hints);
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
