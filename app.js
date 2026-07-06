/* =========================================================
   CHEF QUEST — APP LOGIC
   State, XP math, router, and view rendering.
   ========================================================= */

const STORAGE_KEY = "chefquest_v1";
const STARTER_RECIPES = [
  "eggs-scrambled", "knife-salad", "pasta-tomato", "bake-bread", "ferment-pickles",
  "biryani", "shakshuka", "burrito", "thai-soup", "veg-roasted",
];

/* ---------------------------------------------------------
   STATE
   --------------------------------------------------------- */

function defaultState() {
  return {
    profile: { name: "Chef", avatar: "👩‍🍳", createdAt: Date.now() },
    totalXP: 0,
    skillXP: { knife: 0, baking: 0, sauces: 0, grilling: 0, roasting: 0, fermentation: 0, presentation: 0 },
    streak: { current: 0, longest: 0, lastCookedDate: null },
    unlockedRecipes: [...STARTER_RECIPES],
    completedQuests: [], // {id, recipeId, date, notes, photo, rating, familyRating, difficultyExperienced, wouldCookAgain, substitutions, timeTaken, firstAttempt, perfect, xpAwarded}
    achievementsUnlocked: [],
    ingredientsDiscovered: [],
    techniquesLearned: [],
  };
}

let STATE = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const base = defaultState();
    const merged = { ...base, ...parsed, skillXP: { ...base.skillXP, ...(parsed.skillXP || {}) } };
    // Migration: any new starter quest added in an app update should be unlocked
    // for returning players too, not just brand-new ones.
    merged.unlockedRecipes = [...new Set([...(parsed.unlockedRecipes || base.unlockedRecipes), ...STARTER_RECIPES])];
    return merged;
  } catch (e) {
    console.warn("Could not load saved state, starting fresh.", e);
    return defaultState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(STATE));
  } catch (e) {
    console.warn("Could not save state (storage may be full).", e);
  }
}

function resetAllProgress() {
  if (!confirm("Reset all Chef Quest progress? This cannot be undone.")) return;
  STATE = defaultState();
  saveState();
  App.goTo("dashboard");
  toast("🔄", "Fresh Start", "Your journey has been reset.");
}

/* ---------------------------------------------------------
   LEVEL MATH
   --------------------------------------------------------- */

function levelFromXP(xp) {
  let level = 1;
  let remaining = xp;
  let needed = xpNeededFor(level);
  while (remaining >= needed) {
    remaining -= needed;
    level += 1;
    needed = xpNeededFor(level);
  }
  return { level, xpIntoLevel: remaining, xpForNext: needed, pct: Math.min(100, Math.round((remaining / needed) * 100)) };
}
function xpNeededFor(level) {
  return 100 + (level - 1) * 60;
}

function skillLevel(xp) {
  let level = 1;
  let remaining = xp;
  let needed = skillXpNeededFor(level);
  while (remaining >= needed) {
    remaining -= needed;
    level += 1;
    needed = skillXpNeededFor(level);
  }
  return { level, xpIntoLevel: remaining, xpForNext: needed, pct: Math.min(100, Math.round((remaining / needed) * 100)) };
}
function skillXpNeededFor(level) {
  return 50 + (level - 1) * 35;
}

