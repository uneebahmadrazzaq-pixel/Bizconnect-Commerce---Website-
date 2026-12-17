const api = 'https://api.ebay.com';
const marketplaces = new Set(['EBAY_GB', 'EBAY_US', 'EBAY_DE', 'EBAY_AU']);
let token: { value: string; expires: number } | undefined;

async function applicationToken() {
  if (token && token.expires > Date.now()) return token.value;
  const id = Deno.env.get('EBAY_CLIENT_ID');
  const secret = Deno.env.get('EBAY_CLIENT_SECRET');
  if (!id || !secret) throw new Error('The eBay Production credentials are unavailable.');
  const response = await fetch(api + '/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(id + ':' + secret), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: api + '/oauth/api_scope' }),
    signal: AbortSignal.timeout(6000)
  });
  if (!response.ok) throw new Error('eBay rejected the application token request (HTTP ' + response.status + ').');
  const result = await response.json();
  if (typeof result.access_token !== 'string') throw new Error('eBay did not return an application token.');
  token = { value: result.access_token, expires: Date.now() + (result.expires_in - 60) * 1000 };
  return token.value;
}

export async function searchEbay(body: Record<string, unknown>) {
  const storeLookup = body.action === 'ebay-store-lookup';
  const keyword = typeof body.keyword === 'string' ? body.keyword.trim() : '';
  const marketplace = typeof body.marketplace === 'string' ? body.marketplace : '';
  const seller = typeof body.seller === 'string' ? body.seller.trim() : '';
  if ((!storeLookup && !keyword) || (storeLookup && !seller) || keyword.length > 100 || !marketplaces.has(marketplace) ||
      (seller && !/^[A-Za-z0-9_.-]{1,64}$/.test(seller))) {
    return { status: 400, data: { error: 'Enter a product keyword, valid marketplace, and optional eBay seller username.' } };
  }
  const filters = storeLookup ? [] : ['buyingOptions:{FIXED_PRICE}'];
  if (seller) filters.push('sellers:{' + seller + '}');
  const params = new URLSearchParams({ limit: storeLookup ? '1' : '25', filter: filters.join(',') });
  if (keyword) params.set('q', keyword);
  if (storeLookup && !keyword) params.set('category_ids', '0');
  const response = await fetch(api + '/buy/browse/v1/item_summary/search?' + params, {
    headers: { Authorization: 'Bearer ' + await applicationToken(), 'X-EBAY-C-MARKETPLACE-ID': marketplace },
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) {
    if (storeLookup && response.status === 400) {
      const payload = await response.json().catch(() => ({}));
      const invalidSeller = Array.isArray(payload.errors) && payload.errors.some((error: { errorId?: number }) => error.errorId === 12003);
      return { status: 422, data: { error: invalidSeller
        ? 'eBay did not recognize this seller username. Enter the account’s exact eBay username, which may differ from the store name.'
        : 'eBay could not look up this store. Check the seller username and marketplace.' } };
    }
    const error = response.status === 403 ? 'eBay has not granted this application live Browse API access.'
      : 'eBay listing search returned HTTP ' + response.status + '.';
    return { status: 502, data: { error } };
  }
  const result = await response.json();
  if (storeLookup) {
    const sellerInfo = result.itemSummaries?.[0]?.seller;
    return { status: 200, data: { listings: result.total ?? null, feedbackScore: sellerInfo?.feedbackScore ?? null } };
  }
  return { status: 200, data: {
    total: Number(result.total) || 0,
    items: (result.itemSummaries ?? []).map((item: Record<string, any>) => ({
      title: item.title, price: item.price?.value, currency: item.price?.currency, url: item.itemWebUrl,
      seller: item.seller?.username, feedback: item.seller?.feedbackPercentage
    }))
  } };
}
