// Class Photo's 3D world: a school courtyard, seven ducklings in a row in front of a height
// chart, a swap pad between each pair of neighbours, and the photographer behind a camera.
// Slots are 0..n-1 from left to right as the photographer sees them (-x to +x). The player
// stands on a pad (z = SPOT_Z) and quacks to swap the two ducklings either side of it.
// Answers the same collision questions as World ("what's under me?") so the player works here.
import * as THREE from 'three';
import { Box, Cyl, STEP_UP, BODY_H } from './physics.js';
import { makeSky, labelSprite, titleSprite, Particles } from './scenery.js';
import { makeDuck } from './duck.js';

export const GAP = 3.2;                 // between ducklings
export const SPOT_Z = 3;                // the swap pads, in front of the line
export const CAMERA_AT = [0, 3.1, 15];  // the photographer's camera: where the photo is taken from
const WALL_Z = -2.4;
const DUCK_H = 2.1;                     // a duck model's height at scale 1
const SCALE_CM = 135;                   // a duckling of this many cm is drawn at scale 1
const SWAP_T = 0.9;
const ease = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...extra });
const KID_COLORS = [0xfff07a, 0xffffff, 0xffc93c, 0xffe2b0, 0xf2e0a0, 0xfff7d6, 0xffd96a];
const SCARVES = [0xff4f8b, 0x3aa0ff, 0x5fd35f, 0x8c5cff, 0xff8a3c, 0x2ec4b6, 0xff5a4a];

export const slotX = (slot, n) => (slot - (n - 1) / 2) * GAP;
const heightOf = (cm) => DUCK_H * (cm / SCALE_CM);  // metres, on screen

// A canvas texture: draw(g, w, h) paints it.
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class Kid {
  constructor(world, slot, cm) {
    Object.assign(this, { world, slot, home: slot, cm, anim: null, wobble: 0, locked: false });
    this.scale = cm / SCALE_CM;
    this.duck = makeDuck({ body: KID_COLORS[slot % KID_COLORS.length] });
    this.duck.root.scale.setScalar(this.scale);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.1, 8, 20), std(SCARVES[slot % SCARVES.length]));
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 1.45, 0.3);
    this.duck.tilt.add(scarf);
    world.scene.add(this.duck.root);
    this.label = titleSprite(`${cm} cm`, 3.2);
    this.star = labelSprite('★', { size: 1.1, bg: '#ffd23c', fg: '#6b4a00' });
    this.mark = labelSprite('✗', { size: 1.4, bg: '#ff4a3d', fg: '#ffffff' });
    this.star.visible = this.mark.visible = false;
    world.scene.add(this.label, this.star, this.mark);
    this.shape = new Cyl(0, 0, 0.75 * this.scale + 0.15, heightOf(cm), 0, { kid: this });
    this.phase = Math.random() * 10;
    this.place(slotX(slot, world.n), 0, 0);
  }

  place(x, y, spin) {
    this.x = x;
    const r = this.duck.root;
    r.position.set(x, y, 0);
    this.duck.tilt.rotation.z = spin;
    this.shape.x = x; this.shape.z = 0;
    const top = heightOf(this.cm) + y;
    this.label.position.set(x, top + 0.55, 0);
    this.star.position.set(x, top + 1.3, 0);
    this.mark.position.set(x, top + 1.3, 0.2);
  }
}

export class PhotoWorld {
  constructor(scene, photo) {
    this.scene = scene;
    this.photo = photo;
    this.n = photo.kids.length;
    this.time = 0;
    this.fallY = -50;  // there's nowhere to fall
    this.events = [];
    this.particles = new Particles(scene);
    this.shapes = [];
    this.clouds = makeSky(scene, 0, -40);
    this.buildCourtyard();
    this.buildBackdrop();
    this.buildPhotographer();
    this.buildSpots();
    this.kids = photo.kids.map((cm, i) => new Kid(this, i, cm));
    // A broken heart that floats up over the player after a swap bubble sort wouldn't make.
    this.heart = labelSprite('💔', { size: 1.6, bg: '#ffffff', fg: '#ff4a3d' });
    this.heart.visible = false;
    this.heartT = 0;
    this.scene.add(this.heart);
    this.pair = null;
    this.reset();
  }

