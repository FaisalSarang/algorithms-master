// Bubble Fleet's rules: bubble sort, one comparison at a time, and what the player's moves
// mean. No 3D here: ships are slots 0..n-1 in the line (0 at the back, n-1 at the front)
// and each ship's value is its number of guns. Returns events, like rules.js does.

// Two fixed fleets of seven. The demo needs two passes of swaps and one clean pass
// (15 comparisons). `pirateTime` is how many seconds until the pirates attack.
export const FLEETS = {
  demo: { name: 'Bubble Fleet: Demo', ships: [24, 8, 36, 16, 56, 72, 48], pirateTime: 180 },
  full: { name: 'Bubble Fleet: Full Battle', ships: [56, 16, 72, 36, 8, 48, 24], pirateTime: 330 },
};

// Class Photo: seven ducklings to line up shortest to tallest (heights in cm). The demo
// needs two passes of swaps and one clean pass (15 comparisons, 5 swaps).
export const PHOTOS = {
  demo: { name: 'Class Photo: Demo', kids: [120, 100, 130, 110, 150, 160, 140] },
  full: { name: 'Class Photo: Whole Class', kids: [150, 110, 160, 130, 100, 140, 120] },
};

// Where a battle line breaks: every place a ship has fewer guns than the one behind it.
export function breaks(values) {
  const out = [];
  for (let i = 1; i < values.length; ++i) if (values[i] < values[i - 1]) out.push(i);
  return out;
}

// Bubble sort with the early exit: compare a[j] with a[j+1], swap if out of order, move on.
// After each pass the biggest unsorted ship has bubbled to the end and is locked in.
export class BubbleSort {
  constructor(values) {
    this.a = [...values];
    this.n = values.length;
    this.pass = 0;            // 0-based
    this.j = 0;               // comparing slots j and j+1
    this.swapped = false;     // any swap this pass?
    this.done = this.n < 2;
    this.locked = new Set();  // slots in their final place
    this.comparisons = 0;
    this.swaps = 0;
  }

  get end() { return this.n - 1 - this.pass; }  // last slot this pass reaches
  outOfOrder() { return this.a[this.j] > this.a[this.j + 1]; }
  right() { return this.outOfOrder() ? 'swap' : 'keep'; }

  // Does one comparison. Throws if the action isn't what bubble sort does.
  step(action) {
    if (this.done) throw new Error('already sorted');
    if (action !== this.right()) throw new Error(`bubble sort would ${this.right()} here`);
    const events = [];
    if (action === 'swap') {
      [this.a[this.j], this.a[this.j + 1]] = [this.a[this.j + 1], this.a[this.j]];
      this.swaps++;
      this.swapped = true;
    }
    this.comparisons++;
    this.j++;
    if (this.j >= this.end) {
      this.locked.add(this.end);
      events.push(['locked', this.end, this.a[this.end]]);
      if (!this.swapped || this.end <= 1) {  // a clean pass (or one ship left): sorted
        for (let i = 0; i < this.end; ++i) this.locked.add(i);
        this.done = true;
        events.push(['done', !this.swapped]);
      } else {
        this.pass++;
        this.j = 0;
        this.swapped = false;
        events.push(['pass', this.pass]);
      }
    }
    return events;
  }

  // Why an action is wrong, in words.
  explain(action) {
    const x = this.a[this.j], y = this.a[this.j + 1];
    if (action === 'keep') return `${x} guns is more than ${y}, so these two are out of order. Bubble sort swaps them: take the helm, knock the ${y} out of its place and park in its berth.`;
    return `${x} guns is fewer than ${y}, so these two were already in order. Bubble sort leaves them alone and you jump across to the ${y}. Everyone back to their places!`;
  }

  // Comparisons for a full run, for estimates and tests.
  static count(values) {
    const s = new BubbleSort(values);
    while (!s.done) s.step(s.right());
    return { comparisons: s.comparisons, swaps: s.swaps, passes: s.pass + 1, sorted: s.a };
  }
}

// A run: turns the player's moves into bubble sort steps.
//   board(slot): the bean stands on a moored ship. Jumping from the compared ship to the one
//     ahead = keep.
//   rearranged(values): every berth is filled again, in a new order (values by berth).
//     The compared pair changing places = swap. Anything else is undone.
export class SortRun {
  constructor(fleet) {
    this.fleet = fleet;
    this.sort = new BubbleSort(fleet.ships);
    this.mistakes = 0;
    this.falls = 0;
    this.at = null;  // the slot the bean last stood on (null: on a ship out of line)
    this.backAt = 0; // the pass you've walked back to the start of
  }

  get lead() { return this.sort.j; }

  // Puts the bean somewhere without it counting as a move (respawns, ships out of line).
  placed(slot) { this.at = slot; if (slot === this.sort.j) this.backAt = this.sort.pass; }

