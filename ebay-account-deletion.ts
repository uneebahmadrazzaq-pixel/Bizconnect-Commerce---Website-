import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import elliptic from 'npm:elliptic@6.6.1';

const endpoint = 'https://crcqdkpaofrvkbfmdsls.supabase.co/functions/v1/ebay-account-deletion';
const api = 'https://api.ebay.com';
let tokenCache: { value: string; expiry: number } | undefined;
const publicKeys = new Map<string, { key: string; expiry: number }>();

async function appToken() {
  if (tokenCache && tokenCache.expiry > Date.now()) return tokenCache.value;
  const id = Deno.env.get('EBAY_CLIENT_ID');
  const secret = Deno.env.get('EBAY_CLIENT_SECRET');
  if (!id || !secret) throw new Error('eBay application credentials unavailable');
  const response = await fetch(api + '/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(id + ':' + secret),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: api + '/oauth/api_scope' }),
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('eBay token service HTTP ' + response.status);
  const token = await response.json();
  tokenCache = { value: token.access_token, expiry: Date.now() + (token.expires_in - 60) * 1000 };
  return tokenCache.value;
}

async function publicKey(id: string) {
  const cached = publicKeys.get(id);
  if (cached && cached.expiry > Date.now()) return cached.key;
  const response = await fetch(api + '/commerce/notification/v1/public_key/' + encodeURIComponent(id), {
    headers: { Authorization: 'Bearer ' + await appToken() },
    signal: AbortSignal.timeout(8000)
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('eBay public key service HTTP ' + response.status);
  const { key } = await response.json();
  if (typeof key !== 'string') throw new Error('Invalid eBay public key');
  if (publicKeys.size >= 32) publicKeys.clear();
  const encoded = key.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\\n|\s/g, '');
  publicKeys.set(id, { key: encoded, expiry: Date.now() + 3600000 });
  return encoded;
}

const curves = [
  { name: 'p224', prefix: '304e301006072a8648ce3d020106052b81040021033a00', bytes: 57 },
  { name: 'p256', prefix: '3059301306072a8648ce3d020106082a8648ce3d030107034200', bytes: 65 },
  { name: 'secp256k1', prefix: '3056301006072a8648ce3d020106052b8104000a034200', bytes: 65 }
];

function verifySignature(encoded: string, body: Uint8Array, digest: string, signature: string) {
  const spki = Buffer.from(encoded, 'base64');
  const hex = spki.toString('hex');
  const curve = curves.find(({ prefix, bytes }) => hex.startsWith(prefix) && spki.length === prefix.length / 2 + bytes);
  if (!curve) throw new Error('Unsupported eBay signing public key format: ' + hex.slice(0, 54) + ' length ' + spki.length);
  return new elliptic.ec(curve.name).verify(
    createHash(digest.toLowerCase()).update(body).digest(),
    Buffer.from(signature, 'base64'),
    hex.slice(curve.prefix.length),
    'hex'
  );
}

Deno.serve(async request => {
  if (request.method === 'GET') {
    const challenge = new URL(request.url).searchParams.get('challenge_code');
    const token = Deno.env.get('EBAY_NOTIFICATION_TOKEN');
    if (!challenge || challenge.length > 1024) return new Response(null, { status: 400 });
    if (!token) return new Response(null, { status: 503 });
    const challengeResponse = createHash('sha256').update(challenge).update(token).update(endpoint).digest('hex');
    return Response.json({ challengeResponse });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405 });

  const header = request.headers.get('x-ebay-signature');
  if (!header || header.length > 4096) return new Response(null, { status: 412 });
  let signature, body;
  try {
    signature = JSON.parse(atob(header));
    if (signature.alg?.toLowerCase() !== 'ecdsa' || !['SHA256', 'SHA1'].includes(signature.digest) ||
        typeof signature.signature !== 'string' || typeof signature.kid !== 'string' ||
        !/^[A-Za-z0-9_-]{1,150}$/.test(signature.kid)) return new Response(null, { status: 412 });
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 65536) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      chunks.push(value);
    }
    body = Buffer.concat(chunks);
  } catch {
    return new Response(null, { status: 400 });
  }

  let phase = "public key";
  try {
    const key = await publicKey(signature.kid);
    phase = "signature";
    if (!key || !verifySignature(key, body, signature.digest, signature.signature)) {
      return new Response(null, { status: 412 });
    }
    phase = 'payload';
    const event = JSON.parse(body.toString('utf8'));
    if (event.metadata?.topic !== 'MARKETPLACE_ACCOUNT_DELETION') return new Response(null, { status: 400 });

    // Remove what the website holds about this member, as a buyer and as a seller (ebay-hub.sql).
    // Do not log or retain any notification identifiers or payload fields. An error makes eBay send the notification again.
    phase = 'removal';
    const { username, userId } = event.notification?.data ?? {};
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const removal = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/hub_srv_forget', {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_username: username ?? null, p_ebay_id: userId ?? null }),
      signal: AbortSignal.timeout(8000)
    });
    if (!removal.ok) throw new Error('Removal failed');
    return new Response(null, { status: 204 });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    console.warn(/^eBay (token|public key) service HTTP [0-9]{3}$|^Unsupported eBay signing public key format: [a-f0-9]* length [0-9]+$/.test(message) ? message : 'eBay webhook verification unavailable at ' + phase + ' (' + (error instanceof Error ? error.name : 'unknown') + ')');
    return new Response(null, { status: 503 });
  }
});


