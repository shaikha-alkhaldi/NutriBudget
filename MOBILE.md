# NutriBudget mobile UI: guide

Give NutriBudget a real phone experience. The approved design target is **`docs/mobile-preview.html`**:
open it in Chrome at 390×844 (DevTools device mode) and match it. It is a clickable mock with sample data.
Do not copy its code wholesale. Build the same look and behaviour into the real pages.

Read PROJECT-PLAN.md first. All its ground rules still apply: vanilla JS, zero runtime dependencies,
offline, no em dashes, BHD with 3 decimals, surgical edits.

## 1. Scope and the one hard rule

- **Mobile layout applies at 768px wide and below.** Above that, desktop and tablet must look and behave
  exactly as they do now. Take before/after screenshots at 1280px of every page and confirm they match.
- Put mobile styles in a new **`css/mobile.css`** (loaded after styles.css, rules inside
  `@media (max-width: 768px)`) and mobile behaviour in a new **`js/mobile.js`**. Keep edits to the
  existing HTML and JS small. If markup must be added (dock, sheet), add it once and hide it on desktop.
- The data layer, API and planner do not change.

## 2. Principles (from proven mobile app patterns)

1. **One floating tab bar, four tabs.** Week · List · Rewards · Me. Single-word labels. No "More" tab.
2. **Actions are not tabs.** A separate round **+** button next to the bar opens a Quick actions sheet.
3. **Act from the list.** Change a meal or tick an item without opening another page.
   Swipe a meal left to make it cheaper (1 move). Tap Change for the four options (2 taps).
4. **Every edit is a bottom sheet** (grab handle, title, close button, drag down or tap outside to close,
   Escape closes). People never lose their place.
5. **Glass only on navigation and controls** (tab bar, + button, store chip, list summary bar).
   Content cards stay solid white. Never put body text on glass.
6. **Badges only for things that need attention:** the List tab shows items not yet picked up. Nothing else.
7. **Accent colour only on actionable things.** Dark green fills for primary actions and the active state.

## 3. Tokens (add to css/mobile.css)

```css
:root{
  --glass: rgba(250,250,245,.62);
  --glass-solid: #fbfbf7;
  --glass-rim: rgba(255,255,255,.75);
  --ease: cubic-bezier(.32,.72,0,1);     /* sheets, pages */
  --spring: cubic-bezier(.22,1,.36,1);   /* tab lens, switches, progress */
}
.glass{
  background: var(--glass);
  -webkit-backdrop-filter: blur(14px) saturate(185%) brightness(1.06);
          backdrop-filter: blur(14px) saturate(185%) brightness(1.06);
  box-shadow: inset 0 0 0 1px var(--glass-rim), 0 10px 30px rgba(7,42,24,.16), 0 1px 3px rgba(7,42,24,.08);
}
html[data-glass="solid"] .glass{ background: var(--glass-solid); -webkit-backdrop-filter:none; backdrop-filter:none; }
@media (prefers-reduced-transparency: reduce){ .glass{ background: var(--glass-solid); backdrop-filter:none; -webkit-backdrop-filter:none; } }
```
Radii: cards 18px, hero card 22px, sheets 38px, tab bar 33px (fully round), chips fully round.
Do not use SVG refraction filters (they do not work in Safari on iPhone).

## 4. App shell (app.html on mobile)

- **Hide** the desktop header tabs and the demo banner. Keep the avatar: it moves into each screen's
  top-right and goes to the Me tab.
- **Screen header:** small eyebrow line (for example "14 to 20 Dec · Week 51") over a large title
  (32px, 800, tight letter spacing).
- **Dock:** fixed at the bottom, 12px side margins, `bottom: calc(env(safe-area-inset-bottom) + 10px)`.
  - Tab bar: 66px tall, glass, with a sliding "lens" pill (chip colour) behind the active tab.
    It moves with `transform` only, using the spring easing. Icons are 23px inline SVG line icons
    (copy the four from the preview).
  - **+** button: 66px glass circle holding a 50px dark green circle with a white plus.
  - **Minimise on scroll:** scrolling down shrinks the bar to 52px and hides the labels. Scrolling up
    or switching tabs restores it. Use a passive scroll listener.
- Tabs map to the existing views: Week = `view-plan`, List = `view-list`, Rewards = `view-rewards`,
  Me = `view-settings`. Keep the `#plan`, `#list`, `#rewards`, `#settings` hashes working.
- Bottom padding on every screen so the last item clears the dock (about 130px, 210px on List).
- `viewport-fit=cover` in the viewport meta of all pages, and safe-area padding at the top.

## 5. Screens

**Week**
- Dark green budget hero card: weekly budget, people pill, lime progress bar, "Planned X" and "Y left"
  (or the over-budget message).
- "Dinners" header with the count, then meal cards: 52px emoji thumb, day, name, minutes, cost, and a
  small "Change" pill.
- **Swipe left** on a meal card: the card follows the finger (pointer events, `touch-action: pan-y`), a lime
  "Make it cheaper" layer shows behind it, and releasing past about 90px runs the existing cheaper swap.
  Short swipes spring back. A plain tap on the card opens the recipe sheet.
- **Change** opens a sheet with four rows: Make it cheaper (show the recipe it would pick and the saving,
  for example "−1.300"), Make it healthier, Make it faster, Something new. Use the existing `Planner.swap`.
