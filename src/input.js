// Keyboard, mouse, touch and gamepad controls, shared by every game: run, jump, glide, turn
// the camera, plus Q (quack), H (hints), R (respawn) and M (mute, with the speaker button).
import * as THREE from 'three';
import { sfx, unlock, isMuted, setMuted } from './sound.js';

// Gamepad buttons in the browser's standard mapping (an Xbox-style pad, such as an 8BitDo
// in X-input mode: A is the bottom button, B the right one).
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEAD = 0.18;  // stick dead zone
const deadzone = (v) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

// The first connected gamepad, read into plain numbers. `held` is the buttons down now,
// `down` the ones pressed since the last poll (none on the first poll, `prev` null, so a
// button still held from the page before doesn't count as a new press).
export function readPad(prev = null) {
  const gp = [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected);
  if (!gp) return null;
  const btn = (i) => !!gp.buttons[i]?.pressed, val = (i) => gp.buttons[i]?.value || 0;
  const held = new Set(gp.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0));
  return {
    lx: THREE.MathUtils.clamp(deadzone(gp.axes[0] || 0) + (btn(PAD.RIGHT) ? 1 : 0) - (btn(PAD.LEFT) ? 1 : 0), -1, 1),
    ly: THREE.MathUtils.clamp(deadzone(gp.axes[1] || 0) + (btn(PAD.DOWN) ? 1 : 0) - (btn(PAD.UP) ? 1 : 0), -1, 1),
    rx: deadzone(gp.axes[2] || 0), ry: deadzone(gp.axes[3] || 0),
    lt: val(PAD.LT), rt: val(PAD.RT),
    held, down: new Set(prev ? [...held].filter((i) => !prev.has(i)) : []),
  };
}

