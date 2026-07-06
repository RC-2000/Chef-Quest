# 🍳 Chef Quest — Learn Cooking Like an RPG

Chef Quest is a cooking RPG that only lets you level up by actually cooking. There are no
click-to-earn mechanics — XP, skills, and unlocks all come from logging real meals you cooked
in your own kitchen.

This is a **standalone web app**. No build step, no server, no install. Open `index.html` in a
browser and it runs.

---

## Getting started

1. Download all four files into the **same folder**:
   - `index.html`
   - `styles.css`
   - `data.js`
   - `app.js`
2. Double-click `index.html` (or drag it into a browser window).
3. Start cooking. Your progress saves automatically in that browser.

That's it — no npm install, no local server, no internet connection required after the first
load (it does pull three Google Fonts from a CDN; the app still works fine without them, just
with fallback system fonts).

---

## How your progress is saved

Chef Quest uses your browser's `localStorage` (key: `chefquest_v1`) to save everything: level,
XP, skills, streak, unlocked quests, achievements, and your full cooking journal (including
photos, resized and stored as compressed JPEGs).

**What this means in practice:**
- ✅ Survives closing the tab, closing the browser, and restarting your computer.
- ✅ Nothing is sent anywhere — it's 100% local to your machine.
- ❌ Does **not** sync across different browsers or devices.
- ❌ Clearing your browser's site data/cache will erase it.
- ⚠️ There's a rough multi-MB storage ceiling per browser. Journal photos are auto-resized
  before saving to help with this, but a very large photo journal could eventually hit it.

If you want a backup you control, use **Profile → Reset all progress** as a last resort only —
there's currently no export/import button, so treat this save as convenient rather than
permanent. (See "Ideas for extending" below if you want to add one.)

---

## What's actually in the game

- **23 quests (recipes)** spanning 12 cuisines: American, French, Italian, Mediterranean,
  Chinese, German, Hakka Chinese, Indian, Afghan, Middle Eastern, Mexican, and Thai.
- **7 skills**: Knife Skills, Baking, Sauces, Grilling, Roasting, Fermentation, Presentation.
  Every quest feeds XP into one or more of these.
- **10 achievements**, from cooking your first quest to a 30-day streak.
- **A skill map** (Skills tab) showing every quest as a node on a winding trail, grouped by
  progression path, with locked/unlocked/completed states.
- **A cooking journal** — every completed quest becomes a permanent entry with your notes,
  photo, ratings, substitutions, and time taken.
- **10 starter quests** unlocked from day one, each kicking off its own progression path (e.g.
  Scrambled Eggs → Omelette → Frittata → Quiche → Soufflé).

---

## File structure

```
chefquest/
├── index.html    # Page shell: header, nav, containers. Loads data.js then app.js.
├── styles.css    # All visual styling (wood-and-corkboard game-shell theme).
├── data.js       # Pure data: SKILLS, RECIPES, ACHIEVEMENTS. No logic.
└── app.js        # Everything else: state, XP math, routing, rendering, event handlers.
```

There's no build tool and no module system — all four files load as plain `<script>`/`<link>`
tags, so everything in `data.js` and `app.js` lives on the global scope (that's what lets inline
`onclick="..."` handlers in the rendered HTML call functions like `App.goTo(...)` directly).

---

## How the app is organized (for anyone editing it)

**Routing** is a tiny hash-based router in `app.js` (`App.goTo`, `render()`). Routes:

| Route | Shows |
|---|---|
| `#/dashboard` | Home: recommended quest, recent journal, stats |
| `#/quests` | Full quest board, filterable by category |
| `#/quest/:id` | Recipe detail — ingredients, steps, "Why?" panels |
| `#/quest/:id/log` | Completion form (photo, notes, ratings) |
| `#/skills` | Skill levels + the trail map |
| `#/journal` / `#/journal/:entryId` | Cooking journal list / single entry |
| `#/achievements` | Achievement grid |
| `#/profile` | Name, avatar, lifetime stats, reset |

