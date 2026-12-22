'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('./server/db');
const { createApi } = require('./server/routes');
const { client, isLoopback } = require('./server/client');

const ROOT = __dirname;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8'
};
const PAGES = new Set(['index.html', 'auth.html', 'onboarding.html', 'app.html', 'about.html', '404.html', 'phone.html', 'manifest.webmanifest']);
const DIRS = ['css', 'js', 'fonts', 'img'];

/* Map a URL path to a file we are allowed to serve, or null */
function resolveStatic(pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch (e) { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  if (p === '/') p = '/index.html';
  const rel = path.posix.normalize(p).replace(/^\/+/, '');
  if (rel.startsWith('..') || rel.split('/').some(s => s.startsWith('.'))) return null;
  const top = rel.split('/')[0];
  const ok = PAGES.has(rel) || (rel.includes('/') && DIRS.includes(top));
  if (!ok) return null;
  const abs = path.join(ROOT, rel);
  if (!abs.startsWith(ROOT + path.sep)) return null;
  return abs;
}

function sendFile(res, abs, status = 200, headOnly = false) {
  fs.readFile(abs, (err, buf) => {
    if (err) { res.writeHead(500); return res.end('Server error'); }
    res.writeHead(status, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': buf.length, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': abs.includes(path.sep + 'fonts' + path.sep) ? 'public, max-age=86400' : 'no-cache'
    });
    res.end(headOnly ? undefined : buf);
  });
}

function createServer(db, opts = {}) {
  const api = createApi(db, opts);
  /* Devices that loaded a page in the last 10 minutes, in memory only. This computer is not counted.
     Visitors through the online tunnel are counted by their real IP (CF-Connecting-IP). */
  const devices = new Map();
  const WINDOW = 10 * 60 * 1000;
  const netAddresses = opts.networkAddresses || (() => require('./server/runtime').networkAddresses());
  const shareFile = opts.shareFile || path.join(ROOT, 'data', 'share.json');
  const who = req => {
    const c = client(req);
    if (!opts.clientIp) return c;
    const ip = opts.clientIp(req);   // tests only: pretend the request came from this IP
    return { ...c, ip, local: isLoopback(ip) && !c.viaTunnel };
  };
  const seen = c => { if (c.ip && !c.local) devices.set(c.ip, Date.now()); };
  const countDevices = () => {
    const cutoff = Date.now() - WINDOW;
    for (const [ip, t] of devices) if (t < cutoff) devices.delete(ip);
    return devices.size;
  };
  /* The public link, written by scripts/share.js while it runs. Ignored when that process is gone
     or it tunnels to another port. A file, not an endpoint, so nobody can set it through the tunnel. */
  function publicUrl(port) {
    try {
      const s = JSON.parse(fs.readFileSync(shareFile, 'utf8'));
      if (s.port !== port || !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(s.url)) return null;
      process.kill(s.pid, 0);   // throws if the Share process has stopped
      return s.url;
    } catch (e) { return null; }
  }
  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch (e) { res.writeHead(400); return res.end('Bad request'); }
    const c = req.nb = who(req);
    // For phone.html ("Share with class"): addresses a phone can use, the online link, the real port, and how
    // many devices loaded a page lately. Only answered for this computer itself; anyone else gets 403.
    if (url.pathname === '/api/network' && req.method === 'GET') {
      const addresses = netAddresses();
      const self = c.local || (!c.viaTunnel && addresses.some(a => a.ip === c.ip));
      res.writeHead(self ? 200 : 403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (!self) return res.end(JSON.stringify({ error: 'Open this page on the presenting computer.' }));
      const port = req.socket.localPort;
      return res.end(JSON.stringify({ port, addresses, publicUrl: publicUrl(port), connectedDevices: countDevices() }));
    }
    if (url.pathname.startsWith('/api/')) return api.handle(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end('Method not allowed'); }
    const abs = resolveStatic(url.pathname);
    if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      if (abs.endsWith('.html')) seen(c);
      return sendFile(res, abs, 200, req.method === 'HEAD');
    }
    return sendFile(res, path.join(ROOT, '404.html'), 404, req.method === 'HEAD');
  });
  server.api = api;
  return server;
}

module.exports = { createServer, resolveStatic };

if (require.main === module) {
  const R = require('./server/runtime');
  R.checkNode();
  if (!R.ensureSqlite(__filename)) start(R);
}

/* node server.js [--open]
   --open: used by the double-click launchers. Opens the browser once the server answers. */
async function start(R) {
  const openAfter = process.argv.includes('--open');
  const fixed = !!process.env.PORT;
  const wanted = parseInt(process.env.PORT, 10) || 3000;
  let db;
  try { db = open(process.env.NB_DB || path.join(ROOT, 'data', 'nutribudget.db')); }
  catch (e) {
    console.error('Could not open the database in the data folder: ' + e.message);
    console.error('Make sure the NutriBudget folder is not read-only (for example, copy it off the USB stick first).');
    process.exit(1);
  }
  const server = createServer(db, { port: wanted });
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) {
    try { await require('./scripts/seed-demo').seed(db, server.api); console.log('First start: demo account created.'); }
    catch (e) { console.error('Could not create the demo account:', e.message); }
  }
  let res;
  try { res = await R.listenOnFreePort(server, wanted, fixed); }
  catch (e) {
    console.error(e.message);
    if (fixed) console.error('Choose another port, for example: PORT=' + (wanted + 1) + ' npm start');
    process.exit(1);
  }
  if (res.already) {
    const url = 'http://localhost:' + res.already;
    console.log('NutriBudget is already running at ' + url);
    R.printUrls(res.already);
    console.log('Share with your class: ' + url + '/phone.html');
    if (openAfter) { R.openBrowser(url); console.log('Opening it in your browser. You can close this window.'); }
    db.close(); process.exit(0);
  }
  const url = 'http://localhost:' + res.port;
  if (res.port !== wanted) console.log('Port ' + wanted + ' is busy, so NutriBudget uses port ' + res.port + '.');
  console.log('');
  console.log('NutriBudget is running at ' + url);
  console.log('');
  R.printUrls(res.port);
  console.log('');
  console.log('Share with your class: ' + url + '/phone.html');
  console.log('');
  console.log('Demo login: demo@nutribudget.app / demo1234');
  if (openAfter) {
    // wait until the server answers, then open the browser
    for (let i = 0; i < 50 && !(await R.isNutriBudget(res.port)); i++) await new Promise(r => setTimeout(r, 100));
    R.openBrowser(url);
    console.log('Close this window to stop NutriBudget.');
  } else {
    console.log('Press Ctrl+C to stop.');
  }
}
