// Bubble Fleet's 3D world: seven berths in a line on the open sea, seven ships, and pirates.
// Berths are slots 0..n-1 from the back of the line (x = 0) to the front (+x).
// Any ship can be sailed anywhere from its helm. Ramming a moored ship knocks it out of
// its berth; a ship nobody is sailing is towed home to a free berth (the one the ship that
// knocked it left, if it can). So a swap is: sail out, knock your neighbour aside, and park
// in its berth. The game reads the line once every berth is full again.
// Answers the same collision questions as World ("what's under me?") so the bean works here.
import * as THREE from 'three';
import { Box, Cyl, STEP_UP, BODY_H } from './physics.js';
import { makeSky, Water, labelSprite, titleSprite, Particles } from './scenery.js';

export const SHIP_L = 12;        // deck length (the collision box, bow tip included)
export const SHIP_W = 5;
export const GAP = 5;            // open water between one berth's bow and the next one's stern
export const SPACING = SHIP_L + GAP;
export const HELM = [-3.4, -1.5]; // the helm pad, from the ship's centre: aft, on the port side
export const SPAWN = [-4.4, 1.3]; // where you land on a ship: aft, starboard, clear of the helm
const RAIL_H = 1.1;
const WATER_Y = -1.6;
const MAX_SPEED = 9;             // m/s ahead
const REVERSE = 4;               // m/s astern
const THRUST = 8;                // m/s^2
const COAST = 1.2;               // how fast a ship slows with the throttle off
const KEEL = 4;                  // how fast sideways drift dies away
const TURN = 1.0;                // rad/s at full rudder
const KNOCK = 2.5;               // m/s: ram a moored ship this fast and it's knocked out of its berth
const TUG_SPEED = 10;            // m/s, towing a ship home
const LANE = 10;                 // towed ships travel this far out from the line
const MOOR_R = 3.5;              // m from a free berth's centre: stop here and you moor
const MOOR_YAW = 0.45;           // rad, roughly lined up
const CIRCLES = [-3.8, 0, 3.8];  // a hull, for ship-to-ship collisions: three circles
const CR = 2.6;
const deg = (a) => (a * Math.PI) / 180;
const ease = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const berthX = (slot) => slot * SPACING;

const HULLS = [0xff4f8b, 0xff8a3c, 0x2ec4b6, 0x8c5cff, 0x3aa0ff, 0xffb800, 0x5fd35f, 0xff5a4a, 0x00b3c7, 0xc85cff];
const GOLD = 0xffc93c;
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...extra });

// A wedge for the bow, from x0 (full width) to the tip at x1, `h` deep below the deck.
function bowGeometry(x0, x1, w, h) {
  const s = new THREE.Shape([new THREE.Vector2(x0, -w / 2), new THREE.Vector2(x1, 0), new THREE.Vector2(x0, w / 2)]);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -h, 0);
  return g;
}

