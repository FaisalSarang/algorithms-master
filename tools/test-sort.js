// Checks Bubble Fleet's rules. Usage: node tools/test-sort.js
import { FLEETS, PHOTOS, BubbleSort, SortRun, BubbleWalk, HEARTS, inversions, breaks } from '../src/sort.js';

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? `  (${extra})` : ''}`);
  if (!ok) failures++;
};

// Every fleet: distinct values, seven ships, sorts to ascending order.
for (const [key, fleet] of Object.entries(FLEETS)) {
  const tag = `[${key}]`, c = BubbleSort.count(fleet.ships);
  console.log(`  ${tag} ${c.comparisons} comparisons, ${c.swaps} swaps, ${c.passes} passes`);
  check(`${tag} seven ships`, fleet.ships.length === 7);
  check(`${tag} pirates give enough time`, fleet.pirateTime >= c.comparisons * 8, `${fleet.pirateTime}s`);
  check(`${tag} gun counts are distinct`, new Set(fleet.ships).size === fleet.ships.length);
  check(`${tag} ends sorted`, c.sorted.join() === [...fleet.ships].sort((a, b) => a - b).join());
  check(`${tag} starts unsorted`, fleet.ships.join() !== c.sorted.join());
  // Bubble sort's swaps are exactly the inversions.
  let inv = 0;
  fleet.ships.forEach((x, i) => fleet.ships.forEach((y, k) => { if (i < k && x > y) inv++; }));
  check(`${tag} swaps = inversions`, c.swaps === inv, `${inv}`);
}

// The demo is short: two passes with swaps, then a clean pass that stops early.
{
  const c = BubbleSort.count(FLEETS.demo.ships);
  check('[demo] 15 comparisons in 3 passes', c.comparisons === 15 && c.passes === 3, `${c.comparisons} in ${c.passes}`);
}

// Bubble sort refuses the wrong action, and explains it.
{
  const s = new BubbleSort([24, 8, 36]);
  let threw = false;
  try { s.step('keep'); } catch (e) { threw = true; }
  check('keeping an out-of-order pair throws', threw);
  check('explanation names both ships', /24 guns is more than 8/.test(s.explain('keep')));
  s.step('swap');
  check('the swap happens', s.a.join() === '8,24,36');
  check('explain swap on an in-order pair', /already in order/.test(s.explain('swap')));
}

// A sorted fleet is done after one clean pass.
{
  const s = new BubbleSort([1, 2, 3, 4]);
  const ev = [s.step('keep'), s.step('keep'), s.step('keep')].flat();
  check('sorted input: done after one pass', s.done && s.pass === 0 && ev.some((e) => e[0] === 'done' && e[1] === true));
  check('all slots locked when done', s.locked.size === 4);
}

// The worst case runs every pass and locks the last two together.
{
  const c = BubbleSort.count([4, 3, 2, 1]);
  check('reversed: 6 comparisons, 6 swaps', c.comparisons === 6 && c.swaps === 6, `${c.comparisons}/${c.swaps}`);
}

// Where a battle line breaks.
check('a sorted line has no breaks', breaks([1, 2, 3]).length === 0);
check('breaks are where a ship has fewer guns than the one behind', breaks([24, 8, 36, 16]).join() === '1,3');

// A full demo run through the player's moves, with mistakes.
{
  const run = new SortRun(FLEETS.demo), s = run.sort;
  const swapAt = (a, i) => { const b = [...a]; [b[i], b[i + 1]] = [b[i + 1], b[i]]; return b; };
  run.placed(0);
  let ev = run.board(1);  // 24 > 8: jumping across is wrong
  check('jumping past an out-of-order pair is a mistake', ev[0][0] === 'wrong' && run.mistakes === 1);
  run.placed(0);
  ev = run.rearranged(swapAt(s.a, 0));
  check('swapping the out-of-order pair is a swap', ev[0][0] === 'swapped' && s.a[0] === 8 && s.j === 1);
  check('an unchanged line is no move', run.rearranged([...s.a]).length === 0);
  run.placed(1);  // the bean rode its ship into slot 1
  ev = run.rearranged(swapAt(s.a, 1));  // 24 < 36: in order
  check('swapping an in-order pair is undone', ev[0][0] === 'wrong' && ev[1][0] === 'restore' && run.mistakes === 2 && s.a[1] === 24);
  ev = run.rearranged(swapAt(s.a, 4));
  check('swapping some other pair is undone', ev[0][0] === 'wrong' && ev[1][0] === 'restore' && /not the pair/.test(ev[0][1]));
  ev = run.board(2);
  check('jumping across an in-order pair is a keep', ev[0][0] === 'kept' && s.j === 2);
  ev = run.board(4);
  check('skipping a ship is a mistake', ev[0][0] === 'wrong' && run.mistakes === 4);
  run.placed(2);
  check('wandering back is fine', run.board(1).length === 0 && run.board(2).length === 0);
  // Play the rest correctly, the way the bean would.
  const kinds = [];
  while (!s.done) {
    const j = s.j;
    run.placed(j);
    const step = s.outOfOrder() ? run.rearranged(swapAt(s.a, j)) : run.board(j + 1);
    kinds.push(...step.map((e) => e[0]));
  }
  check('the run finishes', kinds.includes('done') && s.a.join() === '8,16,24,36,48,56,72');
  check('two new passes start', kinds.filter((k) => k === 'pass').length === 2);
  check('it ends on a clean pass', kinds.filter((k) => k === 'locked').length === 3);
  check('mistakes counted', run.mistakes === 4);
  check('moves after the end do nothing', run.board(5).length === 0 && run.rearranged([1, 2, 3, 4, 5, 6, 7]).length === 0);
}

// Class Photo: shoving swaps, walking on keeps.
for (const [key, photo] of Object.entries(PHOTOS)) {
  const c = BubbleSort.count(photo.kids);
  check(`[photo ${key}] seven distinct heights`, photo.kids.length === 7 && new Set(photo.kids).size === 7);
  check(`[photo ${key}] sorts shortest to tallest`, c.sorted.join() === [...photo.kids].sort((a, b) => a - b).join(), `${c.comparisons} comparisons, ${c.swaps} swaps`);
}
// After a pass you walk back to the first spot yourself, over the spots in between.
{
  const run = new SortRun({ ships: [3, 1, 2, 4] }), s = run.sort;
  run.placed(0);
  run.shove(0); run.placed(1);   // 3 > 1: swap
  run.shove(1); run.placed(2);    // 3 > 2: swap
  const end = run.board(3);       // 3 < 4: keep, and the pass ends
  check('[walk back] the pass ends with you at the far end', end.some((e) => e[0] === 'pass') && s.j === 0 && run.at === 3);
  const back = [run.board(2), run.board(1), run.board(0)].flat();
  check('[walk back] walking back over the spots is free', back.length === 0 && run.mistakes === 0);
  const on = run.board(1);
  check('[walk back] then the next pass carries on from the first spot', on[0][0] === 'kept' && s.j === 1);
}
{
  const run = new SortRun({ ships: [3, 1, 2, 4] }), s = run.sort;
  run.placed(0); run.shove(0); run.placed(1); run.shove(1); run.placed(2); run.board(3);  // pass 1 done
  const wander = [run.board(2), run.board(1), run.board(2), run.board(3)].flat();  // back, then right again
  check('[walk back] after a pass, nothing counts until you reach the first spot', wander.length === 0 && run.mistakes === 0);
  run.board(2); run.board(1); run.board(0);
  check('[walk back] once back at the first spot, the next pass counts', run.board(1)[0][0] === 'kept');
}
{
  const run = new SortRun({ ships: [3, 1, 4, 2] }), s = run.sort;
  run.placed(0); run.shove(0); run.placed(1); run.board(2); run.shove(2);  // pass 1 ends with a swap, you on spot 2
  const ev = run.board(3);  // a step to the right before turning back
  check('[walk back] a step right after a pass ending in a swap is not a mistake', ev.length === 0 && run.mistakes === 0 && s.pass === 1);
}
{
  const run = new SortRun({ ships: PHOTOS.demo.kids }), s = run.sort;
  run.placed(0);
  let ev = run.board(1);
  check('[photo] walking on past a taller duckling is a mistake', ev[0][0] === 'wrong');
  run.placed(0);
  ev = run.shove(2);
  check('[photo] shoving a duckling outside the spotlight is a mistake', ev[0][0] === 'wrong' && /spotlight/.test(ev[0][1]));
  ev = run.shove(0);
  check('[photo] shoving the taller one swaps them', ev[0][0] === 'swapped' && s.a[0] === 100 && s.a[1] === 120 && s.j === 1);
  ev = run.shove(1);
  check('[photo] shoving an in-order pair is a mistake', ev[0][0] === 'wrong' && /already in order/.test(ev[0][1]) && s.a[1] === 120);
  const kinds = [];
  while (!s.done) {
    const j = s.j;
    run.placed(j);
    kinds.push(...(s.outOfOrder() ? run.shove(j) : run.board(j + 1)).map((e) => e[0]));
  }
  check('[photo] the class ends up in order', kinds.includes('done') && s.a.join() === '100,110,120,130,140,150,160');
}

// Class Photo: bubble sort walked step by step. at(k) = stand on pad k (the if), quack(k) = swap,
// cross(i) = walk right past duckling i (the for moving on).
const walkBubble = (w, slip = () => {}) => {
  const kinds = [];
  for (let guard = 0; !w.done && w.hearts && guard < 500; ++guard) {
    if (w.back) { kinds.push(...w.at(0).map((e) => e[0])); continue; }
    w.at(w.j);
    slip(w);
    if (w.outOfOrder()) kinds.push(...w.quack(w.j).map((e) => e[0]));
    kinds.push(...w.cross(w.j + 1).map((e) => e[0]));
  }
  return kinds;
};
{
  const w = new BubbleWalk(PHOTOS.demo.kids), b = BubbleSort.count(PHOTOS.demo.kids), kinds = walkBubble(w);
  check('[walk] walking bubble sort sorts the class and keeps every heart', w.done && w.sorted && w.hearts === HEARTS);
  check('[walk] same swaps and comparisons as bubble sort', w.swaps === b.swaps && w.comparisons === b.comparisons, `${w.swaps} swaps, ${w.comparisons} comparisons`);
  check('[walk] it ends with one clean pass, after the class is already in order', kinds.filter((k) => k === 'pass').length === 2 && w.pass === 2 && !w.swapped && w.line === 'break');
}
{
  // In order already after the last swap: still not done until a pass with no swaps.
  const w = new BubbleWalk([2, 1, 3]);
  w.at(0); w.quack(0);
  check('[walk] in order is not yet done', w.sorted && !w.done);
  w.cross(1); w.at(1); const ev = w.cross(2);
  check('[walk] a pass with swaps goes round again', ev[0][0] === 'pass' && w.back && w.j === 0 && !w.swapped && w.line === 'reset');
  check('[walk] pads count for nothing until you are back at the start', w.at(1).length === 0 && w.back);
  w.at(0);
  check('[walk] back at the start, the next pass begins', !w.back && w.line === 'for');
  const end = w.cross(1);
  check('[walk] the clean pass proves it: BREAK, with i left as it is', end[0][0] === 'done' && w.done && w.pass === 1);
}
{
  const w = new BubbleWalk([3, 1, 2]);
  w.at(0);
  const missed = w.cross(1);
  check('[walk] walking on past an out-of-order pair costs a heart and the loop does not move on', missed[0][0] === 'missed' && w.hearts === HEARTS - 1 && w.j === 0);
  check('[walk] ...only once for the same pair', w.cross(1).length === 0 && w.hearts === HEARTS - 1);
  const wrong = w.quack(1);
  check('[walk] swapping a pair that is not the one being compared costs a heart (and still happens)', wrong[0][0] === 'wrong' && wrong[0][3] === 'not-pair' && w.a.join() === '3,2,1' && w.hearts === HEARTS - 2);
  w.quack(0);  // bubble sort's own swap: free
  const inOrder = w.quack(0);
  check('[walk] swapping an in-order pair costs a heart', inOrder[0][3] === 'in-order' && w.hearts === 0 && inOrder.some((e) => e[0] === 'hearts'));
  check('[walk] hearts never go below zero', (w.quack(1), w.hearts === 0));
}
{
  const w = new BubbleWalk(PHOTOS.full.kids), b = BubbleSort.count(PHOTOS.full.kids);
  walkBubble(w);
  check('[walk] the whole class too', w.done && w.sorted && w.comparisons === b.comparisons && w.swaps === b.swaps);
}

console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
