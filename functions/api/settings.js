/**
 * GET /api/settings — Retrieve settings
 * PUT /api/settings — Update { auto_phone, phone_type }
 */
import { json, readBody, initDB, getSettings, saveSettings, validateSession } from '../_shared.js';

async function checkAuth(context) {
  const secret = context.env.SESSION_SECRET;
  if (!secret) return false;
  return !!(await validateSession(context.request, secret));
}

export async function onRequestGet(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const db = context.env.DB;
  await initDB(db);
  const s = await getSettings(db);
  return json(s);
}

export async function onRequestPut(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const db = context.env.DB;
  await initDB(db);
  const body = await readBody(context.request);
  const current = await getSettings(db);

  const updated = {
    auto_phone: body.auto_phone !== undefined ? !!body.auto_phone : current.auto_phone,
    phone_type: ['long', 'short'].includes(body.phone_type) ? body.phone_type : current.phone_type,
  };

  await saveSettings(db, updated);
  return json(updated);
}
