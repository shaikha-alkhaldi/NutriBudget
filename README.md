# NutriBudget

Eat better. Spend smarter. A weekly meal plan (breakfast, lunch, dinner or any mix, 1 to 7 days) that fits your
budget (BHD), your food preferences, your supermarket and what you already have at home, including ready meals.

## Run NutriBudget in 1 minute

You only need the **NutriBudget** folder. It works on Windows and Mac. You do not need the internet,
except the very first time if the computer does not have Node.js yet (NutriBudget installs it for you).

### Option A, easiest: double-click

- **Windows:** double-click **Start NutriBudget (Windows).bat**
- **Mac:** double-click **Start NutriBudget (Mac).command**

A window opens, and then NutriBudget opens in your web browser.

The first time only:
- **Mac:** if macOS says the file is from an unidentified developer, right-click the file, choose **Open**,
  then click **Open** again.
- **Mac:** if Node.js is missing, the Mac asks for your password. Type the password you use to log in
  to the Mac and press Return. Nothing appears while you type. That is normal.
- **Windows:** if a blue "Windows protected your PC" box appears, click **More info**, then **Run anyway**.
- **Windows:** if Node.js is missing, Windows asks "Do you want to allow this app to make changes?". Click **Yes**.

### Option B: copy and paste one command

First put the **NutriBudget** folder on your Desktop (Downloads or Documents also work).

**Windows:** open the Start menu, type **PowerShell**, open it, paste this and press Enter:

```powershell
$places = @([Environment]::GetFolderPath('Desktop'), "$HOME\Desktop", "$HOME\Downloads", [Environment]::GetFolderPath('MyDocuments'), "$HOME\Documents", "$HOME\OneDrive\Desktop", "$HOME\OneDrive\Documents"); if ($env:OneDrive) { $places += "$env:OneDrive\Desktop", "$env:OneDrive\Documents" }
$nb = $null; foreach ($d in $places) { foreach ($p in "$d\NutriBudget", "$d\NutriBudget\NutriBudget") { if (-not $nb -and (Test-Path -LiteralPath "$p\server.js")) { $nb = $p } } }
if ($nb) { Write-Host "Found NutriBudget in $nb"; Start-Process -FilePath "$nb\Start NutriBudget (Windows).bat" -WorkingDirectory $nb } else { Write-Host "Could not find the NutriBudget folder. Put the NutriBudget folder on your Desktop, then paste this again." -ForegroundColor Yellow }
```

**Mac:** open **Terminal** (press Command and Space, type Terminal, press Return), paste this and press Return:

```bash
NB=""; for d in "$HOME/Desktop" "$HOME/Downloads" "$HOME/Documents"; do for p in "$d/NutriBudget" "$d/NutriBudget/NutriBudget"; do if [ -z "$NB" ] && [ -f "$p/server.js" ]; then NB="$p"; fi; done; done
if [ -n "$NB" ]; then echo "Found NutriBudget in $NB"; bash "$NB/Start NutriBudget (Mac).command"; else echo "Could not find the NutriBudget folder. Put the NutriBudget folder on your Desktop (so it is at $HOME/Desktop/NutriBudget), then paste this again."; fi
```

Both commands find the folder and run the same launcher as Option A. So they also install Node.js LTS
when it is missing (Windows with winget, Mac with the official installer from nodejs.org), start
NutriBudget and open the browser.

### Log in

| | |
|---|---|
| Email | `demo@nutribudget.app` |
| Password | `demo1234` |

The demo family has a plan for this week, a grocery list, 420 points (Level 2) and seven weeks of history.

A second ready-made account, handy for testing on a phone:

| | |
|---|---|
| Email | `s@gmail.com` |
| Password | `s@gmail.com` |

It has a plan and grocery list for this week, 20 points and no history yet. You can also create your own account.

### Stop it

Close the NutriBudget window (the black or white window with the text). On a Mac, click **Terminate** if asked.

### Reset the demo

1. Close the NutriBudget window.
2. Double-click **Reset Demo (Windows).bat** or **Reset Demo (Mac).command**.
3. Start NutriBudget again.

### Open it on your phone

NutriBudget has a phone layout with a tab bar, so it feels like an app.

1. Start NutriBudget on the laptop as above.
2. Connect the phone to the **same Wi-Fi** as the laptop.
3. The NutriBudget window shows two addresses:
   ```
   On this computer:            http://localhost:3000
   On your phone (same Wi-Fi):  http://192.168.1.20:3000
   ```
   Type the second one (your numbers will differ) into the phone's browser and log in.
