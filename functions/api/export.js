/**
 * GET  /api/export — Export all accounts as CSV (with private keys)
 * POST /api/export — Import accounts from CSV (form-data or text body)
 */
import { json, initDB, getAccounts, addAccount, validateSession } from '../_shared.js';

async function checkAuth(context) {
  const secret = context.env.SESSION_SECRET;
  if (!secret) return false;
  return !!(await validateSession(context.request, secret));
}

// ── GET: Export CSV ───────────────────────────────────────

export async function onRequestGet(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const db = context.env.DB;
  await initDB(db);

  const accounts = await getAccounts(db);

  const header = 'public_key,private_key,email,phone,created_at';
  const rows = accounts.map(a =>
    [a.public_key, a.private_key, a.email || '', a.phone || '', a.created_at || ''].join(',')
  );
  const csv = '\uFEFF' + [header, ...rows].join('\n'); // BOM for Excel UTF-8

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="keyid_accounts.csv"',
    },
  });
}

// ── POST: Import CSV ──────────────────────────────────────

export async function onRequestPost(context) {
  if (!(await checkAuth(context))) return json({ error: 'Unauthorized' }, 401);
  const { request, env } = context;
  const db = env.DB;
  await initDB(db);

  let csvText;
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData();
    const file = form.get('file');
    if (!file) return json({ error: 'No file uploaded' }, 400);
    csvText = await file.text();
  } else {
    csvText = await request.text();
  }

  // Strip BOM if present
  if (csvText.charCodeAt(0) === 0xFEFF) csvText = csvText.slice(1);

  const lines = csvText.trim().split('\n');
  if (lines.length < 2) return json({ error: 'Empty or invalid CSV' }, 400);

  const header = lines[0].toLowerCase().split(',');
  const pkIdx = header.indexOf('public_key');
  const skIdx = header.indexOf('private_key');
  const emailIdx = header.indexOf('email');
  const phoneIdx = header.indexOf('phone');
  const createdIdx = header.indexOf('created_at');

  if (pkIdx === -1 || skIdx === -1) {
    return json({ error: 'CSV must contain public_key and private_key columns' }, 400);
  }

  const existing = await getAccounts(db);
  const existingKeys = new Set(existing.map(a => `${a.public_key}:${a.private_key}`));
  let added = 0, skipped = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const pk = (cols[pkIdx] || '').trim();
    const sk = (cols[skIdx] || '').trim();
    if (!pk || !sk || pk.length !== 64 || sk.length !== 64) { skipped++; continue; }

    const key = `${pk}:${sk}`;
    if (existingKeys.has(key)) { skipped++; continue; }

    await addAccount(db, {
      public_key: pk,
      private_key: sk,
      email: (emailIdx >= 0 ? cols[emailIdx]?.trim() : '') || null,
      phone: (phoneIdx >= 0 ? cols[phoneIdx]?.trim() : '') || null,
      created_at: (createdIdx >= 0 ? cols[createdIdx]?.trim() : '') || new Date().toISOString(),
      type: 'permanent',
    });
    existingKeys.add(key);
    added++;
  }

  const total = (await getAccounts(db)).length;
  return json({ added, skipped, total });
}
