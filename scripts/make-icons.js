// Draws the NutriBudget app icons (a green leaf on dark green) as PNG files.
// No dependencies and no external assets: plain pixel maths, encoded with node:zlib.
// Run: node scripts/make-icons.js   (writes img/icon-192.png, img/icon-512.png, img/apple-touch-icon.png)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BG = [0x0b, 0x3a, 0x23];    // --g900
const LEAF = [0x8c, 0xc6, 0x3f];  // --lime
const SS = 4;                     // 4 x 4 supersampling for smooth edges

// Leaf: the overlap of two circles, laid along the diagonal from bottom-left to top-right.
const A = [0.29, 0.71], B = [0.74, 0.26];
const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
const half = Math.hypot(B[0] - A[0], B[1] - A[1]) / 2;
const width = 0.31;                                      // widest part of the leaf
const h = (half * half - (width / 2) ** 2) / width;      // centre offset from the middle
const R = h + width / 2;
const n = [Math.SQRT1_2, Math.SQRT1_2];                  // perpendicular to the leaf's axis
const C1 = [M[0] + n[0] * h, M[1] + n[1] * h];
const C2 = [M[0] - n[0] * h, M[1] - n[1] * h];

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

// colour at a point in the unit square
function sample(x, y) {
  const p = [x, y];
  const inLeaf = Math.hypot(x - C1[0], y - C1[1]) <= R && Math.hypot(x - C2[0], y - C2[1]) <= R;
  const stem = segDist(p, [0.21, 0.79], A) <= 0.022;
  const vein = segDist(p, A, [0.66, 0.34]) <= 0.014;
  if (inLeaf) return vein ? BG : LEAF;
  return stem ? LEAF : BG;
}

function png(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = sample((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size);
        r += c[0]; g += c[1]; b += c[2];
      }
      const o = y * (size * 3 + 1) + 1 + x * 3, k = SS * SS;
      raw[o] = Math.round(r / k); raw[o + 1] = Math.round(g / k); raw[o + 2] = Math.round(b / k);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

const dir = path.join(__dirname, '..', 'img');
fs.mkdirSync(dir, { recursive: true });
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  fs.writeFileSync(path.join(dir, name), png(size));
  console.log('Wrote img/' + name);
}