export class Controls {
  // on: { hint(), respawn(), quack(), key?(code) }: H / R / Q (or the touch buttons), and any
  // other key. Gamepad: left stick runs, right stick turns the camera, A jumps, B
  // glides, X quacks, RB toggles hints, Y respawns, Select sends key 'KeyB', and A or Start
  // presses the big button on an open card (PLAY, PLAY AGAIN).
  constructor(follow, canvas, on) {
    this.follow = follow;
    this.keys = new Set();
    this.jumpPressed = this.glidePressed = false;
    const keys = this.keys;
    addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      keys.add(e.code);
      if (e.code === 'Space') this.jumpPressed = true;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyF') this.glidePressed = true;
      unlock();
      if (e.code === 'KeyH') { on.hint(); sfx.click(); }
      if (e.code === 'KeyM') this.toggleMute();
      if (e.code === 'KeyR') on.respawn();
      if (e.code === 'KeyQ') on.quack();
      on.key?.(e.code);
    });
    addEventListener('keyup', (e) => keys.delete(e.code));
    addEventListener('blur', () => keys.clear());

    // Drag to turn the camera (mouse, or a finger on the game view).
    let drag = null;
    addEventListener('pointerdown', unlock);
    canvas.addEventListener('pointerdown', (e) => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      follow.yaw -= (e.clientX - drag.x) * 0.006;
      follow.pitch = THREE.MathUtils.clamp(follow.pitch + (e.clientY - drag.y) * 0.004, 0.15, 1.2);
      drag.x = e.clientX; drag.y = e.clientY;
    });
    canvas.addEventListener('pointerup', () => { drag = null; });

    // Touch: a joystick on the left, jump and glide buttons on the right.
    const stick = this.stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    const pad = document.getElementById('stick'), knob = document.getElementById('knob');
    const moveStick = (e) => {
      let dx = (e.clientX - stick.ox) / 50, dy = (e.clientY - stick.oy) / 50;
      const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      stick.x = dx; stick.y = dy;
      knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
    };
    pad.addEventListener('pointerdown', (e) => {
      stick.id = e.pointerId; const r = pad.getBoundingClientRect();
      stick.ox = r.left + r.width / 2; stick.oy = r.top + r.height / 2;
      pad.setPointerCapture(e.pointerId);
      moveStick(e);
    });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) moveStick(e); });
    const endStick = () => { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
    pad.addEventListener('pointerup', endStick);
    pad.addEventListener('pointercancel', endStick);
    const jump = document.getElementById('btn-jump');
    jump.addEventListener('pointerdown', (e) => { e.preventDefault(); this.jumpPressed = true; keys.add('TouchJump'); });
    jump.addEventListener('pointerup', () => keys.delete('TouchJump'));
    document.getElementById('btn-glide').addEventListener('pointerdown', (e) => { e.preventDefault(); this.glidePressed = true; });
    document.getElementById('btn-hint').addEventListener('click', () => { on.hint(); sfx.click(); });
    document.getElementById('btn-quack')?.addEventListener('pointerdown', (e) => { e.preventDefault(); on.quack(); });

    // Mute (M, or the speaker button); remembered between visits.
    this.muteBtn = document.getElementById('btn-mute');
    this.showMute();
    this.muteBtn.addEventListener('click', () => this.toggleMute());
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');

    // The gamepad is polled every frame on its own, so it works on the cards too.
    this.pad = null;
    this.on = on;
    const loop = () => { this.poll(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  poll() {
    const p = this.pad = readPad(this.pad ? this.pad.held : null), on = this.on;
    document.body.classList.toggle('pad', !!p);
    if (!p?.down.size) return;
    unlock();
    const card = document.querySelector('.card.open button.big');
    if (card && (p.down.has(PAD.A) || p.down.has(PAD.START))) { card.click(); return; }
    if (p.down.has(PAD.A)) this.jumpPressed = true;
    if (p.down.has(PAD.B)) this.glidePressed = true;
    if (p.down.has(PAD.X)) on.quack();
    if (p.down.has(PAD.RB)) { on.hint(); sfx.click(); }
    if (p.down.has(PAD.Y)) on.respawn();
    if (p.down.has(PAD.SELECT)) on.key?.('KeyB');
  }

  toggleMute() { setMuted(!isMuted()); this.showMute(); sfx.click(); }
  showMute() {
    this.muteBtn.textContent = isMuted() ? '🔇' : '🔊';
    this.muteBtn.setAttribute('aria-label', isMuted() ? 'Sound off' : 'Sound on');
  }

  // The raw stick: x is right (+) / left, y is forward (+) / back. For steering a vehicle
  // (on a gamepad the triggers work as throttle too: RT ahead, LT astern).
  axes() {
    const k = (...codes) => codes.some((c) => this.keys.has(c)), p = this.pad;
    return {
      x: THREE.MathUtils.clamp((k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0) + this.stick.x + (p?.lx || 0), -1, 1),
      y: THREE.MathUtils.clamp((k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0) - this.stick.y - (p?.ly || 0) + (p ? p.rt - p.lt : 0), -1, 1),
    };
  }

  // This frame's input: move is a world-space direction on the ground (length <= 1),
  // relative to the camera. Z/C (or the right stick) turn the camera.
  read() {
    const k = (...codes) => codes.some((c) => this.keys.has(c)), follow = this.follow, p = this.pad;
    const fx = (k('KeyD', 'ArrowRight') ? 1 : 0) - (k('KeyA', 'ArrowLeft') ? 1 : 0) + this.stick.x + (p?.lx || 0);
    const fy = (k('KeyW', 'ArrowUp') ? 1 : 0) - (k('KeyS', 'ArrowDown') ? 1 : 0) - this.stick.y - (p?.ly || 0);
    if (k('KeyZ')) follow.yaw += 0.04;
    if (k('KeyC')) follow.yaw -= 0.04;
    if (p) {
      follow.yaw -= p.rx * 0.05;
      follow.pitch = THREE.MathUtils.clamp(follow.pitch + p.ry * 0.03, 0.15, 1.2);
    }
    const f = follow.forward(), r = new THREE.Vector2(-f.y, f.x);
    const move = new THREE.Vector2(f.x * fy + r.x * fx, f.y * fy + r.y * fx);
    if (move.length() > 1) move.normalize();
    const input = { move, jump: k('Space', 'TouchJump') || !!p?.held.has(PAD.A), jumpPressed: this.jumpPressed, glidePressed: this.glidePressed };
    this.jumpPressed = this.glidePressed = false;
    return input;
  }

  static idle() { return { move: new THREE.Vector2(), jump: false, jumpPressed: false, glidePressed: false }; }
}
