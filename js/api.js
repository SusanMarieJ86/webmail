/**
 * api.js — API client for the KeyID Manager backend.
 * All requests include the session token from localStorage.
 */

const API_BASE = '/api';

function getToken() {
  return localStorage.getItem('keyid_token') || '';
}

function headers() {
  const h = { 'Content-Type': 'application/json' };
  const t = getToken();
  if (t) h['Authorization'] = `Bearer ${t}`;
  return h;
}

async function handleResponse(res) {
  const contentType = res.headers.get('Content-Type') || '';
  if (contentType.includes('text/csv')) {
    return { _csv: await res.text() };
  }
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

// ── Auth ────────────────────────────────────────

export async function login(username, password) {
  const res = await fetch(`${API_BASE}/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await handleResponse(res);
  localStorage.setItem('keyid_token', data.token);
  return data;
}

export function logout() {
  localStorage.removeItem('keyid_token');
}

// ── Accounts ────────────────────────────────────

export async function listAccounts() {
  const res = await fetch(`${API_BASE}/accounts`, { headers: headers() });
  return handleResponse(res);
}

export async function createAccount(public_key, private_key) {
  const res = await fetch(`${API_BASE}/accounts`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ public_key, private_key }),
  });
  return handleResponse(res);
}

export async function deleteAccount(publicKey) {
  const res = await fetch(`${API_BASE}/accounts?public_key=${encodeURIComponent(publicKey)}`, {
    method: 'DELETE',
    headers: headers(),
  });
  return handleResponse(res);
}

// ── Inbox ───────────────────────────────────────

export async function getInbox(publicKey, channel = 'email') {
  const res = await fetch(
    `${API_BASE}/inbox?public_key=${encodeURIComponent(publicKey)}&channel=${channel}`,
    { headers: headers() }
  );
  return handleResponse(res);
}

// ── Settings ────────────────────────────────────

export async function getSettings() {
  const res = await fetch(`${API_BASE}/settings`, { headers: headers() });
  return handleResponse(res);
}

export async function updateSettings(settings) {
  const res = await fetch(`${API_BASE}/settings`, {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify(settings),
  });
  return handleResponse(res);
}

// ── Import / Export ─────────────────────────────

export function getExportUrl() {
  return `${API_BASE}/export`;
}

export async function importCsv(file) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_BASE}/export`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${getToken()}` },
    body: form,
  });
  return handleResponse(res);
}