class Ship {
  constructor(world, slot, value) {
    this.world = world;
    this.value = value;
    this.home = slot;
    this.locked = false;
    const scene = world.scene, color = HULLS[world.ships.length % HULLS.length];
    this.group = new THREE.Group();
    this.tilt = new THREE.Group();  // a little rocking, for looks only
    this.group.add(this.tilt);
    scene.add(this.group);

    // Hull, deck, bow, and bulwarks down both sides (open at bow and stern, to jump across).
    this.hullMat = std(color, { emissive: 0x000000 });
    this.trimMat = std(0xffffff);
    const hullLen = SHIP_L - 1.6, hullX = -SHIP_L / 2 + hullLen / 2;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(hullLen, 2.6, SHIP_W), this.hullMat);
    hull.position.set(hullX, -1.3, 0);
    const bow = new THREE.Mesh(bowGeometry(hullX + hullLen / 2, SHIP_L / 2 + 0.2, SHIP_W, 2.6), this.hullMat);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(hullLen, 0.12, SHIP_W - 0.2), std(0xe3c08f, { roughness: 0.9 }));
    deck.position.set(hullX, -0.05, 0);
    const bowDeck = new THREE.Mesh(bowGeometry(hullX + hullLen / 2, SHIP_L / 2, SHIP_W - 0.2, 0.12), deck.material);
    bowDeck.position.y = 0.01;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(hullLen + 0.02, 0.35, SHIP_W + 0.04), this.trimMat);
    stripe.position.set(hullX, -0.9, 0);
    this.tilt.add(hull, bow, deck, bowDeck, stripe);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(hullLen - 0.4, 0.2, 0.25), this.trimMat);
      rail.position.set(hullX, RAIL_H - 0.1, side * (SHIP_W / 2 - 0.12));
      this.tilt.add(rail);
      for (let px = -SHIP_L / 2 + 0.3; px <= hullX + hullLen / 2 - 0.3; px += 1.6) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, RAIL_H, 0.14), this.trimMat);
        post.position.set(px, RAIL_H / 2, side * (SHIP_W / 2 - 0.12));
        this.tilt.add(post);
      }
      // Cannons: more guns, more barrels.
      const guns = Math.min(7, 2 + Math.round(value / 18));
      for (let i = 0; i < guns; ++i) {
        const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.9, 10), std(0x2b2b33, { roughness: 0.4, metalness: 0.4 }));
        gun.rotation.x = Math.PI / 2;
        gun.position.set(lerp(-SHIP_L / 2 + 1.2, hullX + hullLen / 2 - 0.8, guns > 1 ? i / (guns - 1) : 0.5), -0.55, side * (SHIP_W / 2 + 0.3));
        this.tilt.add(gun);
      }
    }
    // Mast, a fore-and-aft sail (nearly edge-on to the camera, so it never hides the next ship),
    // and the gun count on a badge low enough to read from the ship behind.
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 10.5, 10), std(0x8a5a35));
    mast.position.set(1, 5.25, 0);
    this.sailMat = std(0xffffff, { side: THREE.DoubleSide, roughness: 0.8 });
    const sail = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 2.8), new THREE.Vector2(0, 10), new THREE.Vector2(-5.6, 2.8)])), this.sailMat);
    sail.position.x = 1;
    sail.rotation.y = deg(28);  // trimmed a little, so you see it from behind
    const pennant = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), std(color, { side: THREE.DoubleSide }));
    pennant.position.set(1.8, 10.2, 0);
    this.pennant = pennant;
    this.tilt.add(mast, sail, pennant);
    this.badge = labelSprite(String(value), { size: 3.6, fg: '#1d2a3a' });
    this.goldBadge = labelSprite(String(value), { size: 3.6, bg: '#ffd23c', fg: '#6b4a00' });
    for (const b of [this.badge, this.goldBadge]) { b.position.set(1, 6.2, 0); this.group.add(b); }
    this.goldBadge.visible = false;

    // The helm: a pad to stand on, and a wheel on a post in front of it.
    this.helmMat = std(0x9fb4c7, { emissive: 0x000000 });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.3, 24), this.helmMat);
    pad.position.set(HELM[0], 0.15, HELM[1]);
    const wheel = new THREE.Group();
    wheel.position.set(HELM[0] + 1.15, 1.35, HELM[1]);
    wheel.rotation.y = Math.PI / 2;
    const wood = std(0x8a5a35);
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.07, 8, 20), wood));
    for (let i = 0; i < 4; ++i) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.07, 0.07), wood);
      spoke.rotation.z = (i * Math.PI) / 4;
      wheel.add(spoke);
    }
    this.wheel = wheel;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.35, 8), wood);
    post.position.set(HELM[0] + 1.2, 0.68, HELM[1]);
    this.tilt.add(pad, wheel, post);
    this.tilt.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });

    // Collision: the deck you stand on, rails you can't walk through, the mast, the helm.
    // Each part sits at (ox, oz) in the ship's own frame and turns with it.
    const owner = { ship: this }, helmOwner = { ship: this, helm: true };
    this.parts = [];
    const part = (shape, ox, oz) => { this.parts.push({ shape, ox, oz }); return shape; };
    part(new Box(0, 0, SHIP_L, SHIP_W, 0, 0, -2.6, owner), 0, 0);
    for (const side of [-1, 1]) part(new Box(0, 0, hullLen, 0.3, 0, RAIL_H, 0, owner), hullX, side * (SHIP_W / 2 - 0.12)).noStand = true;
    part(new Cyl(0, 0, 0.35, 10.5, 0, owner), 1, 0);
    part(new Cyl(0, 0, 0.2, 1.4, 0, owner), HELM[0] + 1.2, HELM[1]);
    part(new Cyl(0, 0, 1, 0.3, 0, helmOwner), HELM[0], HELM[1]);
    this.home_();
  }

  // Back in its starting berth, at rest.
  home_() {
    // mode: moored (in berth `berth`) | free (sailing or drifting) | tug (being towed to `target`)
    Object.assign(this, { x: berthX(this.home), z: 0, yaw: 0, vx: 0, vz: 0, w: 0, mode: 'moored', berth: this.home, lastBerth: this.home,
      target: null, forced: false, stage: null, knockTarget: null, freeT: 0, damaged: false });
    this.px = this.x; this.pz = this.z; this.pyaw = 0;  // last frame's pose, to carry riders
    this.place();
  }

  // Moves the shapes and meshes to the ship's (x, z, yaw).
  place() {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    for (const p of this.parts) {
      p.shape.x = this.x + p.ox * c - p.oz * s;
      p.shape.z = this.z + p.ox * s + p.oz * c;
      if ('yaw' in p.shape) p.shape.yaw = this.yaw;
    }
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = -this.yaw;
  }

  // A point in the ship's own frame (u forward, v to starboard), in the world.
  toWorld(u, v) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [this.x + u * c - v * s, this.z + u * s + v * c];
  }

  circles() { return CIRCLES.map((u) => this.toWorld(u, 0)); }
  get speed() { return Math.hypot(this.vx, this.vz); }
}

