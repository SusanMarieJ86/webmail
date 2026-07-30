/**
 * Shared utilities for KeyID Pages Functions.
 * D1-backed: accounts + settings stored in Cloudflare D1 (SQLite).
 * Session management + KeyID API proxy.
 */

// ── Session ──────────────────────────────────────────────

const SESSION_DURATION = 24 * 60 * 60 * 1000; // 24 hours

function base64url(buf) {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  return Uint8Array.from(atob(str), c => c.charCodeAt(0));
}

export async function createSessionToken(username, secret) {
  const enc = new TextEncoder();
  const payload = JSON.stringify({
    user: username,
    exp: Date.now() + SESSION_DURATION,
  });
  const header = base64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = base64url(enc.encode(payload));
  const key = await crypto.subtle.importKey('raw', enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${body}`));
  return `${header}.${body}.${base64url(new Uint8Array(sig))}`;
}

export async function validateSession(request, secret) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('HMAC', key,
      base64urlDecode(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64urlDecode(parts[1])));
    if (payload.exp < Date.now()) return null;
    return payload.user;
  } catch { return null; }
}

// ── Auth middleware ───────────────────────────────────────

export function withAuth(handler) {
  return async function (context) {
    const secret = context.env.SESSION_SECRET;
    if (!secret) return json({ error: 'SESSION_SECRET not set' }, 500);
    const user = await validateSession(context.request, secret);
    if (!user) return json({ error: 'Unauthorized' }, 401);
    return handler(context);
  };
}

// ── JSON helpers ─────────────────────────────────────────

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function readBody(request) {
  try { return await request.json(); } catch { return {}; }
}

// ── D1 helpers (replaces KV) ─────────────────────────────

/**
 * Ensure tables exist (idempotent).
 */
export async function initDB(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      public_key TEXT PRIMARY KEY,
      private_key TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      type TEXT DEFAULT 'permanent'
    )
  `);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  // Seed default settings if empty
  const count = await db.prepare('SELECT COUNT(*) as c FROM settings').first();
  if (count.c === 0) {
    await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').bind('auto_phone', 'false').run();
    await db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').bind('phone_type', 'long').run();
  }
}

export async function getAccounts(db) {
  const { results } = await db.prepare(
    'SELECT public_key, private_key, email, phone, created_at, type FROM accounts ORDER BY created_at DESC'
  ).all();
  return results;
}

export async function getAccount(db, publicKey) {
  return db.prepare(
    'SELECT public_key, private_key, email, phone, created_at, type FROM accounts WHERE public_key = ?'
  ).bind(publicKey).first();
}

export async function addAccount(db, account) {
  await db.prepare(`
    INSERT OR REPLACE INTO accounts (public_key, private_key, email, phone, created_at, type)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(
    account.public_key, account.private_key,
    account.email || null, account.phone || null,
    account.created_at || new Date().toISOString(),
    account.type || 'permanent'
  ).run();
}

export async function deleteAccount(db, publicKey) {
  const { meta } = await db.prepare(
    'DELETE FROM accounts WHERE public_key = ?'
  ).bind(publicKey).run();
  return meta.changes > 0;
}

export async function cleanTemporaryAccounts(db) {
  await db.prepare("DELETE FROM accounts WHERE type = 'temporary'").run();
}

export async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const s = { auto_phone: false, phone_type: 'long' };
  for (const row of results) {
    if (row.key === 'auto_phone') s.auto_phone = row.value === 'true';
    if (row.key === 'phone_type') s.phone_type = row.value;
  }
  return s;
}

export async function saveSettings(db, settings) {
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  await stmt.bind('auto_phone', String(settings.auto_phone === true)).run();
  await stmt.bind('phone_type', settings.phone_type || 'long').run();
}

// ── KeyID API client (Ed25519 auth) ──────────────────────

const KEYID_API = 'https://keyid.ai/api';

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function ed25519Sign(privateKeyHex, challengeHex) {
  const keyBytes = hexToBytes(privateKeyHex);
  const challengeBytes = hexToBytes(challengeHex);
  const key = await crypto.subtle.importKey('raw', keyBytes,
    { name: 'Ed25519' }, false, ['sign']);
  const sig = await crypto.subtle.sign('Ed25519', key, challengeBytes);
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function keyidAuthenticate(publicKey, privateKey) {
  const chalRes = await fetch(`${KEYID_API}/auth/challenge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ public_key: publicKey }),
  });
  if (!chalRes.ok) {
    const err = await chalRes.text();
    throw new Error(`Challenge failed (${chalRes.status}): ${err}`);
  }
  const { challenge } = await chalRes.json();
  if (!challenge) throw new Error('No challenge received');

  const signature = await ed25519Sign(privateKey, challenge);

  const verifyRes = await fetch(`${KEYID_API}/auth/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ public_key: publicKey, signature }),
  });
  if (!verifyRes.ok) {
    const err = await verifyRes.text();
    throw new Error(`Verify failed (${verifyRes.status}): ${err}`);
  }
  const data = await verifyRes.json();
  return data.token;
}

export async function keyidCall(publicKey, privateKey, endpoint, options = {}) {
  const token = await keyidAuthenticate(publicKey, privateKey);
  const url = `${KEYID_API}${endpoint}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`KeyID API error (${res.status}): ${err}`);
  }
  return res.json();
}
