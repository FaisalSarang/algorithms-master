// The player: a Stumble Guys style runner (a duck: see duck.js) with jump, glide, quack and
// waddling animation, plus the third-person camera that follows it. Still called Bean in the
// code, where it started out as a jelly bean.
import * as THREE from 'three';
import { makeDuck } from './duck.js';
import { titleSprite } from './scenery.js';

const RUN_SPEED = 10.5;
const ACCEL = 70;          // m/s^2 towards the stick direction on the ground
const AIR_ACCEL = 22;
const JUMP_VY = 11;        // about 2.2 m: enough for every summit drum
const GRAVITY = 28;
const GLIDE_TIME = 1.6;    // s of flapping, floating down slowly
const GLIDE_HOP = 7.5;     // gliding from the ground starts with a little hop (about 1 m)
const GLIDE_LIFT = 2;      // ...and in the air, a little lift
const GLIDE_G = 6;         // gravity while gliding
const GLIDE_SINK = 0.6;    // m/s: the fastest you sink while gliding (a hover)
const FALL_Y = -7;         // below this: splash, respawn (soon, so a fall costs little time); a world can set its own fallY
const RADIUS = 0.55;       // the bean's body, for walls
const RESPAWN_GUARD = 1.5; // s safe from sweepers after a respawn

export class Bean {
  constructor(scene, color = 0xffd23c) {
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.yaw = 0;              // facing
    this.onGround = true;
    this.gliding = 0;          // s of glide left
    this.canGlide = true;      // one glide per time in the air
    this.stun = 0;             // knocked by a sweeper
    this.guard = 0;            // just respawned: sweepers can't hit you yet
    this.squash = 0;
    this.walk = 0;
    this.jumpHeld = false;

    this.stride = 0;           // which foot is down (counts foot plants, for step sounds)
    this.quackT = 0;
    this.duck = makeDuck({ body: color, crown: true });
    this.root = this.duck.root;
    this.tilt = this.duck.tilt;
    // "QUACK!" pops up over your head.
    this.bubble = titleSprite('QUACK!', 3.2);
    this.bubble.visible = false;
    this.root.add(this.bubble);
    // Blob shadow so the landing spot is always readable.
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.7, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    scene.add(this.root, this.shadow);
  }

  // Just for fun (and the sound is the caller's).
  quack() { this.quackT = 0.45; }