export class FleetWorld {
  constructor(scene, fleet) {
    this.scene = scene;
    this.fleet = fleet;
    this.n = fleet.ships.length;
    this.time = 0;
    this.fallY = -3.2;       // into the sea, just below the hulls
    this.events = [];        // ['knock', a, b], ['moored', ship], ['boom'], ['hit', i], ['fizzle', i], ['battle-over', result]
    this.particles = new Particles(scene);
    this.shotMeshes = [];
    const cx = berthX((this.n - 1) / 2);
    this.clouds = makeSky(scene, cx, -40);
    this.water = new Water(scene, cx, 0, WATER_Y, { amp: 0.25, color: 0x1fa6ff });
    this.buildBerths();
    this.buildIslets();
    this.ships = [];
    for (const [i, v] of fleet.ships.entries()) this.ships.push(new Ship(this, i, v));
    this.buildPirates();
    this.buildMarkers();
    this.steering = null;
    this.throttle = this.rudder = 0;
    this.pair = null;
    this.reset();
  }

  shipAt(slot) { return this.ships.find((s) => s.mode === 'moored' && s.berth === slot); }
  shipByValue(v) { return this.ships.find((s) => s.value === v); }

  reset() {
    for (const s of this.ships) { s.home_(); s.locked = false; }
    this.battle = null;
    for (const m of this.shotMeshes) this.scene.remove(m);
    this.shotMeshes = [];  // cannonballs, and the ✓ / ✗ marks over the ships
    for (const p of this.pirates) { p.group.position.y = 0; p.group.rotation.z = 0; p.group.visible = true; }
    this.setPirateDistance(160);
  }

  // ---- Scenery: berth markers, pirates, and the markers for the current pass ----

