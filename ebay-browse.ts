const api = 'https://api.ebay.com';
const marketplaces = new Set(['EBAY_GB', 'EBAY_US', 'EBAY_DE', 'EBAY_AU']);
let token: { value: string; expires: number } | undefined;
let pendingToken: Promise<string> | undefined;

async function applicationToken() {
  if (token && token.expires > Date.now()) return token.value;
  pendingToken ??= requestApplicationToken().finally(() => { pendingToken = undefined; });
  return pendingToken;
}

async function requestApplicationToken() {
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
  const pageSize = body.scan === true ? 200 : typeof body.offset === 'number' ? 25 : 1;
  const filters = storeLookup ? [] : ['buyingOptions:{FIXED_PRICE}'];
  if (seller) filters.push('sellers:{' + seller + '}');
  const params = new URLSearchParams({ limit: storeLookup ? String(pageSize) : '25', filter: filters.join(',') });
  if (keyword) params.set('q', keyword);
  if (storeLookup && typeof body.offset === 'number') params.set('offset', String(body.offset));
  if (storeLookup && !keyword) params.set('category_ids', '0');
  const response = await fetch(api + '/buy/browse/v1/item_summary/search?' + params, {
    headers: { Authorization: 'Bearer ' + await applicationToken(), 'X-EBAY-C-MARKETPLACE-ID': marketplace },
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) {
    if (storeLookup && response.status === 400) {
      const payload = await response.json().catch(() => ({}));
      const codes: number[] = Array.isArray(payload.errors) ? payload.errors.map((error: { errorId?: number }) => error.errorId).filter(Number.isInteger) : [];
      const invalidSeller = codes.includes(12003);
      return { status: 422, data: { codes, error: invalidSeller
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
    return { status: 200, data: {
      listings: result.total ?? null,
      feedbackScore: sellerInfo?.feedbackScore ?? null,
      feedbackPercentage: sellerInfo?.feedbackPercentage ?? null,
      sellerType: sellerInfo?.sellerAccountType ?? null,
      username: sellerInfo?.username ?? null,
      items: pageSize === 1 ? [] : (result.itemSummaries ?? []).map((item: Record<string, any>) => {
        const options = (item.shippingOptions ?? []).filter((option: Record<string, unknown>) =>
          typeof option.maxEstimatedDeliveryDate === 'string' || typeof option.minEstimatedDeliveryDate === 'string');
        const option = options[0];
        const group = item.primaryItemGroup?.itemGroupHref ?? item.itemGroupHref;
        const groupId = typeof group === 'string' ? new URL(group, api).searchParams.get('item_group_id') : null;
        const legacyVariation = /^v1\|(\d{1,20})\|[1-9]\d*$/.exec(item.itemId)?.[1];

        return {
          id: item.itemId, title: item.title, url: item.itemWebUrl, price: item.price, imageUrl: item.image?.imageUrl,
          deliveryFrom: option?.minEstimatedDeliveryDate ?? null, deliveryTo: option?.maxEstimatedDeliveryDate ?? null,
          group: groupId ?? legacyVariation ?? null
        };
      })
    } };
  }
  return { status: 200, data: {
    total: Number(result.total) || 0,
    items: (result.itemSummaries ?? []).map((item: Record<string, any>) => ({
      title: item.title, price: item.price?.value, currency: item.price?.currency, url: item.itemWebUrl,
      seller: item.seller?.username, feedback: item.seller?.feedbackPercentage
    }))
  } };
}

export async function ukSoldCount(itemId: string, groupId: string | null) {
  const method = groupId ? 'get_items_by_item_group' : 'get_item_by_legacy_id';
  const params = new URLSearchParams(groupId ? { item_group_id: groupId } : { legacy_item_id: itemId });
  const response = await fetch(api + '/buy/browse/v1/item/' + method + '?' + params, {
    headers: { Authorization: 'Bearer ' + await applicationToken(), 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB' },
    signal: AbortSignal.timeout(5000)
  });
  if (response.status === 404) return { sold: null, series: null, delay: 168 };
  if (!response.ok) throw new Error('eBay sales lookup returned HTTP ' + response.status + '.');
  const data = await response.json();
  const items = groupId ? data.items : [data];
  if (!Array.isArray(items) || !items.length) return { sold: null, series: null, delay: 24 };
  const ids = new Set<string>();
  let sold = 0;
  for (const item of items) {
    const id = item.itemId;
    const quantities = new Set((item.estimatedAvailabilities ?? [])
      .map((availability: { estimatedSoldQuantity?: number }) => availability.estimatedSoldQuantity)
      .filter((value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0));
    if (typeof id !== 'string' || !id.startsWith('v1|' + itemId + '|') || ids.has(id) || quantities.size !== 1) {
      return { sold: null, series: null, delay: 24 };
    }
    ids.add(id);
    sold += Number(quantities.values().next().value);
  }
  return sold <= 2147483647
    ? { sold, series: [...ids].sort().join(','), delay: 24 }
    : { sold: null, series: null, delay: 24 };
}

export async function ebayVariations(group: string, marketplace: string) {
  const headers = { Authorization: 'Bearer ' + await applicationToken(), 'X-EBAY-C-MARKETPLACE-ID': marketplace };
  const getItem = (path: string, params: URLSearchParams) => fetch(api + '/buy/browse/v1/item/' + path + '?' + params, {
    headers, signal: AbortSignal.timeout(5000)
  });
  const getGroup = (id: string) => getItem('get_items_by_item_group', new URLSearchParams({ item_group_id: id }));
  let response = await getGroup(group);
  if (response.status === 400 || response.status === 404) {
    const single = await getItem('get_item_by_legacy_id', new URLSearchParams({ legacy_item_id: group }));
    if (single.ok) {
      const item = await single.json();
      const href = item.primaryItemGroup?.itemGroupHref ?? item.itemGroupHref;
      const actualGroup = typeof href === 'string' ? new URL(href, api).searchParams.get('item_group_id') : null;
      if (!actualGroup) return { status: 200, data: { count: 0, min: null, max: null } };
      if (/^\d{1,20}$/.test(actualGroup) && actualGroup !== group) response = await getGroup(actualGroup);
    }
  }
  if (!response.ok) return { status: 502, data: { error: 'eBay did not return variation details for this listing.' } };
  const result = await response.json();
  const items = Array.isArray(result.items) ? result.items : [];
  const prices = items.map((item: Record<string, any>) => item.price).filter((price: any) =>
    price?.currency && price.value != null && Number.isFinite(Number(price.value)));
  const currency = prices[0]?.currency;
  const amounts = prices.every((price: any) => price.currency === currency) ? prices.map((price: any) => Number(price.value)) : [];
  return { status: 200, data: { count: items.length, currency,
    min: amounts.length ? Math.min(...amounts) : null, max: amounts.length ? Math.max(...amounts) : null } };
}

export async function resolveEbayListing(legacyId: string, marketplace: string) {
  const params = new URLSearchParams({ legacy_item_id: legacyId });
  const response = await fetch(api + '/buy/browse/v1/item/get_item_by_legacy_id?' + params, {
    headers: { Authorization: 'Bearer ' + await applicationToken(), 'X-EBAY-C-MARKETPLACE-ID': marketplace },
    signal: AbortSignal.timeout(7000)
  });
  if (response.status === 400 || response.status === 404) {
    return { status: 422, data: { error: 'eBay could not resolve this listing. Use an active listing from the seller in the selected country.' } };
  }
  if (!response.ok) return { status: 502, data: { error: 'eBay could not verify the seller from this listing.' } };
  const { seller } = await response.json();
  if (!seller?.username) return { status: 422, data: { error: 'eBay did not return a seller username for this listing.' } };
  return { status: 200, data: {
    username: seller.username, feedbackScore: seller.feedbackScore ?? null,
    feedbackPercentage: seller.feedbackPercentage ?? null, sellerType: seller.sellerAccountType ?? null
  } };
}
