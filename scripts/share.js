'use strict';
/* Share NutriBudget over the internet with a Cloudflare quick tunnel. No account, no login.

     npm run share            (or double-click "Share Online")
     node scripts/share.js --open   also opens the Share with class page when the link is ready

   1. Finds cloudflared (on PATH or in tools/), or downloads the official build for this computer
      from Cloudflare's GitHub releases into tools/ and checks its SHA-256 checksum.
   2. Starts NutriBudget, or uses the copy that is already running.
   3. Starts the tunnel, waits until the public https://....trycloudflare.com link really answers,
      prints it, and tells the server (data/share.json) so the Share with class page can show it.
   4. Closing the window or pressing Ctrl+C stops the tunnel (and the server, if this started it).
   Built-in modules only. */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const TOOLS = path.join(ROOT, 'tools');
const DATA = path.join(ROOT, 'data');
const SHARE_FILE = path.join(DATA, 'share.json');
const LOG_FILE = path.join(DATA, 'cloudflared.log');
const WIN = process.platform === 'win32';
const EXE = WIN ? 'cloudflared.exe' : 'cloudflared';
const OPEN = process.argv.includes('--open');
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const bold = s => (tty ? '\x1b[1m' + s + '\x1b[0m' : s);
const green = s => (tty ? '\x1b[1;32m' + s + '\x1b[0m' : s);

const say = (...a) => console.log(...a);
function fail(msg) {
  say('');
  say('Something went wrong: ' + msg);
  say('You can still share over Wi-Fi: double-click Start NutriBudget and open Share with class.');
  cleanup();
  process.exit(1);
}

/* ---------- 1. cloudflared ---------- */

function assetName() {
  const arch = process.arch;
  if (process.platform === 'darwin') return arch === 'arm64' ? 'cloudflared-darwin-arm64.tgz' : 'cloudflared-darwin-amd64.tgz';
  // There is no Windows arm64 build: Windows on ARM runs the x86 build through its built-in emulation.
  if (WIN) return arch === 'x64' ? 'cloudflared-windows-amd64.exe' : arch === 'arm64' ? 'cloudflared-windows-386.exe' : 'cloudflared-windows-386.exe';
  if (process.platform === 'linux') return { x64: 'cloudflared-linux-amd64', arm64: 'cloudflared-linux-arm64', arm: 'cloudflared-linux-arm', ia32: 'cloudflared-linux-386' }[arch];
  return null;
}

function works(cmd) {
  try { return spawnSync(cmd, ['--version'], { stdio: 'ignore', timeout: 15000, windowsHide: true }).status === 0; }
  catch (e) { return false; }
}

async function findCloudflared() {
  if (works('cloudflared')) return 'cloudflared';
  const local = path.join(TOOLS, EXE);
  if (fs.existsSync(local) && works(local)) return local;
  await download(local);
  if (!works(local)) fail('the tunnel tool was downloaded but does not start on this computer.');
  return local;
}

async function download(target) {
  const asset = assetName();
  if (!asset) fail('online sharing is not available for this kind of computer (' + process.platform + ' ' + process.arch + ').');
  say('Downloading the Cloudflare tunnel tool (about 20 to 55 MB, only the first time)...');
  const headers = { 'User-Agent': 'NutriBudget-share', Accept: 'application/vnd.github+json' };
  let url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/' + asset;
  // Two checksums: GitHub's digest of the download itself, and the release notes' SHA-256, which for
  // the Mac .tgz files is the checksum of the program inside the archive.
  let digest = null, notes = null;
  try {
    const rel = await (await fetch('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', { headers, signal: AbortSignal.timeout(20000) })).json();
    const a = (rel.assets || []).find(x => x.name === asset);
    if (a) { url = a.browser_download_url; if (/^sha256:[a-f0-9]{64}$/.test(a.digest || '')) digest = a.digest.slice(7); }
    const m = new RegExp(asset.replace(/\./g, '\\.') + ':\\s*([a-f0-9]{64})').exec(rel.body || '');
    if (m) notes = m[1];
  } catch (e) {
    say('(Could not read the release notes, so the checksum cannot be checked. Downloading anyway.)');
  }
  let buf;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'NutriBudget-share' }, signal: AbortSignal.timeout(180000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    buf = Buffer.from(await r.arrayBuffer());
  } catch (e) {
    fail('could not download the tunnel tool (' + e.message + '). Check that this computer is online.');
  }
  const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
  const bad = () => fail('the downloaded tunnel tool did not pass its safety check (checksum). Try again later.');
  if (digest && sha256(buf) !== digest) bad();
  fs.mkdirSync(TOOLS, { recursive: true });
  if (asset.endsWith('.tgz')) {
    const tgz = path.join(TOOLS, asset);
    fs.writeFileSync(tgz, buf);
    try { execFileSync('tar', ['-xzf', tgz, '-C', TOOLS]); }
    catch (e) { fail('could not unpack the tunnel tool: ' + e.message); }
    fs.rmSync(tgz, { force: true });
    if (notes && sha256(fs.readFileSync(target)) !== notes) { fs.rmSync(target, { force: true }); bad(); }
  } else {
    if (notes && sha256(buf) !== notes) bad();
    fs.writeFileSync(target, buf);
  }
  if (digest || notes) say('Download checked: its SHA-256 checksum matches Cloudflare\'s release.');
  if (!WIN) fs.chmodSync(target, 0o755);
  if (process.platform === 'darwin') {
    try { execFileSync('xattr', ['-d', 'com.apple.quarantine', target], { stdio: 'ignore' }); } catch (e) { /* not quarantined */ }
  }
}

