'use strict';
const fs = require('node:fs');
const path = require('node:path');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = require('node:sqlite'); // loaded here so runtime.js can add the flag first on Node 22.5 to 22.12
  const db = new DatabaseSync(file);
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

/* Run fn inside a transaction, roll back on any error */
function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

function statements(db) {
  const p = (sql) => db.prepare(sql);
  return {
    userByEmail: p('SELECT * FROM users WHERE email = ?'),
    userById: p('SELECT * FROM users WHERE id = ?'),
    userCount: p('SELECT COUNT(*) AS n FROM users'),
    insertUser: p('INSERT INTO users (id,name,email,password_hash,salt,created_at) VALUES (?,?,?,?,?,?)'),
    deleteUser: p('DELETE FROM users WHERE id = ?'),
    insertSession: p('INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)'),
    sessionByToken: p('SELECT s.token, s.expires_at, u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?'),
    deleteSession: p('DELETE FROM sessions WHERE token = ?'),
    deleteExpiredSessions: p('DELETE FROM sessions WHERE expires_at < ?'),
    profileGet: p('SELECT data, points FROM profiles WHERE user_id = ?'),
    profileInsert: p('INSERT INTO profiles (user_id,data,points,updated_at) VALUES (?,?,0,?)'),
    profileUpdate: p('UPDATE profiles SET data = ?, updated_at = ? WHERE user_id = ?'),
    profileAddPoints: p('UPDATE profiles SET points = points + ? WHERE user_id = ?'),
    planGet: p('SELECT data FROM plans WHERE user_id = ? AND week_id = ?'),
    planPut: p('INSERT INTO plans (user_id,week_id,data,updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id,week_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at'),
    planAll: p('SELECT data FROM plans WHERE user_id = ? ORDER BY week_id DESC'),
    listGet: p('SELECT data FROM lists WHERE user_id = ? AND week_id = ?'),
    listPut: p('INSERT INTO lists (user_id,week_id,data,updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id,week_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at'),
    weekGet: p('SELECT * FROM weeks WHERE user_id = ? AND week_id = ?'),
    weekPrev: p('SELECT * FROM weeks WHERE user_id = ? AND week_id < ? ORDER BY week_id DESC LIMIT 1'),
    weekInsert: p('INSERT INTO weeks (user_id,week_id,actual_spend,budget,on_budget,closed_at) VALUES (?,?,?,?,?,?)'),
    pointsInsert: p('INSERT INTO points_log (user_id,amount,reason,week_id,at) VALUES (?,?,?,?,?)'),
    pointsAll: p('SELECT amount, reason, week_id, at FROM points_log WHERE user_id = ? ORDER BY at DESC, id DESC'),
    pointsHasReason: p('SELECT 1 AS x FROM points_log WHERE user_id = ? AND reason = ?')
  };
}

module.exports = { open, tx, statements };
