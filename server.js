// KI-Studio – Server (KI-Influencerin)
// Läuft mit Node.js 22.13+ ohne zusätzliche Pakete (eingebautes SQLite, HTTP, Krypto).
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const ai = require('./ai');

// ---------- Einstellungen (über Umgebungsvariablen) ----------
const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1'; // auf 1 setzen, sobald HTTPS läuft
const TRUST_PROXY = process.env.TRUST_PROXY === '1'; // 1 = hinter Caddy, echte Besucher-IP aus X-Forwarded-For
const SESSION_DAYS = 30;
const APP_VERSION = '2027-01-01.1';

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'badplaner.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'berater' CHECK (role IN ('admin','berater')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);
const DEFAULT_MODEL = 'claude-sonnet-5-5';
const getSetting = (k, d = '') => { const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k); return r ? r.value : d; };
const setSetting = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
const aiConfig = () => ({ key: getSetting('anthropic_key') || process.env.ANTHROPIC_API_KEY || '', model: getSetting('ai_model') || DEFAULT_MODEL,
  openaiKey: getSetting('openai_key') || process.env.OPENAI_API_KEY || '', imageModel: getSetting('image_model'), imageQuality: getSetting('image_quality') || 'high', falKey: getSetting('fal_key') || process.env.FAL_KEY || '', pexelsKey: getSetting('pexels_key') || process.env.PEXELS_KEY || '',
  onModel: m => { setSetting('ai_model', m); console.log('KI-Modell automatisch gewechselt zu ' + m); } });
// ---------- Passwörter & Sitzungen ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [, saltHex, hashHex] = String(stored).split('$');
  if (!saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  const want = Buffer.from(hashHex, 'hex');
  return want.length === hash.length && crypto.timingSafeEqual(hash, want);
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

// Erster Start: Admin aus Umgebungsvariablen anlegen
if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) {
  const email = process.env.ADMIN_EMAIL, pw = process.env.ADMIN_PASSWORD;
  if (email && pw && pw.length >= 10) {
    db.prepare('INSERT INTO users (email, name, pw_hash, role) VALUES (?, ?, ?, ?)')
      .run(email, process.env.ADMIN_NAME || 'Admin', hashPassword(pw), 'admin');
    console.log(`Admin-Konto angelegt: ${email}`);
  } else {
    console.warn('Noch kein Benutzer vorhanden. Bitte ADMIN_EMAIL und ADMIN_PASSWORD (mind. 10 Zeichen) setzen und neu starten.');
  }
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha(token), userId, Date.now() + SESSION_DAYS * 864e5);
  return token;
}
function sessionUser(req) {
  const m = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const row = db.prepare(`SELECT u.id, u.email, u.name, u.role, s.expires_at FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(sha(m[1]));
  if (!row || row.expires_at < Date.now()) return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role, tokenHash: sha(m[1]) };
}
function cookie(token, maxAge) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${COOKIE_SECURE ? '; Secure' : ''}`;
}
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now()), 36e5).unref();

// Einfacher Schutz gegen Passwort-Raten: max. 8 Versuche pro 10 Minuten und IP
const attempts = new Map();
function tooMany(ip) {
  const now = Date.now(), list = (attempts.get(ip) || []).filter(t => now - t < 6e5);
  attempts.set(ip, list);
  return list.length >= 8;
}

// ---------- Hilfsfunktionen ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
function send(res, status, data, headers = {}) {
  const body = data === undefined ? '' : JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function readJson(req, limit = 2e6) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Daten zu groß')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Ungültiges JSON')); }
    });
    req.on('error', reject);
  });
}
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function needUser(u) { if (!u) throw new HttpError(401, 'Bitte anmelden'); return u; }
function needAdmin(u) { needUser(u); if (u.role !== 'admin') throw new HttpError(403, 'Nur für Admins'); return u; }
// ---------- API-Routen ----------
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>\\d+)') + '$'), fn });

route('GET', '/api/health', () => ({ ok: true, version: APP_VERSION }));

