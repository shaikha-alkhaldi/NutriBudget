'use strict';
/* Desktop regression screenshots.
     node tests/snapshots.js shoot <outDir> [baseDb] [appRoot]   screenshots of every page at 1280 and 900 px
     node tests/snapshots.js compare <dirA> <dirB>      pixel compare two runs
   Use the same baseDb for both runs so the demo data (random plan) is identical. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

async function shoot(outDir, baseDb, root) {
  root = path.resolve(root || path.join(__dirname, '..'));   // which copy of the app to serve (lets you shoot an older checkout)
  const { open } = require(path.join(root, 'server', 'db'));
  const { createServer } = require(path.join(root, 'server.js'));
  const { seed } = require(path.join(root, 'scripts', 'seed-demo'));
  const { launch } = require('./browser');
  fs.mkdirSync(outDir, { recursive: true });
  if (!fs.existsSync(baseDb)) { const d = open(baseDb); await seed(d); d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close(); }
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nb-snap-')), 'snap.db');
  fs.copyFileSync(baseDb, tmp);
  const db = open(tmp);
  const server = createServer(db, { log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://localhost:' + server.address().port;
  const browser = await launch();
  const settle = async (p) => { await p.waitForLoadState('networkidle'); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(450); };
  for (const w of [1280, 900]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
    const p = await ctx.newPage();
    // full page for normal screens; overlays (fixed position) are shot as the visible viewport only
    const snap = async (name, overlay) => { await settle(p); await p.screenshot({ path: path.join(outDir, `${w}-${name}.png`), fullPage: !overlay, animations: 'disabled' }); };
    for (const [name, url] of [['index', '/'], ['auth', '/auth.html'], ['signup', '/auth.html?mode=signup'], ['about', '/about.html'], ['404', '/missing']]) {
      await p.goto(base + url); await snap(name);
    }
    await p.goto(base + '/auth.html');
    await p.fill('#email', 'demo@nutribudget.app'); await p.fill('#password', 'demo1234'); await p.click('#submit');
    await p.waitForURL('**/app.html'); await p.waitForSelector('.meal-card');
    for (const v of ['plan', 'list', 'rewards', 'settings']) { await p.click(`#tabs [data-view=${v}]`); await snap('app-' + v); }
    await p.click('#tabs [data-view=plan]'); await p.click('[data-open="0"]'); await snap('modal-recipe', true);
    await p.keyboard.press('Escape');
    await p.click('[data-swap="1"]'); await snap('swap-menu', true);
    await p.click('body', { position: { x: 5, y: 300 } });
    await p.click('#closeWeek'); await snap('modal-close', true);
    await p.keyboard.press('Escape');
    await p.click('#avatar'); await snap('user-menu', true);
    await ctx.close();
    // onboarding with a fresh account (email fixed per width so the page is identical between runs)
    const c2 = await browser.newContext({ viewport: { width: w, height: 900 } });
    const p2 = await c2.newPage();
    await p2.goto(base + '/auth.html?mode=signup');
    await p2.fill('#name', 'Snap'); await p2.fill('#email', `snap${w}@example.com`); await p2.fill('#password', 'secret1');
    await p2.click('#submit'); await p2.waitForURL('**/onboarding.html');
    for (let s = 1; s <= 5; s++) {
      await settle(p2); await p2.screenshot({ path: path.join(outDir, `${w}-onboarding-${s}.png`), fullPage: true, animations: 'disabled' });
      if (s < 5) await p2.click('#next');
    }
    await c2.close();
  }
  await browser.close();
  await new Promise(r => server.close(r)); db.close();
  console.log('Saved', fs.readdirSync(outDir).length, 'screenshots to', outDir);
}

/* minimal PNG decoder (8-bit RGB/RGBA, non-interlaced, as Chromium writes them) */
function decode(file) {
  const buf = fs.readFileSync(file);
  let pos = 8, w, h, ct, idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = out.subarray(y * stride, (y + 1) * stride), prev = y ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? row[x - bpp] : 0, b = prev ? prev[x] : 0, c = prev && x >= bpp ? prev[x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      row[x] = v & 255;
    }
  }
  return { w, h, bpp, px: out };
}

function compare(a, b) {
  const files = fs.readdirSync(a).filter(f => f.endsWith('.png')).sort();
  let bad = 0;
  for (const f of files) {
    const fb = path.join(b, f);
    if (!fs.existsSync(fb)) { console.log('MISSING ', f); bad++; continue; }
    if (fs.readFileSync(path.join(a, f)).equals(fs.readFileSync(fb))) { console.log('SAME    ', f); continue; }
    const A = decode(path.join(a, f)), B = decode(fb);
    if (A.w !== B.w || A.h !== B.h) { console.log(`DIFFER   ${f}: size ${A.w}x${A.h} vs ${B.w}x${B.h}`); bad++; continue; }
    let n = 0, minY = Infinity, maxY = -1;
    for (let i = 0; i < A.px.length; i += A.bpp) {
      if (A.px[i] !== B.px[i] || A.px[i + 1] !== B.px[i + 1] || A.px[i + 2] !== B.px[i + 2]) { n++; const y = Math.floor(i / (A.w * A.bpp)); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
    if (n === 0) console.log('SAME    ', f, '(pixels identical)');
    else { console.log(`DIFFER   ${f}: ${n} pixels, rows ${minY} to ${maxY}`); bad++; }
  }
  console.log(`\n${files.length - bad} of ${files.length} identical`);
  process.exit(bad ? 1 : 0);
}

const [cmd, x, y] = process.argv.slice(2);
if (cmd === 'shoot') shoot(x, y || path.join(os.tmpdir(), 'nb-snap-base.db'), process.argv[5]).catch(e => { console.error(e); process.exit(1); });
else if (cmd === 'compare') compare(x, y);
else console.log('usage: node tests/snapshots.js shoot <dir> [baseDb] | compare <dirA> <dirB>');
