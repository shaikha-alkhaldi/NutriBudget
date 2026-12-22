'use strict';
/* Who sent a request. Used by the static server and the API.

   When NutriBudget is shared online (scripts/share.js), cloudflared runs on this computer and
   forwards every visitor's request from 127.0.0.1. So a loopback request is only "this computer"
   when it carries no forwarding headers. Forwarding headers are trusted only from loopback:
   cloudflared sets them, and nobody on the network can send a request from 127.0.0.1. */

const isLoopback = ip => ip === '::1' || /^127\./.test(ip);
const FORWARD = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-forwarded-proto'];

function client(req) {
  const socketIp = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const loop = isLoopback(socketIp);
  const viaTunnel = loop && FORWARD.some(h => req.headers[h] !== undefined);
  let ip = socketIp;
  if (viaTunnel) {
    const cf = String(req.headers['cf-connecting-ip'] || '').trim();
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    ip = (cf || xff || 'tunnel').replace(/^::ffff:/, '');
  }
  return {
    ip,
    viaTunnel,
    local: loop && !viaTunnel,                                   // the computer running NutriBudget
    secure: !!req.socket.encrypted || (loop && req.headers['x-forwarded-proto'] === 'https')
  };
}

module.exports = { client, isLoopback };