route('POST', '/api/login', async (req, res) => {
  const fwd = TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || req.socket.remoteAddress || '';
  if (tooMany(ip)) throw new HttpError(429, 'Zu viele Versuche. Bitte in 10 Minuten erneut probieren.');
  const { email, password } = await readJson(req);
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(str(email, 200));
  if (!u || !checkPassword(String(password || ''), u.pw_hash)) {
    attempts.get(ip).push(Date.now());
    throw new HttpError(401, 'E-Mail oder Passwort falsch');
  }
  const token = createSession(u.id);
  send(res, 200, { id: u.id, email: u.email, name: u.name, role: u.role, version: APP_VERSION }, { 'Set-Cookie': cookie(token, SESSION_DAYS * 86400) });
});
route('POST', '/api/logout', (req, res, u) => {
  if (u) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(u.tokenHash);
  send(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0) });
});
route('GET', '/api/me', (req, res, u) => { needUser(u); const { tokenHash, ...me } = u; return { ...me, version: APP_VERSION }; });
route('POST', '/api/me/password', async (req, res, u) => {
  needUser(u);
  const { current, next } = await readJson(req);
  const row = db.prepare('SELECT pw_hash FROM users WHERE id = ?').get(u.id);
  if (!checkPassword(String(current || ''), row.pw_hash)) throw new HttpError(400, 'Aktuelles Passwort falsch');
  if (String(next || '').length < 10) throw new HttpError(400, 'Neues Passwort: mindestens 10 Zeichen');
  db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(hashPassword(next), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(u.id, u.tokenHash);
  return { ok: true };
});

// Team (nur Admin)
route('GET', '/api/users', (req, res, u) => { needAdmin(u); return db.prepare('SELECT id, email, name, role, created_at FROM users ORDER BY name').all(); });
route('POST', '/api/users', async (req, res, u) => {
  needAdmin(u);
  const b = await readJson(req), email = str(b.email, 200), name = str(b.name, 100), pw = String(b.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Ungültige E-Mail');
  if (!name) throw new HttpError(400, 'Name fehlt');
  if (pw.length < 10) throw new HttpError(400, 'Passwort: mindestens 10 Zeichen');
  const role = b.role === 'admin' ? 'admin' : 'berater';
  try {
    const r = db.prepare('INSERT INTO users (email, name, pw_hash, role) VALUES (?, ?, ?, ?)').run(email, name, hashPassword(pw), role);
    return { id: Number(r.lastInsertRowid), email, name, role };
  } catch { throw new HttpError(409, 'E-Mail ist schon vergeben'); }
});
route('DELETE', '/api/users/:id', (req, res, u, p) => {
  needAdmin(u);
  if (Number(p.id) === u.id) throw new HttpError(400, 'Du kannst dich nicht selbst löschen');
  db.prepare('DELETE FROM users WHERE id = ?').run(Number(p.id));
  return { ok: true };
});

// Kundenprojekte
route('GET', '/api/system', (req, res, u) => {
  needAdmin(u);
  const dir = process.env.STATUS_DIR || '/app/status';
  let status = null, log = '';
  try { status = JSON.parse(fs.readFileSync(path.join(dir, 'status.json'), 'utf8')); } catch {}
  try { log = fs.readFileSync(path.join(dir, 'update.log'), 'utf8').split('\n').slice(-40).join('\n'); } catch {}
  return { version: APP_VERSION, update: status, log };
});

// KI-Einstellungen (nur Admin)
route('GET', '/api/settings', (req, res, u) => {
  needAdmin(u);
  const c = aiConfig();
  return { has_key: !!c.key, key_hint: c.key ? c.key.slice(0, 10) + '…' + c.key.slice(-4) : '', model: c.model,
    has_openai: !!c.openaiKey, openai_hint: c.openaiKey ? c.openaiKey.slice(0, 7) + '…' + c.openaiKey.slice(-4) : '', image_model: c.imageModel, image_quality: c.imageQuality,
    has_fal: !!c.falKey, fal_hint: c.falKey ? c.falKey.slice(0, 6) + '…' + c.falKey.slice(-4) : '',
    has_pexels: !!c.pexelsKey, pexels_hint: c.pexelsKey ? c.pexelsKey.slice(0, 4) + '…' + c.pexelsKey.slice(-4) : '' };
});
route('PUT', '/api/settings', async (req, res, u) => {
  needAdmin(u);
  const b = await readJson(req);
  let moved = null;
  // OpenAI-Schlüssel versehentlich im Anthropic-Feld? Automatisch richtig zuordnen.
  if (typeof b.key === 'string' && /^sk-/.test(b.key.trim()) && !/^sk-ant-/.test(b.key.trim())) { if (!b.openai_key) b.openai_key = b.key; b.key = ''; moved = 'openai'; }
  if (typeof b.openai_key === 'string' && /^sk-ant-/.test(b.openai_key.trim())) { if (!b.key) b.key = b.openai_key; b.openai_key = ''; moved = 'anthropic'; }
  if (typeof b.key === 'string' && b.key.trim()) {
    const k = b.key.trim();
    if (!/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(k)) throw new HttpError(400, 'Der Schlüssel muss mit sk-ant- beginnen.');
    setSetting('anthropic_key', k);
  }
  if (b.remove_key === true) setSetting('anthropic_key', '');
  if (typeof b.openai_key === 'string' && b.openai_key.trim()) {
    const k = b.openai_key.trim();
    if (!/^sk-[A-Za-z0-9_\-]{20,}$/.test(k)) throw new HttpError(400, 'Der OpenAI-Schlüssel sieht unvollständig aus. Er beginnt mit sk- und ist sehr lang. Bitte komplett kopieren.');
    setSetting('openai_key', k);
  }
  if (typeof b.fal_key === 'string' && b.fal_key.trim()) {
    const k = b.fal_key.trim();
    if (/^sk-/.test(k)) throw new HttpError(400, 'Das ist ein OpenAI- oder Anthropic-Schlüssel. Der fal.ai-Schlüssel sieht anders aus (mit Doppelpunkt in der Mitte).');
    if (!/^[A-Za-z0-9_\-:.]{20,}$/.test(k)) throw new HttpError(400, 'Der fal.ai-Schlüssel sieht unvollständig aus. Bitte komplett kopieren.');
    setSetting('fal_key', k);
  }
  if (b.remove_fal_key === true) setSetting('fal_key', '');
  if (typeof b.pexels_key === 'string' && b.pexels_key.trim()) {
    const k = b.pexels_key.trim();
    if (!/^[A-Za-z0-9]{30,80}$/.test(k)) throw new HttpError(400, 'Der Pexels-Schlüssel sieht unvollständig aus. Bitte komplett kopieren (nur Buchstaben und Zahlen).');
    setSetting('pexels_key', k);
  }
  if (b.remove_pexels_key === true) setSetting('pexels_key', '');
  if (typeof b.image_model === 'string') setSetting('image_model', str(b.image_model, 80));
  if (['low', 'medium', 'high'].includes(b.image_quality)) setSetting('image_quality', b.image_quality);
  if (typeof b.model === 'string') setSetting('ai_model', str(b.model, 80) || DEFAULT_MODEL);
  return { ok: true, moved };
});
route('POST', '/api/settings/test-image', async (req, res, u) => {
  needAdmin(u);
  try { return await ai.testImage(aiConfig()); } catch (e) { throw new HttpError(e.status || 500, e.message); }
});
route('POST', '/api/settings/test', async (req, res, u) => {
  needAdmin(u);
  try { return await ai.test(aiConfig()); } catch (e) { throw new HttpError(e.status || 500, e.message); }
});

// Bildgeschichten sind abgeschaltet – aus story.js wird nur noch die OpenAI-Bildfunktion benutzt
const story = require('./story').register({ route, db, HttpError, readJson, needUser, str, aiConfig, DATA_DIR, getSetting, setSetting, nurBild: true });
// KI-Influencerin – eigener Teil in influencer.js, nutzt die Bild-KI aus story.js
require('./influencer').register({ route, db, HttpError, readJson, needUser, str, aiConfig, DATA_DIR, getSetting, setSetting, image: story.openaiImage });
// Figuren – eigene Figuren von Kopf bis Fuß gestalten (figuren.js)
require('./figuren').register({ route, db, HttpError, readJson, needUser, str, aiConfig, DATA_DIR, image: story.openaiImage });

// ---------- Statische Dateien ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon' };
function serveStatic(req, res) {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Nicht gefunden'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------- Server ----------
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'xr-spatial-tracking=(self)');
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res);
  }
  // Schutz gegen fremde Webseiten (CSRF): schreibende Anfragen nur als JSON
  if (req.method !== 'GET' && !(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'Bitte JSON senden' });
  for (const r of routes) {
    const m = r.method === req.method && r.re.exec(url.pathname);
    if (!m) continue;
    try {
      const out = await r.fn(req, res, sessionUser(req), m.groups || {});
      if (!res.headersSent) send(res, 200, out);
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      if (!res.headersSent) send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Serverfehler' });
    }
    return;
  }
  send(res, 404, { error: 'Unbekannte Adresse' });
});
server.listen(PORT, () => console.log(`KI-Studio läuft auf http://localhost:${PORT}`));
