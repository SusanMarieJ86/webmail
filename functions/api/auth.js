/**
 * POST /api/auth — Login with admin credentials.
 */
import { json, readBody, createSessionToken } from '../_shared.js';

export async function onRequestPost(context) {
  const { request, env } = context;
  const { username, password } = await readBody(request);

  const adminUser = env.ADMIN_USERNAME;
  const adminPass = env.ADMIN_PASSWORD;

  if (!adminUser || !adminPass) {
    return json({ error: 'Server misconfigured: ADMIN_USERNAME / ADMIN_PASSWORD not set' }, 500);
  }

  if (username !== adminUser || password !== adminPass) {
    return json({ error: 'Invalid credentials' }, 401);
  }

  const secret = env.SESSION_SECRET;
  if (!secret) {
    return json({ error: 'Server misconfigured: SESSION_SECRET not set' }, 500);
  }

  const token = await createSessionToken(username, secret);
  return json({ token });
}