/* ---------- 2. NutriBudget server ---------- */

let server = null;        // child process, only when this script started it
let tunnel = null;

function startServer() {
  return new Promise((resolve) => {
    say('Starting NutriBudget...');
    server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'server.js')], {
      cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true
    });
    let out = '', done = false;
    server.stdout.on('data', d => {
      out += d.toString();
      const m = /NutriBudget is (already )?running at http:\/\/localhost:(\d+)/.exec(out);
      if (m && !done) {
        done = true;
        if (m[1]) say('NutriBudget is already running, so it will be shared.');
        resolve(+m[2]);
      }
    });
    server.on('exit', code => {
      const wasOurs = server; server = null;
      if (!done) { say(out.trim()); fail('NutriBudget did not start (see the message above).'); }
      else if (wasOurs && code !== 0 && tunnel) { say(''); say('NutriBudget stopped, so online sharing stops too.'); cleanup(); process.exit(1); }
    });
  });
}

/* ---------- 3. tunnel ---------- */

function startTunnel(cmd, port) {
  return new Promise((resolve) => {
    say('Opening the online link (this takes about 10 seconds)...');
    fs.mkdirSync(DATA, { recursive: true });
    const log = fs.createWriteStream(LOG_FILE);
    tunnel = spawn(cmd, ['tunnel', '--no-autoupdate', '--url', 'http://localhost:' + port], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let found = false, text = '';
    const timer = setTimeout(() => { if (!found) fail('Cloudflare did not give an online link within a minute. Check that this computer is online. Details are in data/cloudflared.log.'); }, 60000);
    const onData = d => {
      log.write(d);
      if (found) return;
      text += d.toString();
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text);
      if (m && !/api\.trycloudflare\.com/.test(m[0])) { found = true; clearTimeout(timer); resolve(m[0]); }
    };
    tunnel.stdout.on('data', onData);
    tunnel.stderr.on('data', onData);
    tunnel.on('error', e => fail('could not start the tunnel tool: ' + e.message));
    tunnel.on('exit', code => {
      tunnel = null;
      if (stopping) return;
      say('');
      say(found ? 'The online link stopped working (the tunnel closed). Run Share Online again for a new link.'
                : 'Cloudflare refused to open a link. Check that this computer is online. Details are in data/cloudflared.log.');
      cleanup(); process.exit(1);
    });
  });
}

async function waitUntilOnline(url) {
  const until = Date.now() + 120000;
  while (Date.now() < until) {
    try {
      const r = await fetch(url + '/api/health', { signal: AbortSignal.timeout(6000), cache: 'no-store' });
      if (r.ok && (await r.json()).app === 'NutriBudget') return true;
    } catch (e) { /* the new address is not reachable yet */ }
    await new Promise(r => setTimeout(r, 2000));
  }
  return false;
}

/* ---------- 4. stop cleanly ---------- */

let stopping = false;
function cleanup() {
  stopping = true;
  try {
    const s = JSON.parse(fs.readFileSync(SHARE_FILE, 'utf8'));
    if (s.pid === process.pid) fs.rmSync(SHARE_FILE, { force: true });
  } catch (e) { /* nothing to remove */ }
  if (tunnel) { try { tunnel.kill(); } catch (e) { /* already gone */ } tunnel = null; }
  if (server) { try { server.kill(); } catch (e) { /* already gone */ } server = null; }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  try { process.on(sig, () => { say(''); say('Online sharing stopped.'); cleanup(); process.exit(0); }); } catch (e) { /* signal not on this OS */ }
}
process.on('exit', cleanup);

(async () => {
  const cmd = await findCloudflared();
  const port = await startServer();
  const url = await startTunnel(cmd, port);
  say('Checking that the link works from the internet...');
  if (!(await waitUntilOnline(url))) fail('the online link did not answer within two minutes. Check that this computer is online.');
  fs.writeFileSync(SHARE_FILE, JSON.stringify({ url, port, pid: process.pid, startedAt: Date.now() }));
  const share = 'http://localhost:' + port + '/phone.html';
  const line = '='.repeat(Math.max(60, url.length + 10));
  say('');
  say(line);
  say('');
  say('   ' + bold('NutriBudget is online. Anyone with this link can open it:'));
  say('');
  say('   ' + green(url));
  say('');
  say('   Show it as a QR code: open ' + share);
  say('   on this computer and press "Online link (any network)".');
  say('');
  say('   ' + bold('Close this window (or press Ctrl+C) to stop sharing.'));
  say('   The link is new every time you start sharing.');
  say('');
  say(line);
  if (OPEN) require('../server/runtime').openBrowser(share);
})().catch(e => fail(e.message));
