// The 3D arena: big floating islands, each an obstacle course (courses.js), joined by
// bridges with weight signs, over a sea of lava under a volcanic sky. Molten rocks
// sometimes erupt from the lava and land on the bridges. Holds the collision shapes and
// moving hazards, and answers "what's under me / what am I touching?" for the bean.
import * as THREE from 'three';
import { COURSES, ISLAND_R } from './courses.js';
import { Cyl, Ring, Box, Shuttle, Spinner, SweepArm, Hammer, Bumper, LavaBomb, STEP_UP, BODY_H } from './physics.js';
import { makeSky, SKIES, Water, labelSprite, titleSprite, Particles } from './scenery.js';

export { ISLAND_R };
export const BRIDGE_W = 5;      // wide enough for a crowd
const RAIL_H = 1.1;            // waist-high: walking can't get over, a jump can
const BRIDGE_T = 0.6;
const deg = (a) => (a * Math.PI) / 180;

const PALETTE = [0xff4f8b, 0xff8a3c, 0xffd23c, 0x2ec4b6, 0x8c5cff, 0x3aa0ff];
const COLORS = {
  base: 0xf2e6d0, rock: 0xd6c3a2, floorA: 0xfff3e0, floorB: 0xffe2c2,
  nodeIdle: 0x9fb4c7, nodeTree: 0x5fd35f, bridge: 0xf7f0e0, plank: 0xe3d3b5,
  tree: 0xffc93c, best: 0x7dff7d, frontier: 0x4aa3ff, hintTint: 0xcfe6ff, crack: 0xff5a4a,
};

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...extra });

// Many copies of one mesh at `spots` ([x, y, z] each), drawn in one go.
function instanced(geo, mat, spots, shadow) {
  const m = new THREE.InstancedMesh(geo, mat, spots.length), o = new THREE.Object3D();
  spots.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.castShadow = shadow;
  return m;
}

