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

// Class Photo: bubble sort, step by step, as the player walks it. The pseudocode on screen
// (`pass` here is its i, and `a` its list):
//
//   PROCEDURE bubbleSort(list)
//     n = length of list
//     FOR i = 0 TO n - 1 DO                       line 'outer'
//       swapped = FALSE                           line 'reset'
//       FOR j = 0 TO n - i - 2 DO                 line 'for'
//         IF list[j] > list[j + 1] THEN           line 'if'
//           SWAP list[j] AND list[j + 1]          line 'swap'
//           swapped = TRUE                        line 'flag'
//         END IF
//       END FOR
//       IF swapped == FALSE THEN                  line 'check'
//         BREAK // List is already sorted         line 'break'
//       END IF
//     END FOR
//     RETURN list                                 line 'return'
//   END PROCEDURE
//
// Standing on the pad between ducklings j and j+1 is the IF. Quacking there is the SWAP.
// Walking right past duckling j+1 is the inner FOR moving on. Walking off the end of the pass
// is the check: any swaps this pass and the outer FOR goes round again (walk back to the
// start), so even once the class is in order, one clean pass is needed to BREAK. Nothing is
// refused, but straying from bubble sort costs a heart: walking on past a pair that needed a
// swap, or swapping a pair bubble sort wouldn't. `line` is the pseudocode line that just ran,
// and pass (i), j and swapped are always bubble sort's own variables.
export const HEARTS = 3;
export class BubbleWalk {
  constructor(values, hearts = HEARTS) {
    this.a = [...values];
    this.n = values.length;
    this.final = [...values].sort((x, y) => x - y);
    this.hearts = hearts;
    this.pass = 0;
    this.j = 0;
    this.swapped = false;
    this.swaps = 0;
    this.comparisons = 0;
    this.back = false;       // walking back to the start for the next pass
    this.done = false;
    this.line = 'reset';     // the pseudocode line that just ran
    this.missed = null;      // the pair a heart was lost for walking past (only once each)
  }

  get end() { return this.n - 1 - this.pass; }   // this pass compares pairs j = 0 .. n − i − 2
  get sorted() { return this.a.every((v, i) => v === this.final[i]); }
  outOfOrder(j = this.j) { return this.a[j] > this.a[j + 1]; }

  // Standing on pad k (between ducklings k and k+1).
  at(k) {
    if (this.done) return [];
    if (this.back) {  // back at the start: the next pass begins
      if (k !== 0) return [];
      this.back = false;
      this.line = 'for';
      return [['start', this.pass]];
    }
    if (k === this.j) this.line = 'if';
    return [];
  }

  // Walked right past duckling i: from pair j, past duckling j+1, is the loop moving on.
  cross(i) {
    if (this.done || this.back || i !== this.j + 1) return [];
    if (this.outOfOrder()) {  // walked on past a pair that needed a swap
      const key = `${this.pass}:${this.j}`;
      if (this.missed === key) return [];
      this.missed = key;
      return [['missed', this.a[this.j], this.a[this.j + 1]], ...this.lose()];
    }
    this.comparisons++;
    this.j++;
    this.line = 'for';
    if (this.j < this.end) return [['next', this.j]];
    // The inner loop is over: IF swapped == FALSE THEN BREAK (i stays as it is).
    if (!this.swapped) { this.done = true; this.line = 'break'; return [['done', this.pass]]; }
    this.pass++;  // round the outer FOR again: i + 1, swapped = FALSE
    if (this.end < 1) { this.done = true; this.line = 'break'; return [['done', this.pass]]; }  // (its inner loop would be empty)
    this.swapped = false;
    this.j = 0;
    this.back = true;
    this.line = 'reset';
    return [['pass', this.pass]];
  }

  // Quacked on pad k: the ducklings either side swap. Bubble sort's own swap is free.
  quack(k) {
    if (this.done) return [];
    const [x, y] = [this.a[k], this.a[k + 1]], right = !this.back && k === this.j && x > y;
    [this.a[k], this.a[k + 1]] = [y, x];
    this.swaps++;
    if (right) {
      this.swapped = true;
      this.line = 'swap';
      return [['swap', x, y]];
    }
    return [['wrong', x, y, !this.back && k === this.j ? 'in-order' : 'not-pair'], ...this.lose()];
  }

  lose() {
    this.hearts = Math.max(0, this.hearts - 1);
    return this.hearts ? [] : [['hearts']];
  }
}

// How many pairs are out of order: the fewest neighbour swaps that sort the line.
export function inversions(values) {
  let n = 0;
  values.forEach((x, i) => { for (let k = i + 1; k < values.length; ++k) if (x > values[k]) n++; });
  return n;
}
