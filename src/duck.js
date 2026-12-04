// A cartoon duck built from simple shapes: the player, and the ducklings in Class Photo.
// Only looks here (no physics): the caller moves `root`, and calls pose() every frame.
import * as THREE from 'three';

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...extra });
const ORANGE = 0xff9a1f;

// opts: { body: colour, crown: bool }. About 2.1 m tall at scale 1, facing +z.
export function makeDuck({ body = 0xffd23c, crown = false } = {}) {
  const bodyMat = std(body), orange = std(ORANGE, { roughness: 0.4 }), white = std(0xffffff, { roughness: 0.3 });
  const black = std(0x111111, { roughness: 0.2 });
  const root = new THREE.Group(), tilt = new THREE.Group();
  root.add(tilt);

  // Body: an egg leaning forward a little, with a perky tail.
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.75, 24, 18), bodyMat);
  torso.scale.set(1, 0.82, 1.2);
  torso.position.y = 0.95;
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.6, 12), bodyMat);
  tail.position.set(0, 1.2, -0.92);
  tail.rotation.x = -2.2;

  // Head on top, with eyes, brows (for grumpy faces) and a beak that opens.
  const head = new THREE.Group();
  head.position.set(0, 1.62, 0.42);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.48, 22, 16), bodyMat);
  skull.position.y = 0.12;
  head.add(skull);
  const eyes = [], brows = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.2, 0.24, 0.38);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), white);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), black);
    pupil.position.z = 0.08;
    eye.add(ball, pupil);
    head.add(eye);
    eyes.push(eye);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.05), black);
    brow.position.set(side * 0.2, 0.42, 0.45);
    brow.rotation.z = side * -0.45;
    brow.visible = false;
    head.add(brow);
    brows.push(brow);
  }
  const beakTop = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.11, 0.42), orange);
  beakTop.position.set(0, 0.04, 0.52);
  const jaw = new THREE.Group();  // the lower beak, hinged at the back
  jaw.position.set(0, -0.02, 0.36);
  const beakLow = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.36), orange);
  beakLow.position.set(0, -0.02, 0.16);
  jaw.add(beakLow);
  head.add(beakTop, jaw);

  // Wings, hinged at the shoulder so they can flap.
  const wings = [-1, 1].map((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.66, 1.2, -0.05);
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), bodyMat);
    wing.scale.set(0.22, 0.55, 0.95);
    wing.position.set(side * 0.06, -0.22, 0);
    pivot.add(wing);
    pivot.userData.side = side;
    return pivot;
  });

  // Legs and big webbed feet.
  const feet = [-1, 1].map((side) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.3, 0, 0.05);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 8), orange);
    shin.position.y = 0.24;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.5), orange);
    foot.position.set(0, 0.04, 0.14);
    leg.add(shin, foot);
    return leg;
  });

  tilt.add(torso, tail, head, ...wings, ...feet);
  if (crown) {  // you're the royal duck: easy to spot in a crowd
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.32, 5), std(0xffd23c, { metalness: 0.3, roughness: 0.3, emissive: 0x332200 }));
    c.position.set(0, 0.7, -0.02);
    head.add(c);
  }
  tilt.traverse((m) => { if (m.isMesh) m.castShadow = true; });

  return {
    root, tilt, head, jaw, wings, feet, eyes, brows, bodyMat,
    // mood: 'happy' | 'grumpy' | 'blink'
    setMood(mood) {
      for (const b of brows) b.visible = mood === 'grumpy';
      for (const e of eyes) e.scale.y = mood === 'blink' ? 0.15 : mood === 'grumpy' ? 0.6 : 1;
    },
    // walk: stride phase (radians); stride 0..1 how fast; air: off the ground;
    // quack 0..1 (beak open), flap: extra wing flapping.
    pose({ walk = 0, stride = 0, air = false, quack = 0, flap = 0, t = 0 }) {
      feet.forEach((leg, i) => {
        const s = Math.sin(walk + i * Math.PI);
        // Each foot swings forward and lifts, then plants flat: one step per half cycle.
        leg.position.z = 0.05 + s * 0.28 * stride;
        leg.position.y = Math.max(0, s) * 0.16 * stride;
        leg.rotation.x = air ? 0.5 : -s * 0.3 * stride;
      });
      const waddle = Math.sin(walk) * stride;
      tilt.rotation.z = waddle * 0.16;  // the duck waddle: rock from foot to foot
      head.rotation.z = -waddle * 0.1;
      head.position.y = 1.62 + Math.abs(Math.cos(walk)) * 0.05 * stride + quack * 0.08;
      jaw.rotation.x = quack * 0.6;
      for (const w of wings) {
        const beat = air || flap ? Math.sin(t * 22) * 0.6 + 0.7 : 0.1 + Math.abs(waddle) * 0.15;
        w.rotation.z = w.userData.side * beat;
      }
    },
  };
}