- Hide the desktop "New plan", "Open grocery list" buttons and the Store/Points card and Close-week card
  on mobile. Those actions move to the + sheet.

**List**
- The store becomes a glass chip in the header ("Carrefour ▾") that opens a store sheet.
- Category filter chips (All, Produce, Meat & Fish…) in a horizontal scroller.
- Rows at least 58px tall with a 26px rounded checkbox. The whole row is the tap target.
  "At home" items keep the tag.
- **Summary bar:** glass, fixed just above the dock, showing Total and "Picked up X of Y".
- The List tab badge shows the number of items not yet picked up, and hides at 0.
- Hide Print on mobile.

**Rewards**
- Points card (points, level pill, progress, "N points to Level X").
- Coupons as a horizontal scroll-snap row of cards (about 78% width). Locked ones are dashed and muted.
- History as a grouped card list.

**Me (Settings)**
- Profile row (avatar, name, email).
- "My plan" grouped rows with value and chevron: Budget, Household, Dinners per week, How I eat,
  Allergies, Skip these, Store, At home. Each opens a sheet holding the matching existing controls, with
  Save and Cancel. Saving uses the existing settings save logic. Offer "Save and rebuild this week" where
  it applies (budget, household, food).
- "App" group: **Solid bars** switch (stores `nb_glass=solid` in localStorage and sets
  `data-glass="solid"` on `<html>`), Sign out, Delete account (inside a confirm sheet).

**+ Quick actions sheet**
New plan for this week (confirm sheet), Log what I spent (opens the close-week sheet with the BHD input;
if the week is closed, show the result instead), Change store, I already have… (opens the At home sheet).

**Sheets in general**
- Reuse the existing `#modal` on mobile: restyle it as a bottom sheet (8px inset, 38px radius, slides up
  with `--ease`, scrim at rgba(7,42,24,.32)), add a grab handle, and enable drag-to-dismiss on the handle.
- Primary buttons in sheets are 54px tall, full width, 16px radius.
- Return focus to the element that opened the sheet when it closes.

## 6. Other pages on mobile

- **onboarding.html:** step card becomes full-bleed. Back and Continue sit in a sticky bottom bar with
  safe-area padding. Big tap targets for options and chips.
- **auth.html:** single column (already), comfortable spacing, sticky nothing.
- **index.html:** already responsive. Make the hero buttons full width under 480px and check every section.
- **about.html, 404.html:** check they read well at 390px.
- **All form inputs must be at least 16px font size on mobile** so iPhone does not zoom in on focus.

## 7. Installable on the phone (PWA basics)

- Add `manifest.webmanifest` (name NutriBudget, short_name NutriBudget, start_url `/app.html`,
  display `standalone`, background `#f6f5ef`, theme `#0b3a23`) and PNG icons 192, 512 and a 180px
  apple-touch-icon (a simple green leaf on dark green, generated by a small script, no external assets).
- Meta: `theme-color`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`.
- Serve the manifest and icons from the static allow-list in server.js.
- No service worker needed for this release.

## 8. Demo on a real phone

- The server must listen on all interfaces (`0.0.0.0`) and print both URLs on start:
  `On this computer: http://localhost:3000` and `On your phone (same Wi-Fi): http://192.168.x.x:3000`.
- Add a README section "Open it on your phone": same Wi-Fi, type the second URL, optional Add to Home Screen.
  Note that some university Wi-Fi networks block device-to-device traffic; the fix is the laptop's hotspot
  or the phone's hotspot. Note the fallback: Chrome DevTools device mode on the laptop.
- Update the Windows and Mac launchers to print the phone URL too.

## 9. Accessibility and motion

- Tap targets at least 44×44px. Labels on icon-only buttons. Visible focus.
- `role="tablist"`/`role="tab"`/`aria-selected` on the tab bar; `role="dialog"` and `aria-modal` on sheets;
  `role="switch"` on Solid bars.
- `prefers-reduced-motion: reduce` turns off the lens slide, sheet slide and swipe animations.
- Animate only `transform` and `opacity`.

## 10. Tap budget (check these on the mobile layout)

| Task | Target |
|---|---|
| Make a meal cheaper | 1 swipe, or 2 taps (Change, Make it cheaper) |
| Tick a grocery item | 1 tap |
| Change store | 2 taps from List |
| Log spend and close the week | 3 taps (+, Log what I spent, Close) plus typing |
| Change the budget | 3 taps from any tab (Me, Budget, Save) plus typing |

## 11. QA (all must pass)

1. Desktop and tablet (1280 and 900px) screenshots of every page match the pre-mobile screenshots.
2. At 390×844 and 375×667: every screen matches `docs/mobile-preview.html` in layout and behaviour.
3. Swipe-to-cheaper, every Change option, item ticks, store change, close week, budget edit,
   Solid bars, sign out and delete account all work on mobile and save to the server.
4. Sheets: open, drag to close, tap outside to close, Escape to close, focus returns.
5. Tab bar minimises on scroll down and returns on scroll up; the badge count is right.
6. No horizontal scroll on any page at 360, 375, 390 and 430px.
7. No input zooms on focus (all inputs 16px or more).
8. The phone URL works from another device on the same network (test with a second browser using the LAN IP).
9. The manifest is valid and the app opens standalone after Add to Home Screen (Chrome DevTools Application tab).
10. No console errors and no external requests. `npm test` passes, with new Playwright tests for the mobile flow.
