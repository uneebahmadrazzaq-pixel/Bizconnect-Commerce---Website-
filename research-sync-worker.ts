import { ebayVariations, resolveEbayListing, searchEbay, ukSoldCount } from './ebay-browse.ts';
import fields from './research-sync-fields.json' with { type: 'json' };

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const endpoint = 'https://script.google.com/macros/s/AKfycbwhsXsyQnmdvvT8LbAUt_qrH2lHvWD9fPk3ouORNJnoK66UooRI7skudedackyPLTt9uw/exec';
const origin = 'https://www.bizconnectcommerce.com';
const database = Deno.env.get('SUPABASE_URL') + '/rest/v1';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const headers = ['Product ID', ...fields];
const signInRequired = 'Sign in through Team access with an approved account to look up eBay stores.';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type Fields = Record<string, string>;
type Product = { id: string; data: Fields; revision: string; sheet_base: Fields | null };
type SheetRow = { id: string; row: number; before: unknown[]; data: Fields };

function normalized(value: unknown): Fields {
  const object = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return Object.fromEntries(fields.map(field => [field, String(object[field] ?? '')]));
}

function equal(left: Fields, right: Fields) {
  return fields.every(field => left[field] === right[field]);
}

function validate(data: Fields) {
  const name = data['product-keyword'].trim();
  if (!name || name.length > 180 || fields.some(field => data[field].length > 2048)) {
    throw new Error('A product row contains an invalid name or an oversized field.');
  }
}

async function rest(path: string, method = 'GET', body?: unknown) {
  const result = await fetch(database + path, {
    method,
    headers: {
      apikey: serviceKey, Authorization: 'Bearer ' + serviceKey,
      'Content-Type': 'application/json', Prefer: 'return=representation'
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  if (!result.ok) throw new Error('Supabase request failed (' + result.status + ').');
  const content = await result.text();
  return content ? JSON.parse(content) : null;
}

async function listProducts(): Promise<Product[]> {
  const records: Product[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await rest('/research_products?select=id,data,revision,sheet_base&order=id&limit=500&offset=' + offset) as Product[];
    records.push(...page);
    if (page.length < 500) return records;
  }
}

async function writeProduct(id: string, data: Fields, existing?: Product, baseline?: Fields) {
  const values = {
    data, revision: crypto.randomUUID(), updated_at: new Date().toISOString(),
    ...(baseline ? { sheet_base: baseline } : {})
  };
  const rows = existing
    ? await rest('/research_products?id=eq.' + id + '&revision=eq.' + existing.revision, 'PATCH', values)
    : await rest('/research_products', 'POST', { id, ...values });
  if (rows.length !== 1) throw new Error('A product changed during sync. Retry to avoid overwriting it.');
  return { id, data: rows[0].data, revision: rows[0].revision };
}

async function sheet(key: string, action: string, body = {}) {
  const result = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ key, action, ...body }), signal: AbortSignal.timeout(30000)
  });
  if (!result.ok) throw new Error('Google Apps Script did not respond (' + result.status + ').');
  const content = await result.json();
  if (content.error) throw new Error(content.error);
  return content;
}

async function synchronize(key: string) {
  const [remote, products] = await Promise.all([sheet(key, 'read'), listProducts()]);
  const rows = remote.rows as unknown[][];
  if (rows.length && headers.some((header, index) => rows[0][index] !== header)) {
    throw new Error('Website Research Sync headers changed. No products were synchronized.');
  }
  const sheetRows = new Map<string, SheetRow>();
  for (const [offset, row] of rows.slice(1).entries()) {
    if (!String(row[1] ?? '').trim()) continue;
    const cellId = String(row[0] ?? '').trim();
    const id = cellId || crypto.randomUUID();
    if (!uuid.test(id) || sheetRows.has(id)) throw new Error('The sheet has an invalid or duplicate Product ID.');
    const data = normalized(Object.fromEntries(fields.map((field, index) => [field, row[index + 1]])));
    validate(data);
    sheetRows.set(id, { id, row: offset + 2, before: row, data });
  }
  const patches: { row: number; before: unknown[]; values: string[] }[] = [];
  const append: string[][] = [];
  const updates: { id: string; data: Fields; existing?: Product }[] = [];
  const conflicts: string[] = [];
  const rowValues = (id: string, data: Fields) => [id, ...fields.map(field => data[field])];
  for (const product of products) {
    const local = normalized(product.data);
    const remoteRow = sheetRows.get(product.id);
    sheetRows.delete(product.id);
    if (!remoteRow) {
      if (product.sheet_base) conflicts.push(local['product-keyword']);
      else {
        append.push(rowValues(product.id, local));
        updates.push({ id: product.id, data: local, existing: product });
      }
      continue;
    }
    const previous = product.sheet_base && normalized(product.sheet_base);
    const merged = { ...local };
    let conflict = false;
    for (const field of fields) {
      if (local[field] === remoteRow.data[field]) continue;
      if (previous && local[field] === previous[field]) merged[field] = remoteRow.data[field];
      else if (!previous || remoteRow.data[field] !== previous[field]) conflict = true;
    }
    if (conflict) {
      conflicts.push(local['product-keyword']);
      continue;
    }
    if (!equal(merged, remoteRow.data)) patches.push({ row: remoteRow.row, before: remoteRow.before, values: rowValues(product.id, merged) });
    if (!previous || !equal(merged, local) || !equal(merged, previous)) updates.push({ id: product.id, data: merged, existing: product });
  }
  for (const entry of sheetRows.values()) {
    if (!String(entry.before[0] ?? '').trim()) patches.push({ row: entry.row, before: entry.before, values: rowValues(entry.id, entry.data) });
    updates.push({ id: entry.id, data: entry.data });
  }
  if (!rows.length || patches.length || append.length) await sheet(key, 'write', { headers, patches, append });
  for (const update of updates) await writeProduct(update.id, update.data, update.existing, update.data);
  if (conflicts.length) throw new Error('Sync conflict for ' + conflicts.join(', ') + '. Resolve both copies before the audit can complete.');
  const audit = await rest('/rpc/run_research_audit', 'POST', {});
  return { updated: updates.length, audit };
}

