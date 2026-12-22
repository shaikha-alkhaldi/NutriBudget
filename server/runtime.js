'use strict';
/* Small helpers for starting NutriBudget on any computer: Node version check, SQLite flag fallback,
   finding a free port, and opening the browser. Built-in modules only. */
const http = require('node:http');
const { spawn } = require('node:child_process');
const os = require('node:os');

function nodeOk() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major > 22 || (major === 22 && minor >= 5);
}
function checkNode() {
  if (nodeOk()) return;
  console.error('NutriBudget needs Node.js 22.5 or newer. This computer has ' + process.versions.node + '.');
  console.error('Install the LTS version from https://nodejs.org and try again.');
  process.exit(1);
}

/* Node 22.5 to 22.12 only load node:sqlite with --experimental-sqlite.
   If it is missing, run this same script again with the flag. Returns true when it re-launched. */
function ensureSqlite(script) {
  try { require('node:sqlite'); return false; }
  catch (e) {
    if (process.execArgv.includes('--experimental-sqlite')) throw e;
    const child = spawn(process.execPath,
      ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', script, ...process.argv.slice(2)],
      { stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code == null ? 1 : code));
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
    return true;
  }
}

/* Is a NutriBudget server already answering on this port? */
function isNutriBudget(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 800 }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d).app === 'NutriBudget'); } catch (e) { resolve(false); } });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

/* Listen on `start`, or the next free port. Returns { port } or { already: port } when
   NutriBudget is already running there. With fixed = true only `start` is tried. */
async function listenOnFreePort(server, start, fixed) {
  for (let port = start; port < start + 20; port++) {
    const result = await new Promise((resolve) => {
      const onError = (e) => { server.off('listening', onOk); resolve(e); };
      const onOk = () => { server.off('error', onError); resolve(null); };
      server.once('error', onError); server.once('listening', onOk);
      server.listen(port);
    });
    if (!result) return { port };
    if (result.code !== 'EADDRINUSE' && result.code !== 'EACCES') throw result;
    if (await isNutriBudget(port)) return { already: port };
    if (fixed) { const e = new Error('Port ' + port + ' is already used by another program.'); e.code = 'EADDRINUSE'; throw e; }
  }
  throw new Error('Could not find a free port between ' + start + ' and ' + (start + 19) + '.');
}

/* This computer's IPv4 addresses on local networks, best first, each with a friendly label:
   [{ ip: '192.168.0.136', name: 'en0', label: 'Wi-Fi' }].
   Virtual adapters (WSL, Docker, virtual machines) are never listed: a phone cannot reach them.
   VPN-style addresses are listed only when nothing else exists. */
const VIRTUAL = /vethernet|wsl|docker|vmnet|vbox|virtualbox|vmware|hyper-v|awdl|llw|loopback|anpi|ap1/i;
const VPN = /utun|tun\d|tap\d|ppp|ipsec|wireguard|wg\d|zerotier|tailscale|nordlynx|vpn/i;
let macPorts = null;   // macOS device name -> hardware port ("en0" -> "Wi-Fi")
function macHardwarePorts() {
  if (macPorts) return macPorts;
  macPorts = {};
  try {
    const out = require('node:child_process').execFileSync('networksetup', ['-listallhardwareports'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
    let port = null;
    for (const line of out.split('\n')) {
      const m = /^Hardware Port: (.+)$/.exec(line), d = /^Device: (.+)$/.exec(line);
      if (m) port = m[1].trim();
      else if (d && port) { macPorts[d[1].trim()] = port; port = null; }
    }
  } catch (e) { /* not available: fall back to the interface name */ }
  return macPorts;
}
function labelFor(name, ip, platform) {
  const [x, y, z] = ip.split('.').map(Number);
  if (x === 192 && y === 168 && z === 137) return 'Hotspot (this PC)';           // Windows Mobile Hotspot
  if (x === 172 && y === 20 && z === 10) return 'Wi-Fi (iPhone hotspot)';        // joined an iPhone's Personal Hotspot
  if (x === 192 && y === 168 && z === 43) return 'Wi-Fi (Android hotspot)';
  if (platform === 'darwin') {
    if (/^bridge/i.test(name)) return 'Hotspot (Internet Sharing)';
    const port = macHardwarePorts()[name];
    if (port) return /wi-?fi|airport/i.test(port) ? 'Wi-Fi' : /iphone/i.test(port) ? 'iPhone USB' : /ethernet|lan|thunderbolt/i.test(port) ? 'Ethernet' : port;
  }
  if (/wi-?fi|wlan|wireless|^wl/i.test(name)) return 'Wi-Fi';
  if (/local area connection\*/i.test(name)) return 'Hotspot (this PC)';
  if (/ethernet|^eth|^en/i.test(name)) return 'Ethernet';
  if (VPN.test(name)) return 'VPN';
  return name;
}
function networkAddresses(ifaces = os.networkInterfaces(), platform = process.platform) {
  const found = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (VIRTUAL.test(name) || (/^bridge/i.test(name) && platform !== 'darwin')) continue;
    for (const a of list || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || a.address.startsWith('169.254.')) continue;
      const [x, y] = a.address.split('.').map(Number);
      const vpn = VPN.test(name) || (x === 100 && y >= 64 && y <= 127);   // 100.64/10: Tailscale and similar
      const label = vpn ? 'VPN' : labelFor(name, a.address, platform);
      const kind = /^Wi-Fi/.test(label) ? 0 : /Hotspot/.test(label) ? 1 : label === 'Ethernet' ? 2 : 3;
      const range = x === 192 && y === 168 ? 0 : x === 10 ? 1 : x === 172 && y >= 16 && y <= 31 ? 2 : 3;
      found.push({ ip: a.address, name, label, vpn, order: kind * 10 + range });
    }
  }
  const real = found.filter(a => !a.vpn);
  return (real.length ? real : found).sort((a, b) => a.order - b.order).map(({ ip, name, label }) => ({ ip, name, label }));
}
function lanAddresses() { return networkAddresses().map(a => a.ip); }

/* The lines that tell people where to open NutriBudget */
function printUrls(port) {
  const lan = lanAddresses();
  console.log('  On this computer:            http://localhost:' + port);
  if (lan.length) {
    console.log('  On your phone (same Wi-Fi):  http://' + lan[0] + ':' + port);
    lan.slice(1, 3).forEach(ip => console.log('                         or:  http://' + ip + ':' + port));
  } else {
    console.log('  On your phone: connect this computer to Wi-Fi (or a hotspot) first, then start NutriBudget again.');
  }
}

function openBrowser(url) {
  try {
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]]
      : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    const child = spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true, windowsVerbatimArguments: process.platform === 'win32' });
    child.on('error', () => console.log('Open this address in your web browser: ' + url));
    child.unref();
  } catch (e) {
    console.log('Open this address in your web browser: ' + url);
  }
}

module.exports = { nodeOk, checkNode, ensureSqlite, isNutriBudget, listenOnFreePort, openBrowser, networkAddresses, lanAddresses, printUrls };
