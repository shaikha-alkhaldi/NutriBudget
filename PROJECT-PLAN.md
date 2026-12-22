# NutriBudget MVP: build plan and instructions (SQLite version)

You are finishing the NutriBudget MVP for a **university project presentation**. The front end already
exists and works end to end against a demo data layer in localStorage. Your job: add a small local
Node.js server with a SQLite database and real accounts, connect the pages to it, and make it
reliable to demo live on a laptop. Read this whole file before writing any code.

There is NO Firebase in this project. If you set anything up for Firebase earlier, remove it.

## 1. Product in one paragraph

NutriBudget ("Eat better. Spend smarter.") builds a weekly dinner plan that fits a household's budget
(BHD, Bahrain), food preferences and allergies, the supermarket they use (Carrefour, Lulu, Al Osra,
Nesto, or "nearest grocery") and what they already have at home. It produces a grocery list priced for
that store, lets users swap any meal (cheaper, healthier, faster, something new), and rewards on-budget
weeks with points, levels and coupons.

## 2. Ground rules (do not break)

- **Front end:** vanilla HTML, CSS and JavaScript. No frameworks, no bundler, no ES modules, no TypeScript.
- **Back end:** one Node.js server with **zero npm dependencies**: `node:http`, `node:sqlite`
  (built in since Node 22.5), `node:crypto`, `node:fs`, `node:path`. Starting the app must be just
  `node server.js` (or `npm start`), with no `npm install` step. Dev-only test tools (Playwright) are allowed
  as devDependencies.
- **Do not redesign.** Keep `css/styles.css`, the layouts and the copy. Surgical edits only, reuse existing classes.
- Keep `js/planner.js` storage-free. Keep `js/db.js` (localStorage demo adapter) in the repo as a fallback.
- **No em dashes** in any user-facing copy. Prices are BHD with 3 decimals (`Planner.fmt`).
- Every page must work at 390px width with no horizontal scroll.
- **Must work fully offline** (the presentation room may have no Wi-Fi).
- Do full QA before saying you are done (section 9).

## 3. What already exists

```
index.html        Landing page (from Figma). CTAs go to auth.html, or app.html when signed in.
auth.html         Sign in / create account, Google button, forgot password.
onboarding.html   5 steps: budget, household + dinners, diet/allergies/dislikes, store, pantry.
app.html          Tabs: This week, Grocery list, Rewards, Settings.
css/styles.css    All styles and design tokens. Loads Inter from Google Fonts (fix in Phase 5).
js/data.js        Seed data: STORES, CATEGORIES, INGREDIENTS, RECIPES (18), ALLERGENS, COUPONS, priceOf().
js/planner.js     Pure logic: weekId, servings, weeklyBudget, eligibleRecipes, recipeCost,
                  groceryList, generate, swap, level.
js/db.js          DEMO data layer on localStorage + toast() and esc() helpers.
```

If `styles.css` or the JS files are in the project root, move them into `css/` and `js/` first.
The HTML already points to those folders.

Every page talks to storage only through `window.DB`. That is the seam: you replace `js/db.js` with
`js/db.api.js`, which has the same API but calls the server with `fetch`.

## 4. Target structure

```
server.js              HTTP server: static files + JSON API
server/db.js           opens SQLite, runs schema, exports prepared statements
server/schema.sql      tables (section 6)
server/auth.js         scrypt hashing, sessions, cookie helpers
server/routes.js       API handlers
scripts/seed-demo.js   creates the demo account with history (section 8)
data/nutribudget.db    created automatically on first run (gitignored)
js/db.api.js           front-end adapter (same API as js/db.js)
fonts/                 Inter woff2 files for offline use
about.html             "How it works" page for the presentation (Phase 6)
tests/                 API tests (node:test) and E2E tests (Playwright)
package.json           "start": "node server.js", "seed": "node scripts/seed-demo.js",
                       "reset": delete data/nutribudget.db then seed, "test": run all tests
README.md              how to run it, demo login, troubleshooting
```

## 5. The DB contract (front end, keep it identical)

All methods are async and return plain objects shaped exactly like the demo adapter returns.
Throw `Error` objects whose `.message` is human readable (the pages show it as is).

```
DB.auth.current()                       -> {uid,name,email} | null
DB.auth.signUp({name,email,password})   -> user
DB.auth.signIn({email,password})        -> user
DB.auth.signInWithGoogle()              -> throws "Google sign-in is not available in this version."
DB.auth.signOut()                       -> true
DB.auth.resetPassword(email)            -> true   (see section 7, reset in local mode)
DB.auth.deleteAccount(uid)              -> true
DB.profile.get(uid) / save(uid, patch)  -> profile
DB.plans.get(uid, weekId) / save(uid, weekId, plan) / history(uid)
DB.lists.get(uid, weekId) / save(uid, weekId, list)
DB.rewards.log(uid)                     -> [{amount,reason,weekId?,at}] newest first
DB.rewards.week(uid, weekId)            -> {actualSpend,budget,onBudget,closedAt} | null
DB.rewards.closeWeek(uid, weekId, actualSpend, budget) -> {onBudget,awarded,awards,points}
                                           (ignore the budget argument, the server computes it)
DB.rewards.firstPlanBonus(uid)          -> points awarded (0 if already given)
DB.guard({requireOnboarded=true})       -> {user, profile}, redirects otherwise
DB.isDemo                               -> false (hides the demo banner)
DB.features                             -> { google: false }
```

