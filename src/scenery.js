// Scenery shared by every game: the sky and clouds, the waving sea, text signs that face
// the camera, and confetti bursts.
import * as THREE from 'three';

// Sky colours (top, middle, horizon), the fog that matches the horizon, and the clouds.
export const SKIES = {
  day: { stops: ['#3f8dff', '#8fd3ff', '#e6f7ff'], fog: 0xcdeeff, cloud: 0xffffff },
  volcano: { stops: ['#6a5cff', '#ff9a6b', '#ffd2a1'], fog: 0xffc79a, cloud: 0xfff1e6 },
};

// A gradient sky with a ring of clouds round (cx, cz). Returns the clouds, to turn slowly.
export function makeSky(scene, cx, cz, radius = 480, sky = SKIES.day) {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, sky.stops[0]); grad.addColorStop(0.55, sky.stops[1]); grad.addColorStop(1, sky.stops[2]);
  g.fillStyle = grad; g.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  scene.background = tex;
  scene.fog = new THREE.Fog(sky.fog, 200, 650);
  const clouds = new THREE.Group();
  clouds.position.set(cx, 0, cz);
  const cloudMat = new THREE.MeshStandardMaterial({ color: sky.cloud, roughness: 1, flatShading: true });
  for (let i = 0; i < 24; ++i) {
    const cloud = new THREE.Group();
    for (let k = 0; k < 5; ++k) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(8 + Math.random() * 8, 1), cloudMat);
      puff.position.set(k * 11 - 22 + Math.random() * 3, Math.random() * 3, Math.random() * 4);
      cloud.add(puff);
    }
    const a = (i / 24) * Math.PI * 2;
    cloud.position.set(Math.cos(a) * radius, 40 + Math.random() * 60, Math.sin(a) * radius);
    cloud.rotation.y = -a;
    clouds.add(cloud);
  }
  scene.add(clouds);
  return clouds;
}

// A big low-poly sea at height y, with rolling waves. With `emissive` it glows (lava);
// `speed` slows the waves down to a thick, lazy roll; `patches` [crust, hot] paints dark
// cooled crust and bright hot veins across it.
export class Water {
  constructor(scene, cx, cz, y, { amp = 0.6, color = 0x2fb7ff, emissive = 0x000000, glow = 0, speed = 1, patches = null } = {}) {
    const geo = new THREE.PlaneGeometry(1600, 1600, 120, 120);
    geo.rotateX(-Math.PI / 2);
    this.geo = geo;
    this.amp = amp;
    this.speed = speed;
    this.base = Float32Array.from(geo.attributes.position.array);
    if (patches) {
      const base = new THREE.Color(color), crust = new THREE.Color(patches[0]), hot = new THREE.Color(patches[1]), c = new THREE.Color();
      const cols = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < geo.attributes.position.count; ++i) {
        const x = this.base[i * 3] + cx, z = this.base[i * 3 + 2] + cz;
        const n = Math.sin(x * 0.05) * Math.cos(z * 0.045) + 0.5 * Math.sin((x + z) * 0.11) + 0.25 * Math.sin(x * 0.23 - z * 0.17);
        c.copy(base);
        if (n > 0.35) c.lerp(crust, Math.min(1, (n - 0.35) * 2.5));
        else if (n < -0.55) c.lerp(hot, Math.min(1, (-0.55 - n) * 3));
        c.toArray(cols, i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    this.mat = new THREE.MeshStandardMaterial({ color: patches ? 0xffffff : color, vertexColors: !!patches, emissive, emissiveIntensity: glow, roughness: glow ? 0.6 : 0.25, metalness: 0.1, flatShading: true });
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.position.set(cx, y, cz);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  update(t) {
    t *= this.speed;
    const pos = this.geo.attributes.position;
    for (let i = 0; i < pos.count; ++i) {
      const x = this.base[i * 3], z = this.base[i * 3 + 2];
      pos.array[i * 3 + 1] = (Math.sin(x * 0.06 + t * 1.2) + Math.cos(z * 0.08 + t * 0.9)) * this.amp;
    }
    pos.needsUpdate = true;
  }
}

// A text label on a round badge, as a sprite that always faces the camera.
export function labelSprite(text, { size = 1, bg = '#ffffff', fg = '#1d2a3a' } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.beginPath(); g.arc(128, 136, 104, 0, Math.PI * 2); g.fill();
  g.fillStyle = bg;
  g.beginPath(); g.arc(128, 128, 104, 0, Math.PI * 2); g.fill();
  g.lineWidth = 12; g.strokeStyle = fg; g.stroke();
  g.fillStyle = fg;
  g.font = `900 ${text.length > 1 ? 120 : 150}px "Trebuchet MS", "Arial Black", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 140);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(size, size, 1);
  return s;
}

// Outlined white text with no badge, as a sprite (titles over islands, notes over ships).
export function titleSprite(text, width = 8) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.font = '800 56px "Baloo 2", "Trebuchet MS", sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 12; g.strokeStyle = '#1d2a3a'; g.strokeText(text, 256, 52);
  g.fillStyle = '#ffffff'; g.fillText(text, 256, 52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(width, width * 96 / 512, 1);
  return s;
}

// Confetti (or spray, or smoke) that flies up and falls (smoke: low gravity, so it drifts up).
// Pooled: every bit shares one geometry and a material per colour, and dead bits are reused,
// so constant lava bubbles and smoke don't pile up new GPU buffers (that made the game stutter).
const BIT = new THREE.BoxGeometry(1, 1, 1 / 6);
export class Particles {
  constructor(scene, max = 500) {
    Object.assign(this, { scene, max, list: [], free: [], mats: new Map() });
  }
  mat(color) {
    let m = this.mats.get(color);
    if (!m) this.mats.set(color, (m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })));
    return m;
  }
  burst(at, count = 40, colors = [0xff4f8b, 0xffc93c, 0x4aa3ff, 0x7dff7d, 0xffffff], { speed = 12, up = 7, size = 0.3, life = 1.8, gravity = 18, jitter = 9 } = {}) {
    for (let i = 0; i < count; ++i) {
      // A free bit, else a new one, else (at the cap) the oldest one still flying.
      let p = this.free.pop();
      if (!p && this.list.length < this.max) {
        p = { m: new THREE.Mesh(BIT), v: new THREE.Vector3(), spin: new THREE.Vector3() };
        this.scene.add(p.m);
      }
      if (!p) p = this.list.shift();
      p.m.material = this.mat(colors[i % colors.length]);
      p.m.scale.setScalar(size);
      p.m.position.copy(at);
      p.m.visible = true;
      p.v.set((Math.random() - 0.5) * speed, up + Math.random() * jitter, (Math.random() - 0.5) * speed);
      p.spin.set(Math.random() * 9, Math.random() * 9, 0);
      p.life = life; p.gravity = gravity;
      this.list.push(p);
    }
  }
  update(dt) {
    let keep = 0;
    for (const p of this.list) {
      p.v.y -= p.gravity * dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.spin.x * dt; p.m.rotation.y += p.spin.y * dt;
      p.life -= dt;
      if (p.life > 0) this.list[keep++] = p;
      else { p.m.visible = false; this.free.push(p); }
    }
    this.list.length = keep;
  }
}