  board(slot) {
    const s = this.sort, from = this.at;
    if (s.done || slot === from) return [];
    this.at = slot;
    // A pass just ended: you walk back to the start yourself, and nothing counts until you
    // get there (wander as you like on the way).
    if (this.backAt !== s.pass) {
      if (slot === s.j) this.backAt = s.pass;
      return [];
    }
    if (slot <= s.j) return [];  // on the compared ship, or wandering behind it
    if (from !== null && slot < from) return [];  // heading back: never a skip
    if (slot === s.j + 1 && from === s.j) {
      if (s.outOfOrder()) return this.wrong(s.explain('keep'));
      const [x, y] = [s.a[s.j], s.a[s.j + 1]];
      return [['kept', x, y], ...s.step('keep')];
    }
    return this.wrong(`Don't skip ahead: bubble sort compares neighbours in order. Ship ${s.a[s.j]} and ship ${s.a[s.j + 1]} are next.`);
  }

  // Class Photo: the player shoved the duckling in `slot` along to the right, past its
  // neighbour. Shoving the compared one when it's taller = swap.
  shove(slot) {
    const s = this.sort;
    if (s.done) return [];
    const [x, y] = [s.a[s.j], s.a[s.j + 1]];
    if (slot !== s.j) return this.wrong(`Only the pair in the spotlight is being compared: the ${x} cm and the ${y} cm duckling.`);
    if (!s.outOfOrder()) return this.wrong(`${x} cm is shorter than ${y} cm, so these two are already in order. Bubble sort leaves them be: walk on to the next spot.`);
    return [['swapped', x, y], ...s.step('swap')];
  }

  rearranged(values) {
    const s = this.sort;
    if (s.done || values.join() === s.a.join()) return [];
    const swapped = [...s.a];
    [swapped[s.j], swapped[s.j + 1]] = [swapped[s.j + 1], swapped[s.j]];
    const [x, y] = [s.a[s.j], s.a[s.j + 1]];
    if (values.join() !== swapped.join()) {
      return [...this.wrong(`That's not the pair being compared. Bubble sort only swaps neighbours, starting with the ${x} and the ${y}. Everyone back to their places!`), ['restore']];
    }
    if (!s.outOfOrder()) return [...this.wrong(s.explain('swap')), ['restore']];
    return [['swapped', x, y], ...s.step('swap')];
  }

  wrong(why) {
    this.mistakes++;
    return [['wrong', why]];
  }
}

// Class Photo's free play: the player swaps any neighbouring pair they like, in any order,
// and nothing is ever refused. Bubble sort only supplies the hint: the pair it would swap
// next, worked out from the line as it actually stands. It scans left to right from where
// it has got to, passing in-order pairs, and stops at the first pair with the taller one on
// the left. A pass ends at the sorted run on the right (the gold stars): those are in their
// final places. If the player messes up part they'd done, the stars just go out and bubble
// sort carries on.
// Swaps still aren't refused, but any swap that isn't bubble sort's next one costs a heart.
export const HEARTS = 3;
export class FreeSort {
  constructor(values, hearts = HEARTS) {
    this.hearts = hearts;
    this.a = [...values];
    this.n = values.length;
    this.final = [...values].sort((x, y) => x - y);
    this.swaps = 0;
    this.pass = 0;
    this.j = 0;
    this.minSwaps = inversions(values);  // what bubble sort needs: the fewest possible
    this.settle();
  }

  get sorted() { return this.a.every((v, i) => v === this.final[i]); }

  // Where the gold stars start: the right-hand run already in its final places.
  get starsFrom() {
    let k = this.n;
    while (k > 0 && this.a[k - 1] === this.final[k - 1]) k--;
    return k;
  }

  // The pair (left slot) bubble sort would swap next, or null when the line is sorted.
  hint() { return this.sorted ? null : this.j; }

  // Moves the scan on past pairs already in order, starting new passes as needed.
  settle() {
    if (this.sorted) return;
    for (let guard = 0; guard < this.n * this.n + 2; ++guard) {
      const end = this.starsFrom - 1;  // the last pair this pass looks at is (end - 1, end)
      if (this.j >= end) { this.pass++; this.j = 0; continue; }
      if (this.a[this.j] > this.a[this.j + 1]) return;
      this.j++;
    }
  }

  // The player swapped the ducklings in slots k and k + 1. Says what that was.
  swap(k) {
    const [x, y] = [this.a[k], this.a[k + 1]], hinted = k === this.hint();
    [this.a[k], this.a[k + 1]] = [y, x];
    this.swaps++;
    if (hinted) this.j++;  // bubble sort's own step: carry on with the taller one
    else this.hearts = Math.max(0, this.hearts - 1);  // not how bubble sort goes: lose a heart
    this.settle();
    return { x, y, hinted, fixed: x > y, sorted: this.sorted, heartLost: !hinted, hearts: this.hearts };
  }
}

// How many pairs are out of order: the fewest neighbour swaps that sort the line.
export function inversions(values) {
  let n = 0;
  values.forEach((x, i) => { for (let k = i + 1; k < values.length; ++k) if (x > values[k]) n++; });
  return n;
}
