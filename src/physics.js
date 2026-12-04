// Collision shapes for the courses. Every shape is a solid with a flat (or sloped) top:
// you stand on it when your feet are above its top, and it pushes you out sideways when
// you run into it below its top. Shapes may move (shuttles, turntables) and carry you.
// No Three.js here: plain numbers on the ground plane (x, z) and height y.

export const STEP_UP = 0.5;    // m you can walk up without jumping (ramps, small lips)
export const BODY_H = 2.0;     // the bean's height

// A vertical cylinder: islands, summits, stepping stones, bumpers.
export class Cyl {
  constructor(x, z, r, top, bottom, owner) { Object.assign(this, { x, z, r, top, bottom, owner }); }
  topAt(x, z) { return Math.hypot(x - this.x, z - this.z) <= this.r ? this.top : null; }
  push(x, z, rad) {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz);
    if (d >= this.r + rad) return null;
    if (d < 1e-6) return [this.r + rad, 0];
    const k = (this.r + rad - d) / d;
    return [dx * k, dz * k];
  }
  wallTop() { return this.top; }
}

// A flat ring (annulus): island floors around a pit or a turntable.
export class Ring {
  constructor(x, z, r0, r1, top, bottom, owner) { Object.assign(this, { x, z, r0, r1, top, bottom, owner }); }
  topAt(x, z) {
    const d = Math.hypot(x - this.x, z - this.z);
    return d >= this.r0 && d <= this.r1 ? this.top : null;
  }
  push(x, z, rad) {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz) || 1e-6;
    if (d <= this.r0 - rad || d >= this.r1 + rad) return null;
    // Out through whichever edge is nearer.
    const target = d - (this.r0 - rad) < this.r1 + rad - d ? this.r0 - rad : this.r1 + rad;
    return [dx / d * (target - d), dz / d * (target - d)];
  }
  wallTop() { return this.top; }
}

// A box turned by yaw on the ground: len along its axis, depth across it. With `rise`
// it's a ramp whose top climbs from `top` at one end (-len/2) to `top + rise` at the other.
export class Box {
  constructor(x, z, len, depth, yaw, top, bottom, owner, rise = 0) {
    Object.assign(this, { x, z, len, depth, yaw, top, bottom, owner, rise });
  }
  local(x, z) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), dx = x - this.x, dz = z - this.z;
    return [dx * c + dz * s, -dx * s + dz * c];
  }
  heightAtU(u) { return this.top + this.rise * Math.min(1, Math.max(0, (u + this.len / 2) / this.len)); }
  topAt(x, z) {
    const [u, v] = this.local(x, z);
    return Math.abs(u) <= this.len / 2 && Math.abs(v) <= this.depth / 2 ? this.heightAtU(u) : null;
  }
  push(x, z, rad) {
    const [u, v] = this.local(x, z), hl = this.len / 2, hd = this.depth / 2;
    const cu = Math.max(-hl, Math.min(hl, u)), cv = Math.max(-hd, Math.min(hd, v));
    let pu, pv;
    if (cu === u && cv === v) {  // centre inside: out through the nearest face
      const outs = [[hl - u + rad, 0], [-(u + hl) - rad, 0], [0, hd - v + rad], [0, -(v + hd) - rad]];
      [pu, pv] = outs.reduce((a, b) => (Math.hypot(...a) < Math.hypot(...b) ? a : b));
    } else {
      const du = u - cu, dv = v - cv, d = Math.hypot(du, dv);
      if (d >= rad) return null;
      pu = du / d * (rad - d); pv = dv / d * (rad - d);
    }
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [pu * c - pv * s, pu * s + pv * c];
  }
  // The top where you'd hit it (a ramp is only a wall where it's high).
  wallTop(x, z) {
    const [u] = this.local(x, z);
    return this.heightAtU(Math.max(-this.len / 2, Math.min(this.len / 2, u)));
  }
}

// ---- Moving shapes: each frame they move, and report how to carry whoever stands on them ----

// Slides back and forth between two points (a shuttle platform).
export class Shuttle {
  constructor(shape, ax, az, bx, bz, period, phase = 0) {
    Object.assign(this, { shape, ax, az, bx, bz, period, phase, dx: 0, dz: 0 });
  }
  update(t) {
    const k = 0.5 - 0.5 * Math.cos((t / this.period + this.phase) * Math.PI * 2);
    const x = this.ax + (this.bx - this.ax) * k, z = this.az + (this.bz - this.az) * k;
    this.dx = x - this.shape.x; this.dz = z - this.shape.z;
    this.shape.x = x; this.shape.z = z;
  }
  carry(pos) { pos.x += this.dx; pos.z += this.dz; return 0; }
}

// Spins about a centre: a turntable, or something riding on one.
export class Spinner {
  constructor(shape, cx, cz, omega) {
    Object.assign(this, { shape, cx, cz, omega, angle: 0, step: 0 });
    this.r = Math.hypot(shape.x - cx, shape.z - cz);
    this.a0 = Math.atan2(shape.z - cz, shape.x - cx);
    this.yaw0 = shape.yaw || 0;
  }
  update(t) {
    const a = this.omega * t;
    this.step = a - this.angle;
    this.angle = a;
    if (this.r > 1e-6) {
      this.shape.x = this.cx + Math.cos(this.a0 + a) * this.r;
      this.shape.z = this.cz + Math.sin(this.a0 + a) * this.r;
    }
    if ('yaw' in this.shape) this.shape.yaw = this.yaw0 + a;
  }
  carry(pos) {  // rotate the rider about the centre; returns how much to turn them
    const dx = pos.x - this.cx, dz = pos.z - this.cz, c = Math.cos(this.step), s = Math.sin(this.step);
    pos.x = this.cx + dx * c - dz * s;
    pos.z = this.cz + dx * s + dz * c;
    return -this.step;
  }
}