/* ---------------------------------------------------------
   UTIL
   --------------------------------------------------------- */

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoStr(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
}
function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
function normalizeIngredient(name) {
  return name.toLowerCase().replace(/\(.*?\)/g, "").split(",")[0].trim();
}
function isUnlocked(recipeId) {
  return STATE.unlockedRecipes.includes(recipeId);
}
function attemptsOf(recipeId) {
  return STATE.completedQuests.filter((q) => q.recipeId === recipeId);
}
function isCompletedOnce(recipeId) {
  return attemptsOf(recipeId).length > 0;
}
function escapeHtml(str) {
  return (str || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function skillMeta(id) {
  return SKILLS.find((s) => s.id === id);
}

/* ---------------------------------------------------------
   TOASTS
   --------------------------------------------------------- */

function toast(icon, title, body) {
  const layer = document.getElementById("toast-layer");
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span class="t-icon">${icon}</span><span><b>${escapeHtml(title)}</b><br>${escapeHtml(body)}</span>`;
  layer.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

/* ---------------------------------------------------------
   QUEST COMPLETION
   --------------------------------------------------------- */

function computeAndApplyRewards(recipe, form) {
  const isFirstAttempt = !isCompletedOnce(recipe.id);
  const firstAttemptBonus = isFirstAttempt ? 20 : 0;
  const perfectBonus = form.perfect ? 30 : 0;

  const priorCuisines = new Set(STATE.completedQuests.map((q) => recipeById(q.recipeId)?.cuisine));
  const newCuisine = !priorCuisines.has(recipe.cuisine);
  const cuisineBonus = newCuisine ? 25 : 0;

  const recipeIngNames = recipe.ingredients.map((i) => normalizeIngredient(i.name));
  const newIngredients = recipeIngNames.filter((n) => !STATE.ingredientsDiscovered.includes(n));
  const ingredientBonus = Math.min(newIngredients.length, 10) * 5;

  const newTechniques = recipe.techniques.filter((t) => !STATE.techniquesLearned.includes(t));
  const techniqueBonus = newTechniques.length * 15;

  // streak
  const today = todayStr();
  const yesterday = daysAgoStr(1);
  let streakBonus = 0;
  if (STATE.streak.lastCookedDate !== today) {
    if (STATE.streak.lastCookedDate === yesterday) {
      STATE.streak.current += 1;
    } else {
      STATE.streak.current = 1;
    }
    STATE.streak.lastCookedDate = today;
    STATE.streak.longest = Math.max(STATE.streak.longest, STATE.streak.current);
  }
  streakBonus = Math.min(STATE.streak.current * 10, 100);

  const total = recipe.baseXP + firstAttemptBonus + perfectBonus + cuisineBonus + ingredientBonus + techniqueBonus + streakBonus;

  STATE.totalXP += total;
  Object.entries(recipe.skillXP || {}).forEach(([skillId, amount]) => {
    STATE.skillXP[skillId] = (STATE.skillXP[skillId] || 0) + amount;
  });

  STATE.ingredientsDiscovered = [...new Set([...STATE.ingredientsDiscovered, ...newIngredients])];
  STATE.techniquesLearned = [...new Set([...STATE.techniquesLearned, ...newTechniques])];

  (recipe.unlocks || []).forEach((id) => {
    if (!STATE.unlockedRecipes.includes(id)) STATE.unlockedRecipes.push(id);
  });

  const entry = {
    id: "entry-" + Date.now(),
    recipeId: recipe.id,
    date: new Date().toISOString(),
    notes: form.notes || "",
    photo: form.photo || null,
    rating: form.rating || 0,
    familyRating: form.familyRating || 0,
    difficultyExperienced: form.difficultyExperienced || recipe.difficulty,
    wouldCookAgain: !!form.wouldCookAgain,
    substitutions: form.substitutions || "",
    timeTaken: form.timeTaken || recipe.time,
    firstAttempt: isFirstAttempt,
    perfect: !!form.perfect,
    xpAwarded: total,
  };
  STATE.completedQuests.push(entry);

  const newlyUnlockedRecipes = (recipe.unlocks || []).filter((id) => true); // already unlocked above; used for messaging
  const newlyUnlockedAchievements = [];
  ACHIEVEMENTS.forEach((a) => {
    if (!STATE.achievementsUnlocked.includes(a.id) && a.check(STATE)) {
      STATE.achievementsUnlocked.push(a.id);
      newlyUnlockedAchievements.push(a);
    }
  });

  saveState();

  return {
    entry,
    total,
    breakdown: { base: recipe.baseXP, firstAttemptBonus, perfectBonus, cuisineBonus, ingredientBonus, techniqueBonus, streakBonus },
    newlyUnlockedRecipes: recipe.unlocks || [],
    newlyUnlockedAchievements,
  };
}

/* ---------------------------------------------------------
   PHOTO HANDLING (resize to keep localStorage small)
   --------------------------------------------------------- */

function handlePhotoInput(inputEl, previewId, storeCallback) {
  const file = inputEl.files && inputEl.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 640;
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
      storeCallback(dataUrl);
      const preview = document.getElementById(previewId);
      if (preview) preview.innerHTML = `<img src="${dataUrl}" alt="Meal photo" />`;
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

/* ---------------------------------------------------------
   ROUTER
   --------------------------------------------------------- */

const App = {
  goTo(hash) {
    window.location.hash = hash;
  },
  init() {
    window.addEventListener("hashchange", render);
    render();
  },
};

function currentRoute() {
  const hash = window.location.hash.replace(/^#\/?/, "");
  const parts = hash.split("/").filter(Boolean);
  return parts.length ? parts : ["dashboard"];
}

function render() {
  const parts = currentRoute();
  const view = parts[0];
  updateTopbar();
  updateNavHighlight(view);
  const el = document.getElementById("app-content");
  window.scrollTo(0, 0);

  if (view === "dashboard") return renderDashboard(el);
  if (view === "quests") return renderQuests(el);
  if (view === "quest" && parts[1] && parts[2] === "log") return renderLogForm(el, parts[1]);
  if (view === "quest" && parts[1]) return renderQuestDetail(el, parts[1]);
  if (view === "skills") return renderSkillsMap(el);
  if (view === "journal" && parts[1]) return renderJournalEntry(el, parts[1]);
  if (view === "journal") return renderJournal(el);
  if (view === "achievements") return renderAchievements(el);
  if (view === "profile") return renderProfile(el);
  return renderDashboard(el);
}

function updateTopbar() {
  const lvl = levelFromXP(STATE.totalXP);
  document.getElementById("topbar-level").textContent = lvl.level;
  document.getElementById("topbar-avatar").textContent = STATE.profile.avatar;
  document.getElementById("topbar-streak").textContent = STATE.streak.current;
}

function updateNavHighlight(view) {
  document.querySelectorAll(".rail-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === view);
  });
}

/* ---------------------------------------------------------
   VIEW: DASHBOARD
   --------------------------------------------------------- */

function renderDashboard(el) {
  const lvl = levelFromXP(STATE.totalXP);
  const nextRecipe = pickRecommendedRecipe();
  const recent = [...STATE.completedQuests].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 4);
  const upcomingAch = ACHIEVEMENTS.filter((a) => !STATE.achievementsUnlocked.includes(a.id)).slice(0, 3);

  el.innerHTML = `
    <div class="container">
      <h1 class="page-title">Welcome back, ${escapeHtml(STATE.profile.name)} ${STATE.profile.avatar}</h1>
      <p class="page-subtitle">Level ${lvl.level} Chef · ${STATE.streak.current}-day streak · ${STATE.completedQuests.length} quests cooked</p>

      <div class="dash-grid">
        <div class="stack">
          ${nextRecipe ? renderHeroQuest(nextRecipe) : renderAllDoneHero()}

          <div class="card pin">
            <div class="section-title" style="color:var(--ink); opacity:1;">📓 Recent Journal Entries</div>
            ${recent.length ? `<div class="mini-list">${recent.map(renderMiniJournalRow).join("")}</div>` : `<p style="color:var(--ink-soft); font-size:13.5px;">Cook your first quest and it'll show up here.</p>`}
            <div style="margin-top:14px;"><button class="btn secondary small" onclick="App.goTo('journal')">Open full journal →</button></div>
          </div>
        </div>

        <div class="stack">
          <div class="profile-card">
            <div class="avatar-big">${STATE.profile.avatar}</div>
            <div class="profile-name">${escapeHtml(STATE.profile.name)}</div>
            <div class="profile-level">LEVEL ${lvl.level} · ${STATE.totalXP} XP</div>
            <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${lvl.pct}%"></div></div>
            <div class="xp-caption"><span>${lvl.xpIntoLevel} XP</span><span>${lvl.xpForNext} XP to next level</span></div>
            <div class="stat-grid">
              <div class="stat-box"><div class="num">${STATE.completedQuests.length}</div><div class="lbl">Quests Cooked</div></div>
              <div class="stat-box"><div class="num">${STATE.streak.current}</div><div class="lbl">Day Streak</div></div>
              <div class="stat-box"><div class="num">${STATE.achievementsUnlocked.length}</div><div class="lbl">Achievements</div></div>
              <div class="stat-box"><div class="num">${STATE.ingredientsDiscovered.length}</div><div class="lbl">Ingredients</div></div>
            </div>
            <div style="margin-top:14px;"><button class="btn secondary small" onclick="App.goTo('profile')">View full profile</button></div>
          </div>

          <div class="card pin">
            <div class="section-title" style="color:var(--ink); opacity:1;">🏆 Almost There</div>
            <div class="mini-list">
              ${upcomingAch.map((a) => `
                <div class="mini-row" style="cursor:default;">
                  <div class="mini-thumb" style="background:var(--cream-soft); font-size:22px;">${a.icon}</div>
                  <div class="mini-text"><div class="mini-title">${escapeHtml(a.name)}</div><div class="mini-sub">${escapeHtml(a.description)}</div></div>
                </div>`).join("") || `<p style="color:var(--ink-soft); font-size:13px;">You've unlocked everything — incredible.</p>`}
            </div>
            <div style="margin-top:12px;"><button class="btn secondary small" onclick="App.goTo('achievements')">See all achievements →</button></div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function pickRecommendedRecipe() {
  const unlockedUncooked = STATE.unlockedRecipes.filter((id) => !isCompletedOnce(id));
  if (unlockedUncooked.length) return recipeById(unlockedUncooked[0]);
  // everything unlocked has been cooked at least once — suggest lowest-attempt recipe
  const sorted = [...STATE.unlockedRecipes].sort((a, b) => attemptsOf(a).length - attemptsOf(b).length);
  return sorted.length ? recipeById(sorted[0]) : null;
}

function renderHeroQuest(recipe) {
  return `
    <div class="hero-quest">
      <div class="eyebrow">Today's Quest</div>
      <h2>${escapeHtml(recipe.title)}</h2>
      <p>${escapeHtml(recipe.description)}</p>
      <div class="badge-row">
        <span class="pill gold">⭐ ${recipe.baseXP}+ XP</span>
        <span class="pill">⏱ ${recipe.time} min</span>
        <span class="pill sage">${"●".repeat(recipe.difficulty)}${"○".repeat(5 - recipe.difficulty)} difficulty</span>
        <span class="pill">🌍 ${escapeHtml(recipe.cuisine)}</span>
      </div>
      <button class="btn" onclick="App.goTo('quest/${recipe.id}')">Start Quest →</button>
    </div>
  `;
}
function renderAllDoneHero() {
  return `
    <div class="hero-quest">
      <div class="eyebrow">Legendary Chef</div>
      <h2>You've cooked every quest available!</h2>
      <p>Revisit any recipe to refine your technique, or check the skill map for where to grow next.</p>
      <button class="btn" onclick="App.goTo('skills')">View Skill Map →</button>
    </div>
  `;
}

function renderMiniJournalRow(entry) {
  const recipe = recipeById(entry.recipeId);
  return `
    <div class="mini-row" onclick="App.goTo('journal/${entry.id}')">
      <div class="mini-thumb">${entry.photo ? `<img src="${entry.photo}" alt="">` : "🍽️"}</div>
      <div class="mini-text">
        <div class="mini-title">${escapeHtml(recipe ? recipe.title : "Unknown quest")}</div>
        <div class="mini-sub">${formatDate(entry.date)} · +${entry.xpAwarded} XP</div>
      </div>
    </div>
  `;
}

/* ---------------------------------------------------------
   VIEW: QUEST BOARD
   --------------------------------------------------------- */

let questFilter = "all";

function renderQuests(el) {
  const categories = ["all", ...new Set(RECIPES.map((r) => r.category))];
  const filtered = questFilter === "all" ? RECIPES : RECIPES.filter((r) => r.category === questFilter);

  el.innerHTML = `
    <div class="container">
      <h1 class="page-title">Quest Board</h1>
      <p class="page-subtitle">Choose your next quest. Locked quests unlock as you complete their prerequisites.</p>
      <div class="filter-row">
        ${categories.map((c) => `<button class="chip-filter ${c === questFilter ? "active" : ""}" onclick="setQuestFilter('${c}')">${c === "all" ? "All Quests" : c}</button>`).join("")}
      </div>
      <div class="quest-grid">
        ${filtered.map(renderQuestCard).join("")}
      </div>
    </div>
  `;
}
function setQuestFilter(c) {
  questFilter = c;
  renderQuests(document.getElementById("app-content"));
}

function renderQuestCard(recipe) {
  const unlocked = isUnlocked(recipe.id);
  const done = isCompletedOnce(recipe.id);
  const primarySkill = Object.keys(recipe.skillXP || {})[0];
  const meta = skillMeta(primarySkill);
  return `
    <div class="quest-card ${unlocked ? "" : "locked"} ${done ? "done" : ""}" ${unlocked ? `onclick="App.goTo('quest/${recipe.id}')"` : ""} tabindex="0">
      <div class="quest-card-top">
        <span class="icon">${meta ? meta.icon : "🍳"}</span>
        <div class="diff-dots">${[1,2,3,4,5].map((i) => `<span class="${i <= recipe.difficulty ? "on" : ""}"></span>`).join("")}</div>
        ${!unlocked ? `<div class="lock-overlay">🔒</div>` : ""}
        ${done ? `<div style="position:absolute; top:8px; right:10px; font-size:18px;">✅</div>` : ""}
      </div>
      <div class="quest-card-body">
        <h3>${escapeHtml(recipe.title)}</h3>
        <p>${escapeHtml(recipe.description)}</p>
        <div class="quest-meta">
          <span>⏱ ${recipe.time}m</span>
          <span>⭐ ${recipe.baseXP} XP</span>
          <span>🌍 ${escapeHtml(recipe.cuisine)}</span>
        </div>
      </div>
    </div>
  `;
}

/* ---------------------------------------------------------
   VIEW: QUEST DETAIL
   --------------------------------------------------------- */

function renderQuestDetail(el, id) {
  const recipe = recipeById(id);
  if (!recipe) return (el.innerHTML = notFoundBlock("Quest"));
  const unlocked = isUnlocked(id);
  const attempts = attemptsOf(id);

  if (!unlocked) {
    el.innerHTML = `
      <div class="container">
        <div class="recipe-header">
          <h1>🔒 ${escapeHtml(recipe.title)}</h1>
          <p class="desc">This quest is still locked. Complete its prerequisite quest to unlock it.</p>
          <button class="btn secondary" style="margin-top:12px;" onclick="App.goTo('quests')">← Back to Quest Board</button>
        </div>
      </div>`;
    return;
  }

  el.innerHTML = `
    <div class="container">
      <div class="recipe-header">
        <div class="top-row">
          <div>
            <h1>${escapeHtml(recipe.title)}</h1>
            <p class="desc">${escapeHtml(recipe.description)}</p>
          </div>
          <div style="text-align:right;">
            <div class="pill gold" style="margin-bottom:6px;">🏅 ${escapeHtml(recipe.badge)}</div><br/>
            ${attempts.length ? `<span class="pill sage">✅ Cooked ${attempts.length}×</span>` : `<span class="pill">Never cooked yet</span>`}
          </div>
        </div>
        <div class="badge-row" style="margin-top:14px;">
          <span class="pill gold">⭐ ${recipe.baseXP}+ XP</span>
          <span class="pill">⏱ ${recipe.time} min</span>
          <span class="pill">${"●".repeat(recipe.difficulty)}${"○".repeat(5 - recipe.difficulty)} difficulty</span>
          <span class="pill">🌍 ${escapeHtml(recipe.cuisine)}</span>
          <span class="pill">🍽 ${escapeHtml(recipe.category)}</span>
        </div>
      </div>

      <div class="two-col">
        <div>
          <div class="info-card">
            <h4>Ingredients</h4>
            ${recipe.ingredients.map((i) => `<div class="ingredient-row"><span>${escapeHtml(i.name)}</span><span class="amt">${escapeHtml(i.amount)}</span></div>`).join("")}
          </div>
          <div class="info-card">
            <h4>Equipment</h4>
            <div class="tag-list">${recipe.equipment.map((e) => `<span class="tag">${escapeHtml(e)}</span>`).join("")}</div>
          </div>
          <div class="info-card">
            <h4>Techniques Taught</h4>
            <div class="tag-list">${recipe.techniques.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("")}</div>
          </div>
          <div class="info-card">
            <h4>Nutrition (per serving, est.)</h4>
            <div class="nutri-grid">
              <div><div class="v">${recipe.nutrition.calories}</div><div class="k">Calories</div></div>
              <div><div class="v">${recipe.nutrition.protein}</div><div class="k">Protein</div></div>
              <div><div class="v">${recipe.nutrition.carbs}</div><div class="k">Carbs</div></div>
              <div><div class="v">${recipe.nutrition.fat}</div><div class="k">Fat</div></div>
            </div>
          </div>
        </div>

        <div>
          <div class="section-title" style="color:var(--cream);">👩‍🍳 Steps</div>
          ${recipe.steps.map((step, idx) => renderStepCard(step, idx)).join("")}
          <div class="card pin" style="text-align:center; margin-top:8px;">
            <p style="color:var(--ink-soft); margin-bottom:12px; font-size:13.5px;">Cooked it in your own kitchen? Log it to earn XP and grow your journal.</p>
            <button class="btn" onclick="App.goTo('quest/${recipe.id}/log')">I Cooked This! Log Completion →</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderStepCard(step, idx) {
  const uid = "why-" + idx + "-" + Math.random().toString(36).slice(2, 7);
  return `
    <div class="step-card">
      <div class="step-head">
        <div class="step-num">${idx + 1}</div>
        <h4>${escapeHtml(step.title)}</h4>
      </div>
      <p class="step-instruction">${escapeHtml(step.instruction)}</p>
      <button class="why-toggle" onclick="toggleWhy('${uid}')">🤔 Why does this matter?</button>
      <div class="why-panel" id="${uid}">
        <div class="block"><span class="lbl">The Science</span>${escapeHtml(step.why)}</div>
        <div class="block"><span class="lbl">Common Mistake</span>${escapeHtml(step.mistakes)}</div>
        <div class="block"><span class="lbl">Helpful Tip</span>${escapeHtml(step.tips)}</div>
      </div>
    </div>
  `;
}
function toggleWhy(id) {
  document.getElementById(id).classList.toggle("open");
}

/* ---------------------------------------------------------
   VIEW: LOG COMPLETION FORM
   --------------------------------------------------------- */

let pendingPhoto = null;

function renderLogForm(el, id) {
  const recipe = recipeById(id);
  if (!recipe) return (el.innerHTML = notFoundBlock("Quest"));
  pendingPhoto = null;

  el.innerHTML = `
    <div class="container" style="max-width:640px;">
      <h1 class="page-title">Log: ${escapeHtml(recipe.title)}</h1>
      <p class="page-subtitle">This becomes a permanent entry in your Cooking Journal.</p>
      <div class="card pin">
        <div class="form-field">
          <label>Photo of your dish (optional)</label>
          <div class="photo-drop" onclick="document.getElementById('photo-input').click()">
            📸 Tap to upload a photo
            <div id="photo-preview"></div>
          </div>
          <input type="file" id="photo-input" accept="image/*" style="display:none" onchange="handlePhotoInput(this, 'photo-preview', (url) => pendingPhoto = url)" />
        </div>

        <div class="form-field">
          <label>Notes — what happened in your kitchen?</label>
          <textarea id="log-notes" placeholder="e.g. Used pre-shredded cheese, turned out great. Next time I'll salt the water more."></textarea>
        </div>

        <div class="form-field">
          <label>Substitutions made (optional)</label>
          <input type="text" id="log-subs" placeholder="e.g. swapped cream for whole milk" />
        </div>

        <div class="form-row">
          <div class="form-field">
            <label>Time it actually took (minutes)</label>
            <input type="number" id="log-time" value="${recipe.time}" min="1" />
          </div>
          <div class="form-field">
            <label>Difficulty you experienced (1–5)</label>
            <input type="number" id="log-difficulty" value="${recipe.difficulty}" min="1" max="5" />
          </div>
        </div>

        <div class="form-field">
          <label>Your rating</label>
          <div class="star-picker" id="star-personal">${starHtml(0, "personal")}</div>
        </div>
        <div class="form-field">
          <label>Family / taster rating</label>
          <div class="star-picker" id="star-family">${starHtml(0, "family")}</div>
        </div>

        <div class="toggle-row">
          <input type="checkbox" id="log-again" />
          <label for="log-again" style="margin:0; text-transform:none; font-weight:600;">I'd cook this again</label>
        </div>
        <div class="toggle-row">
          <input type="checkbox" id="log-perfect" />
          <label for="log-perfect" style="margin:0; text-transform:none; font-weight:600;">I nailed it perfectly (bonus XP)</label>
        </div>

        <div style="display:flex; gap:10px; margin-top:8px;">
          <button class="btn secondary" onclick="App.goTo('quest/${recipe.id}')">← Back</button>
          <button class="btn" onclick="submitLog('${recipe.id}')">Complete Quest & Claim XP 🎉</button>
        </div>
      </div>
    </div>
  `;
}

function starHtml(filled, group) {
  return [1, 2, 3, 4, 5].map((i) => `<span data-group="${group}" data-val="${i}" class="${i <= filled ? "on" : ""}" onclick="setStar(event)">★</span>`).join("");
}
function setStar(evt) {
  const group = evt.target.dataset.group;
  const val = parseInt(evt.target.dataset.val, 10);
  const container = document.getElementById("star-" + group);
  container.dataset.value = val;
  [...container.children].forEach((c, idx) => c.classList.toggle("on", idx < val));
}

function submitLog(recipeId) {
  const recipe = recipeById(recipeId);
  const notes = document.getElementById("log-notes").value.trim();
  const subs = document.getElementById("log-subs").value.trim();
  const timeTaken = parseInt(document.getElementById("log-time").value, 10) || recipe.time;
  const difficultyExperienced = parseInt(document.getElementById("log-difficulty").value, 10) || recipe.difficulty;
  const rating = parseInt(document.getElementById("star-personal").dataset.value || "0", 10);
  const familyRating = parseInt(document.getElementById("star-family").dataset.value || "0", 10);
  const wouldCookAgain = document.getElementById("log-again").checked;
  const perfect = document.getElementById("log-perfect").checked;

  const result = computeAndApplyRewards(recipe, {
    notes, substitutions: subs, timeTaken, difficultyExperienced, rating, familyRating, wouldCookAgain, perfect, photo: pendingPhoto,
  });

  showRewardModal(recipe, result);
}

/* ---------------------------------------------------------
   REWARD MODAL
   --------------------------------------------------------- */

function showRewardModal(recipe, result) {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  const skillLines = Object.entries(recipe.skillXP || {}).map(([id, amt]) => {
    const m = skillMeta(id);
    return `<div class="reward-item"><span class="ri-icon">${m.icon}</span> +${amt} ${m.name} XP</div>`;
  }).join("");
  const achLines = result.newlyUnlockedAchievements.map((a) => `<div class="reward-item"><span class="ri-icon">${a.icon}</span> Achievement Unlocked: ${escapeHtml(a.name)}</div>`).join("");
  const unlockLines = result.newlyUnlockedRecipes.map((id) => {
    const r = recipeById(id);
    return `<div class="reward-item"><span class="ri-icon">🔓</span> New Quest Unlocked: ${escapeHtml(r.title)}</div>`;
  }).join("");

  backdrop.innerHTML = `
    <div class="modal-box">
      <div class="celebrate-icon">🎉</div>
      <h2>Quest Complete!</h2>
      <p>You cooked <b>${escapeHtml(recipe.title)}</b> and earned <b>${result.total} XP</b>.</p>
      <div class="reward-list">
        <div class="reward-item"><span class="ri-icon">⭐</span> +${result.breakdown.base} Base XP</div>
        ${result.breakdown.firstAttemptBonus ? `<div class="reward-item"><span class="ri-icon">🆕</span> +${result.breakdown.firstAttemptBonus} First Attempt Bonus</div>` : ""}
        ${result.breakdown.perfectBonus ? `<div class="reward-item"><span class="ri-icon">✨</span> +${result.breakdown.perfectBonus} Perfect Execution</div>` : ""}
        ${result.breakdown.cuisineBonus ? `<div class="reward-item"><span class="ri-icon">🌍</span> +${result.breakdown.cuisineBonus} New Cuisine Bonus</div>` : ""}
        ${result.breakdown.ingredientBonus ? `<div class="reward-item"><span class="ri-icon">🧅</span> +${result.breakdown.ingredientBonus} New Ingredients</div>` : ""}
        ${result.breakdown.techniqueBonus ? `<div class="reward-item"><span class="ri-icon">🧠</span> +${result.breakdown.techniqueBonus} New Techniques Learned</div>` : ""}
        ${result.breakdown.streakBonus ? `<div class="reward-item"><span class="ri-icon">🔥</span> +${result.breakdown.streakBonus} Streak Bonus (${STATE.streak.current}-day)</div>` : ""}
        ${skillLines}
        ${unlockLines}
        ${achLines}
      </div>
      <button class="btn" onclick="closeRewardModal()">Continue →</button>
    </div>
  `;
  document.body.appendChild(backdrop);
  window._activeModal = backdrop;
}
function closeRewardModal() {
  if (window._activeModal) window._activeModal.remove();
  App.goTo("journal/" + STATE.completedQuests[STATE.completedQuests.length - 1].id);
}

/* ---------------------------------------------------------
   VIEW: SKILLS MAP (signature element)
   --------------------------------------------------------- */

function renderSkillsMap(el) {
  el.innerHTML = `
    <div class="container">
      <h1 class="page-title">Skill Map</h1>
      <p class="page-subtitle">Every quest strengthens one or more skills. Grow them all, or specialize.</p>

      <div class="skill-summary-row">
        ${SKILLS.map((s) => {
          const lvl = skillLevel(STATE.skillXP[s.id] || 0);
          return `
          <div class="skill-chip">
            <div class="sc-top"><span class="sc-icon">${s.icon}</span><span class="sc-name">${s.name}</span></div>
            <div class="sc-lv">Level ${lvl.level} · ${lvl.xpIntoLevel}/${lvl.xpForNext} XP</div>
            <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${lvl.pct}%"></div></div>
          </div>`;
        }).join("")}
      </div>

      <div class="map-wrap">
        ${renderMapSvg()}
      </div>
    </div>
  `;
}

/* Map layout: horizontal trails (one per progression path), winding gently.
   Coordinates are hand-placed for a natural, trail-like feel rather than a rigid grid.
   `sequential: false` rows are unconnected starter quests shown side-by-side —
   no dashed path is drawn between them since they don't actually unlock one another. */
function renderMapSvg() {
  const trails = [
    { recipes: ["eggs-scrambled", "eggs-omelette", "eggs-frittata", "eggs-quiche", "eggs-souffle"], y: 70, wiggle: 18 },
    { recipes: ["knife-salad", "knife-stirfry", "sauce-steak", "roast-chicken"], y: 190, wiggle: 16 },
    { recipes: ["hakka-fried-rice", "veg-stir-greens"], y: 190, wiggle: 14, xOffset: 4 },
    { recipes: ["steak-mashed"], y: 300, wiggle: 0, xOffset: 2 },
    { recipes: ["pasta-tomato", "pasta-carbonara"], y: 380, wiggle: 14 },
    { recipes: ["bake-bread", "ferment-pickles", "ferment-kraut"], y: 470, wiggle: 16 },
    { recipes: ["biryani", "afghan-pulao"], y: 560, wiggle: 14 },
    { recipes: ["shakshuka", "burrito", "thai-soup", "veg-roasted"], y: 650, wiggle: 12, sequential: false },
  ];
  const stepX = 190;
  const startX = 90;
  let nodes = [];
  let paths = [];
  let maxX = 0;

  trails.forEach((trail) => {
    const xOffset = trail.xOffset || 0;
    let pts = trail.recipes.map((id, i) => {
      const x = startX + (i + xOffset) * stepX;
      const y = trail.y + (i % 2 === 0 ? -trail.wiggle : trail.wiggle);
      maxX = Math.max(maxX, x);
      return { id, x, y };
    });
    if (trail.sequential !== false) {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const midX = (a.x + b.x) / 2;
        paths.push(`<path d="M${a.x},${a.y} Q${midX},${(a.y+b.y)/2 + 20} ${b.x},${b.y}" stroke="#8a6a45" stroke-width="4" fill="none" stroke-dasharray="2 8" stroke-linecap="round" />`);
      }
    }
    nodes.push(...pts);
  });

  const nodeSvg = nodes.map((n) => {
    const recipe = recipeById(n.id);
    const unlocked = isUnlocked(n.id);
    const done = isCompletedOnce(n.id);
    const state = done ? "done" : unlocked ? "unlocked" : "locked";
    const primarySkill = Object.keys(recipe.skillXP || {})[0];
    const meta = skillMeta(primarySkill);
    return `
      <g class="map-node ${state}" tabindex="0" onclick="${unlocked ? `App.goTo('quest/${n.id}')` : ""}">
        <circle class="node-circle" cx="${n.x}" cy="${n.y}" r="30" stroke-width="3" />
        <text x="${n.x}" y="${n.y + 8}" text-anchor="middle" font-size="22" class="node-icon">${state === "locked" ? "🔒" : (meta ? meta.icon : "🍳")}</text>
        <text x="${n.x}" y="${n.y + 52}" text-anchor="middle" class="node-label">${escapeHtml(truncate(recipe.title, 16))}</text>
        ${done ? `<text x="${n.x+20}" y="${n.y-20}" font-size="16">✅</text>` : ""}
      </g>
    `;
  }).join("");

  const width = maxX + 140;
  const height = 730;

  return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Skill progression map">
    <rect x="0" y="0" width="${width}" height="${height}" fill="#f4e8d4" />
    ${paths.join("")}
    ${nodeSvg}
  </svg>`;
}
function truncate(str, n) {
  return str.length > n ? str.slice(0, n - 1) + "…" : str;
}

/* ---------------------------------------------------------
   VIEW: JOURNAL
   --------------------------------------------------------- */

function renderJournal(el) {
  const entries = [...STATE.completedQuests].sort((a, b) => new Date(b.date) - new Date(a.date));
  el.innerHTML = `
    <div class="container">
      <h1 class="page-title">Cooking Journal</h1>
      <p class="page-subtitle">Your personal cookbook — every quest you've actually cooked, with your own notes and photos.</p>
      ${entries.length === 0 ? `
        <div class="empty-state">
          <div class="es-icon">📓</div>
          <h3>Your journal is empty</h3>
          <p>Complete a quest and it'll show up here forever.</p>
          <div style="margin-top:16px;"><button class="btn" onclick="App.goTo('quests')">Browse Quests</button></div>
        </div>
      ` : `
        <div class="journal-grid">
          ${entries.map(renderJournalCard).join("")}
        </div>
      `}
    </div>
  `;
}
function renderJournalCard(entry) {
  const recipe = recipeById(entry.recipeId);
  return `
    <div class="journal-card" onclick="App.goTo('journal/${entry.id}')">
      <div class="journal-photo">${entry.photo ? `<img src="${entry.photo}" alt="">` : "🍽️"}</div>
      <div class="journal-card-body">
        <h4>${escapeHtml(recipe ? recipe.title : "Unknown quest")}</h4>
        <div class="jc-date">${formatDate(entry.date)} · ${entry.timeTaken}m · +${entry.xpAwarded} XP</div>
        <div class="journal-stars">${"★".repeat(entry.rating)}${"☆".repeat(5 - entry.rating)}</div>
      </div>
    </div>
  `;
}

function renderJournalEntry(el, entryId) {
  const entry = STATE.completedQuests.find((q) => q.id === entryId);
  if (!entry) return (el.innerHTML = notFoundBlock("Journal entry"));
  const recipe = recipeById(entry.recipeId);
  el.innerHTML = `
    <div class="container" style="max-width:640px;">
      <button class="btn-ghost btn small" onclick="App.goTo('journal')" style="margin-bottom:14px;">← Back to Journal</button>
      <div class="card pin">
        ${entry.photo ? `<img src="${entry.photo}" style="width:100%; border-radius:14px; margin-bottom:16px;" alt="Meal photo">` : ""}
        <h2>${escapeHtml(recipe ? recipe.title : "Unknown quest")}</h2>
        <p style="color:var(--ink-soft); font-family:var(--font-mono); font-size:12.5px; margin-bottom:14px;">${formatDate(entry.date)} · ${entry.timeTaken} min · +${entry.xpAwarded} XP ${entry.firstAttempt ? "· 🆕 First Attempt" : ""} ${entry.perfect ? "· ✨ Perfect" : ""}</p>

        <div class="form-row" style="margin-bottom:14px;">
          <div><div class="section-title" style="color:var(--ink); opacity:1; font-size:12px;">Your Rating</div><div class="journal-stars">${"★".repeat(entry.rating)}${"☆".repeat(5 - entry.rating)}</div></div>
          <div><div class="section-title" style="color:var(--ink); opacity:1; font-size:12px;">Family Rating</div><div class="journal-stars">${"★".repeat(entry.familyRating)}${"☆".repeat(5 - entry.familyRating)}</div></div>
        </div>

        ${entry.notes ? `<div class="info-card"><h4>Notes</h4><p style="font-size:14px; color:var(--ink); line-height:1.5;">${escapeHtml(entry.notes)}</p></div>` : ""}
        ${entry.substitutions ? `<div class="info-card"><h4>Substitutions</h4><p style="font-size:14px;">${escapeHtml(entry.substitutions)}</p></div>` : ""}
        <div class="info-card">
          <h4>Details</h4>
          <div class="ingredient-row"><span>Difficulty experienced</span><span class="amt">${entry.difficultyExperienced}/5</span></div>
          <div class="ingredient-row"><span>Would cook again</span><span class="amt">${entry.wouldCookAgain ? "Yes 👍" : "No 👎"}</span></div>
        </div>
        <button class="btn secondary" onclick="App.goTo('quest/${entry.recipeId}')">View Recipe Again →</button>
      </div>
    </div>
  `;
}

/* ---------------------------------------------------------
   VIEW: ACHIEVEMENTS
   --------------------------------------------------------- */

function renderAchievements(el) {
  el.innerHTML = `
    <div class="container">
      <h1 class="page-title">Achievements</h1>
      <p class="page-subtitle">${STATE.achievementsUnlocked.length} of ${ACHIEVEMENTS.length} unlocked</p>
      <div class="ach-grid">
        ${ACHIEVEMENTS.map((a) => {
          const unlocked = STATE.achievementsUnlocked.includes(a.id);
          return `
          <div class="ach-card ${unlocked ? "" : "locked"}">
            <div class="ach-seal">${unlocked ? a.icon : "🔒"}</div>
            <div><h4>${escapeHtml(a.name)}</h4><p>${escapeHtml(a.description)}</p></div>
          </div>`;
        }).join("")}
      </div>
    </div>
  `;
}

/* ---------------------------------------------------------
   VIEW: PROFILE
   --------------------------------------------------------- */

const AVATAR_OPTIONS = ["👩‍🍳", "👨‍🍳", "🧑‍🍳", "👵", "🧔", "🐱‍👤", "🦊", "🐻"];

function renderProfile(el) {
  const lvl = levelFromXP(STATE.totalXP);
  el.innerHTML = `
    <div class="container" style="max-width:640px;">
      <h1 class="page-title">Your Profile</h1>
      <div class="profile-card" style="text-align:left;">
        <div style="text-align:center;">
          <div class="avatar-big">${STATE.profile.avatar}</div>
        </div>
        <div class="form-field">
          <label>Name</label>
          <input type="text" id="profile-name" value="${escapeHtml(STATE.profile.name)}" />
        </div>
        <div class="form-field">
          <label>Avatar</label>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${AVATAR_OPTIONS.map((a) => `<button class="btn secondary small" style="font-size:20px; ${a === STATE.profile.avatar ? "box-shadow:0 0 0 3px var(--saffron);" : ""}" onclick="setAvatar('${a}')">${a}</button>`).join("")}
          </div>
        </div>
        <button class="btn sage" onclick="saveProfileName()">Save Profile</button>
      </div>

      <div class="card pin" style="margin-top:20px;">
        <div class="section-title" style="color:var(--ink); opacity:1;">📊 Lifetime Stats</div>
        <div class="stat-grid">
          <div class="stat-box"><div class="num">${lvl.level}</div><div class="lbl">Level</div></div>
          <div class="stat-box"><div class="num">${STATE.totalXP}</div><div class="lbl">Total XP</div></div>
          <div class="stat-box"><div class="num">${STATE.completedQuests.length}</div><div class="lbl">Quests Cooked</div></div>
          <div class="stat-box"><div class="num">${STATE.streak.longest}</div><div class="lbl">Longest Streak</div></div>
          <div class="stat-box"><div class="num">${STATE.ingredientsDiscovered.length}</div><div class="lbl">Ingredients Discovered</div></div>
          <div class="stat-box"><div class="num">${STATE.techniquesLearned.length}</div><div class="lbl">Techniques Learned</div></div>
        </div>
      </div>

      <div class="card pin" style="margin-top:20px;">
        <div class="section-title" style="color:var(--ink); opacity:1;">🧠 Skills</div>
        ${SKILLS.map((s) => {
          const lv = skillLevel(STATE.skillXP[s.id] || 0);
          return `<div style="margin-bottom:10px;">
            <div style="display:flex; justify-content:space-between; font-size:13px; margin-bottom:4px;"><span>${s.icon} ${s.name}</span><span>Lv ${lv.level}</span></div>
            <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${lv.pct}%"></div></div>
          </div>`;
        }).join("")}
      </div>

      <div style="text-align:center; margin-top:24px;">
        <button class="btn-ghost btn" onclick="resetAllProgress()">Reset all progress</button>
      </div>
    </div>
  `;
}
function setAvatar(a) {
  STATE.profile.avatar = a;
  saveState();
  renderProfile(document.getElementById("app-content"));
}
function saveProfileName() {
  const val = document.getElementById("profile-name").value.trim();
  STATE.profile.name = val || "Chef";
  saveState();
  toast("💾", "Saved", "Your profile has been updated.");
  updateTopbar();
}

/* ---------------------------------------------------------
   MISC
   --------------------------------------------------------- */

function notFoundBlock(thing) {
  return `<div class="container"><div class="empty-state"><div class="es-icon">🍽️</div><h3>${thing} not found</h3><p>It may not exist yet.</p><button class="btn" style="margin-top:12px;" onclick="App.goTo('dashboard')">Back to Dashboard</button></div></div>`;
}

App.init();