// A checkerboard floor texture, Stumble Guys style.
function checker(a, b, n = 8) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d'), s = 128 / n;
  for (let i = 0; i < n; ++i) for (let j = 0; j < n; ++j) {
    g.fillStyle = (i + j) % 2 ? a : b;
    g.fillRect(i * s, j * s, s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Builds one island's course: meshes in the island's group, shapes in world space.
class CourseBuilder {
  constructor(world, island) {
    this.world = world;
    this.island = island;
    this.group = island.group;
    this.cx = island.x; this.cz = island.z;
    this.k = 0;  // colour cycler
    // The directions (degrees, as polar() uses) of this island's bridges, so a course can
    // keep a clear runway in from each one.
    const lv = world.level, [x0, z0] = lv.nodes[island.name];
    this.lanes = lv.edges.filter((e) => e[0] === island.name || e[1] === island.name).map((e) => {
      const [x1, z1] = lv.nodes[e[0] === island.name ? e[1] : e[0]];
      return (Math.atan2(z1 - z0, x1 - x0) * 180) / Math.PI;
    });
  }
  // How far (degrees) angle a is from the nearest bridge lane.
  offLane(a) { return Math.min(180, ...this.lanes.map((l) => Math.abs(((a - l + 540) % 360) - 180))); }
  owner(summit = false) { return { island: this.island.name, summit }; }
  color() { return PALETTE[this.k++ % PALETTE.length]; }
  add(mesh, shape, mover) {
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    if (shape) this.island.shapes.push(shape);
    if (mover) this.world.movers.push({ mover, mesh, island: this.island });
    return mesh;
  }

  floor(inner = 0) {
    const top = new THREE.Mesh(inner ? new THREE.RingGeometry(inner, ISLAND_R, 64, 1) : new THREE.CircleGeometry(ISLAND_R, 64),
      std(0xffffff, { map: this.world.floorTex, roughness: 0.8 }));
    top.rotation.x = -Math.PI / 2;
    this.add(top, inner ? new Ring(this.cx, this.cz, inner, ISLAND_R, 0, -3, this.owner()) : new Cyl(this.cx, this.cz, ISLAND_R, 0, -3, this.owner()));
    if (inner) {  // the pit's wall, open to the lava below
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(inner, inner * 0.9, 3, 48, 1, true), std(COLORS.rock, { side: THREE.BackSide }));
      wall.position.y = -1.5;
      this.add(wall);
    }
    this.island.inner = inner;
  }

  summit(r, h) {
    const side = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h + 0.5, 40), std(0xffffff));
    side.position.y = (h - 0.5) / 2;
    const topMat = std(COLORS.nodeIdle);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.15, r + 0.15, 0.25, 40), topMat);
    cap.position.y = h - 0.12;
    // Candy stripes round the drum.
    const stripes = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.02, r + 0.02, Math.min(0.5, h * 0.3), 40, 1, true), std(0xff4f8b));
    stripes.position.y = h * 0.45;
    this.add(side, new Cyl(this.cx, this.cz, r, h, -0.5, this.owner(true)));
    this.add(cap); this.add(stripes);
    Object.assign(this.island, { summitR: r, summitH: h, topMat });
  }

  ramp(x, z, len, depth, a, topInner, rise) {
    const geo = new THREE.BoxGeometry(len, 1, depth);
    // Slope the top face: vertices at +len/2 (outer end) drop by rise.
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; ++i) {
      const u = pos.getX(i), y = pos.getY(i);
      const top = topInner + rise * ((u + len / 2) / len);
      pos.setY(i, y > 0 ? top : -0.3);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, std(this.color()));
    m.position.set(x, 0, z);
    m.rotation.y = -deg(a);
    this.add(m, new Box(this.cx + x, this.cz + z, len, depth, deg(a), topInner, -0.3, this.owner(), rise));
  }

  block(x, z, len, depth, a, top, style) {
    const color = style === 'wall' ? 0xffffff : style === 'beam' ? 0xffd23c : this.color();
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, top + (style === 'beam' ? 2 : 0), depth), std(color));
    m.position.set(x, style === 'beam' ? (top - 2) / 2 : top / 2, z);
    m.rotation.y = -deg(a);
    const shape = new Box(this.cx + x, this.cz + z, len, depth, deg(a), top, style === 'beam' ? -2 : 0, this.owner());
    if (style === 'wall') {  // a pink cap so walls read as walls
      const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.25, depth + 0.1), std(0xff4f8b));
      cap.position.y = top / 2;
      m.add(cap);
    }
    this.add(m, shape);
    return { mesh: m, shape };
  }

  stone(x, z, r, top) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.8, top + 3, 20), std(this.color()));
    m.position.set(x, (top - 3) / 2, z);
    this.add(m, new Cyl(this.cx + x, this.cz + z, r, top, -3, this.owner()));
  }

  bumper(x, z, r, top, kick) {
    const m = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(r, r, top, 20), std(0xff4f8b, { emissive: 0x330011 }));
    post.position.y = top / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.05, 0.18, 8, 24), std(0xffffff));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = top * 0.6;
    m.add(post, ring);
    m.position.set(x, 0, z);
    for (const c of m.children) c.castShadow = true;
    this.group.add(m);
    const shape = new Cyl(this.cx + x, this.cz + z, r, top, 0, this.owner());
    this.island.shapes.push(shape);
    const b = new Bumper(shape, kick);
    this.world.hazards.push({ hazard: b, mesh: m, kind: 'bumper' });
    return { mesh: m, shape };
  }

  sweep(r0, r1, y0, y1, omega, phaseDeg) {
    const arm = new SweepArm(this.cx, this.cz, r0, r1, y0, y1, omega, deg(phaseDeg));
    const pivot = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.BoxGeometry(r1 - r0, y1 - y0, 0.6), std(0xff8a3c));
    bar.position.set((r0 + r1) / 2, (y0 + y1) / 2, 0);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), std(0xff4f8b));
    tip.position.set(r1, (y0 + y1) / 2, 0);
    pivot.add(bar, tip);
    for (const c of pivot.children) c.castShadow = true;
    this.group.add(pivot);
    this.world.hazards.push({ hazard: arm, mesh: pivot, kind: 'sweep' });
  }

  hammerGate(x, z, laneDeg, phase) {
    // Posts either side of the lane, a beam across, a hammer swinging along the beam.
    const t = [-Math.sin(deg(laneDeg)), Math.cos(deg(laneDeg))];  // across the lane
    for (const s of [-1, 1]) {
      const px = x + t[0] * 3.3 * s, pz = z + t[1] * 3.3 * s;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 7.6, 10), std(0xffffff));
      post.position.set(px, 3.8, pz);
      this.add(post, new Cyl(this.cx + px, this.cz + pz, 0.35, 7.6, 0, this.owner()));
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.5, 0.5), std(0xff4f8b));
    beam.position.set(x, 7.6, z);
    beam.rotation.y = -Math.atan2(t[1], t[0]);
    this.add(beam);
    const h = new Hammer(this.cx + x, 7.4, this.cz + z, t[0], t[1], 5.6, 1.0, 2.6, phase);
    const pivot = new THREE.Group();
    pivot.position.set(x, 7.4, z);
    pivot.rotation.y = -Math.atan2(t[1], t[0]);
    const swing = new THREE.Group();
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.6, 8), std(0x888888, { metalness: 0.5 }));
    rod.position.y = -2.8;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 2.6, 18), std(0xff8a3c));
    head.rotation.z = Math.PI / 2;
    head.rotation.y = Math.PI / 2;
    head.position.y = -5.6;
    for (const m of [rod, head]) m.castShadow = true;
    swing.add(rod, head);
    pivot.add(swing);
    this.group.add(pivot);
    this.world.hazards.push({ hazard: h, mesh: swing, kind: 'hammer' });
  }

  // Giant sails: tall walls from r0 to r1 that sweep round the centre.
  windmill(count, r0, r1, omega) {
    for (let i = 0; i < count; ++i) {
      const a = (i * 360) / count, rc = (r0 + r1) / 2;
      const { mesh, shape } = this.block(Math.cos(deg(a)) * rc, Math.sin(deg(a)) * rc, r1 - r0, 0.9, a, 3.2, 'wall');
      this.world.movers.push({ mover: new Spinner(shape, this.cx, this.cz, omega), mesh, island: this.island });
    }
    const hub = new THREE.Mesh(new THREE.TorusGeometry(r0 - 0.3, 0.3, 8, 40), std(0xff4f8b));
    hub.rotation.x = Math.PI / 2;
    hub.position.y = 0.1;
    this.add(hub);
  }

  // A spinning floor ring; returns a builder for things that ride on it.
  turntable(r0, r1, omega) {
    const disc = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 64, 1), std(0xffffff, { map: this.world.tableTex, roughness: 0.8 }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.01;
    const spinGroup = new THREE.Group();
    spinGroup.add(disc);
    this.group.add(spinGroup);
    const ring = new Ring(this.cx, this.cz, r0, r1, 0, -3, this.owner());
    this.island.shapes.push(ring);
    this.world.movers.push({ mover: new Spinner(ring, this.cx, this.cz, omega), mesh: spinGroup, island: this.island, spinMesh: true });
    const self = this;
    return {
      block(...args) {
        const { mesh, shape } = self.block(...args);
        self.world.movers.push({ mover: new Spinner(shape, self.cx, self.cz, omega), mesh, island: self.island });
      },
      bumper(...args) {
        const { mesh, shape } = self.bumper(...args);
        self.world.movers.push({ mover: new Spinner(shape, self.cx, self.cz, omega), mesh, island: self.island });
      },
    };
  }

  shuttle([ax, az], [bx, bz], size, top, period, phase) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(size, 0.6, size), std(0x2ec4b6));
    m.position.set(ax, top - 0.3, az);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(size + 0.05, 0.15, size * 0.3), std(0xffffff));
    stripe.position.y = 0.2;
    m.add(stripe);
    const shape = new Box(this.cx + ax, this.cz + az, size, size, 0, top, top - 0.6, this.owner());
    this.add(m, shape, new Shuttle(shape, this.cx + ax, this.cz + az, this.cx + bx, this.cz + bz, period, phase));
  }
}