function matchesKey(expected: string, supplied: unknown) {
  if (typeof supplied !== 'string' || expected.length !== supplied.length) return false;
  let delta = 0;
  for (let index = 0; index < expected.length; index++) delta |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
  return delta === 0;
}

async function signature(value: string, key: string) {
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', secret, encoder.encode('research-website:' + value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function authorized(token: unknown, key: string) {
  if (typeof token !== 'string') return false;
  const [expires, signed] = token.split('.');
  return /^\d{13}$/.test(expires) && Number(expires) > Date.now() && matchesKey(await signature(expires, key), signed);
}

// PostgREST verifies the token, and row-level security only returns the caller's own membership.
async function isTeamMember(session: unknown) {
  if (typeof session !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(session)) return false;
  const result = await fetch(database + '/store_team_members?select=user_id', {
    headers: { apikey: serviceKey, Authorization: 'Bearer ' + session },
    signal: AbortSignal.timeout(8000)
  });
  if (result.status === 401 || result.status === 403) return false;
  if (!result.ok) throw new Error('Team access could not be checked (' + result.status + ').');
  return (await result.json()).length === 1;
}

async function sampleUkListings(ids?: string[]) {
  const listings = await (ids
    ? rest('/rpc/ebay_uk_sales_claim_first', 'POST', { p_ids: ids })
    : rest('/rpc/ebay_uk_sales_claim', 'POST', {})) as
    { item_id: string; group_id: string | null; lease: string }[];
  let sampled = 0;
  let failed = 0;
  for (let offset = 0; offset < listings.length; offset += 8) {
    const results = await Promise.allSettled(listings.slice(offset, offset + 8).map(async listing => {
      if (!await rest('/rpc/acquire_ebay_uk_sales_budget', 'POST', {})) return false;
      const sample = await ukSoldCount(listing.item_id, listing.group_id);
      await rest('/rpc/ebay_uk_sales_save', 'POST', {
        p_item: listing.item_id, p_lease: listing.lease, p_sold: sample.sold,
        p_series: sample.series, p_delay: sample.delay
      });
      return true;
    }));
    sampled += results.filter(result => result.status === 'fulfilled' && result.value).length;
    failed += results.filter(result => result.status === 'rejected').length;
  }
  return { claimed: listings.length, sampled, failed };
}