  buildBerths() {
    // A ring of floats round each berth, with its number on a buoy at the stern end.
    const white = std(0xffffff, { roughness: 0.4 }), blue = std(0x2f8fff);
    for (let i = 0; i < this.n; ++i) {
      const g = new THREE.Group();
      g.position.set(berthX(i), WATER_Y + 0.25, 0);
      for (let k = 0; k < 16; ++k) {
        const a = (k / 16) * Math.PI * 2;
        const f = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), k % 2 ? white : blue);
        f.position.set(Math.cos(a) * (SHIP_L / 2 + 1), 0, Math.sin(a) * (SHIP_W / 2 + 1));
        g.add(f);
      }
      const num = labelSprite(String(i + 1), { size: 1.8, bg: '#2f8fff', fg: '#ffffff' });
      num.position.set(-SHIP_L / 2 - 1.8, 1.4, SHIP_W / 2 + 1.5);
      g.add(num);
      this.scene.add(g);
    }
  }

  // Sandy islets with palms round the edge of the sailing area, for a sense of place.
  // Looks only: ships can't sail out this far.
  buildIslets() {
    const L = berthX(this.n - 1);
    const spots = [[-75, 25, 9], [-60, 70, 13], [L * 0.3, 78, 11], [L * 0.75, 70, 15], [L + 70, 45, 12], [L + 80, -20, 9]];
    const sand = std(0xffe2a8, { roughness: 1 }), rock = std(0xb9a58a, { flatShading: true, roughness: 1 });
    const trunk = std(0x9a6a3a), leaf = std(0x3fbf5f, { flatShading: true });
    for (const [x, z, r] of spots) {
      const g = new THREE.Group();
      g.position.set(x, WATER_Y, z);
      const beach = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.15, 1.6, 28), sand);
      const hill = new THREE.Mesh(new THREE.DodecahedronGeometry(r * 0.45, 0), rock);
      hill.position.set(r * 0.2, 1.2, -r * 0.1);
      hill.scale.y = 0.7;
      g.add(beach, hill);
      for (let k = 0; k < 3; ++k) {
        const a = k * 2.1 + x, px = Math.cos(a) * r * 0.55, pz = Math.sin(a) * r * 0.55;
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 6, 6), trunk);
        t.position.set(px, 3.6, pz);
        t.rotation.z = 0.15;
        const top = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.4, 7), leaf);
        top.position.set(px - 0.45, 6.8, pz);
        g.add(t, top);
      }
      g.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
      this.scene.add(g);
    }
  }

  buildPirates() {
    this.pirates = [];
    const black = std(0x2b2b33), sailMat = std(0x3a3a44, { side: THREE.DoubleSide, roughness: 0.9 });
    for (let i = 0; i < 3; ++i) {
      const group = new THREE.Group(), inner = new THREE.Group();
      group.add(inner);
      const hull = new THREE.Mesh(new THREE.BoxGeometry(16, 3.4, 6), black);
      hull.position.y = -1.2;
      const bow = new THREE.Mesh(bowGeometry(8, 11, 6, 3.4), black);
      bow.position.y = 0.5;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(16.05, 0.4, 6.05), std(0xb3202a));
      stripe.position.y = -0.3;
      inner.add(hull, bow, stripe);
      for (const mx of [-3.5, 3]) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 14, 8), std(0x5a3a25));
        mast.position.set(mx, 7, 0);
        const sail = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), sailMat);
        sail.rotation.y = Math.PI / 2;
        sail.position.set(mx, 8, 0);
        inner.add(mast, sail);
      }
      const skull = labelSprite('☠', { size: 5, bg: '#1d1d24', fg: '#ffffff' });
      skull.position.set(0, 16.5, 0);
      inner.add(skull);
      this.scene.add(group);
      this.pirates.push({ group, x: berthX(((i + 0.5) / 3) * (this.n - 1)) });
    }
  }

  setPirateDistance(d) {
    this.pirateDist = d;
    for (const [i, p] of this.pirates.entries()) p.group.position.set(p.x, p.group.position.y, -d - (i % 2) * 6);
  }

  buildMarkers() {
    // Buoys either side of the line where this pass ends (the locked ships are past them).
    this.buoys = new THREE.Group();
    for (const side of [-1, 1]) {
      const z = side * (SHIP_W / 2 + 2.6);
      const buoy = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 2.4, 12), std(0xff4a3d));
      buoy.position.set(0, -0.6, z);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.5, 12), std(0xffffff));
      band.position.set(0, -0.3, z);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7), std(0xff4a3d, { side: THREE.DoubleSide }));
      flag.position.set(0.6, 2.4, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), std(0xffffff));
      pole.position.set(0, 1.4, z);
      this.buoys.add(buoy, band, flag, pole);
    }
    this.scene.add(this.buoys);
    this.pairLabel = null;
    this.pairText = '';
  }

  // Shows which pair is being compared, and where this pass ends. `j` null hides them.
  setPair(j, end, text, show) {
    this.pair = j;
    this.buoys.visible = j !== null;
    if (j !== null) this.buoys.position.x = berthX(end) + SPACING / 2;
    if (text !== this.pairText) {
      if (this.pairLabel) { this.scene.remove(this.pairLabel); this.pairLabel.material.map.dispose(); }
      this.pairLabel = text ? titleSprite(text, 9) : null;
      if (this.pairLabel) this.scene.add(this.pairLabel);
      this.pairText = text;
    }
    if (this.pairLabel) {
      this.pairLabel.visible = show && j !== null;
      this.pairLabel.position.set(berthX(j ?? 0) + SPACING / 2, 7.5, 0);
    }
  }

  lock(slot) {
    const s = this.shipAt(slot);
    s.locked = true;
    s.sailMat.color.set(GOLD);
    s.trimMat.color.set(GOLD);
    s.badge.visible = false; s.goldBadge.visible = true;
    this.burst(new THREE.Vector3(s.x, 4, s.z), 50);
  }

  unlockLooks() {
    for (const s of this.ships) {
      s.sailMat.color.set(0xffffff); s.trimMat.color.set(0xffffff);
      s.badge.visible = true; s.goldBadge.visible = false;
    }
  }

  // ---- The line ----

  // The gun counts by berth, once every ship is moored; null while any is out of line.
  stable() {
    if (!this.ships.every((s) => s.mode === 'moored')) return null;
    const out = [];
    for (const s of this.ships) out[s.berth] = s.value;
    return out;
  }

  // Tows every ship back to the berth it has in `values` (gun counts by berth).
  restore(values) {
    for (const s of this.ships) {
      const i = values.indexOf(s.value);
      if (s.mode === 'moored' && s.berth === i) continue;
      this.startTug(s, i, true);
    }
  }

  // Puts every ship straight into its berth in `values`, at once.
  snapAll(values) {
    for (const s of this.ships) {
      const i = values.indexOf(s.value);
      this.moor(s, i);
      s.place();
    }
  }

  berthTaken(i, except) {
    return this.ships.some((o) => o !== except && ((o.mode === 'moored' && o.berth === i) || (o.mode === 'tug' && o.target === i)));
  }

  // Where a ship nobody is sailing goes: the berth left by whoever knocked it, its own, or the nearest.
  chooseBerth(s) {
    for (const i of [s.knockTarget, s.lastBerth]) if (i !== null && !this.berthTaken(i, s)) return i;
    let best = null;
    for (let i = 0; i < this.n; ++i) {
      if (!this.berthTaken(i, s) && (best === null || Math.abs(berthX(i) - s.x) < Math.abs(berthX(best) - s.x))) best = i;
    }
    return best;
  }

  startTug(s, target = null, forced = false, stage = null) {
    if (s.berth !== null) s.lastBerth = s.berth;
    Object.assign(s, { mode: 'tug', berth: null, target, forced, stage, vx: 0, vz: 0, w: 0 });
  }

  moor(s, i) {
    Object.assign(s, { mode: 'moored', berth: i, lastBerth: i, target: null, forced: false, stage: null, knockTarget: null, x: berthX(i), z: 0, yaw: 0, vx: 0, vz: 0, w: 0 });
  }

  // ---- Sailing ----

  // Called every frame: who is at a helm (null for nobody), throttle (-1..1, + ahead) and
  // rudder (-1..1, + to starboard).
  steer(ship, throttle = 0, rudder = 0) { this.steering = ship; this.throttle = throttle; this.rudder = rudder; }

  drive(s, dt) {
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
    let u = s.vx * c + s.vz * sn, l = -s.vx * sn + s.vz * c;
    const want = this.throttle >= 0 ? this.throttle * MAX_SPEED : this.throttle * REVERSE;
    if (Math.abs(this.throttle) > 0.05) u += clamp(want - u, -THRUST * dt, THRUST * dt);
    else u *= Math.exp(-dt * COAST);
    l *= Math.exp(-dt * KEEL);
    // Rudders bite better with way on; a little turn even when stopped, to be friendly.
    s.w = this.rudder * TURN * clamp(Math.abs(u) / 4, 0.3, 1) * (u < -0.3 ? -1 : 1);
    s.yaw = wrap(s.yaw + s.w * dt);
    const c2 = Math.cos(s.yaw), s2 = Math.sin(s.yaw);
    s.vx = u * c2 - l * s2; s.vz = u * s2 + l * c2;
    s.x += s.vx * dt; s.z += s.vz * dt;
    s.freeT = 0;
  }

  drift(s, dt) {
    const k = Math.exp(-dt * 1.2);
    s.vx *= k; s.vz *= k; s.w *= Math.exp(-dt * 1.5);
    s.yaw = wrap(s.yaw + s.w * dt);
    s.x += s.vx * dt; s.z += s.vz * dt;
    s.freeT += dt;
    if (s.freeT > 0.5 && s.speed < 1.5) this.startTug(s);
  }

  // Towed home: out to a lane beside the line, along it, then into the berth.
  tug(s, dt) {
    if (!s.forced && (s.target === null || this.berthTaken(s.target, s))) { s.target = this.chooseBerth(s); s.stage = null; s.knockTarget = null; }
    if (s.target === null) return;
    const bx = berthX(s.target);
    if (!s.stage) {
      s.lane = Math.abs(s.z) > 3 ? Math.sign(s.z) * LANE : bx >= s.x ? LANE : -LANE;
      s.stage = Math.abs(s.x - bx) < 2 && Math.abs(s.yaw) < 0.6 ? 'in' : 'out';
    }
    let gx, gz;
    if (s.stage === 'out') [gx, gz] = [s.x, s.lane];
    else if (s.stage === 'along') [gx, gz] = [bx, s.lane];
    else {
      [gx, gz] = [bx, 0];
      // Wait out in the lane while something else is still in the berth.
      const blocked = this.ships.some((o) => o !== s && o.mode !== 'tug' && Math.abs(o.x - bx) < SHIP_L && Math.abs(o.z) < SHIP_W + 0.5);
      if (blocked && Math.abs(s.z) > SHIP_W) [gx, gz] = [s.x, s.z];
    }
    const dx = gx - s.x, dz = gz - s.z, d = Math.hypot(dx, dz), step = Math.min(d, TUG_SPEED * dt);
    if (d > 1e-6) { s.x += dx / d * step; s.z += dz / d * step; }
    s.yaw -= Math.sign(s.yaw) * Math.min(Math.abs(s.yaw), 1.5 * dt);
    if (d < 0.02) {
      if (s.stage === 'out') s.stage = 'along';
      else if (s.stage === 'along') s.stage = 'in';
      else if (Math.abs(s.yaw) < 0.01 && Math.abs(gz) < 1e-6) { this.moor(s, s.target); this.events.push(['moored', s]); }
    }
  }

  // Ship-to-ship: hulls as three circles each. Sailing into a moored ship fast enough
  // knocks it out of its berth; slower, or into a locked ship, you just bump off.
  collide(a, b) {
    let depth = 0, nx = 0, nz = 0;
    for (const [ax, az] of a.circles()) for (const [bx, bz] of b.circles()) {
      const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz) || 1e-6;
      if (2 * CR - d > depth) { depth = 2 * CR - d; nx = dx / d; nz = dz / d; }
    }
    if (depth <= 0) return;
    if (b.mode === 'free') {  // both afloat: share the shove, and bounce
      a.x += nx * depth / 2; a.z += nz * depth / 2; b.x -= nx * depth / 2; b.z -= nz * depth / 2;
      const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (rel < 0) { const j = -0.65 * rel; a.vx += nx * j; a.vz += nz * j; b.vx -= nx * j; b.vz -= nz * j; }
      return;
    }
    const closing = -(a.vx * nx + a.vz * nz);
    if (a === this.steering && !b.locked && closing > KNOCK) {
      // Knocked out of its place: shoved sideways, away from the line.
      const side = Math.abs(b.z - a.z) > 0.5 ? Math.sign(b.z - a.z) : 1;
      b.lastBerth = b.berth;
      Object.assign(b, { mode: 'free', berth: null, freeT: 0, knockTarget: a.lastBerth });
      b.vx = -nx * 2.5; b.vz = side * 6.5; b.w = side * 0.5;
      a.vx *= 0.3; a.vz *= 0.3;
      a.x += nx * depth; a.z += nz * depth;
      this.burst(new THREE.Vector3((a.x + b.x) / 2, 0.5, (a.z + b.z) / 2), 30, [0xffffff, 0xbfeaff, 0x7fd0ff]);
      this.events.push(['knock', a, b]);
      return;
    }
    a.x += nx * depth; a.z += nz * depth;
    const vn = a.vx * nx + a.vz * nz;
    if (vn < 0) { a.vx -= 1.3 * vn * nx; a.vz -= 1.3 * vn * nz; }
  }

  // ---- The battle at the end ----

  // Ships fire from the back of the line to the front. Where a ship has fewer guns than the
  // one behind it (`broken` berths), its volley falls short and the pirates fire back at it.
  startBattle(values, broken) {
    const N = values.length, start = 3, gap = 0.6;
    const b = this.battle = { t: 0, from: this.pirateDist, shots: [], result: null, broken: new Set(broken) };
    const ballMat = std(0x1d1d24, { metalness: 0.5 });
    const shot = (at, from, to, arc, onHit, dur = 1.1) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), ballMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.shotMeshes.push(mesh);
      b.shots.push({ at, from, to, arc, onHit, dur, mesh, fired: false, done: false });
    };
    // Over each ship as it fires: ✓ where the volley builds, ✗ where it breaks.
    const mark = (s, ok) => {
      const m = labelSprite(ok ? '✓' : '✗', { size: 4, bg: ok ? '#5fd35f' : '#ff4a3d', fg: '#ffffff' });
      m.position.set(s.x, 13, s.z);
      this.scene.add(m);
      this.shotMeshes.push(m);
    };
    values.forEach((v, i) => {
      const s = this.shipByValue(v), p = this.pirates[Math.min(2, Math.floor((i / N) * 3))];
      const muzzle = () => new THREE.Vector3(s.x, 0.2, s.z - SHIP_W / 2 - 0.6);
      const pirate = () => new THREE.Vector3(p.group.position.x, 1.5, p.group.position.z + 3);
      const at = start + i * gap;
      if (b.broken.has(i)) {
        const short = () => muzzle().lerp(pirate(), 0.45).setY(WATER_Y);
        shot(at, muzzle, short, 5, () => {
          mark(s, false);
          this.particles.burst(short(), 26, [0xffffff, 0xbfeaff, 0x7fd0ff], { speed: 5, up: 8, size: 0.4, life: 1.2 });
          this.events.push(['fizzle', i]);
        }, 0.8);
        shot(at + 0.9, pirate, () => new THREE.Vector3(s.x, 1, s.z), 8, () => {
          s.damaged = true;
          this.particles.burst(new THREE.Vector3(s.x, 1.5, s.z), 36, [0xff8a3c, 0xffd23c, 0x555555], { speed: 9, up: 6, size: 0.6 });
          this.events.push(['hit', i]);
        });
      } else {
        shot(at, muzzle, pirate, 14, () => {
          mark(s, true);
          this.particles.burst(pirate(), 24, [0xff8a3c, 0xffd23c, 0x555555], { speed: 10, up: 6, size: 0.6 });
          this.events.push(['hit', i]);
        });
      }
    });
    b.end = start + N * gap + 2.4;
  }

  updateBattle(dt) {
    const b = this.battle;
    if (!b) return;
    b.t += dt;
    if (b.t < 3) this.setPirateDistance(lerp(b.from, 42, ease(b.t / 3)));  // they close in
    for (const sh of b.shots) {
      if (sh.done || b.t < sh.at) continue;
      const k = Math.min(1, (b.t - sh.at) / sh.dur), from = sh.from(), to = sh.to();
      if (!sh.fired) {
        sh.fired = true;
        sh.mesh.visible = true;
        this.particles.burst(from, 14, [0xffffff, 0xdddddd, 0xffb347], { speed: 5, up: 2, size: 0.5, life: 0.9 });
        this.events.push(['boom']);
      }
      sh.mesh.position.lerpVectors(from, to, k);
      sh.mesh.position.y += Math.sin(Math.PI * k) * sh.arc;
      if (k >= 1) { sh.done = true; sh.mesh.visible = false; sh.onHit(); }
    }
    if (!b.result && b.t >= b.end) {
      b.result = b.broken.size ? 'defeat' : 'victory';
      b.overT = 0;
      this.events.push(['battle-over', b.result]);
    }
    if (b.result === 'victory') {  // the pirates go down, one after another
      b.overT += dt;
      for (const [i, p] of this.pirates.entries()) {
        const k = Math.max(0, b.overT - i * 0.4);
        p.group.position.y = -k * 2.2;
        p.group.rotation.z = Math.min(0.5, k * 0.25);
        if (p.group.position.y < -14) p.group.visible = false;
      }
    }
  }

  // ---- Collision queries (the same as World's, for the bean) ----

  shapesNear(x, z) {
    const out = [];
    for (const s of this.ships) {
      if (Math.hypot(x - s.x, z - s.z) < SHIP_L / 2 + 3) for (const p of s.parts) out.push(p.shape);
    }
    return out;
  }

  ground(x, z, feet, rad) {
    let best = null;
    const pts = [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad]];
    for (const s of this.shapesNear(x, z)) {
      if (s.noStand) continue;
      for (const [ox, oz] of pts) {
        const top = s.topAt(x + ox, z + oz);
        if (top !== null && top <= feet + STEP_UP && (!best || top > best.y)) best = { y: top, shape: s };
      }
    }
    return best;
  }

  pushOut(pos, feet, rad) {
    for (const s of this.shapesNear(pos.x, pos.z)) {
      if (s.bottom > feet + BODY_H) continue;
      if (s.wallTop(pos.x, pos.z) <= feet + STEP_UP) continue;
      const p = s.push(pos.x, pos.z, rad);
      if (p) { pos.x += p[0]; pos.z += p[1]; }
    }
  }

  hazardHit() { return null; }

  // Riders move and turn with their ship.
  carry(pos, shape) {
    const s = shape.owner.ship;
    if (!s) return 0;
    const dyaw = s.yaw - s.pyaw, c = Math.cos(dyaw), sn = Math.sin(dyaw);
    const rx = pos.x - s.px, rz = pos.z - s.pz;
    pos.x = s.x + rx * c - rz * sn;
    pos.z = s.z + rx * sn + rz * c;
    return -dyaw;
  }

  burst(at, count, colors) { this.particles.burst(at, count, colors); }

  // The badge of the ship you're on fades, so it doesn't block your view.
  fadeBadges(onShip, dt) {
    for (const s of this.ships) {
      for (const b of [s.badge, s.goldBadge]) b.material.opacity += ((s === onShip ? 0.15 : 1) - b.material.opacity) * Math.min(1, dt * 6);
    }
  }

  // ---- Each frame ----

  update(dt) {
    this.time += dt;
    const t = this.time;
    this.water.update(t);
    this.clouds.rotation.y = t * 0.004;
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);

    for (const s of this.ships) { s.px = s.x; s.pz = s.z; s.pyaw = s.yaw; }
    for (const s of this.ships) {
      if (s.mode === 'moored' && s === this.steering && !s.locked && Math.abs(this.throttle) > 0.2) {
        s.mode = 'free'; s.lastBerth = s.berth; s.berth = null;  // casting off
      }
      if (s.mode === 'free') { if (s === this.steering) this.drive(s, dt); else this.drift(s, dt); }
      else if (s.mode === 'tug') this.tug(s, dt);
    }
    // Collisions: every ship afloat against every ship not being towed (each free pair once).
    for (const [i, a] of this.ships.entries()) {
      if (a.mode !== 'free') continue;
      for (const [k, b] of this.ships.entries()) if (b !== a && b.mode !== 'tug' && (b.mode !== 'free' || k > i)) this.collide(a, b);
    }
    // Stop the ship you're sailing near a free berth, roughly lined up, and it moors there.
    const d = this.steering;
    if (d && d.mode === 'free' && d.speed < 2 && Math.abs(this.throttle) < 0.2 && Math.abs(d.yaw) < MOOR_YAW) {
      for (let i = 0; i < this.n; ++i) {
        if (!this.berthTaken(i, d) && Math.hypot(d.x - berthX(i), d.z) < MOOR_R) { this.startTug(d, i, true, 'in'); break; }
      }
    }
    for (const s of this.ships) {
      s.x = clamp(s.x, -40, berthX(this.n - 1) + 40);
      s.z = clamp(s.z, -40, 40);
      s.place();
      // Looks: the compared pair glows blue, the helm of the compared ship glows green.
      const inPair = this.pair !== null && s.mode === 'moored' && (s.berth === this.pair || s.berth === this.pair + 1);
      s.hullMat.emissive.set(inPair ? 0x2f8fff : 0x000000);
      s.hullMat.emissiveIntensity = inPair ? 0.15 + 0.3 * pulse : 0;
      const live = this.pair !== null && s.mode === 'moored' && s.berth === this.pair, held = s === this.steering;
      s.helmMat.color.set(live || held ? 0x7dff7d : 0x9fb4c7);
      s.helmMat.emissive.set(live || held ? 0x1f8f1f : 0x000000);
      s.helmMat.emissiveIntensity = held ? 1.6 : live ? 0.4 + 0.6 * pulse : 0;
      s.wheel.rotation.x += s.w * dt * 3;
      s.tilt.rotation.x = Math.sin(t * 1.1 + s.home) * 0.012 + (s.damaged ? 0.12 : 0);
      s.tilt.rotation.z = Math.sin(t * 0.8 + s.home * 2) * 0.008 - s.w * 0.05;
      s.pennant.rotation.y = Math.sin(t * 5 + s.home) * 0.3;
      if (s.damaged && Math.random() < dt * 12) {  // a burning ship smokes
        this.particles.burst(new THREE.Vector3(s.x + (Math.random() - 0.5) * 4, 2, s.z), 1, [0x444444, 0x777777],
          { speed: 1, up: 2, jitter: 1, size: 1.2, life: 2.5, gravity: -1 });
      }
    }

    this.updateBattle(dt);
    this.particles.update(dt);
  }
}
