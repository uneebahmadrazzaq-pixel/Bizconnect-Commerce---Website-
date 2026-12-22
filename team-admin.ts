// Emails an invitation to a new team member or admin. Every permission decision is made by the database
// with the caller's own session; the service key is only used to send the invitation.
const origin = 'https://www.bizconnectcommerce.com';
const project = Deno.env.get('SUPABASE_URL')!;
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class Refused extends Error {}

async function asCaller(session: string, name: string, body: unknown) {
  const result = await fetch(project + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  });
  if (result.ok) return;
  const failure = await result.json().catch(() => ({}));
  throw new Refused(['42501', '22023'].includes(failure.code) ? failure.message : 'Sign in again to manage the team.');
}

Deno.serve(async request => {
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Content-Type': 'application/json'
  };
  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), { headers, status });
  if (request.method === 'OPTIONS') return new Response(null, { headers, status: 204 });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  try {
    const { action, session, email, name, type, role, team } = await request.json();
    const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (action !== 'invite' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254 ||
        typeof name !== 'string' || name.length > 120 || !['member', 'admin', 'super_admin'].includes(type) ||
        [role, team].some(id => id != null && !(typeof id === 'string' && uuid.test(id)))) {
      return respond({ error: 'Enter a valid name, email address and role.' }, 400);
    }
    if (typeof session !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(session)) {
      return respond({ error: 'Sign in to manage the team.' }, 401);
    }
    await asCaller(session, 'admin_invite_check', { p_email: address, p_type: type, p_role: role ?? null, p_team: team ?? null });
    const invited = await fetch(project + '/auth/v1/invite?redirect_to=' + encodeURIComponent(origin + '/team-access.html'), {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: address }),
      signal: AbortSignal.timeout(15000)
    });
    if (!invited.ok) {
      return respond({ error: invited.status === 429
        ? 'The email limit has been reached. Try again in an hour, or ask this person to sign up and then approve them.'
        : 'The invitation could not be sent. Ask this person to sign up and then approve them.' }, 502);
    }
    const account = await invited.json();
    await asCaller(session, 'admin_save_user', {
      p_user: account.id, p_name: name.trim(), p_type: type, p_status: 'active', p_role: role ?? null, p_team: team ?? null
    });
    return respond({ id: account.id });
  } catch (error) {
    if (error instanceof Refused) return respond({ error: error.message }, 403);
    console.error('Invitation failed', error instanceof Error ? error.name : 'unknown');
    return respond({ error: 'The invitation could not be completed.' }, 500);
  }
});
