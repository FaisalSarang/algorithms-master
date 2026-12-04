// The level as a weighted graph, and Prim's algorithm as the rules of play.
// Platforms are nodes, bridges are edges. No 3D code here, so it can be tested in Node.

// Levels. Positions are island centres on the ground plane (x, z) in metres; islands are
// 44 m across, with room for a crowd. Each graph is planar (no bridges cross) and every
// weight is different, so the minimum spanning tree is unique. Each island is an obstacle
// course (see courses.js).

// The demo: 6 islands, 5 steps, about 2-3 minutes. It keeps every lesson of the big map:
// the cheapest bridge is back at the start (A–B), a loop is refused (B–C, B–D), a tempting
// bridge isn't the cheapest (C–E 9 vs D–E 8), and the cheapest of all (E–F 1) only opens up
// at the very end.
export const DEMO = {
  name: 'Demo Isles',
  start: 'A',
  nodes: { A: [0, 0], B: [75, -55], C: [80, 50], D: [160, -5], E: [155, 110], F: [240, 40] },
  edges: [
    ['A', 'B', 4], ['A', 'C', 2], ['B', 'C', 6], ['B', 'D', 7], ['C', 'D', 3],
    ['C', 'E', 9], ['D', 'E', 8], ['D', 'F', 10], ['E', 'F', 1],
  ],
  courses: { A: 'warmup', C: 'bumpers', D: 'sweepers', B: 'moat', E: 'hammers', F: 'spiral' },
};

// The Grand Tour: 10 islands, 9 steps, for a longer session.
export const GRAND_TOUR = {
  name: 'Grand Tour',
  start: 'A',
  nodes: {
    A: [0, 0], B: [70, -60], C: [75, 55], D: [150, 0], E: [140, 120],
    F: [230, 60], G: [220, -90], H: [300, -20], I: [290, 140], J: [370, 60],
  },
  edges: [
    ['A', 'B', 5], ['A', 'C', 3], ['B', 'C', 9], ['B', 'D', 6], ['C', 'D', 4], ['C', 'E', 11],
    ['D', 'E', 8], ['D', 'F', 7], ['D', 'G', 12], ['B', 'G', 14], ['E', 'F', 2], ['F', 'G', 13],
    ['G', 'H', 10], ['F', 'H', 15], ['F', 'I', 16], ['E', 'I', 17], ['H', 'J', 1], ['I', 'J', 18],
  ],
  // The obstacle course on each island, roughly getting harder along the minimum spanning tree.
  courses: {
    A: 'warmup', C: 'moat', D: 'sweepers', B: 'bumpers', F: 'turntable',
    E: 'hammers', G: 'maze', H: 'windmills', J: 'shuttle', I: 'spiral',
  },
};

export const edgeName = ([a, b]) => `${a}–${b}`;

// The player's progress through Prim's algorithm.
export class Prim {
  constructor(level) {
    this.level = level;
    this.inTree = new Set([level.start]);
    this.order = [level.start];   // nodes in the order they joined
    this.chosen = [];             // edges in the order they were added
  }

  get done() { return this.inTree.size === Object.keys(this.level.nodes).length; }
  get total() { return this.chosen.reduce((s, e) => s + e[2], 0); }

  // Edges with exactly one end in the tree: the ones Prim's algorithm chooses from.
  frontier() {
    return this.level.edges.filter(([a, b]) => this.inTree.has(a) !== this.inTree.has(b));
  }

  cheapest() {
    const f = this.frontier();
    return f.length ? Math.min(...f.map((e) => e[2])) : null;
  }

  // What stepping onto this bridge means right now:
  //   tree     already chosen: safe to walk
  //   best     a cheapest edge leaving the tree: the right choice
  //   frontier leaves the tree, but something cheaper does too
  //   cycle    both ends are already in the tree: it would make a loop
  //   outside  neither end is in the tree yet
  classify(edge) {
    if (this.chosen.includes(edge)) return 'tree';
    const [a, b, w] = edge, ia = this.inTree.has(a), ib = this.inTree.has(b);
    if (ia && ib) return 'cycle';
    if (!ia && !ib) return 'outside';
    return w === this.cheapest() ? 'best' : 'frontier';
  }

  // Adds a best edge (and the new node at its far end). Returns the new node.
  choose(edge) {
    if (this.classify(edge) !== 'best') throw new Error(`${edgeName(edge)} is not a cheapest frontier edge`);
    const node = this.inTree.has(edge[0]) ? edge[1] : edge[0];
    this.inTree.add(node);
    this.order.push(node);
    this.chosen.push(edge);
    return node;
  }

  // Why a wrong step was wrong, in a sentence a player can learn from.
  explain(edge) {
    const kind = this.classify(edge), [a, b, w] = edge;
    if (kind === 'cycle') return `${a} and ${b} are both in your tree already. Crossing ${edgeName(edge)} would make a loop, and a spanning tree never has loops.`;
    if (kind === 'outside') return `Neither ${a} nor ${b} is in your tree yet. Prim's only grows the tree from platforms it already has.`;
    if (kind === 'frontier') {
      const best = this.frontier().filter((e) => e[2] === this.cheapest());
      return `${edgeName(edge)} costs ${w}, but ${best.map(edgeName).join(' or ')} costs ${best[0][2]}. Prim's always takes the cheapest bridge leaving the tree, wherever it is.`;
    }
    return '';
  }
}

// Reference solution: Prim's minimum spanning tree from the start node.
export function primMST(level) {
  const p = new Prim(level);
  while (!p.done) p.choose(p.frontier().find((e) => p.classify(e) === 'best'));
  return p;
}

export const LEVELS = { demo: DEMO, tour: GRAND_TOUR };
