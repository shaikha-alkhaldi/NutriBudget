'use strict';
const crypto = require('node:crypto');

const SESSION_MS = 30 * 24 * 3600 * 1000;
const COOKIE = 'nb_session';

function scrypt(password, salt) {
  return new Promise((res, rej) => crypto.scrypt(password, salt, 64, (e, k) => e ? rej(e) : res(k)));
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return { hash: key.toString('hex'), salt: salt.toString('hex') };
}
async function verifyPassword(password, hashHex, saltHex) {
  const key = await scrypt(password, Buffer.from(saltHex, 'hex'));
  const expected = Buffer.from(hashHex, 'hex');
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}
const newToken = () => crypto.randomBytes(32).toString('hex');
const newId = () => 'u_' + crypto.randomBytes(8).toString('hex');

function parseCookies(header) {
  const out = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
/* Returns the Set-Cookie header values: the real session cookie (HttpOnly) plus a harmless
   "nb_auth=1" hint the front end can read, so signed-out pages do not call /api/auth/me
   (a 401 there would show up as a console error). The server never trusts the hint. */
function sessionCookie(token, secure) {
  const tail = `SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure ? '; Secure' : ''}`;
  return [`${COOKIE}=${token}; HttpOnly; ${tail}`, `nb_auth=1; ${tail}`];
}
function clearCookie(secure) {
  const tail = `SameSite=Lax; Path=/; Max-Age=0${secure ? '; Secure' : ''}`;
  return [`${COOKIE}=; HttpOnly; ${tail}`, `nb_auth=; ${tail}`];
}

/* In-memory limiter: 10 failed sign-ins per email per 15 minutes */
const fails = new Map();
const WINDOW = 15 * 60 * 1000, MAX = 10;
function recent(email) {
  const now = Date.now();
  const arr = (fails.get(email) || []).filter(t => now - t < WINDOW);
  fails.set(email, arr);
  return arr;
}
const isLimited = (email) => recent(email).length >= MAX;
const recordFail = (email) => { recent(email).push(Date.now()); };
const clearFails = (email) => fails.delete(email);

/* In-memory limiter: 60 sign ups per IP per hour (a whole class can share one public IP) */
const signups = new Map();
const SIGNUP_WINDOW = 60 * 60 * 1000, SIGNUP_MAX = 60;
function recentSignups(ip) {
  const now = Date.now();
  const arr = (signups.get(ip) || []).filter(t => now - t < SIGNUP_WINDOW);
  signups.set(ip, arr);
  return arr;
}
const signupLimited = (ip) => recentSignups(ip).length >= SIGNUP_MAX;
const recordSignup = (ip) => { recentSignups(ip).push(Date.now()); };

module.exports = { SESSION_MS, COOKIE, hashPassword, verifyPassword, newToken, newId, parseCookies, sessionCookie, clearCookie, isLimited, recordFail, clearFails, signupLimited, recordSignup, SIGNUP_MAX };
