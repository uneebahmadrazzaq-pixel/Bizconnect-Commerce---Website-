import { createHash, verify } from 'node:crypto';
import { Buffer } from 'node:buffer';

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
  const pem = key.includes('BEGIN PUBLIC KEY') ? key : '-----BEGIN PUBLIC KEY-----\n' + key + '\n-----END PUBLIC KEY-----';
  publicKeys.set(id, { key: pem, expiry: Date.now() + 3600000 });
  return pem;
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

  try {
    const key = await publicKey(signature.kid);
    if (!key || !verify(signature.digest, body, key, Buffer.from(signature.signature, 'base64'))) {
      return new Response(null, { status: 412 });
    }
    const event = JSON.parse(body.toString('utf8'));
    if (event.metadata?.topic !== 'MARKETPLACE_ACCOUNT_DELETION') return new Response(null, { status: 400 });

    // This integration does not persist eBay member data on the server.
    // Do not log or retain any notification identifiers or payload fields.
    return new Response(null, { status: 204 });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    console.warn(/^eBay (token|public key) service HTTP [0-9]{3}$/.test(message) ? message : 'eBay webhook verification unavailable');
    return new Response(null, { status: 503 });
  }
});