The `uid` arguments are kept for compatibility. The server always uses the signed-in user from the
session cookie and ignores any uid sent by the client.

In `auth.html`, hide the Google button and the "or" divider when `DB.features && DB.features.google === false`.
That is the only page logic change allowed besides script tags.

## 6. Database schema (server/schema.sql)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,          -- scrypt, hex
  salt          TEXT NOT NULL,          -- hex
  created_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,         -- 32 random bytes, hex
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,            -- JSON profile (never contains points)
  points      INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS plans (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_id TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, week_id)
);
CREATE TABLE IF NOT EXISTS lists (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_id TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, week_id)
);
CREATE TABLE IF NOT EXISTS weeks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_id TEXT NOT NULL, actual_spend REAL NOT NULL, budget REAL NOT NULL,
  on_budget INTEGER NOT NULL, closed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, week_id)
);
CREATE TABLE IF NOT EXISTS points_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount  INTEGER NOT NULL, reason TEXT NOT NULL, week_id TEXT, at INTEGER NOT NULL
);
```

The profile JSON has the same shape as `newProfile()` in `js/db.js`. When returning a profile, merge in
`points` from the column. When saving, strip `points`, `uid`, `email` and `createdAt` from the patch.

## 7. API (server/routes.js)

All JSON. Errors return `{ "error": "Human readable message" }` with a proper status code.

```
POST   /api/auth/signup     {name,email,password}   -> 201 {user}  + sets session cookie, creates profile
POST   /api/auth/signin     {email,password}        -> {user}      + sets session cookie
POST   /api/auth/signout                            -> {ok:true}   deletes session, clears cookie
GET    /api/auth/me                                 -> {user} or 401
POST   /api/auth/reset      {email}                 -> {ok:true}   (local mode: logs a reset link to the
                                                                    server console, always same response)
DELETE /api/account                                 -> {ok:true}   deletes user (cascade), clears cookie

GET    /api/profile                                 -> profile
PUT    /api/profile         patch                   -> merged profile

GET    /api/plans                                   -> [plan] newest first
GET    /api/plans/:weekId                           -> plan or 404 (adapter turns 404 into null)
PUT    /api/plans/:weekId   plan                    -> plan
GET    /api/lists/:weekId                           -> list or 404
PUT    /api/lists/:weekId   list                    -> list

GET    /api/rewards/log                             -> [entries] newest first
GET    /api/rewards/weeks/:weekId                   -> week or 404
POST   /api/rewards/close-week {weekId, actualSpend} -> {onBudget,awarded,awards,points}
POST   /api/rewards/first-plan                      -> {awarded}
```

Rules the server must enforce:
- **Passwords:** `crypto.scrypt` with a 16-byte random salt, 64-byte key, compare with `timingSafeEqual`.
  Minimum 6 characters. Emails lowercased and validated.
- **Sessions:** random token, cookie `nb_session`, `HttpOnly; SameSite=Lax; Path=/; Max-Age=30 days`
  (add `Secure` only when served over https). Delete expired sessions on startup.
- **Login errors:** always "Email or password is incorrect." Never reveal which part was wrong.
  Simple in-memory rate limit: 10 failed sign-ins per email per 15 minutes.
- **Every query** uses prepared statements. No string-built SQL.
- **weekId** must match `^\d{4}-W\d{2}$`. Request bodies are capped at 1 MB.
- **close-week:** compute the weekly budget from the stored profile (monthly x 12 / 52), never from the
  client. `actualSpend` must be a number from 0 to 10000. Reject if the week is already closed. Awards:
  on budget +50, spend <= 90% of budget +25, previous closed week also on budget +20. Write the week row,
  each award to `points_log` and update `profiles.points` in one transaction.
- **first-plan:** +20 once per user, in a transaction.
- **Static files:** serve only `index.html`, `auth.html`, `onboarding.html`, `app.html`, `about.html`,
  `404.html`, and anything under `css/`, `js/`, `fonts/`, `img/`. Block path traversal. Never serve
  `server/`, `data/`, `scripts/`, `tests/`, `PROJECT-PLAN.md`, `package.json` or dotfiles. Set correct MIME types.
  Unknown paths return `404.html`.
- Port from `PORT` env var, default 3000. If 3000 is busy (and `PORT` is not set), use the next free port.
  On start, print `NutriBudget is running at http://localhost:3000` (with the real port).
  `node server.js --open` (used by the double-click launchers) also opens the browser once the server answers.

## 8. Demo account and seed (important for the presentation)