4. Optional: add it to the home screen. iPhone: Share, then **Add to Home Screen**.
   Android (Chrome): menu, then **Add to Home screen** or **Install app**. It opens full screen with its own icon.

The first time, the laptop may ask whether Node.js may accept incoming connections
(Windows: "Allow Node.js on private networks"; Mac: "accept incoming network connections"). Click **Allow**.

**If the phone cannot open the address:**
- Some university and office Wi-Fi networks block devices from talking to each other. Use a hotspot instead:
  turn on the laptop's hotspot and connect the phone to it, or turn on the phone's hotspot and connect the laptop to it.
  Then start NutriBudget again so it shows the new address.
- Check that the phone is not on mobile data and that the address includes the `:3000` part.
- No second device at all? On the laptop, open Chrome, press F12 (Mac: Cmd+Option+I), click the phone and tablet icon
  (device mode) and pick an iPhone. You get the same phone layout in the laptop's browser.

### Let your class try it

1. Start NutriBudget on the presenting laptop.
2. Open **http://localhost:3000/phone.html** on the laptop (the NutriBudget window prints it as
   "Share with your class", and the landing page footer links to it as **Share with class**).
3. Press **Show QR code for the class**, then **Full screen** for the projector.
4. Everyone connects to the same Wi-Fi as the laptop and scans the code with their phone camera.
   They can create their own account or use `demo@nutribudget.app` / `demo1234`.
   The page counts how many devices have connected in the last 10 minutes.

Wi-Fi tips:
- The address comes from the network the laptop is on right now. If you change network, press **Refresh address**.
  If the laptop has several networks (Wi-Fi and Ethernet, for example), pick the right one in the small dropdown;
  Wi-Fi is chosen by default.
- Many university and guest Wi-Fi networks stop devices from reaching each other, so phones cannot open the address.
  The fix is a hotspot: turn on the laptop's hotspot (Windows: Settings, Network, Mobile hotspot; Mac: Internet Sharing)
  and have the class join it, or join the laptop to a phone's Personal Hotspot. Then press **Refresh address**.
- Phones must use Wi-Fi, not mobile data, and the address must include the `:3000` part.
- The first time, allow Node.js through the firewall when the laptop asks (see "Open it on your phone").
- `phone.html` only shows the code on the presenting computer. On a phone it says
  "Open this page on the presenting computer".

### Share with your class over the internet

This works even when the Wi-Fi blocks phones from reaching the laptop, and on mobile data. No account is needed.

1. Double-click **Share Online (Mac).command** or **Share Online (Windows).bat** (or run `npm run share`).
   The first time it downloads Cloudflare's free tunnel tool (`cloudflared`) into the `tools` folder.
2. After about 10 seconds the window shows a link like `https://some-random-words.trycloudflare.com`
   and opens the **Share with class** page.
3. On that page press **Show QR code for the class**. **Online link (any network)** is chosen already.
   Press **Full screen** for the projector.
4. Everyone scans the code. It works on any Wi-Fi or on mobile data.

Good to know:
- **While sharing is on, anyone with the link can open the app.** Close the Share Online window to turn it off.
  The link stops working straight away.
- The link is new every time you start sharing, so show the QR code again after a restart.
- The laptop must stay on, awake and online the whole time. If it sleeps or loses internet, the link stops.
- If the online link does not work (no internet, or the network blocks Cloudflare), use **Same Wi-Fi** on the
  Share with class page instead.
- New accounts are limited to 60 per network per hour, and wrong passwords are limited per account,
  so a stranger with the link cannot flood the app.

### If something goes wrong

- **The browser did not open.** Look at the NutriBudget window. It shows a line like
  "NutriBudget is running at http://localhost:3000". Type that address into your browser.
- **Share Online says Cloudflare did not give a link.** The laptop is offline or the network blocks Cloudflare.
  Details are in `data/cloudflared.log`. Use Same Wi-Fi sharing instead.
- **Port in use.** Nothing to do. If port 3000 is busy, NutriBudget uses 3001, 3002 and so on.
  The window shows the right address. If NutriBudget is already running, it just opens the browser again.
- **Node.js will not install (school or work laptop).** Installing needs administrator rights.
  Ask your IT admin to install Node.js LTS from https://nodejs.org, then double-click the Start file again.
- **"Could not open the database".** The folder may be read-only, for example on some USB sticks.
  Copy the NutriBudget folder to your Desktop and start it from there.
- **The window closes or shows an error.** Read the message in the window. It says what went wrong in plain words.
  Then try again, or ask for help with a photo of the window.

---

## Technical details

### Requirements

