// HTML overlay: the Prim's panel, the graph minimap, messages, and the intro / finish cards.
// toast() and showLeaderboard() are shared with the other games.
import { edgeName } from './graph.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';

export class Hud {
  constructor(level) {
    this.level = level;
    this.buildMinimap();
    $('level-name').textContent = level.title ?? level.name;
  }

  buildMinimap() {
    const svg = $('minimap'), xs = Object.values(this.level.nodes).map((p) => p[0]), zs = Object.values(this.level.nodes).map((p) => p[1]);
    const pad = 22, minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minZ = Math.min(...zs) - pad, maxZ = Math.max(...zs) + pad;
    svg.setAttribute('viewBox', `${minX} ${minZ} ${maxX - minX} ${maxZ - minZ}`);
    const k = (maxX - minX) / 80;  // the map's scale: sizes below were tuned for an 80-unit-wide map
    this.k = k;
    this.mapEdges = this.level.edges.map((e) => {
      const [a, b, w] = e, [ax, az] = this.level.nodes[a], [bx, bz] = this.level.nodes[b];
      const line = document.createElementNS(SVG, 'line');
      Object.entries({ x1: ax, y1: az, x2: bx, y2: bz }).forEach(([k, v]) => line.setAttribute(k, v));
      const label = document.createElementNS(SVG, 'text');
      label.setAttribute('x', (ax + bx) / 2); label.setAttribute('y', (az + bz) / 2 + 1.4 * k);
      label.setAttribute('font-size', 3.6 * k);
      label.setAttribute('class', 'w');
      label.textContent = w;
      svg.append(line, label);
      return { e, line, label };
    });
    this.mapNodes = Object.entries(this.level.nodes).map(([n, [x, z]]) => {
      const c = document.createElementNS(SVG, 'circle');
      c.setAttribute('cx', x); c.setAttribute('cy', z); c.setAttribute('r', 4.2 * k);
      const t = document.createElementNS(SVG, 'text');
      t.setAttribute('x', x); t.setAttribute('y', z + 1.6 * k); t.setAttribute('class', 'n');
      t.setAttribute('font-size', 4.4 * k);
      t.textContent = n;
      svg.append(c, t);
      return { n, c };
    });
    this.youDot = document.createElementNS(SVG, 'circle');
    this.youDot.setAttribute('r', 2.2 * this.k);
    this.youDot.setAttribute('class', 'you');
    svg.append(this.youDot);
  }

  // Redraws the panel and minimap from the algorithm's state.
  update(prim, hints, beanPos, points) {
    $('score').textContent = points.toLocaleString();
    const order = prim.order.join(', ');
    const frontier = prim.frontier().sort((a, b) => a[2] - b[2]);
    $('step').textContent = (prim.done ? 'Done!' : `Step ${prim.chosen.length + 1} of ${Object.keys(this.level.nodes).length - 1}`) + ` · ${this.level.title ?? this.level.name}`;
    $('tree').textContent = order;
    $('total').textContent = prim.total;
    $('chosen').textContent = prim.chosen.length ? prim.chosen.map((e) => `${edgeName(e)} (${e[2]})`).join(', ') : 'none yet';
    $('frontier').innerHTML = !hints ? '<i>hidden. Press H to show</i>'
      : frontier.length ? frontier.map((e) => `<span class="chip">${edgeName(e)} <b>${e[2]}</b></span>`).join(' ') : '—';
    for (const { e, line, label } of this.mapEdges) {
      const kind = prim.classify(e);
      line.setAttribute('class', kind === 'tree' ? 'tree' : hints && (kind === 'best' || kind === 'frontier') ? 'frontier' : '');
      label.setAttribute('class', 'w' + (kind === 'tree' ? ' tree' : ''));
    }
    for (const { n, c } of this.mapNodes) c.setAttribute('class', prim.inTree.has(n) ? 'in' : '');
    this.youDot.setAttribute('cx', beanPos.x);
    this.youDot.setAttribute('cy', beanPos.z);
  }

  toast(html, kind) { toast(html, kind); }
  showLeaderboard(rows, mine) { showLeaderboard(rows, mine); }

  show(id) { $(id).classList.add('open'); }
  hide(id) { $(id).classList.remove('open'); }

  finish(prim, run, seconds, points) {
    const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
    $('final-score').textContent = points.toLocaleString();
    $('final-total').textContent = prim.total;
    $('final-edges').textContent = prim.chosen.map((e) => `${edgeName(e)} (${e[2]})`).join(' → ');
    $('final-mistakes').textContent = run.mistakes;
    $('final-falls').textContent = run.falls;
    $('final-time').textContent = `${m}:${String(s).padStart(2, '0')}`;
    $('submit-row').hidden = false;
    $('board').hidden = true;
    this.show('finish');
  }
}

// The message card in the sidebar: the latest message stays until the next one.
export function toast(html, kind = 'info') {
  const el = $('toast');
  el.innerHTML = html;
  el.className = `panel ${kind}`;
  void el.offsetWidth;  // restart the pop animation
  el.classList.add('fresh');
}

export function showLeaderboard(rows, mine) {
  $('submit-row').hidden = true;
  const table = $('board');
  table.hidden = false;
  table.querySelector('tbody').innerHTML = rows.map((r, i) => {
    const t = `${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, '0')}`;
    return `<tr class="${r.id === mine ? 'mine' : ''}"><td>${i + 1}</td><td>${escapeHtml(r.name)}</td><td>${r.score.toLocaleString()}</td><td>${t}</td><td>${r.mistakes}</td></tr>`;
  }).join('');
}

const escapeHtml = (t) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
