# Algorithms Master

**Play it online: https://faisalsarang.github.io/algorithms-master/** (any modern browser, keyboard, touch or controller).

Stumble Guys–style party platformers that teach algorithms, starring a duck (with a little crown, and a quack button). The menu (`index.html`) leads to each game:

- **Prim's Isles** (`prims.html`): learn **Prim's minimum spanning tree algorithm**. Islands are nodes floating over a sea of lava, and each one is an obstacle course. Bridges are weighted edges. Grow your tree by crossing the cheapest bridge that leaves it, then running that island's course to the flag on its summit. Pick the wrong bridge and it collapses under you, and the game explains why.
- **Class Photo** (`photo.html`): learn **bubble sort**. It's photo day at Duckpond School, and seven ducklings must line up shortest to tallest. Walk along the row comparing neighbours, shove the taller one along when a pair is out of order, and see if the photo comes out perfect.
- *Bubble Fleet* (`bubble.html`), the earlier bubble sort game with ships, is no longer on the menu. Its files are still in the folder and it still runs if you open it.

## Deploying

The site is hosted on GitHub Pages from the `main` branch of [FaisalSarang/algorithms-master](https://github.com/FaisalSarang/algorithms-master). There's no build step: push to `main` and the live site updates within a minute or two.

```bash
git add -A
git commit -m "Describe the change"
git push
```

## Run it locally

The game uses JavaScript modules, so it needs a local server (opening `index.html` from disk won't work):

```bash
python tools/serve.py
```

Then open http://localhost:8123 for the menu. Three.js loads from a CDN, so you need an internet connection.

## Controls

**Keyboard and mouse:** WASD or arrows run · Space jumps · Shift glides · **Q quacks** · drag (or Z/C) turns the camera · H toggles hints · R respawns · M mutes. In Class Photo, B takes the photo.

**Controller** (any pad the browser sees with the standard mapping, such as an 8BitDo Ultimate 2C in X-input mode):

| Control | What it does |
|---|---|
| Left stick (or d-pad) | Run |
| Right stick | Turn the camera |
| A | Jump; on the start and finish cards, PLAY |
| B | Glide |
| X | Quack! |
| RB | Hints on or off |
| Y | Respawn |
| Start | PLAY on the cards |
| Select | Class Photo: take the photo |

On the menu, left/right picks a game and A plays it. Browsers only report a controller after you press one of its buttons on the page. The sidebar switches to the controller hints once one is connected.

**Phones:** the joystick and buttons (including QUACK) appear on screen.

## The duck

You play a duck: it waddles from foot to foot, flaps its wings in the air, and wears a crown so you can spot yourself in a crowd. Footsteps sound as each webbed foot plants, a soft pat on islands and paving and a hollow knock on bridges and decks. Quack (Q, X on a controller) and your duck opens its beak, flaps, and shouts "QUACK!". In multiplayer this would be the obvious way to say hello. The quack is synthesized, unless there's a recording at `assets/quack.mp3`: then that plays instead (a little higher or lower each time, so it never sounds canned).

**Glide** (Shift, B on a controller): the duck flaps its wings and hovers, sinking slowly for about 1.6 s while you steer. From the ground it starts with a little hop (about 1 m); mid-jump it adds a little lift. One glide per jump: land to get it back.

## Lava (Prim's Isles)

The islands float over a slow, glowing sea of lava, with dark crust and hot veins and the odd bubble. Falling in sizzles and sends you back to your last checkpoint, as before. Now and then a **molten rock** erupts from the lava beside a bridge and lands on its deck:
- a red ring shows where it will land and fills in as it comes down (1.8 s)
- if you're in the ring when it lands, you're knocked up and away, often over the fence and into the lava
- each bridge rolls for a rock every 6.5–9.5 s, and about two in three rolls erupt
- the rocks run on the world clock, so in multiplayer every player would see the same ones

## Prim's Isles: how it teaches Prim's

- Your tree starts as island **A** (green). Bridges leaving it glow blue while hints are on.
- **The cheapest bridge leaving the tree** turns green when you step on it. Cross it, run the island's course and touch the flag on its summit: the island joins your tree.
- **A more expensive bridge** cracks, and the message names the cheaper one.
- **A bridge between two green islands** cracks too, because it would make a loop.
- On most maps, the cheapest bridge is once (rarely twice) back at an island you've already claimed rather than next to you, and cheap bridges can stay out of reach until the island before them is in your tree.
- Leaving a new island before you claim its flag counts as a mistake: it isn't in your tree yet.
- The sidebar on the right shows your tree, its total cost, the bridges leaving it, a map of the graph and the latest message. Nothing covers the game.

## Prim's Isles maps

**Every game is a new random map** (`src/mapgen.js`): new island positions, new bridges and new costs. The map number shows in the sidebar and the address bar. `prims.html?seed=N` replays map N, so you can share a good one, and a server could hand every player the same map. PLAY A NEW MAP on the finish card rolls another one; "Play this map again" replays the same one.

- **Demo Isles** (the default, about 2–3 minutes): 6 islands, 7–8 bridges, 5 steps.
- **Grand Tour** (`?level=tour`, about 7 minutes): 10 islands, 11–16 bridges, 9 steps.

Every map is checked before it's used:
- islands are well apart
- no bridge passes over another island or crosses another bridge
- bridges leave each island at clearly different angles
- every cost is different, so there's exactly one right answer
- there are always a few extra bridges that would make loops, to tempt you
- **little backtracking:** after you claim an island, the next cheapest bridge almost always leaves from that same island. At most once in a Demo (twice in a Grand Tour) it leaves from somewhere else, and then only one island back: the "the cheapest bridge isn't always next to you" lesson, without the long walks.

The start island is always the Warm-up course, and the last island you claim is the Spiral Climb finale. The rest are shuffled. Bridge fences are waist-high: walking can't take you off a bridge, but jumping over the rail on purpose drops you in the lava. Mistakes cost little time: a wrong bridge puts you back at the end you stepped on from, half a second after it cracks. A fall returns you to the nearest checkpoint: the bridge mouth you last walked through, or your last summit.

The two hand-made maps the game used to have (`DEMO` and `GRAND_TOUR` in `src/graph.js`) are kept as fixed test cases for the rules.

| Course | What's on it |
|---|---|
| Warm-up (always the start) | Hurdle rings, and ramps up to a tall summit |
| Bumper Garden | Two loose rings of soft, bouncy pillars, with a clear run in from every bridge |
| Stepping Stones | A moat crossed on stones; bumpers on the shore |
| Sweeper Rings | Three rings of low bars, turning alternate ways |
| Hammer Lanes | Two walled rings, eight swinging hammers in the gaps |
| Turntable (Grand Tour) | A spinning floor with walls and bumpers; bumpers on the shore |
| The Maze (Grand Tour) | Four concentric walls whose gaps never line up |
| Windmills (Grand Tour) | Giant sails sweeping the whole island |
| Shuttle Run (Grand Tour) | Moving shuttles and narrow beams over a pit; sweepers on the summit and the shore |
| Spiral Climb (always the last island) | Two spirals of wide, rising stepping stones over a pit (short hops), up to a high summit |

## Prim's Isles score

1000 per island claimed, plus a time bonus on finishing (9000 − 15 per second), minus 400 per wrong bridge and 100 per fall. Prim's always builds the same tree, so the competition is about building it quickly and without mistakes. Scores go on a leaderboard (kept in the browser for now).

## Class Photo

Seven ducklings stand in a row in front of a height chart, each with its height on a sign. The photographer wants them from shortest on the left to tallest on the right, as seen from the camera.

**Quack to swap.** Between each pair of neighbours there's a ⇄ pad. Stand on one and quack (Q, X on a controller), and those two ducklings swap: the left one hops over the right one. Nothing is refused, nothing is undone, and the game never moves you.

**Three hearts.** Do it the bubble sort way: any swap that isn't bubble sort's next one (the spotlit pair) still happens, but costs a heart. A 💔 floats up over your duck, the hearts in the sidebar shake, and a short message says it wasn't bubble sort's swap (without saying which one was: that's the spotlight's job). Lose all three and the photographer takes the photo there and then, ready or not.

**The only hint is the spotlight.** It shows the pair bubble sort would swap next. It's worked out from the line as it stands, so it stays right whatever you've done (`FreeSort` in `src/sort.js`):
- it scans left to right from where bubble sort has got to, passing pairs already in order, and stops at the first pair where the left duckling is taller
- a pass ends at the gold stars: the run of ducklings at the right end already in their final places
- a new pass starts from the left
- if you mess up part that was done, those stars go out and bubble sort carries on
- H hides the spotlight, for a harder game

Following the spotlight is exactly bubble sort, and sorts the class in the fewest possible swaps: each swap of an out-of-order pair fixes exactly one pair that's the wrong way round.

**The photo** is taken as soon as the class is in order, or whenever you call it (B, Select, or the pink button):
- you hop out of the picture and the view switches to the photographer's camera
- after "3… 2… 1… Say QUACK!" comes the flash
- in-order ducklings beam; any duckling shorter than the one on its left goes red in the face with a ✗ over it, and throws a (silent) tantrum
- a ruined photo gets a soft "aww"
- the shot appears as a polaroid on the finish card

Levels:
- **Demo** (the default): 120, 100, 130, 110, 150, 160, 140 cm. Sorting it takes 5 swaps.
- **Whole Class** (`photo.html?level=full`): 150, 110, 160, 130, 100, 140, 120 cm. Sorting it takes 13 swaps.

Score: a perfect photo is worth 2000, plus the time bonus (9000 − 15 per second), plus 1000 for each heart left. A ruined photo scores 100 for each duckling already in its final place.

## Getting ready for multiplayer

The game isn't networked yet, but it's built so a server can be added:

- **Shared clock:** every moving obstacle is driven only by the world clock (`World.update`'s time), so all players see the same hammer swings if they share that clock.
- **Separate layers:** the rules (`rules.js`, `graph.js`) don't depend on the 3D code, so a server can run them to check each player's progress.
- **Swappable leaderboard:** `src/scores.js` exposes it as an async `top()` / `submit()` pair. A server version just implements the same two calls with `fetch()`.
- **Room for crowds:** islands and bridges are sized for many beans at once.

## Code

| File | What it holds |
|---|---|
| `index.html` | The Algorithms Master menu |
| `prims.html`, `photo.html` | The two games' pages; `src/game.css` is their shared look |
| `src/graph.js` | Prim's: the algorithm (which bridge is right, and why the others are wrong), and two fixed test maps |
| `src/mapgen.js` | Prim's: random maps from a seed, checked for fair layouts and little backtracking |
| `src/rules.js` | Prim's: what standing on a bridge or island means during a run |
| `src/courses.js` | Prim's: the obstacle courses, one per island |
| `src/world.js` | Prim's: builds the islands, courses and bridges in 3D; collision queries |
| `src/ui.js` | Prim's: panel, minimap, finish card (its toast and leaderboard helpers are shared) |
| `src/main.js` | Prim's: scene and game loop |
| `src/sort.js` | Bubble sort step by step, what the player's moves mean, where a line breaks; the class and fleet line-ups |
| `src/photo.js` | Class Photo: the courtyard, ducklings, spots, swaps and the photo; collision queries |
| `src/photo-main.js` | Class Photo: scene, sidebar, game loop and taking the photo |
| `src/duck.js` | The duck model: the player, the ducklings and the photographer |
| `src/fleet.js`, `src/bubble-main.js`, `bubble.html` | The old Bubble Fleet game (off the menu) |
| `src/physics.js` | Collision shapes (floors, ramps, walls, moving and spinning surfaces) and hazards, including the molten rocks |
| `src/player.js` | The player (run, jump, glide, quack, footsteps) and the follow camera |
| `src/input.js` | Keyboard, mouse, touch and gamepad controls |
| `src/scenery.js` | Skies, sea (water or lava), signs and confetti |
| `src/sound.js` | Sound effects, synthesized with Web Audio (no audio files) |
| `src/scores.js` | Scoring rules and the leaderboard interface |

## Tests

```bash
npm test
```

`tools/test-graph.js` draws 300 random maps of each size and checks every rule above on each (including that Prim's answer is the true minimum, by brute force), checks the fixed test maps, that every rule classifies bridges correctly, plays a full run with mistakes through the rules, and checks that molten rocks land on the deck, follow the clock and only hit as they land.

`tools/test-sort.js` checks bubble sort itself (swaps equal inversions, the early exit), where a line breaks, that following Class Photo's spotlight is exactly bubble sort in the fewest swaps and keeps every heart, that any other swap costs one, that random swaps never break the hint, and plays Bubble Fleet runs through the rules.