  kidAt(slot) { return this.kids.find((k) => k.slot === slot); }
  spotX(slot) { return slotX(slot, this.n); }

  reset() {
    for (const k of this.kids) {
      Object.assign(k, { slot: k.home, anim: null, wobble: 0, locked: false, angry: false });
      k.duck.bodyMat.emissive.set(0x000000);
      k.star.visible = k.mark.visible = false;
      k.duck.setMood('happy');
      k.place(this.spotX(k.home), 0, 0);
    }
    this.cheer = 0;
  }

  // ---- Scenery ----

  buildCourtyard() {
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), std(0x7ccf5a, { roughness: 1 }));
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    this.scene.add(grass);
    // The stage the class stands on, and the paving round it.
    const paving = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), std(0xe8dcc6, { roughness: 0.9 }));
    paving.rotation.x = -Math.PI / 2;
    paving.position.set(0, 0.005, 6);
    paving.receiveShadow = true;
    const stage = new THREE.Mesh(new THREE.BoxGeometry(GAP * this.n + 2, 0.06, 4.4), std(0xc98a4b, { roughness: 0.8 }));
    stage.position.set(0, 0.03, -0.2);
    stage.receiveShadow = true;
    this.scene.add(paving, stage);
    this.shapes.push(new Box(0, 0, 400, 400, 0, 0, -1, { ground: true }));
    // Hedges round the courtyard keep you in.
    const hedge = std(0x3f9f4a, { roughness: 1, flatShading: true });
    for (const [x, z, len, depth] of [[0, 21, 40, 1.6], [0, -9, 40, 1.6], [-20, 6, 1.6, 30], [20, 6, 1.6, 30]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, 1.6, depth), hedge);
      m.position.set(x, 0.8, z);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      this.shapes.push(new Box(x, z, len, depth, 0, 1.6, 0, {}));
    }
    // The school behind, and some trees.
    const windows = canvasTex(512, 128, (g, w, h) => {
      g.fillStyle = '#ffe9c4'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#7fc8ff';
      for (let x = 20; x < w - 20; x += 46) for (const y of [18, 72]) g.fillRect(x, y, 30, 36);
      g.fillStyle = '#c0584a'; g.fillRect(w / 2 - 24, 70, 48, 58);
    });
    const school = new THREE.Mesh(new THREE.BoxGeometry(46, 12, 8), [std(0xffe9c4), std(0xffe9c4), std(0xd9604c), std(0xffe9c4), std(0xffffff, { map: windows }), std(0xffe9c4)]);
    school.position.set(0, 6, -17);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0, 6, 4, 4, 1), std(0xd9604c, { flatShading: true }));
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(5.6, 1, 0.9);
    roof.position.set(0, 14, -17);
    const sign = titleSprite('DUCKPOND SCHOOL', 16);
    sign.position.set(0, 10.5, -12.8);
    this.scene.add(school, roof, sign);
    const trunk = std(0x9a6a3a), leaves = std(0x4fbf5f, { flatShading: true });
    for (const [x, z] of [[-26, -6], [26, -4], [-30, 14], [31, 16], [-14, 26], [16, 28]]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.55, 4, 8), trunk);
      t.position.set(x, 2, z);
      const top = new THREE.Mesh(new THREE.IcosahedronGeometry(3, 0), leaves);
      top.position.set(x, 5.4, z);
      for (const m of [t, top]) { m.castShadow = true; this.scene.add(m); }
    }
  }

  // The height chart behind the class: lines every 10 cm, at the height a duckling that tall stands.
  buildBackdrop() {
    const W = GAP * this.n + 4, H = 4.4;
    const tex = canvasTex(1024, 256, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#bfe6ff'); grad.addColorStop(1, '#fff4d6');
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
      g.font = '700 18px "Baloo 2", sans-serif';
      for (let cm = 90; cm <= 180; cm += 10) {
        const y = h - (heightOf(cm) / H) * h;
        g.strokeStyle = cm % 50 ? 'rgba(47,143,255,0.35)' : 'rgba(255,79,139,0.6)';
        g.lineWidth = cm % 50 ? 2 : 3;
        g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        g.fillStyle = '#2f8fff';
        g.fillText(`${cm}`, 8, y - 4); g.fillText(`${cm}`, w - 40, y - 4);
      }
    });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.3), [std(0xffffff), std(0xffffff), std(0xffffff), std(0xffffff), std(0xffffff, { map: tex }), std(0xffffff)]);
    wall.position.set(0, H / 2, WALL_Z);
    wall.receiveShadow = true;
    const banner = titleSprite('CLASS PHOTO DAY!', 10);
    banner.position.set(0, H + 0.9, WALL_Z);
    this.scene.add(wall, banner);
    this.shapes.push(new Box(0, WALL_Z, W, 0.3, 0, H, 0, {}));
  }

  buildPhotographer() {
    const [cx, , cz] = CAMERA_AT;
    // The camera on its tripod.
    const metal = std(0x2b2b33, { metalness: 0.4, roughness: 0.4 });
    const rig = new THREE.Group();
    rig.position.set(cx, 0, cz);
    for (let i = 0; i < 3; ++i) {
      const a = (i / 3) * Math.PI * 2, leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.9, 6), metal);
      leg.position.set(Math.cos(a) * 0.35, 1.4, Math.sin(a) * 0.35);
      leg.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
      rig.add(leg);
    }
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.6), metal);
    body.position.y = 2.95;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.5, 16), metal);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0, 2.95, -0.5);
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xdddddd });
    const flash = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.2), this.flashMat);
    flash.position.set(0, 3.4, -0.1);
    rig.add(body, lens, flash);
    rig.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    // The photographer: a duck in a beret, behind the camera, facing the class.
    this.photographer = makeDuck({ body: 0xf5f5f5 });
    const beret = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.14, 20), std(0x1d1d24));
    beret.position.set(0.05, 0.62, -0.02);
    beret.rotation.z = 0.2;
    this.photographer.head.add(beret);
    this.photographer.root.position.set(cx, 0, cz + 1.4);
    this.photographer.root.rotation.y = Math.PI;
    this.scene.add(rig, this.photographer.root);
    this.shapes.push(new Cyl(cx, cz, 0.6, 3.3, 0, {}), new Cyl(cx, cz + 1.4, 0.8, 2.1, 0, {}));
  }

  // A swap pad between each pair of neighbours: stand on one and quack to swap them.
  padX(k) { return (this.spotX(k) + this.spotX(k + 1)) / 2; }
  buildSpots() {
    this.spots = [];
    for (let k = 0; k < this.n - 1; ++k) {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x000000, roughness: 0.6 });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 32), mat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(this.padX(k), 0.02, SPOT_Z);
      disc.receiveShadow = true;
      const icon = labelSprite('⇄', { size: 0.9, bg: '#2f8fff', fg: '#ffffff' });
      icon.position.set(this.padX(k), 0.6, SPOT_Z + 1.4);
      this.scene.add(disc, icon);
      this.spots.push({ disc, mat });
    }
    // Spotlights on the pair being compared, and the "120 vs 100" sign over them.
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
    this.beams = [0, 1].map(() => {
      const b = new THREE.Mesh(new THREE.ConeGeometry(1.4, 7, 24, 1, true), beamMat);
      b.position.y = 3.5;
      this.scene.add(b);
      return b;
    });
    this.pairLabel = null;
    this.pairText = '';
  }

  // Which pad (if any) a point is standing on: its number is the left duckling's slot.
  padUnder(x, z) {
    for (let k = 0; k < this.n - 1; ++k) if (Math.hypot(x - this.padX(k), z - SPOT_Z) < 1.2) return k;
    return null;
  }

  // The spotlights: on the pair bubble sort would swap next (null hides them).
  setPair(j, text, show) {
    this.pair = j;
    for (const [k, b] of this.beams.entries()) {
      b.visible = j !== null;
      if (j !== null) b.position.x = this.spotX(j + k);
    }
    if (text !== this.pairText) {
      if (this.pairLabel) { this.scene.remove(this.pairLabel); this.pairLabel.material.map.dispose(); }
      this.pairLabel = text ? titleSprite(text, 6) : null;
      if (this.pairLabel) this.scene.add(this.pairLabel);
      this.pairText = text;
    }
    if (this.pairLabel) {
      this.pairLabel.visible = show && j !== null;
      if (j !== null) this.pairLabel.position.set((this.spotX(j) + this.spotX(j + 1)) / 2, 4.6, 0.6);
    }
  }

  // Gold stars on the ducklings in `slots` (a Set): the ones locked in their final places.
  // A star that appears comes with confetti; one that's lost just goes out.
  setStars(slots) {
    for (const k of this.kids) {
      const on = slots.has(k.slot);
      if (on && !k.locked) this.burst(new THREE.Vector3(this.spotX(k.slot), heightOf(k.cm) + 1, 0), 20);
      k.locked = on;
      k.star.visible = on && this.cheer === 0;
    }
  }

  // ---- Shoving ----

  // The duckling in `slot` (taller) tumbles over its neighbour to the right, who scoots left.
  swap(slot) {
    const a = this.kidAt(slot), b = this.kidAt(slot + 1);
    [a.slot, b.slot] = [b.slot, a.slot];
    const ax = a.x, bx = b.x, aT = this.spotX(a.slot), bT = this.spotX(b.slot);
    a.anim = { t: 0, T: SWAP_T, f: (k) => [lerp(ax, aT, ease(k)), Math.sin(Math.PI * k) * (heightOf(b.cm) * 0.9), -Math.PI * 2 * ease(k)] };
    b.anim = { t: 0, T: SWAP_T, f: (k) => [lerp(bx, bT, ease(k)), 0, Math.sin(Math.PI * k * 4) * 0.2] };
    a.duck.setMood('blink');
    this.burst(new THREE.Vector3(ax, 1.2, 0.5), 14, [0xffffff, 0xfff3b0]);
  }

  // A wrong shove: the duckling wobbles and glares at you.
  wobble(slot) {
    const k = this.kidAt(slot);
    if (!k) return;
    k.wobble = 1;
    k.duck.setMood('grumpy');
  }

  // ---- The photo ----

  // Everyone faces the camera: in-order ducklings beam; the ones that break the line go red in
  // the face with a ✗ over them, then throw a tantrum (see update).
  pose(broken) {
    for (const k of this.kids) {
      const bad = broken.has(k.slot);
      k.angry = bad;
      k.duck.setMood(bad ? 'grumpy' : 'happy');
      k.duck.bodyMat.emissive.set(bad ? 0xff2a00 : 0x000000);
      k.duck.bodyMat.emissiveIntensity = bad ? 0.45 : 0;
      k.mark.visible = bad;
      k.star.visible = false;
      k.label.visible = true;
    }
    this.cheer = broken.size ? -1 : 1;
  }

  popHeart(at) {
    this.heartT = 1.4;
    this.heart.position.set(at.x, at.y + 3, at.z);
    this.heart.visible = true;
  }

  flash(on) { this.flashMat.color.set(on ? 0xffffff : 0xdddddd); }

  // ---- Collision queries (the same as World's, for the player) ----

  shapesNear() { return [...this.shapes, ...this.kids.map((k) => k.shape)]; }

  ground(x, z, feet, rad) {
    let best = null;
    const pts = [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad]];
    for (const s of this.shapesNear()) {
      if (s.noStand || s.owner.kid) continue;  // you can't stand on a duckling's head
      for (const [ox, oz] of pts) {
        const top = s.topAt(x + ox, z + oz);
        if (top !== null && top <= feet + STEP_UP && (!best || top > best.y)) best = { y: top, shape: s };
      }
    }
    return best;
  }

  pushOut(pos, feet, rad) {
    for (const s of this.shapesNear()) {
      if (s.bottom > feet + BODY_H) continue;
      if (!s.owner.kid && s.wallTop(pos.x, pos.z) <= feet + STEP_UP) continue;
      const p = s.push(pos.x, pos.z, rad);
      if (p) { pos.x += p[0]; pos.z += p[1]; }
    }
  }

  hazardHit() { return null; }
  carry() { return 0; }
  burst(at, count, colors) { this.particles.burst(at, count, colors); }

  // ---- Each frame ----

  update(dt, you) {
    this.time += dt;
    const t = this.time, pulse = 0.5 + 0.5 * Math.sin(t * 5);
    if (this.heartT > 0) {  // the broken heart rises, wobbles and fades
      this.heartT = Math.max(0, this.heartT - dt);
      this.heart.position.y += dt * 1.2;
      this.heart.material.rotation = Math.sin(t * 18) * 0.2 * this.heartT;
      this.heart.material.opacity = Math.min(1, this.heartT * 2);
      this.heart.visible = this.heartT > 0;
    }
    this.clouds.rotation.y = t * 0.004;
    for (const k of this.kids) {
      if (k.anim) {
        k.anim.t += dt;
        const [x, y, spin] = k.anim.f(Math.min(1, k.anim.t / k.anim.T));
        k.place(x, y, spin);
        if (k.anim.t >= k.anim.T) { k.anim = null; k.place(this.spotX(k.slot), 0, 0); k.duck.setMood('happy'); }
      } else if (k.wobble > 0) {
        k.wobble = Math.max(0, k.wobble - dt * 1.2);
        k.place(k.x, 0, Math.sin(t * 30) * 0.15 * k.wobble);
        if (k.wobble === 0 && this.cheer === 0) k.duck.setMood('happy');
      }
      if (k.angry) {  // the tantrum: stomp and hop, shake, flap, squawk, go red, and steam
        const ph = t * 11 + k.phase;
        k.duck.root.position.y = Math.max(0, Math.sin(ph)) * 0.45;
        k.duck.tilt.rotation.z = Math.sin(t * 34 + k.phase) * 0.12;
        k.duck.root.rotation.y = Math.sin(t * 3 + k.phase) * 0.4;
        k.duck.pose({ walk: ph, stride: 1, quack: Math.abs(Math.sin(t * 13 + k.phase)), flap: true, t });
        k.duck.setMood('grumpy');
        k.duck.bodyMat.emissiveIntensity = 0.3 + 0.25 * Math.sin(t * 8 + k.phase);
        if (Math.random() < dt * 10) {
          const top = heightOf(k.cm) * 0.85;
          this.particles.burst(new THREE.Vector3(k.x + (Math.random() - 0.5) * 0.6, top, 0.2), 1, [0xffffff, 0xdddddd],
            { speed: 1.5, up: 2.5, jitter: 1.5, size: 0.35, life: 0.8, gravity: -2 });
        }
        continue;
      }
      // Idle: a little shuffle and bob; turn to watch you; blink now and then.
      const watch = you && this.cheer === 0 ? Math.atan2(you.x - k.x, you.z) * 0.5 : 0;
      k.duck.root.rotation.y += (watch - k.duck.root.rotation.y) * Math.min(1, dt * 4);
      const hop = this.cheer > 0 ? Math.max(0, Math.sin(t * 9 + k.phase)) * 0.5 : 0;
      if (!k.anim) k.duck.root.position.y = hop;
      k.duck.pose({ walk: t * 2 + k.phase, stride: k.anim ? 1 : 0.05, quack: this.cheer > 0 ? Math.abs(Math.sin(t * 6 + k.phase)) : 0, flap: this.cheer > 0, t });
      if (this.cheer === 0 && !k.wobble && !k.anim) k.duck.setMood(Math.sin(t * 1.3 + k.phase * 3) > 0.985 ? 'blink' : 'happy');
    }
    // The pad you're on lights up blue; the one under the spotlit pair glows a soft yellow.
    const on = you && !this.quiet ? this.padUnder(you.x, you.z) : null;  // (quiet: Hard, no glow at all)
    for (const [k, s] of this.spots.entries()) {
      const lit = this.pair === k, mine = on === k;
      s.mat.color.set(mine ? 0xcfe6ff : lit ? 0xfff3b0 : 0xffffff);
      s.mat.emissive.set(mine ? 0x2f8fff : lit ? 0x8a6a00 : 0x000000);
      s.mat.emissiveIntensity = mine ? 0.35 : lit ? 0.2 + 0.2 * pulse : 0;
    }
    // The photographer bobs; cheers at a perfect photo, slumps at a bad one.
    const ph = this.photographer;
    ph.pose({ walk: t * 1.5, stride: 0.05, quack: this.cheer > 0 ? Math.abs(Math.sin(t * 6)) : 0, flap: this.cheer > 0, t });
    ph.setMood(this.cheer < 0 ? 'grumpy' : 'happy');
    ph.root.position.y = this.cheer > 0 ? Math.max(0, Math.sin(t * 8)) * 0.6 : 0;
    ph.tilt.rotation.x = this.cheer < 0 ? 0.35 : 0;
    this.particles.update(dt);
  }
}
