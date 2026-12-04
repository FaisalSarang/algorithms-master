// Scoring, and the leaderboard. The leaderboard is behind a small async interface so a
// game server can replace it later (same methods, backed by fetch() instead of storage).

// Points: every island claimed is worth 1000, finishing fast earns a time bonus, and wrong
// bridges and falls cost you. Prim's always gives the same tree, so the race is about how
// cleanly and quickly you build it.
export const POINTS = { island: 1000, timeBonus: 9000, perSecond: 15, wrong: 400, fall: 100 };

export function score({ islands, seconds, mistakes, falls, finished }) {
  const timeBonus = finished ? Math.max(0, POINTS.timeBonus - Math.round(seconds * POINTS.perSecond)) : 0;
  const total = Math.max(0, islands * POINTS.island + timeBonus - mistakes * POINTS.wrong - falls * POINTS.fall);
  return { total, timeBonus };
}

// Bubble Fleet: every comparison made is worth 250, with the same time bonus and penalties.
export function sortScore({ comparisons, seconds, mistakes, falls, finished }) {
  const timeBonus = finished ? Math.max(0, POINTS.timeBonus - Math.round(seconds * POINTS.perSecond)) : 0;
  const total = Math.max(0, comparisons * 250 + timeBonus - mistakes * POINTS.wrong - falls * POINTS.fall);
  return { total, timeBonus };
}

// Class Photo: a perfect photo is worth 2000 plus the time bonus, minus 250 for every swap
// beyond the fewest possible (bubble sort's count). A ruined photo scores 100 for each
// duckling already standing in its final place.
export function photoScore({ perfect, seconds, swaps, minSwaps, inPlace }) {
  if (!perfect) return { total: inPlace * 100, timeBonus: 0 };
  const timeBonus = Math.max(0, POINTS.timeBonus - Math.round(seconds * POINTS.perSecond));
  return { total: Math.max(0, 2000 + timeBonus - 250 * Math.max(0, swaps - minSwaps)), timeBonus };
}

const KEY = 'prims-isles.leaderboard.v1';

// Kept in this browser for now. A server version would POST to submit and GET top.
export const leaderboard = {
  async top(level, n = 10) {
    return load().filter((e) => e.level === level).sort((a, b) => b.score - a.score || a.seconds - b.seconds).slice(0, n);
  },
  async submit(entry) {  // { level, name, score, seconds, mistakes, falls, at }
    const all = load();
    all.push({ ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` });
    try { localStorage.setItem(KEY, JSON.stringify(all.slice(-200))); } catch (e) { /* private mode */ }
    return all[all.length - 1].id;
  },
};

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; }
}