`scripts/seed-demo.js` (also runs automatically on first start if the database has no users) creates:
- Email `demo@nutribudget.app`, password `demo1234`, name `Demo Family`.
- Onboarded profile: 45 BHD weekly, 2 adults + 1 kid, 5 dinners, diet anything, allergy nuts, store Carrefour,
  pantry rice, olive oil, spices, onions.
- A plan and grocery list for the current week (use `js/planner.js` and `js/data.js` loaded in a `vm` context,
  so the planner logic is not duplicated).
- Seven previous closed weeks, so the rewards history looks real. Oldest week slightly over budget (0 points),
  then six on-budget weeks with spends between 90% and 100% of the weekly budget (no 10% saving bonus):
  50, then 70 x 5 with the streak bonus. With the 20-point first-plan bonus that is exactly **420 points,
  Level 2** (this matches the landing page). Four weeks cannot reach 420 under the award rules (max 380),
  hence seven. Spends are varied, not identical.

`npm run reset` deletes the database and reseeds it, so the demo can be reset in seconds before presenting.

## 9. Build phases

Work in order. Test each phase before starting the next. Commit after each phase.

**Phase 1: Setup.** Fix the file layout, `git init`, `.gitignore` (node_modules, data/, *.log, .env,
any file that is not part of the project), `package.json`, `.nvmrc` with 22. Check `node -v` is 22.5 or newer
and that `require('node:sqlite')` loads. If it prints an experimental warning, that is fine; suppress it in the npm scripts.

**Phase 2: Server and database.** `server.js`, `server/*`. Test every endpoint with `node:test` + `fetch`.

**Phase 3: Connect the front end.** Write `js/db.api.js` (same API, keeps `toast()` and `esc()`), replace the
`js/db.js` script tag in all four pages, hide the Google button. `DB.auth.current()` calls `/api/auth/me`.
The pages must work without other changes.

**Phase 4: Demo seed.** Section 8.

**Phase 5: Offline and polish.**
- Download Inter (400, 500, 600, 700, 800, latin) woff2 files into `fonts/`. Replace the Google Fonts
  `@import` in styles.css with local `@font-face` rules. After this, no page may request any external URL.
- Small full-page loader while `DB.guard()` resolves, so there is no flash of empty content.
- `404.html` in the same style, favicon (inline SVG leaf), meta tags on index.html.

**Phase 6: Presentation extras.**
- `about.html` in the same design, linked from the footer as "How it works (technical)". Sections:
  the problem, the solution, the tech stack (vanilla front end, Node server, SQLite), an architecture diagram
  drawn in inline SVG (browser, pages, DB adapter, API, SQLite), the data model (tables), how the planner works
  (the rules in section 10, simply explained), security (hashed passwords, sessions, server-side points),
  and "what is next" (Arabic RTL, real store prices, Google sign-in, AI suggestions, mobile app).
- `README.md`: requirements, how to run, demo login, how to reset, project structure, and troubleshooting
  (port in use, old Node version).

Do NOT build anything else (no Arabic, no admin page, no AI, no Google sign-in).

## 10. Planner rules (already in js/planner.js, keep them)

- Weekly budget = amount, or amount x 12 / 52 if monthly.
- Servings = adults + kids x 0.6 (1 decimal, min 1).
- Eligible recipes: exclude allergen matches, diet filter (vegetarian = vegetarian only; pescatarian = no meat),
  and any dislike word found in the recipe or ingredient names.
- Grocery list sums ingredients across meals, rounds each up to whole packs, pantry items cost 0.
- "Planned so far" = grocery list total (whole packs). Meal card cost = cost per meal.
- Generate: 80 random combinations, keep the healthiest that fits the budget, else the cheapest.
- Swap modes: cheaper, healthier, faster, new. Never repeats a recipe in the same week.
- Settings refuse choices that leave fewer than 3 eligible recipes.

## 11. QA checklist (all must pass before handoff)

Run with the server on a fresh database (`npm run reset`), with Wi-Fi off if possible.
1. `npm start` works with no `npm install`, and prints the URL.
2. Demo login works and shows a plan, a grocery list, 420 points, Level 2 and seven history weeks.
3. Sign up a new user, finish onboarding, land on app.html with a plan and a list.
4. Sign out, sign in again: plan, list checks and points are still there. Restart the server: still there.
5. Wrong password shows "Email or password is incorrect."; a duplicate email on sign up shows a clear message.
6. Every swap mode works; when nothing qualifies a toast appears and nothing breaks.
7. Changing store on the list tab updates prices and the budget card.
8. Close week: points added once; a second attempt is rejected. Sending a fake budget or points from
   the browser console has no effect.
9. User A cannot read or change user B's data (API test with two sessions).
10. Delete account removes the user and every related row.
11. `server/`, `data/` and `PROJECT-PLAN.md` return 404 in the browser; `/../server.js` style paths are blocked.
12. All pages at 390px, 768px and 1280px: no horizontal scroll, nothing overlapping.
13. No console errors and no external network requests on any page.
14. `npm test` passes (API tests + Playwright E2E of the full flow).

## 12. Report back with

- Files added or changed.
- How to run it and the demo login.
- The QA checklist with pass/fail for each item.
- Anything you could not finish, and why.
