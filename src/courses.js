// The obstacle course on each island. Coordinates are local to the island's centre;
// angles are in degrees, measured in the ground plane. Every course has a raised summit
// in the middle with the island's flag: reach it to claim the island for your tree.
// `spawn` is [distance from the centre, height]: a safe ring to respawn on, clear of every
// hazard (you appear on it on the side of the bridge you came in by).
// Islands are big (44 m across) so a crowd of players can run them at once; gaps you must
// jump are sized for one bean, though, and don't grow with the island.

export const ISLAND_R = 22;
const deg = (a) => (a * Math.PI) / 180;
const polar = (r, a) => [Math.cos(deg(a)) * r, Math.sin(deg(a)) * r];
const near = (a, b, within) => Math.abs(((a - b + 540) % 360) - 180) < within;

// Rings of hurdles to hop, leaving gaps where `skip` angles are.
function hurdleRings(c, radii, skip = [], skipWithin = 20) {
  radii.forEach((r, k) => {
    const n = Math.round((2 * Math.PI * r) / 5);  // one every ~5 m
    for (let i = 0; i < n; ++i) {
      const a = (i * 360) / n + (k % 2) * (180 / n);
      if (skip.some((s) => near(a, s, skipWithin))) continue;
      c.block(...polar(r, a), 3, 0.5, a + 90, 0.75, 'hurdle');
    }
  });
}

