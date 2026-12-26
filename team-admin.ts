// Sign-in account work for the Admin Panel: invitations, email confirmation, password links and deletion.
// Every permission decision is made by the database with the caller's own session; the service key is only
// used to carry out what the database has just allowed.
const origin = 'https://www.bizconnectcommerce.com';
const signInPage = origin + '/team-access.html';
const project = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class Refused extends Error {}
class Failed extends Error {}

async function asCaller(session: string, name: string, body: unknown) {
  const result = await fetch(project + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  });
  const answer = await result.json().catch(() => null);
  if (result.ok) return answer;
  throw new Refused(['42501', '22023'].includes(answer?.code) ? answer.message : 'Sign in again to manage the team.');
}

async function auth(method: string, path: string, body: unknown, problem: string) {
  const result = await fetch(project + '/auth/v1/' + path, {
    method,
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000)
  });
  if (result.ok) return await result.json().catch(() => null);
  console.error('Account service refused', method, path.split(/[/?]/)[0], result.status);
  throw new Failed(result.status === 429
    ? 'The email limit has been reached. Try again in an hour, or create a link and send it yourself.' : problem);
}

const back = '?redirect_to=' + encodeURIComponent(signInPage);

// The link opens our own page and is only used up when the person saves a password,
// so a chat app's link preview cannot spend it.
async function passwordLink(type: 'invite' | 'recovery', email: string) {
  const account = await auth('POST', 'admin/generate_link', { type, email, redirect_to: signInPage }, 'The link could not be created.');
  if (typeof account?.hashed_token !== 'string') throw new Failed('The link could not be created.');
  return { id: account.id, link: signInPage + '#setup=' + type + '&token=' + encodeURIComponent(account.hashed_token) };
}

async function invite(session: string, input: Record<string, unknown>) {
  const { email, name, type, role, team, delivery } = input;
  const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254 ||
      typeof name !== 'string' || name.length > 120 || !['member', 'admin', 'super_admin'].includes(type as string) ||
      [role, team].some(id => id != null && !(typeof id === 'string' && uuid.test(id)))) {
    throw new Refused('Enter a valid name, email address and role.');
  }
  const byLink = delivery === 'link';
  if (byLink) await asCaller(session, 'admin_account_check', { p_user: null, p_action: 'invite_link' });
  await asCaller(session, 'admin_invite_check', { p_email: address, p_type: type, p_role: role ?? null, p_team: team ?? null });
  const account = byLink ? await passwordLink('invite', address)
    : await auth('POST', 'invite' + back, { email: address },
      'The invitation could not be sent. Create a link and send it yourself instead.');
  await asCaller(session, 'admin_save_user', {
    p_user: account.id, p_name: name.trim(), p_type: type, p_status: 'active', p_role: role ?? null, p_team: team ?? null
  });
  return { id: account.id, link: byLink ? account.link : undefined };
}

async function manage(session: string, action: string, user: unknown) {
  if (typeof user !== 'string' || !uuid.test(user)) throw new Refused('Choose a person first.');
  const { email, invited } = await asCaller(session, 'admin_account_check', { p_user: user, p_action: action });
  switch (action) {
    case 'confirm':
      await auth('PUT', 'admin/users/' + user, { email_confirm: true }, 'The email address could not be confirmed.');
      break;
    case 'resend':
      if (invited) await auth('POST', 'invite' + back, { email }, 'The email could not be sent.');
      else await auth('POST', 'resend' + back, { type: 'signup', email }, 'The email could not be sent.');
      break;
    case 'reset':
      await auth('POST', 'recover' + back, { email }, 'The email could not be sent.');
      break;
    case 'link':
      return { link: (await passwordLink('recovery', email)).link };
    case 'delete':
      await auth('DELETE', 'admin/users/' + user, null, 'The account could not be deleted.');
      break;
  }
  return { done: true };
}

Deno.serve(async request => {
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json'
  };
  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), { headers, status });
  if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  try {
    const { action, session, ...input } = await request.json();
    if (typeof session !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(session)) {
      return respond({ error: 'Sign in to manage the team.' }, 401);
    }
    if (action === 'invite') return respond(await invite(session, input));
    if (['confirm', 'resend', 'reset', 'link', 'delete'].includes(action)) return respond(await manage(session, action, input.user));
    return respond({ error: 'Unknown action.' }, 400);
  } catch (error) {
    if (error instanceof Refused) return respond({ error: error.message }, 403);
    if (error instanceof Failed) return respond({ error: error.message }, 502);
    console.error('Account request failed', error instanceof Error ? error.name : 'unknown');
    return respond({ error: 'The request could not be completed.' }, 500);
  }
});
