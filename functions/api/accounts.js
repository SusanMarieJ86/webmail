/**
 * GET    /api/accounts — List all accounts (cleans temp accounts)
 * POST   /api/accounts — Create account: { public_key, private_key }
 * DELETE /api/accounts?public_key=... — Delete account
 *
 * D1 tables: accounts (public_key, private_key, email, phone, created_at, type)
 */
import { json, readBody, initDB, getAccounts, getAccount, addAccount,
         deleteAccount, cleanTemporaryAccounts, getSettings,
         keyidCall, validateSession } from '../_shared.js';

async function checkAuth(context) {
  const secret = context.env.SESSION_SECRET;
  if (!secret) return false;
  return !!(await validateSession(context.request, secret));
}

// ── GET: List all accounts ────────────────────────────────

export async function onRequestGet(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const db = context.env.DB;
  await initDB(db);

  // Clean temporary accounts on every list (re-login cleanup)
  await cleanTemporaryAccounts(db);

  const accounts = await getAccounts(db);
  // Strip private keys from response
  const safe = accounts.map(a => ({
    public_key: a.public_key,
    email: a.email || null,
    phone: a.phone || null,
    created_at: a.created_at || '',
    type: a.type || 'permanent',
  }));
  return json(safe);
}

// ── POST: Create a new account ────────────────────────────

export async function onRequestPost(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const { request, env } = context;
  const db = env.DB;
  await initDB(db);

  const body = await readBody(request);
  const { public_key, private_key } = body;

  if (!public_key || !private_key || public_key.length !== 64 || private_key.length !== 64) {
    return json({ error: 'Invalid key format. Need 64-char hex strings.' }, 400);
  }

  // Check duplicate
  const existing = await getAccount(db, public_key);
  if (existing) {
    return json({ error: 'Account with this public key already exists.' }, 409);
  }

  // Call KeyID to get identity
  let email = null;
  let phone = null;
  try {
    const identity = await keyidCall(public_key, private_key, '/identity');
    email = identity.email || null;
    phone = identity.phone || null;
  } catch (e) {
    console.error('KeyID identity fetch error:', e.message);
  }

  // Provision if no email
  if (!email) {
    try {
      await keyidCall(public_key, private_key, '/provision', { method: 'POST' });
      const identity = await keyidCall(public_key, private_key, '/identity');
      email = identity.email || null;
    } catch (e) {
      console.error('KeyID provision error:', e.message);
    }
  }

  // Request phone if settings say so
  const settings = await getSettings(db);
  if (settings.auto_phone && !phone) {
    try {
      await keyidCall(public_key, private_key, '/phone', {
        method: 'POST',
        body: JSON.stringify({ persistent: settings.phone_type === 'long' }),
      });
      const identity = await keyidCall(public_key, private_key, '/identity');
      phone = identity.phone || null;
    } catch (e) {
      console.error('KeyID phone request error:', e.message);
    }
  }

  const accountType = settings.phone_type === 'short' ? 'temporary' : 'permanent';

  await addAccount(db, {
    public_key,
    private_key,
    email,
    phone,
    created_at: new Date().toISOString(),
    type: accountType,
  });

  return json({
    public_key,
    email,
    phone,
    created_at: new Date().toISOString(),
    type: accountType,
  }, 201);
}

// ── DELETE: Remove an account ─────────────────────────────

export async function onRequestDelete(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const db = context.env.DB;
  await initDB(db);

  const url = new URL(context.request.url);
  const publicKey = url.searchParams.get('public_key');
  if (!publicKey) return json({ error: 'Missing public_key param' }, 400);

  const ok = await deleteAccount(db, publicKey);
  if (!ok) return json({ error: 'Account not found' }, 404);
  return json({ success: true });
}
