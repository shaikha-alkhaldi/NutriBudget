'use strict';
/* Shared test helper: launch Chromium through Playwright (dev dependency only). */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) { console.error('Playwright is not installed. Run: npm install'); process.exit(2); }

function findBrowser() {
  const roots = [path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'), path.join(os.homedir(), '.cache', 'ms-playwright')];
  if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'ms-playwright'));
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    for (const d of fs.readdirSync(r).filter(x => x.startsWith('chromium_headless_shell')).sort().reverse()) {
      const base = path.join(r, d);
      for (const sub of fs.readdirSync(base)) {
        for (const name of ['chrome-headless-shell', 'chrome-headless-shell.exe']) {
          const exe = path.join(base, sub, name);
          if (fs.existsSync(exe)) return exe;
        }
      }
    }
  }
  return null;
}
async function launch() {
  try { return await chromium.launch(); }
  catch (e) {
    const exe = findBrowser();
    if (!exe) throw e;
    return chromium.launch({ executablePath: exe });
  }
}
module.exports = { launch, chromium };