export const COURSES = {
  // Hurdles to hop and ramps up to a tall summit. Gentle: this is where you learn to move.
  warmup: {
    title: 'Warm-up',
    build(c) {
      c.floor();
      c.summit(4.5, 3);
      for (const a of [30, 150, 270]) c.ramp(...polar(8.2, a), 8, 4.5, a, 3, -3);
      hurdleRings(c, [9.5, 13.5, 17.5], [30, 150, 270]);
    },
    spawn: [1.6, 3],
  },

  // Bouncy pillars: touch one and it pushes you away.
  bumpers: {
    title: 'Bumper Garden',
    // Two loose rings of soft bumpers with wide gaps, and a clear runway straight in from
    // every bridge: a few bounces if you wander, never a wall.
    build(c) {
      c.floor();
      c.summit(4.5, 1.6);
      [[10, 4, 45], [16, 5, 0]].forEach(([r, n, off]) => {
        for (let i = 0; i < n; ++i) {
          const a = off + (i * 360) / n;
          if (c.offLane(a) > 24) c.bumper(...polar(r, a), 1.2, 2.4, 8);
        }
      });
    },
    spawn: [1.6, 1.6],
  },

  // A moat around the summit: hop across on stepping stones. Bumpers patrol the shore.
  moat: {
    title: 'Stepping Stones',
    build(c) {
      c.floor(10);  // the floor is only a ring: inside it is a pit down to the water
      c.summit(5, 1.5);
      for (let a = 0; a < 360; a += 45) {
        c.stone(...polar(8.5, a), 1.05, 0.5);
        c.stone(...polar(6.6, a + 14), 1.0, 0.5);
      }
      for (let a = 22; a < 360; a += 45) c.bumper(...polar(15, a), 1.1, 2.2);
      hurdleRings(c, [19], [], 0);
    },
    spawn: [1.6, 1.5],
  },

  // Three rings of low sweeper bars, turning alternate ways. Jump them!
  sweepers: {
    title: 'Sweeper Rings',
    build(c) {
      c.floor();
      c.summit(4.5, 1.6);
      for (const phase of [0, 180]) c.sweep(4.6, 9.4, 0.2, 0.95, 1.0, phase);
      for (const phase of [90, 270]) c.sweep(9.8, 15.4, 0.2, 0.95, -0.7, phase);
      for (const phase of [0, 120, 240]) c.sweep(15.8, 21.6, 0.2, 0.95, 0.5, phase);
    },
    spawn: [1.6, 1.6],
  },

  // Two walled rings, each with four gaps guarded by swinging hammers.
  hammers: {
    title: 'Hammer Lanes',
    build(c) {
      c.floor();
      c.summit(4.5, 1.6);
      [[10, 45, 0], [16.5, 0, 0.5]].forEach(([r, first, phaseOff]) => {
        const lanes = [0, 90, 180, 270].map((a) => a + first);
        const step = (2.3 / r) * (180 / Math.PI);  // wall pieces 2.3 m long
        for (let a = 0; a < 360; a += step) {
          if (lanes.some((l) => near(a, l, (3.6 / r) * (180 / Math.PI) + step / 2))) continue;
          c.block(...polar(r, a), 2.4, 0.7, a + 90, 2.6, 'wall');
        }
        lanes.forEach((a, i) => c.hammerGate(...polar(r, a), a, (i / 4 + phaseOff) % 1));
      });
    },
    spawn: [1.6, 1.6],
  },

  // The middle spins, carrying walls and bumpers; bumpers stand guard on the shore.
  turntable: {
    title: 'Turntable',
    build(c) {
      c.floor(14);
      c.summit(4.5, 1.6);
      const table = c.turntable(4.6, 14, 0.4);
      for (const a of [0, 90, 180, 270]) table.block(...polar(9.3, a), 7.5, 0.6, a, 2.6, 'wall');
      for (const a of [45, 135, 225, 315]) table.bumper(...polar(9.3, a), 1.1, 2.4);
      for (let a = 0; a < 360; a += 30) c.bumper(...polar(18, a), 1.0, 2.2);
    },
    spawn: [1.6, 1.6],
  },

  // A pit crossed by moving shuttles and narrow beams; a sweeper guards the summit.
  shuttle: {
    title: 'Shuttle Run',
    build(c) {
      c.floor(11);
      c.summit(5, 1.8);
      [0, 120, 240].forEach((a, i) => c.shuttle(polar(6.8, a), polar(9.2, a), 3.2, 0.45, 3.6, i / 3));
      for (const a of [60, 180, 300]) c.block(...polar(8, a), 6.6, 1.0, a, 0.4, 'beam');
      c.sweep(0.7, 5, 1.8 + 0.2, 1.8 + 0.95, 1.3, 0);
      c.sweep(11.4, 21.6, 0.2, 0.95, -0.6, 0);
    },
    spawn: [19, 0],  // the rim, between sweeps: the summit's sweeper makes it no place to land
  },

  // Concentric walls with gaps that never line up: find the way in. Bumpers block corridors.
  maze: {
    title: 'The Maze',
    build(c) {
      c.floor();
      c.summit(4.5, 1.6);
      [[8, [20, 200]], [12, [110, 290]], [16, [65, 245]], [20, [155, 335]]].forEach(([r, gaps]) => {
        const step = (2.4 / r) * (180 / Math.PI);
        for (let a = 0; a < 360; a += step) {
          if (gaps.some((g) => near(a, g, (2.4 / r) * (180 / Math.PI) + step / 2))) continue;
          c.block(...polar(r, a), 2.5, 0.7, a + 90, 2.6, 'wall');
        }
      });
      for (const [r, a] of [[10, 70], [10, 250], [14, 160], [14, 340], [18, 20], [18, 200]]) c.bumper(...polar(r, a), 0.9, 2.2);
    },
    spawn: [1.6, 1.6],
  },

  // Giant windmill sails sweep the island; slip between them. A low bar spins by the summit.
  windmills: {
    title: 'Windmills',
    build(c) {
      c.floor();
      c.summit(4.5, 1.6);
      c.windmill(4, 9, 21, -0.32);
      c.sweep(4.6, 8.4, 0.2, 0.95, 1.1, 45);
    },
    spawn: [1.6, 1.6],
  },

  // The finale: a big pit, and a spiral of rising pillars up to a high summit.
  spiral: {
    title: 'Spiral Climb',
    build(c) {
      c.floor(14);
      c.summit(3.6, 4.6);
      // Two spirals (from opposite sides of the shore) climbing to the summit.
      for (const start of [0, 180]) {
        for (let i = 0; i < 9; ++i) {
          const r = 12.4 - i * 0.95, a = start + i * 34, h = 0.4 + i * 0.5;
          c.stone(...polar(r, a), 1.7, h);  // wide stones: the gaps are a short hop, not a leap
        }
      }
      for (let a = 0; a < 360; a += 45) c.bumper(...polar(18, a), 1.0, 2.2, 8);
    },
    spawn: [1.6, 4.6],
  },
};