Deno.serve(async request => {
  const cors = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Content-Type': 'application/json'
  };
  const respond = (data: unknown, status = 200) => new Response(JSON.stringify(data), { headers: cors, status });
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors, status: 204 });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);
  try {
    const body = await request.json();
    if (body.action === 'ebay-uk-sales-read') {
      if (request.headers.get('origin') !== origin) return respond({ error: 'Use the Bizconnect Commerce store page.' }, 403);
      if (!Array.isArray(body.ids) || body.ids.length > 200 ||
          body.ids.some((id: unknown) => typeof id !== 'string' || !/^\d{9,20}$/.test(id))) {
        return respond({ error: 'Enter up to 200 eBay listing IDs.' }, 400);
      }
      if (!await isTeamMember(body.session)) return respond({ error: signInRequired }, 401);
      return respond({ sales: await rest('/rpc/ebay_uk_sales_progress', 'POST', { p_ids: body.ids }) });
    }
    if (['ebay-store-lookup', 'ebay-store-variations', 'ebay-resolve-seller'].includes(body.action)) {
      if (request.headers.get('origin') !== origin) return respond({ error: 'Use the Bizconnect Commerce store page.' }, 403);
      const { seller, marketplace, offset, group, item } = body;
      const resolve = body.action === 'ebay-resolve-seller';
      const scan = body.scan === true;
      const variations = body.action === 'ebay-store-variations';
      if ((resolve ? typeof item !== 'string' || !/^\d{9,20}$/.test(item) :
          variations ? typeof group !== 'string' || !/^\d{1,20}$/.test(group) :
          typeof seller !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(seller)) ||
          !['EBAY_GB', 'EBAY_US', 'EBAY_DE', 'EBAY_AU'].includes(marketplace) ||
          (offset !== undefined && (!Number.isInteger(offset) || offset < 0 || offset >= 10000 || offset % (scan ? 200 : 25) !== 0))) {
        return respond({ error: 'Enter a valid eBay seller username and marketplace.' }, 400);
      }
      if (scan && offset === undefined) return respond({ error: 'Set the delivery scan offset.' }, 400);
      if (!await isTeamMember(body.session)) return respond({ error: signInRequired }, 401);
      if (!await rest('/rpc/acquire_ebay_store_lookup', 'POST', { p_variations: variations })) {
        return respond({ error: 'Store lookup is temporarily busy. Please try again later.' }, 429);
      }
      const { data, status } = resolve ? await resolveEbayListing(item, marketplace) :
        variations ? await ebayVariations(group, marketplace) :
        await searchEbay({ action: body.action, seller, marketplace, offset, scan });
      if (marketplace === 'EBAY_GB' && scan && status === 200 && 'items' in data && Array.isArray(data.items)) {
        const items = data.items.flatMap(item => {
          const itemId = /^v1\|(\d{9,20})\|\d+$/.exec(item.id)?.[1];
          return itemId ? [{ item_id: itemId, group_id: /^\d{1,20}$/.test(item.group ?? '') ? item.group : null }] : [];
        });
        try {
          if (items.length) {
            await rest('/rpc/ebay_uk_sales_register', 'POST', { p_items: items });
            if (offset === 0) EdgeRuntime.waitUntil(
              sampleUkListings(items.map(item => item.item_id)).catch(error => console.error('Initial UK sales lookup failed', error))
            );
          }
        } catch (error) {
          console.error('UK sales registration failed', error);
          return respond({ ...data, trackingUnavailable: true }, status);
        }
      }
      return respond(data, status);
    }
    const key = await rest('/rpc/read_research_connection', 'POST', {});

    if (typeof key !== 'string') return respond({ error: 'Research workspace is awaiting configuration.' }, 503);
    if (body.action === 'ebay-uk-sales-snapshot') {
      if (!matchesKey(key, body.key)) return respond({ error: 'Invalid connection key.' }, 403);
      const result = await sampleUkListings();
      return respond(result, result.failed ? 502 : 200);
    }
    if (body.action === 'login') {
      if (!matchesKey(key, body.key)) return respond({ error: 'Invalid connection key.' }, 403);
      const expires = String(Date.now() + 4 * 60 * 60 * 1000);
      return respond({ token: expires + '.' + await signature(expires, key) });
    }
    if (body.action === 'sync') {
      if (!matchesKey(key, body.key) && !await authorized(body.token, key)) {
        return respond({ error: 'Unlock the private research workspace first.' }, 403);
      }
      const holder = crypto.randomUUID();
      if (!await rest('/rpc/acquire_research_sync', 'POST', { p_holder: holder })) {
        return respond({ error: 'A refresh is already running. Try again after it finishes.' }, 409);
      }
      try {
        return respond(await synchronize(key));
      } finally {
        await rest('/rpc/release_research_sync', 'POST', { p_holder: holder });
      }
    }
    if (!await authorized(body.token, key)) return respond({ error: 'Unlock the private research workspace first.' }, 403);
    if (body.action === 'ebay-search') {
      const { data, status } = await searchEbay(body);
      return respond(data, status);
    }
    if (body.action === 'read') {
      const [records, audits] = await Promise.all([
        listProducts(), rest('/research_audit_runs?select=audit_date,completed_at,summary&order=audit_date.desc&limit=1')
      ]);
      return respond({
        records: records.map(({ id, revision, data }) => ({ id, revision, data })),
        audit: audits[0] ?? null,
        sheetControls: 'https://docs.google.com/spreadsheets/d/1AGGF-tSZ9XkSNsB3z7njrhcIQ_pZbCtY6FNN7jPzGdM/edit#gid=1968748520'
      });
    }
    if (body.action !== 'save' || typeof body.id !== 'string' || !uuid.test(body.id)) return respond({ error: 'Invalid request.' }, 400);
    const data = normalized(body.data);
    validate(data);
    const existing = (await rest('/research_products?select=id,data,revision,sheet_base&id=eq.' + body.id))[0] as Product | undefined;
    if (existing && body.revision !== existing.revision) return respond({ error: 'This product has a newer saved revision. Reopen it before uploading changes.' }, 409);
    return respond(await writeProduct(body.id, data, existing));
  } catch (error) {
    return respond({ error: error instanceof Error ? error.message : 'Research request failed.' }, 500);
  }
});