- **Node.js 22.5 or newer** (built-in SQLite). Check with `node -v`. Tested on Node 26.
- No `npm install` is needed to run the app. There are zero runtime dependencies.
- No internet is needed. Fonts and everything else are served from this folder.

### Run it

```
npm start
```

Then open http://localhost:3000

(`node server.js` works too. If port 3000 is busy, the next free port is used. `PORT=4000 npm start` forces a port.
`node server.js --open` also opens the browser; the launchers use this.)

On the first start the server creates `data/nutribudget.db` and a demo account.

### Demo login

| | |
|---|---|
| Email | `demo@nutribudget.app` |
| Password | `demo1234` |

The demo family plans dinners only, 5 days a week, and has a plan and grocery list for this week, **420 points (Level 2)** and seven closed weeks of history.

Second account: `s@gmail.com` / `s@gmail.com` (name S). 45 BHD weekly, 2 adults, dinner on 5 days, Carrefour, nothing at home,
a plan and list for this week, 20 points (first-plan bonus only), no closed weeks. Both accounts are created on first start
and by `npm run reset`; an account that already exists is never created twice.

### Reset the demo

Before presenting, put everything back to the starting state (stop the server first):

```
npm run reset
npm start
```

`reset` deletes the database and rebuilds the demo account.

### Tests

```
npm test            # API tests (node:test) + browser tests (Playwright)
npm run test:api    # API and planner tests only, no extra tools needed
```

The browser tests need the dev dependency once: `npm install` (installs Playwright) and a Chromium browser
(`npx playwright install chromium`). The app itself never needs either. The folder is shipped without
`node_modules/` and `data/`, so run `npm install` before `npm test` on a new computer.

### Project structure

```
server.js            HTTP server: static files + JSON API
server/db.js         opens SQLite, prepared statements, transactions
server/schema.sql    tables
server/auth.js       scrypt hashing, sessions, cookies, rate limit
server/routes.js     API handlers (points and budget are computed here)
server/planner-vm.js loads js/planner.js on the server so rules are not duplicated
server/runtime.js    Node version check, free port, phone address, opening the browser
"Start NutriBudget (Windows).bat" / "Start NutriBudget (Mac).command"   double-click launchers
"Reset Demo (Windows).bat" / "Reset Demo (Mac).command"                 double-click reset
scripts/seed-demo.js creates the demo account with history
scripts/reset.js     deletes the database and reseeds it
scripts/make-icons.js draws the app icons in img/ (no external assets)
scripts/share.js     shares NutriBudget online with a Cloudflare quick tunnel (npm run share)
"Share Online (Windows).bat" / "Share Online (Mac).command"               double-click online sharing
server/client.js     who sent a request (this computer, the Wi-Fi, or the online tunnel)
tools/               cloudflared, downloaded on first use (not in git)
js/db.api.js         front-end data layer (calls the API)
js/db.js             localStorage demo adapter, kept as an offline fallback
js/planner.js        pure planner logic (no storage)
js/data.js           food taxonomy, ingredients and ready meals, recipes (with meal types), stores, prices
js/athome.js         "What's already at home" picker (search, categories, Selected), onboarding and Settings
css/styles.css       all styles
css/mobile.css       phone layout (768px and below only)
js/mobile.js         phone tab bar, bottom sheets, swipe to make cheaper
manifest.webmanifest lets phones add NutriBudget to the home screen
js/vendor/qrcode.js  QR code library (MIT), used by phone.html (Share with class)
img/                 app icons
fonts/               Inter (self-hosted)
index.html auth.html onboarding.html app.html about.html 404.html phone.html
tests/               API tests, planner tests and Playwright end-to-end tests
data/                SQLite database (created on first run, not in git)
```

`about.html` ("How it works (technical)") explains the architecture for the presentation.

### Forgot password

There is no email service in local mode. Choosing "Forgot password" prints a reset link in the server console and
shows the same message for every address. Real reset emails are a next step.

### Troubleshooting

- **"Port 3000 is already in use"**: another program is using it. Start on another port: `PORT=3001 npm start`.
- **"NutriBudget needs Node 22.5 or newer"** or `Cannot find module 'node:sqlite'`: your Node is too old.
  Install Node 22 or newer from nodejs.org (or `nvm install 22 && nvm use`, the repo has an `.nvmrc`).
- **An experimental warning about SQLite**: harmless. `npm start` hides it.
- **The page says it cannot reach the server**: the server is not running. Run `npm start` in this folder.
- **Something looks wrong with the demo data**: stop the server, run `npm run reset`, start again.