export class World {
  constructor(scene, level) {
    this.scene = scene;
    this.level = level;
    this.islands = {};
    this.bridges = [];
    this.movers = [];
    this.hazards = [];
    this.particles = new Particles(scene);
    this.events = [];  // ['lava-launch', x, z], ['lava-impact', x, z], read by the game each frame
    this.time = 0;
    this.floorTex = checker('#fff3e0', '#ffe0bd', 22);
    this.floorTex.repeat.set(1, 1);
    this.tableTex = checker('#d8f3ff', '#a9e4ff', 24);
    this.plankMat = std(COLORS.plank, { roughness: 0.9 });
    this.postGeo = new THREE.BoxGeometry(0.16, RAIL_H, 0.16);
    this.buildSky();
    this.buildWater();
    for (const [name, [x, z]] of Object.entries(level.nodes)) this.buildIsland(name, x, z);
    for (const edge of level.edges) this.buildBridge(edge);
    this.update(0);
  }

  buildSky() {
    const xs = Object.values(this.level.nodes).map((p) => p[0]), zs = Object.values(this.level.nodes).map((p) => p[1]);
    this.centre = new THREE.Vector2((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2);
    this.clouds = makeSky(this.scene, this.centre.x, this.centre.y, 480, SKIES.volcano);
  }

  // The lava sea: bright, glowing, rolling slowly. Falling in is the same as a splash before.
  buildWater() {
    this.water = new Water(this.scene, this.centre.x, this.centre.y, -12, { amp: 0.9, color: 0xff5a12, emissive: 0xff2a00, glow: 0.35, speed: 0.35, patches: [0x3a0f06, 0xffd04a] });
    this.rockMat = new THREE.MeshStandardMaterial({ color: 0x3a1a10, emissive: 0xff4a00, emissiveIntensity: 0.8, roughness: 0.9, flatShading: true });
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
  }

  buildIsland(name, x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    this.scene.add(group);
    const island = { name, x, z, pos: new THREE.Vector2(x, z), group, shapes: [], course: COURSES[this.level.courses[name]] };
    this.islands[name] = island;
    // The rock it floats on, with a striped rim.
    const base = new THREE.Mesh(new THREE.CylinderGeometry(ISLAND_R, ISLAND_R * 0.75, 3, 64, 1, true), std(COLORS.base));
    base.position.y = -1.5;
    const under = new THREE.Mesh(new THREE.ConeGeometry(ISLAND_R * 0.75, 12, 16), std(COLORS.rock, { flatShading: true, roughness: 1 }));
    under.rotation.x = Math.PI;
    under.position.y = -9;
    const rimMat = std(0xffffff);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(ISLAND_R - 0.15, 0.35, 8, 64), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.05;
    for (const m of [base, under]) { m.receiveShadow = true; group.add(m); }
    group.add(rim);
    island.rimMat = rimMat;
    island.course.build(new CourseBuilder(this, island));
    // The flag on the summit (raised when claimed) and the island's letter above it.
    const h = island.summitH;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 4, 8), std(0xffffff));
    pole.position.set(0, h + 2, 0);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.2), std(COLORS.nodeTree, { side: THREE.DoubleSide }));
    flag.position.set(1, h + 3.4, 0);
    const flagDown = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.2), std(0xffffff, { side: THREE.DoubleSide }));
    flagDown.position.set(1, h + 0.9, 0);
    group.add(pole, flag, flagDown);
    Object.assign(island, { flag, flagDown });
    flag.visible = false;
    const label = labelSprite(name, { size: 5 });
    label.position.set(0, h + 8, 0);
    group.add(label);
    const title = titleSprite(island.course.title);
    title.position.set(0, h + 5.3, 0);
    group.add(title);
    island.signs = [label, title];
  }

  buildBridge(edge) {
    const [a, b, w] = edge;
    const pa = new THREE.Vector2(...this.level.nodes[a]), pb = new THREE.Vector2(...this.level.nodes[b]);
    const dir = pb.clone().sub(pa).normalize(), dist = pa.distanceTo(pb);
    const len = dist - 2 * ISLAND_R + 2;  // overlaps each rim a little
    const mid = pa.clone().add(pb).multiplyScalar(0.5), yaw = Math.atan2(dir.y, dir.x);
    const group = new THREE.Group();
    group.position.set(mid.x, 0, mid.y);
    group.rotation.y = -yaw;
    const mat = std(COLORS.bridge, { roughness: 0.7, emissive: 0x000000 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(len, BRIDGE_T, BRIDGE_W), mat);
    deck.position.y = -BRIDGE_T / 2;
    deck.castShadow = deck.receiveShadow = true;
    group.add(deck);
    // Planks and fence posts are instanced (one draw each per bridge): there are hundreds.
    const plankXs = [];
    for (let x = -len / 2 + 0.6; x < len / 2 - 0.3; x += 1.2) plankXs.push(x);
    group.add(instanced(new THREE.BoxGeometry(0.2, 0.05, BRIDGE_W - 0.2), this.plankMat, plankXs.map((x) => [x, 0.01, 0]), false));
    // Fences down both sides, open at the ends. Walking can't take you off the
    // bridge; a full jump clears the rail, and then you fall.
    const railLen = len - 3, railMat = std(0xffffff), capMat = std(0xff4f8b);
    const rails = [];
    for (const side of [-1, 1]) {
      const off = side * (BRIDGE_W / 2 + 0.15);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.18, 0.18), capMat);
      bar.position.set(0, RAIL_H - 0.09, off);
      const mid = new THREE.Mesh(new THREE.BoxGeometry(railLen, 0.1, 0.1), railMat);
      mid.position.set(0, RAIL_H * 0.5, off);
      group.add(bar, mid);
      const posts = [];
      for (let x = -railLen / 2; x <= railLen / 2 + 0.01; x += 2.5) posts.push([x, RAIL_H / 2, off]);
      group.add(instanced(this.postGeo, railMat, posts, true));
      rails.push(off);
    }
    this.scene.add(group);
    // Cost signs at both ends, so you see the price before you step on.
    const signs = [];
    for (const [p, s] of [[pa, 1], [pb, -1]]) {
      const sign = labelSprite(String(w), { size: 3.2, bg: '#ffffff', fg: '#ff6a00' });
      const at = p.clone().addScaledVector(dir, s * (ISLAND_R + 3.5));
      sign.position.set(at.x, 3, at.y);
      this.scene.add(sign);
      signs.push(sign);
    }
    const br = { edge, a, b, pa, pb, dir, dist, len, group, mat, signs, state: 'idle', t: 0, look: 'idle', mid };
    br.shape = new Box(mid.x, mid.y, len, BRIDGE_W, yaw, 0, -BRIDGE_T, br);
    // The fence as collision: thin walls you can't stand on top of.
    const nx = -dir.y, nz = dir.x;  // across the bridge
    br.rails = rails.map((off) => {
      const r = new Box(mid.x + nx * off, mid.y + nz * off, railLen, 0.3, yaw, RAIL_H, -BRIDGE_T, br);
      r.noStand = true;
      return r;
    });
    // Its molten rock: lands somewhere on the deck between the two islands' rims.
    const k = this.bridges.length, ea = pa.clone().addScaledVector(dir, ISLAND_R), eb = pb.clone().addScaledVector(dir, -ISLAND_R);
    const bomb = new LavaBomb(ea.x, ea.y, eb.x, eb.y, 6.5 + (k % 3) * 1.5, (k * 0.37) % 1, k + 1);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.1, 0), this.rockMat);
    rock.castShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(bomb.r - 0.35, bomb.r, 32), this.ringMat.clone());
    ring.rotation.x = -Math.PI / 2;
    const dot = new THREE.Mesh(new THREE.CircleGeometry(bomb.r - 0.35, 32), ring.material);
    dot.rotation.x = -Math.PI / 2;
    this.scene.add(rock, ring, dot);
    this.hazards.push({ hazard: bomb, mesh: rock, ring, dot, br, kind: 'lava', seen: -1 });
    this.bridges.push(br);
  }

  // ---- Collision queries ----

  // Shapes near (x, z): the island you're over (if any), plus every standing bridge.
  shapesNear(x, z) {
    const out = [];
    for (const isl of Object.values(this.islands)) {
      if (Math.hypot(x - isl.x, z - isl.z) < ISLAND_R + 2) out.push(...isl.shapes);
    }
    for (const br of this.bridges) if (br.state === 'idle' || br.state === 'cracking') out.push(br.shape, ...br.rails);
    return out;
  }

  // The highest top under the bean's footprint that it could be standing on.
  ground(x, z, feet, rad) {
    let best = null;
    const shapes = this.shapesNear(x, z), pts = [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad]];
    for (const s of shapes) {
      if (s.noStand) continue;
      for (const [ox, oz] of pts) {
        const top = s.topAt(x + ox, z + oz);
        if (top !== null && top <= feet + STEP_UP && (!best || top > best.y)) best = { y: top, shape: s };
      }
    }
    return best;
  }

  // Pushes the bean out of anything it overlaps that's too tall to step onto.
  pushOut(pos, feet, rad) {
    for (const s of this.shapesNear(pos.x, pos.z)) {
      if (s.bottom > feet + BODY_H) continue;
      const top = s.wallTop(pos.x, pos.z);
      if (top <= feet + STEP_UP) continue;
      const p = s.push(pos.x, pos.z, rad);
      if (p) { pos.x += p[0]; pos.z += p[1]; }
    }
  }

  // The first hazard touching the bean: returns a knock velocity [vx, vy, vz].
  hazardHit(pos, feet) {
    for (const h of this.hazards) {
      const v = h.hazard.hit(pos, feet);
      if (v) return { v, kind: h.kind };
    }
    return null;
  }

  // Moves the bean along with whatever it stands on. Returns how much to turn it.
  carry(pos, shape) {
    const m = this.movers.find((m) => m.mover.shape === shape);
    return m ? m.mover.carry(pos) : 0;
  }

  // ---- Looks ----

  setNodeInTree(name) {
    const isl = this.islands[name];
    isl.topMat.color.set(COLORS.nodeTree);
    isl.rimMat.color.set(COLORS.nodeTree);
    isl.flag.visible = true;
    isl.flagDown.visible = false;
    this.burst(new THREE.Vector3(isl.x, isl.summitH + 1, isl.z), 70);
  }

  resetLooks() {
    for (const isl of Object.values(this.islands)) {
      isl.topMat.color.set(COLORS.nodeIdle);
      isl.rimMat.color.set(0xffffff);
      isl.flag.visible = false;
      isl.flagDown.visible = true;
    }
    for (const br of this.bridges) this.restoreBridge(br);
  }

  // look: idle | tree | best (chosen, crossing) | hint (frontier highlight)
  setBridgeLook(br, look) { br.look = look; }

  crumble(br) { br.state = 'cracking'; br.t = 0; }

  restoreBridge(br) {
    br.state = 'idle';
    br.t = 0;
    br.group.visible = true;
    br.group.position.set(br.mid.x, 0, br.mid.y);
    br.group.rotation.z = 0;
  }

  burst(at, count, colors) { this.particles.burst(at, count, colors); }

  // A molten rock: glowing in flight, with a ring on the deck where it will land that
  // fills in as it comes down; a burst of lava when it lands.
  updateLava(h, dt) {
    const b = h.hazard, onDeck = h.br.state === 'idle' || h.br.state === 'cracking';
    h.mesh.visible = b.flying;
    h.mesh.position.set(b.x, b.y, b.z);
    h.mesh.rotation.x += dt * 5; h.mesh.rotation.y += dt * 3;
    for (const m of [h.ring, h.dot]) m.visible = b.flying && onDeck;
    h.ring.position.set(b.tx, 0.06, b.tz);
    h.dot.position.set(b.tx, 0.05, b.tz);
    h.dot.scale.setScalar(Math.max(0.01, b.warn));
    h.ring.material.opacity = 0.35 + 0.5 * b.warn * (0.6 + 0.4 * Math.sin(this.time * 20));
    if (b.flying && Math.random() < dt * 25) {
      this.particles.burst(h.mesh.position, 1, [0xff8a1f, 0xffd23c], { speed: 1, up: 0, jitter: 1, size: 0.4, life: 0.5, gravity: 2 });
    }
    if (b.active && b.local < 0.1 && h.launched !== b.cycle) {
      h.launched = b.cycle;
      this.events.push(['lava-launch', b.sx, b.sz]);
    }
    if (b.landed && h.seen !== b.cycle) {
      h.seen = b.cycle;
      const at = new THREE.Vector3(b.tx, onDeck ? 0.3 : -11.5, b.tz);
      this.particles.burst(at, 30, [0xffd23c, 0xff8a1f, 0xff3a00, 0x3a1a10], { speed: 10, up: 6, size: 0.45, life: 1.1 });
      this.events.push(['lava-impact', b.tx, b.tz]);
    }
  }

  // viewer: the bean's position, so the island it's on can fade its big signs out of the way.
  update(dt, viewer) {
    this.time += dt;
    const t = this.time;
    this.water.update(t);
    this.clouds.rotation.y = t * 0.004;

    // Moving shapes, and their meshes (in island-local coordinates).
    for (const m of this.movers) {
      m.mover.update(t);
      if (m.spinMesh) { m.mesh.rotation.y = -m.mover.angle; continue; }
      const s = m.mover.shape;
      m.mesh.position.x = s.x - m.island.x;
      m.mesh.position.z = s.z - m.island.z;
      if ('yaw' in s) m.mesh.rotation.y = -s.yaw;
    }
    for (const h of this.hazards) {
      h.hazard.update(t, dt);
      if (h.kind === 'sweep') h.mesh.rotation.y = -h.hazard.angle;
      if (h.kind === 'hammer') h.mesh.rotation.z = h.hazard.theta;
      if (h.kind === 'bumper') { const s = 1 + h.hazard.squish * 0.25; h.mesh.scale.set(s, 1 / s, s); }
      if (h.kind === 'lava') this.updateLava(h, dt);
    }
    for (const isl of Object.values(this.islands)) {
      if (isl.flag.visible) isl.flag.rotation.y = Math.sin(t * 4 + isl.x) * 0.25;
      const near = viewer && Math.hypot(viewer.x - isl.x, viewer.z - isl.z) < ISLAND_R + 4;
      for (const sp of isl.signs) sp.material.opacity += ((near ? 0.12 : 1) - sp.material.opacity) * Math.min(1, dt * 6);
    }

    for (const br of this.bridges) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      if (br.state === 'cracking') {
        br.t += dt;
        br.mat.color.set(COLORS.crack);
        br.mat.emissive.set(0x550000);
        br.mat.emissiveIntensity = 1;
        br.group.position.x = br.mid.x + Math.sin(t * 90) * 0.06;
        if (br.t > 0.45) { br.state = 'falling'; br.t = 0; }
      } else if (br.state === 'falling') {
        br.t += dt;
        br.group.position.y -= (4 + br.t * 20) * dt;
        br.group.rotation.z += dt * 0.5;
        if (br.t > 1.6) { br.state = 'gone'; br.t = 0; br.group.visible = false; }
      } else if (br.state === 'gone') {
        br.t += dt;
        if (br.t > 1.2) {
          this.restoreBridge(br);
          this.burst(new THREE.Vector3(br.mid.x, 0.5, br.mid.y), 16, [0xffffff, 0xe3d3b5]);
        }
      }
      if (br.state === 'idle') {
        const look = br.look;
        br.mat.color.set(look === 'tree' ? COLORS.tree : look === 'best' ? COLORS.best : look === 'hint' ? COLORS.hintTint : COLORS.bridge);
        br.mat.emissive.set(look === 'tree' ? 0x664400 : look === 'best' ? 0x1f6f1f : look === 'hint' ? COLORS.frontier : 0x000000);
        br.mat.emissiveIntensity = look === 'hint' ? 0.25 + 0.35 * pulse : look === 'best' ? 0.6 + 0.4 * pulse : 1;
      }
      for (const s of br.signs) s.visible = br.state !== 'gone' && br.state !== 'falling';
    }
    // The lava bubbles and spits near you.
    if (viewer && Math.random() < dt * 6) {
      const a = Math.random() * Math.PI * 2, r = 15 + Math.random() * 50;
      this.particles.burst(new THREE.Vector3(viewer.x + Math.cos(a) * r, -11.5, viewer.z + Math.sin(a) * r), 6, [0xffd23c, 0xff8a1f, 0xff3a00],
        { speed: 3, up: 4, jitter: 4, size: 0.5, life: 1.2, gravity: 12 });
    }
    this.particles.update(dt);
  }
}
