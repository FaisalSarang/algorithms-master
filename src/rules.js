// The rules of a run: what happens when the bean stands on a bridge or an island.
// Knows nothing about 3D: a bridge is anything with { edge, a, b }; island ground is
// { island, summit }, where summit is the raised middle with the flag. Returns events.
import { Prim } from './graph.js';

export class Run {
  constructor(level) {
    this.level = level;
    this.prim = new Prim(level);
    this.mistakes = 0;
    this.falls = 0;
    this.lastTreeNode = level.start;   // where a fall respawns you
    this.currentBridge = null;
    this.selected = null;              // the right bridge, once you've stepped on it
    this.arrived = null;               // the new island you're running, before you claim it
  }

  // Call every frame with what the bean is standing on (null in the air).
  stand(surface) {
    if (!surface) return [];
    const prim = this.prim;
    if (surface.edge) {
      if (surface === this.currentBridge) return [];
      this.currentBridge = surface;
      const kind = prim.classify(surface.edge);
      if (kind === 'tree' || surface === this.selected) return [];
      if (kind === 'best') {
        this.selected = surface;
        return [['good-bridge', surface]];
      }
      this.mistakes++;
      let why = prim.explain(surface.edge);
      if (this.arrived && (surface.a === this.arrived || surface.b === this.arrived)) {
        why += ` Claim ${this.arrived}'s flag first: until then it isn't in your tree.`;
      }
      return [['wrong-bridge', surface, why]];
    }
    this.currentBridge = null;
    const node = surface.island;
    if (prim.inTree.has(node)) { this.lastTreeNode = node; return []; }
    const sel = this.selected;
    if (sel && (sel.a === node || sel.b === node)) {
      if (!surface.summit) {  // on the new island, running its course
        if (this.arrived === node) return [];
        this.arrived = node;
        return [['arrived', node]];
      }
      prim.choose(sel.edge);  // reached the flag: claimed
      this.selected = null;
      this.arrived = null;
      this.lastTreeNode = node;
      return [['joined', node, sel], ...(prim.done ? [['done']] : [])];
    }
    return [['respawn']];  // reached a new island some other way: not allowed
  }
}