**State** lives in one object (`STATE`) defined by `defaultState()` in `app.js`, persisted to
`localStorage` on every change via `saveState()`.

**XP and leveling** math (`levelFromXP`, `skillLevel`) uses simple increasing thresholds —
tweak `xpNeededFor()` / `skillXpNeededFor()` if you want faster or slower progression.

**Quest completion** (`computeAndApplyRewards` in `app.js`) is where all bonus XP is calculated:
base XP, first-attempt bonus, "perfect execution" bonus, new-cuisine bonus, new-ingredient
bonus, new-technique bonus, and streak bonus. It also handles unlocking new recipes and checking
achievements.

---

## Adding a new recipe

Recipes live entirely in `data.js`, in the `RECIPES` array. Copy an existing entry as a
template — each one needs:

```js
{
  id: "unique-kebab-case-id",
  title: "Display Name",
  description: "One or two sentences.",
  difficulty: 1,           // 1–5, shown as dots on the quest card
  time: 20,                // minutes
  cuisine: "Italian",      // used for the World Traveler achievement + skill map icon fallback
  category: "Dinner",      // quest board filter chips are generated from this automatically
  techniques: ["...", "..."],
  skillXP: { knife: 10, sauces: 15 },   // keys must match an id in SKILLS
  baseXP: 100,
  badge: "Some Badge",
  requires: ["prerequisite-recipe-id"], // [] if it's a starter/root quest
  unlocks: ["next-recipe-id"],          // IMPORTANT — see note below
  ingredients: [{ name: "...", amount: "..." }],
  equipment: ["..."],
  nutrition: { calories: 100, protein: "10g", carbs: "10g", fat: "5g" },
  steps: [
    { title: "...", instruction: "...", why: "...", mistakes: "...", tips: "..." },
  ],
}
```

**⚠️ `requires` vs `unlocks` — keep both directions in sync.** The app only ever unlocks a
recipe because it's listed in some other recipe's `unlocks` array — the `requires` field is
just informational/for your own reference. If you add `requires: ["sauce-steak"]` to a new
recipe, you must also go add that new recipe's id into `sauce-steak`'s own `unlocks` array, or
it will stay locked forever. If you're adding a brand-new root quest instead (no prerequisite),
add its id to `STARTER_RECIPES` at the top of `app.js` instead.

After adding or changing recipes, it's worth sanity-checking the graph — every `requires` and
`unlocks` id should point at a real recipe, and every recipe should be reachable from
`STARTER_RECIPES` by following `unlocks` chains. (This was actually caught as a real bug during
development — see the note below.)

The **skill map** (`renderMapSvg` in `app.js`) is hand-laid-out, not auto-generated — if you add
a recipe to an existing trail or start a new one, you'll want to add it to the `trails` array
there too so it shows up on the map.

---

## Adding a new achievement

Add an entry to `ACHIEVEMENTS` in `data.js`:

```js
{
  id: "unique-id",
  name: "Display Name",
  description: "What it takes.",
  icon: "🏅",
  check: (state) => /* return true/false based on state */,
}
```

`check` receives the full `STATE` object and is re-evaluated after every quest completion.

---

## Known limitations / ideas for extending

- **No export/import.** Progress only lives in one browser's `localStorage`. An "export as
  JSON" / "import from JSON" pair of buttons on the Profile page would be a natural next step
  if you want portability or backups.
- **No multi-user support.** It's a single-player save, by design — there's no login system.
- **Photos are capped implicitly by `localStorage`'s size limit** (a few MB per origin,
  depending on browser). Fine for a personal cookbook; would need a real backend or IndexedDB
  for a heavier photo journal.
- **The skill map is manually laid out**, not generated from the recipe graph — this keeps it
  looking like a hand-drawn trail rather than an auto-generated flowchart, but means new
  branches need a small manual addition to `renderMapSvg`.

---

Built as a single-player, offline-first MVP. No accounts, no analytics, no network calls except
optional Google Fonts on first load.
