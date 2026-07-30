/**
 * GET /api/inbox?public_key=...&channel=email|sms
 * Proxies KeyID inbox through Worker (server-side Ed25519 auth).
 */
import { json, initDB, getAccount, keyidCall, validateSession } from '../_shared.js';

async function checkAuth(context) {
  const secret = context.env.SESSION_SECRET;
  if (!secret) return false;
  return !!(await validateSession(context.request, secret));
}

export async function onRequestGet(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const db = context.env.DB;
  await initDB(db);

  const url = new URL(context.request.url);
  const publicKey = url.searchParams.get('public_key');
  const channel = url.searchParams.get('channel') || 'email';

  if (!publicKey) return json({ error: 'Missing public_key param' }, 400);
  if (!['email', 'sms'].includes(channel)) return json({ error: 'Invalid channel' }, 400);

  const account = await getAccount(db, publicKey);
  if (!account) return json({ error: 'Account not found' }, 404);

  try {
    const data = await keyidCall(account.public_key, account.private_key, `/inbox?channel=${channel}`);
    return json(data);
  } catch (e) {
    return json({ error: `KeyID inbox error: ${e.message}` }, 502);
  }
}