  // input: { move: Vector2 in world xz (length <= 1), jump, jumpPressed, glidePressed }
  update(dt, input, world, events) {
    const g = this.onGround;
    this.stun = Math.max(0, this.stun - dt);
    this.guard = Math.max(0, this.guard - dt);
    this.gliding = Math.max(0, this.gliding - dt);
    const control = !this.stun;

    // Run: accelerate towards the stick direction.
    const want = new THREE.Vector2(input.move.x, input.move.y).multiplyScalar(RUN_SPEED);
    if (control) {
      const cur = new THREE.Vector2(this.vel.x, this.vel.z), diff = want.clone().sub(cur);
      const maxStep = (g ? ACCEL : this.gliding ? AIR_ACCEL * 1.5 : AIR_ACCEL) * dt;
      if (diff.length() > maxStep) diff.setLength(maxStep);
      this.vel.x += diff.x; this.vel.z += diff.y;
      if (input.move.lengthSq() > 0.01) this.yaw = Math.atan2(input.move.x, input.move.y);
    }

    if (input.jumpPressed && g && control) {
      this.vel.y = JUMP_VY;
      this.onGround = false;
      this.squash = -0.35;
      events.push(['jump']);
    }
    // Glide: flap the wings and float down slowly for a moment, still steering.
    if (input.glidePressed && this.canGlide && !this.gliding && !this.stun) {
      this.vel.y = g ? GLIDE_HOP : Math.max(this.vel.y, GLIDE_LIFT);
      this.gliding = GLIDE_TIME;
      this.canGlide = false;
      this.onGround = false;
      events.push(['glide']);
    }
    // Short hop when the jump key is let go early.
    if (!input.jump && this.vel.y > 0 && !this.gliding && !this.stun) this.vel.y *= Math.exp(-dt * 10);
    this.vel.y -= (this.gliding && this.vel.y <= 0 ? GLIDE_G : GRAVITY) * dt;  // floaty only on the way down
    if (this.gliding && this.vel.y < -GLIDE_SINK) this.vel.y = -GLIDE_SINK;

    // Ride whatever we stood on last frame (shuttles slide, turntables spin).
    if (g && this.groundShape) this.yaw += world.carry(this.pos, this.groundShape);

    const prevY = this.pos.y;
    this.pos.addScaledVector(this.vel, dt);
    world.pushOut(this.pos, this.pos.y, RADIUS);  // walls, posts, pillars, ramp sides

    // Land on the highest top under us that we came down onto (or can step up to).
    const ground = world.ground(this.pos.x, this.pos.z, Math.max(this.pos.y, prevY), RADIUS * 0.7);
    this.onGround = false;
    // (ground() only returns tops within a step of our feet, so coming down just short of a
    // ledge still lands on it: forgiving, like Stumble Guys.)
    if (ground && this.vel.y <= 0 && this.pos.y <= ground.y + 0.02) {
      this.pos.y = ground.y;
      if (this.vel.y < -6) { this.squash = 0.3; events.push(['land']); }
      this.vel.y = 0;
      this.onGround = true;
      this.gliding = 0;
      this.canGlide = true;
    } else if (g && ground && this.vel.y <= 0 && ground.y < this.pos.y && this.pos.y - ground.y < 0.35) {
      this.pos.y = ground.y;  // walking down a ramp: stay glued to it
      this.vel.y = 0;
      this.onGround = true;
    }
    this.groundShape = this.onGround ? ground.shape : null;

    // Sweepers, hammers and bumpers knock you flying.
    if (!this.stun && !this.guard) {
      const hit = world.hazardHit(this.pos, this.pos.y);
      if (hit) {
        [this.vel.x, this.vel.y, this.vel.z] = hit.v;
        this.stun = hit.kind === 'bumper' ? 0.35 : 0.6;
        this.gliding = 0;
        this.onGround = false;
        this.groundShape = null;
        events.push([hit.kind === 'bumper' ? 'boing' : 'bonk']);
      }
    }

    if (this.pos.y < (world.fallY ?? FALL_Y)) events.push(['fall']);
    this.surface = this.onGround ? ground.shape.owner : null;

    // ---- Animation ----
    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.walk += dt * speed * 1.6;
    // A foot plants every half stride (see duck.pose): that's when a step sounds. On a bridge
    // or a ship's deck it's a wooden knock, elsewhere a webbed pat.
    const stride = Math.floor(this.walk / Math.PI);
    if (stride !== this.stride) {
      this.stride = stride;
      const owner = this.surface;
      if (this.onGround && speed > 1.5) events.push(['step', stride % 2, !!(owner?.edge || owner?.ship)]);
    }
    this.quackT = Math.max(0, this.quackT - dt);
    this.squash += (0 - this.squash) * Math.min(1, dt * 10);
    this.root.position.copy(this.pos);
    this.root.visible = !this.guard || Math.floor(this.guard / 0.1) % 2 === 0;  // blink while guarded
    this.root.rotation.y = this.yaw;
    const s = 1 + this.squash;
    this.tilt.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
    const stridePart = this.onGround ? Math.min(1, speed / RUN_SPEED) : 0;
    if (this.gliding) {  // lean into the glide
      this.tilt.rotation.x = THREE.MathUtils.lerp(this.tilt.rotation.x, 0.35, Math.min(1, dt * 10));
      this.tilt.position.y = THREE.MathUtils.lerp(this.tilt.position.y, 0, Math.min(1, dt * 12));
    } else if (this.stun) {
      this.tilt.rotation.x += dt * 14;
    } else {
      this.tilt.rotation.x = THREE.MathUtils.lerp(this.tilt.rotation.x % (Math.PI * 2), speed / RUN_SPEED * 0.18, Math.min(1, dt * 12));
      this.tilt.position.y = THREE.MathUtils.lerp(this.tilt.position.y, 0, Math.min(1, dt * 12));
    }
    const q = this.quackT > 0 ? Math.sin((1 - this.quackT / 0.45) * Math.PI * 2) ** 2 : 0;
    this.duck.pose({ walk: this.walk, stride: stridePart, air: !this.onGround, quack: q, flap: this.quackT > 0 || this.gliding > 0, t: performance.now() / 1000 });
    this.bubble.visible = this.quackT > 0;
    this.bubble.position.y = 2.6 + (0.45 - this.quackT) * 2;
    this.bubble.material.opacity = Math.min(1, this.quackT * 4);
    // Shadow on whatever is below.
    const below = world.ground(this.pos.x, this.pos.z, this.pos.y, 0);
    this.shadow.visible = !!below;
    const gy = below ? below.y : 0;
    this.shadow.position.set(this.pos.x, gy + 0.04, this.pos.z);
    const h = Math.max(0, this.pos.y - gy);
    this.shadow.scale.setScalar(Math.max(0.4, 1 - h * 0.08));
  }

  // Drops in at (x, z) facing yaw, briefly safe from the sweepers.
  respawnAt(x, z, yaw = this.yaw, y = 0) {
    this.pos.set(x, y + 1.5, z);
    this.groundShape = null;
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.gliding = 0;
    this.canGlide = true;
    this.stun = 0;
    this.guard = RESPAWN_GUARD;
    this.onGround = false;
  }
}

// Third-person camera: orbits behind the bean; drag or Q/E to turn it.
export class FollowCamera {
  constructor(camera) {
    this.camera = camera;
    this.yaw = -Math.PI / 2;     // behind the bean, looking along +x into the level
    this.pitch = 0.62;
    this.dist = 19;
    this.target = new THREE.Vector3();
  }

  forward() { return new THREE.Vector2(-Math.sin(this.yaw), -Math.cos(this.yaw)); }

  update(dt, bean) {
    const t = new THREE.Vector3(bean.pos.x, Math.max(bean.pos.y, -3) + 1.4, bean.pos.z);
    this.target.lerp(t, 1 - Math.exp(-dt * 8));
    const c = this.camera;
    c.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist,
    );
    c.lookAt(this.target);
  }
}