// ---- Hazards: they don't hold you up, they knock you flying ----

// A bar sweeping round a centre between radii r0 and r1, at heights y0..y1.
export class SweepArm {
  constructor(cx, cz, r0, r1, y0, y1, omega, phase = 0) { Object.assign(this, { cx, cz, r0, r1, y0, y1, omega, phase, angle: phase }); }
  update(t) { this.angle = this.phase + this.omega * t; }
  hit(p, feet) {
    if (feet > this.y1 || feet + BODY_H < this.y0) return null;
    const dx = p.x - this.cx, dz = p.z - this.cz, r = Math.hypot(dx, dz);
    if (r < this.r0 - 0.6 || r > this.r1 + 0.6) return null;
    const bx = Math.cos(this.angle), bz = Math.sin(this.angle);
    if (dx * bx + dz * bz < 0 || Math.abs(dx * bz - dz * bx) > 0.85) return null;
    const s = Math.sign(this.omega), tx = -dz / r * s, tz = dx / r * s;  // the way the bar is moving
    return [tx * 10 + dx / r * 3, 7, tz * 10 + dz / r * 3];
  }
}

// A hammer swinging on a pendulum from a pivot, in the vertical plane along (ax, az).
export class Hammer {
  constructor(px, py, pz, ax, az, length, amp, period, phase = 0) {
    Object.assign(this, { px, py, pz, ax, az, length, amp, period, phase, theta: 0, omega: 0 });
  }
  update(t) {
    const w = (Math.PI * 2) / this.period, a = w * t + this.phase * Math.PI * 2;
    this.theta = this.amp * Math.sin(a);
    this.omega = this.amp * w * Math.cos(a);
  }
  head() {
    const s = Math.sin(this.theta), c = Math.cos(this.theta);
    return [this.px + this.ax * s * this.length, this.py - c * this.length, this.pz + this.az * s * this.length];
  }
  hit(p, feet) {
    const [hx, hy, hz] = this.head();
    if (Math.hypot(p.x - hx, p.z - hz) > 1.9 || feet > hy + 1.2 || feet + BODY_H < hy - 1.2) return null;
    const dir = Math.sign(this.omega) || 1;
    return [this.ax * dir * 15, 7, this.az * dir * 15];
  }
}

// A bouncy pillar: solid (a Cyl) that also kicks you away when you touch it.
export class Bumper {
  constructor(cyl, kick = 13) { this.cyl = cyl; this.kick = kick; this.squish = 0; }
  update(t, dt) { this.squish = Math.max(0, this.squish - dt * 3); }
  hit(p, feet) {
    const c = this.cyl, dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1e-6;
    if (d > c.r + 0.7 || feet > c.top - 0.2) return null;
    this.squish = 1;
    return [dx / d * this.kick, 5 * this.kick / 13, dz / d * this.kick];
  }
}

// A molten rock that now and then erupts from the lava beside a bridge and lands on its deck.
// It runs on the world clock (so every player sees the same rocks): each `period` it may
// launch; it flies for FLIGHT s while a warning ring shows where it will land, then knocks
// away anyone within `r` of the landing spot. (ax, az)-(bx, bz) is the walkable deck.
export class LavaBomb {
  static FLIGHT = 1.8;
  constructor(ax, az, bx, bz, period, phase, seed, r = 2.4) {
    Object.assign(this, { ax, az, bx, bz, period, phase, seed, r });
    const l = Math.hypot(bx - ax, bz - az);
    this.nx = -(bz - az) / l; this.nz = (bx - ax) / l;  // across the deck
    this.update(0);
  }
  rand(k) { const v = Math.sin(this.seed * 12.9898 + this.cycle * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); }
  update(t) {
    const u = t / this.period + this.phase;
    this.cycle = Math.floor(u);
    this.local = (u - this.cycle) * this.period;  // s since this cycle's launch
    this.active = this.rand(0) < 0.65;             // "sometimes": not every cycle erupts
    const f = 0.15 + 0.7 * this.rand(1), side = this.rand(2) < 0.5 ? -1 : 1, off = (this.rand(3) - 0.5) * 2;
    this.tx = this.ax + (this.bx - this.ax) * f + this.nx * off;
    this.tz = this.az + (this.bz - this.az) * f + this.nz * off;
    // It rises from the lava 16 m off to one side and arcs over onto the deck.
    this.sx = this.tx + this.nx * side * 16; this.sz = this.tz + this.nz * side * 16;
    const k = Math.min(1, this.local / LavaBomb.FLIGHT);
    this.flying = this.active && this.local < LavaBomb.FLIGHT;
    this.landed = this.active && this.local >= LavaBomb.FLIGHT && this.local < LavaBomb.FLIGHT + 0.15;
    this.warn = this.flying ? k : 0;  // 0..1: how close it is to landing
    this.x = this.sx + (this.tx - this.sx) * k;
    this.z = this.sz + (this.tz - this.sz) * k;
    this.y = -12 + 12 * k + Math.sin(Math.PI * k) * 16;
  }
  hit(p, feet) {
    if (!this.landed || feet > 2 || feet < -1.5) return null;
    let dx = p.x - this.tx, dz = p.z - this.tz, d = Math.hypot(dx, dz);
    if (d > this.r) return null;
    if (d < 0.3) { dx = this.nx; dz = this.nz; d = 1; }
    return [dx / d * 8, 9, dz / d * 8];
  }
}
