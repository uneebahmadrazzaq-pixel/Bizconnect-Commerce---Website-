// The parts of ebay-listings.ts that only turn one thing into another: pictures, AliExpress products, and what eBay sends and expects.
// eBay switches off the Trading and Post-Order APIs by June 2027, so nothing here uses them.

// deno-lint-ignore no-explicit-any
export type Any = any;

// ---------------------------------------------------------------- pictures
const joined = (parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
};
const ascii = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));

// Returns the same picture without camera details, location, software names, comments, thumbnails or anything added after its end.
// Only the colour profile stays, because the picture would look different without it.
export function cleanPicture(bytes: Uint8Array): { bytes: Uint8Array; type: string } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const broken = () => new Error('A picture is damaged and cannot be used.');
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const parts = [bytes.subarray(0, 2)];
    let at = 2;
    while (at + 2 <= bytes.length) {
      if (bytes[at] !== 0xff) throw broken();
      const marker = bytes[at + 1];
      if (marker === 0xff) { at++; continue; }
      if (marker === 0xd9) return { bytes: joined([...parts, bytes.subarray(at, at + 2)]), type: 'image/jpeg' };
      if (at + 4 > bytes.length) throw broken();
      const end = at + 2 + view.getUint16(at + 2);
      if (end > bytes.length) throw broken();
      const profile = marker === 0xe2 && ascii(bytes, at + 4, 11) === 'ICC_PROFILE';
      // APP0 to APP15 and comments, except the plain JFIF header, the colour profile and Adobe's colour marker.
      const extra = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee && !profile) || marker === 0xfe ||
        (marker === 0xe0 && ascii(bytes, at + 4, 4) !== 'JFIF');
      if (!extra) parts.push(bytes.subarray(at, end));
      at = end;
      if (marker !== 0xda) continue;
      // Picture data runs until the next real marker.
      const from = at;
      while (at + 1 < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0 && !(bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7))) at++;
      parts.push(bytes.subarray(from, at));
    }
    throw broken();
  }
  if (ascii(bytes, 1, 3) === 'PNG') {
    const parts = [bytes.subarray(0, 8)];
    for (let at = 8; at + 12 <= bytes.length;) {
      const end = at + 12 + view.getUint32(at);
      if (end > bytes.length) throw broken();
      const kind = ascii(bytes, at + 4, 4);
      if (!['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].includes(kind)) parts.push(bytes.subarray(at, end));
      if (kind === 'IEND') return { bytes: joined(parts), type: 'image/png' };
      at = end;
    }
    throw broken();
  }
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const parts = [bytes.slice(0, 12)];
    const limit = Math.min(bytes.length, 8 + view.getUint32(4, true));
    for (let at = 12; at + 8 <= limit;) {
      const size = view.getUint32(at + 4, true);
      const end = at + 8 + size + (size % 2);
      if (at + 8 + size > bytes.length) throw broken();
      const kind = ascii(bytes, at, 4);
      if (kind !== 'EXIF' && kind !== 'XMP ') {
        const chunk = bytes.slice(at, end);
        if (kind === 'VP8X') chunk[8] &= ~0x0c; // no longer says that EXIF and XMP follow
        parts.push(chunk);
      }
      at = end;
    }
    const clean = joined(parts);
    new DataView(clean.buffer).setUint32(4, clean.length - 8, true);
    return { bytes: clean, type: 'image/webp' };
  }
  throw new Error('A picture is not a JPG, PNG or WebP file, so its hidden details cannot be removed.');
}

// ---------------------------------------------------------------- AliExpress
export function aliExpressId(address: string): string | null {
  let url: URL;
  try { url = new URL(address.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || !/(^|\.)aliexpress\.(com|us|ru)$/.test(url.hostname)) return null;
  return /\/(?:item|i)\/(?:[^/]*\/)?(\d{8,20})(?:\.html)?/.exec(url.pathname)?.[1] ?? null;
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (text: unknown) => String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, name) => entities[name] ?? "'").replace(/\s+/g, ' ').trim();
const escaped = (text: string) => text.replace(/[&<>"]/g, sign => '&' + { '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[sign] + ';');

// The words of a supplier's description, without its pictures, links, scripts and styling.
export function cleanDescription(html: unknown): string {
  const lines = String(html ?? '').replace(/<(script|style|iframe|noscript)[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/gi, '\n').split('\n').map(plain)
    .filter(line => line && !/aliexpress|https?:|www\.|feedback|five stars|5 stars|dropship|wholesale/i.test(line));
  return lines.map(line => '<p>' + escaped(line) + '</p>').join('\n').slice(0, 60000);
}

// The interface wraps lists in different ways, depending on its version.
const listOf = (value: Any): Any[] => Array.isArray(value) ? value : value && typeof value === 'object' ? listOf(Object.values(value).find(Array.isArray) ?? []) : [];

export function fromAliExpress(product: Any, id: string, quantity: number | null) {
  const base = product?.ae_item_base_info_dto ?? {};
  if (!base.subject) throw new Error('AliExpress has no details for this product. It may have been removed, or it does not ship to this marketplace.');
  const image = (url: unknown) => String(url ?? '').trim().replace(/^http:/, 'https:').replace(/(\.(?:jpe?g|png|webp))_.*$/i, '$1');
  const images = [...new Set(String(product.ae_multimedia_info_dto?.image_urls ?? '').split(';').map(image).filter(url => url.startsWith('https://')))].slice(0, 24);
  const facts = listOf(product.ae_item_properties).map(entry => ({ name: plain(entry.attr_name).slice(0, 65), value: plain([entry.attr_value, entry.attr_value_unit].filter(Boolean).join(' ')).slice(0, 65) })).filter(fact => fact.name && fact.value);
  const skus = listOf(product.ae_item_sku_info_dtos).slice(0, 250).map((sku, index) => {
    const options = listOf(sku.ae_sku_property_dtos ?? sku.aeop_s_k_u_propertys).filter(option => !/^ships? from$/i.test(option.sku_property_name));
    return {
      sku: 'AE' + id + '-' + (index + 1),
      traits: Object.fromEntries(options.map(option => [plain(option.sku_property_name).slice(0, 40), plain(option.property_value_definition_name || option.sku_property_value).slice(0, 65)])),
      picture: options.map(option => ({ name: plain(option.sku_property_name).slice(0, 40), value: plain(option.property_value_definition_name || option.sku_property_value).slice(0, 65), url: image(option.sku_image) })).find(option => option.url),
      cost: Number(sku.offer_sale_price ?? sku.sku_price) || null, currency: sku.currency_code ?? base.currency_code
    };
  });
  // The same options from another warehouse are one variation.
  const items = [...new Map(skus.map(sku => [JSON.stringify(sku.traits), sku])).values()];
  const traits = [...new Set(items.flatMap(item => Object.keys(item.traits)))].slice(0, 5);
  const pictured = items.map(item => item.picture).filter(Boolean) as { name: string; value: string; url: string }[];
  const imageTrait = pictured[0]?.name ?? '';
  const variations = items.length > 1 && traits.length ? {
    traits, imageTrait: traits.includes(imageTrait) ? imageTrait : '',
    images: Object.fromEntries(pictured.filter(entry => entry.name === imageTrait).map(entry => [entry.value, [entry.url]])),
    items: items.map(item => ({ sku: item.sku, traits: Object.fromEntries(traits.map(name => [name, item.traits[name] ?? ''])), price: null, quantity }))
  } : null;
  return {
    // Prices and item specifics stay empty on purpose: a person fills them in.
    content: { title: plain(base.subject).slice(0, 80).trim(), description: cleanDescription(base.detail), images, specifics: [], sku: 'AE' + id, price: null, ...(variations ? { variations } : {}) },
    source: { productId: id, url: 'https://www.aliexpress.com/item/' + id + '.html', title: plain(base.subject), facts, fetched_at: new Date().toISOString(),
      costs: items.map(item => ({ options: Object.values(item.traits).join(' / '), cost: item.cost, currency: item.currency })) }
  };
}

// ---------------------------------------------------------------- competitor on eBay
export function ebayItemId(address: string): string | null {
  const text = address.trim();
  if (/^\d{9,15}$/.test(text)) return text;
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' || !/(^|\.)ebay\.(com|co\.uk|de|fr|it|es|ie|nl|at|ch|pl|ca|be|com\.au|com\.hk|com\.sg|com\.my|ph)$/.test(url.hostname)) return null;
  return /\/itm\/(?:[^/]*\/)?(\d{9,15})/.exec(url.pathname)?.[1] ?? null;
}
// The words of a page, line by line. Scripts, styling and links to other places are left out.
export const wordsOf = (html: unknown, max = 12000) => String(html ?? '').replace(/<(script|style|iframe|noscript|head)[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/td|\/h[1-6])[^>]*>/gi, '\n').split('\n').map(plain).filter(line => line && !/https?:|www\./i.test(line)).filter((line, index, all) => all.indexOf(line) === index).join('\n').slice(0, max);
export function fromCompetitor(item: Any, id: string) {
  const postage = item.shippingOptions?.[0];
  return {
    itemId: id, url: item.itemWebUrl?.split('?')[0] ?? 'https://www.ebay.co.uk/itm/' + id, title: plain(item.title), image: item.image?.imageUrl ?? null, seller: item.seller?.username ?? null,
    price: Number(item.price?.value) || null, currency: item.price?.currency ?? null, condition: item.condition ?? null, conditionId: item.conditionId ?? null,
    postage: postage ? Number(postage.shippingCost?.value ?? 0) : null, categoryId: item.categoryId ?? null, categoryName: item.categoryPath?.replaceAll('|', ' > ') ?? null,
    sold: item.estimatedAvailabilities?.[0]?.estimatedSoldQuantity ?? null,
    facts: (item.localizedAspects ?? []).map((aspect: Any) => ({ name: plain(aspect.name).slice(0, 65), value: plain(aspect.value).slice(0, 400) })).filter((fact: Any) => fact.name && fact.value).slice(0, 80),
    text: wordsOf([item.shortDescription, item.description].filter(Boolean).join('<br>'))
  };
}

// The words that sellers of the same thing use most in their titles, without brands and filler.
const filler = new Set('the and for with from a an of in on to by or your you new uk gb usa us free fast delivery postage shipping seller stock sale best hot top quality high genuine item set pcs pc x'.split(' '));
export function titleWords(titles: string[], brands: string[]) {
  const avoid = new Set(brands.flatMap(brand => brand.toLowerCase().split(/[^\p{L}\p{N}]+/u)));
  const seen = new Map<string, number>();
  for (const title of titles) {
    const words = title.toLowerCase().split(/[^\p{L}\p{N}.-]+/u).map(word => word.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean);
    const found = new Set<string>();
    words.forEach((word, at) => {
      const good = (one?: string) => Boolean(one && one.length > 1 && !filler.has(one) && !avoid.has(one) && !/^\d+$/.test(one));
      if (good(word) && word.length > 2) found.add(word);
      if (good(word) && good(words[at + 1])) found.add(word + ' ' + words[at + 1]);
    });
    found.forEach(word => seen.set(word, (seen.get(word) ?? 0) + 1));
  }
  const least = Math.max(2, titles.length * 0.08);
  return [...seen].filter(([, count]) => count >= least).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 36).map(([word, count]) => ({ word, share: Math.round(count / titles.length * 100) }));
}

// ---------------------------------------------------------------- ChatGPT
const spaced = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}.]+|\.(?!\d)|(?<!\d)\./gu, ' ').replace(/ +/g, ' ').trim();
// A value counts only when the words it was taken from really are in the text. That keeps guesses out.
export const isQuoted = (quote: unknown, text: string) => typeof quote === 'string' && spaced(quote).length >= 2 && (' ' + spaced(text) + ' ').includes(' ' + spaced(quote) + ' ');
export const words = { type: 'string' };
export const listed = (items: Any) => ({ type: 'array', items });
export const shape = (properties: Record<string, Any>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
export function answerOf(response: Any) {
  if (response?.status !== 'completed') return null;
  const parts = (response.output ?? []).filter((entry: Any) => entry.type === 'message').flatMap((entry: Any) => entry.content ?? []);
  if (parts.some((part: Any) => part.type === 'refusal')) return null;
  try { return JSON.parse(parts.filter((part: Any) => part.type === 'output_text').map((part: Any) => part.text).join('')); } catch { return null; }
}

// ---------------------------------------------------------------- listings
export const site = (marketplace: string) => marketplace === 'EBAY_BE' ? 'EBAY_BENL' : marketplace;
const money = (value: unknown) => Number(value).toFixed(2);

function listingBody(content: Any, hosted: Record<string, string>) {
  const picture = (url: string) => hosted[url] ?? url;
  const varied = content.variations && typeof content.variations === 'object' ? content.variations : null;
  const { ean, upc, isbn } = content.identifiers ?? {};
  const codes = Object.fromEntries(Object.entries({ ean, upc, isbn }).filter(([, value]) => value));
  const terms = (item: Any) => ({ availability: { quantityAvailable: Number(item.quantity ?? 0) }, pricingTerms: { fixedPrice: money(item.price) } });
  const values = (name: string) => [...new Set(varied.items.map((item: Any) => item.traits[name]))];
  return {
    product: {
      title: content.title, description: content.description, imageUrls: content.images.map(picture),
      aspects: content.specifics.map((entry: Any) => ({ name: entry.name, values: entry.values })),
      categories: { primaryCategoryId: content.categoryId, ...(content.secondCategoryId ? { secondaryCategoryId: content.secondCategoryId } : {}) },
      itemCondition: { conditionId: content.conditionId, ...(content.conditionDescription ? { conditionDescription: content.conditionDescription } : {}) }
    },
    listingItems: {
      items: varied ? varied.items.map((item: Any) => ({ sku: item.sku, itemTerms: terms(item), product: { traits: varied.traits.map((name: string) => ({ name, value: item.traits[name] })) } }))
        : [{ itemTerms: terms(content), ...(Object.keys(codes).length ? { product: { productIdentifiers: { globalIdentifiers: codes, includeEbayProductDetails: false } } } : {}) }]
    },
    ...(varied ? { listingVariations: {
      variationTraits: varied.traits.map((name: string) => ({ name, values: values(name) })),
      ...(varied.imageTrait && Object.keys(varied.images ?? {}).length ? { imagesVaryByTrait: { traitName: varied.imageTrait, traitValueImages: Object.entries(varied.images as Record<string, string[]>)
        .filter(([value, urls]) => urls.length && values(varied.imageTrait).includes(value)).map(([traitValue, urls]) => ({ traitValue, traitImageUrls: urls.map(picture) })) } } : {})
    } } : {}),
    place: { country: content.location?.country, ...(content.location?.city ? { location: content.location.city } : {}), ...(content.location?.postalCode ? { postalCode: content.location.postalCode } : {}) },
    policies: content.policies ?? {}
  };
}

// Weight and size of the parcel. eBay wants all three sides or none, and weight in whole kilograms and grams.
function parcelOf(parcel: Any) {
  const { grams, length, width, height } = parcel ?? {};
  const sides = Number(length) > 0 && Number(width) > 0 && Number(height) > 0;
  if (!(Number(grams) > 0) && !sides) return null;
  return { measurementSystem: 'METRIC', ...(Number(grams) > 0 ? { packageWeight: { majorUnit: Math.floor(Number(grams) / 1000), minorUnit: Number(grams) % 1000 } } : {}),
    ...(sides ? { packageDimensions: { length: Number(length), width: Number(width), height: Number(height) } } : {}) };
}
// Subtitle, offers and the rest are only sent when they are used, so editing an older listing never clears them.
function extraTerms(content: Any, varied: boolean) {
  const { on, accept, decline } = content.offers ?? {};
  return {
    ...(content.subtitle ? { visualEnhancements: { subtitle: content.subtitle } } : {}),
    // eBay takes offers on listings without options only.
    ...(on && !varied ? { bestOfferTerms: { bestOfferEnabled: true, ...(Number(accept) > 0 ? { autoAcceptThreshold: money(accept) } : {}), ...(Number(decline) > 0 ? { autoDeclineThreshold: money(decline) } : {}) } } : {}),
    ...(Number(content.limit) > 0 ? { buyerRestrictions: { quantityLimitPerBuyer: Number(content.limit) } } : {}),
    ...(content.private ? { hideParticipation: true } : {}),
    ...(content.vat != null && content.vat !== '' ? { taxTerms: { vatPercentage: Number(content.vat).toFixed(1) } } : {})
  };
}
// Buy one at the full price, and more with a growing discount.
export const multiBuy = (marketplace: string, item: string, title: string, tiers: Any[], now = Date.now()) => ({
  name: ('Multi-buy ' + item + ' ' + title).slice(0, 90).trim(), marketplaceId: site(marketplace), promotionType: 'VOLUME_DISCOUNT', promotionStatus: 'SCHEDULED',
  // eBay wants a start in the future.
  startDate: new Date(now + 5 * 60000).toISOString(), endDate: new Date(now + 365 * 86400000).toISOString(), applyDiscountToSingleItemOnly: true,
  inventoryCriterion: { inventoryCriterionType: 'INVENTORY_BY_VALUE', listingIds: [item] },
  discountRules: [{ quantity: 1, percent: 0 }, ...tiers].map(tier => ({ ruleOrder: tier.quantity, discountSpecification: { minQuantity: tier.quantity }, discountBenefit: { percentageOffOrder: String(tier.percent) } }))
});

export function listingRequest(kind: string, target: string | null, marketplace: string, content: Any, hosted: Record<string, string>, key: string, checkOnly: boolean) {
  const { place, policies, ...body } = listingBody(content, hosted);
  const varied = Boolean(body.listingVariations);
  const parcel = parcelOf(content.parcel);
  const listingTerms: Any = {
    ...(place.country ? { itemLocation: place } : {}),
    ...(policies.shipping || parcel ? { fulfillmentTerms: { ...(policies.shipping ? { shippingTerms: { businessPolicy: { businessPolicyId: policies.shipping } } } : {}), ...(parcel ? { packageSpecifications: parcel } : {}) } } : {}),
    ...(policies.return ? { returnTerms: { businessPolicyId: policies.return } } : {}),
    ...(policies.payment ? { paymentTerms: { businessPolicyId: policies.payment } } : {}),
    ...extraTerms(content, varied)
  };
  const shared = { marketplace: site(marketplace), options: { operationMode: checkOnly ? 'VALIDATE' : 'EXECUTE' }, ...body };
  if (kind === 'create') {
    return { ...shared, idempotencyKey: key, ...(varied ? {} : { sku: content.sku }),
      listingTerms: { ...listingTerms, listingFormat: 'FIXED_PRICE', lifecycleTerms: { listingDurationInDays: 'GTC', ...(content.startAt && Date.parse(content.startAt) > Date.now() ? { scheduledToStartAt: content.startAt } : {}) } } };
  }
  return { ...shared, listingIdentifier: { listingId: target }, ...(kind === 'relist' ? { idempotencyKey: key } : {}), ...(Object.keys(listingTerms).length ? { listingTerms } : {}) };
}

const violation = 'violationCode violationDescription inputPath';
export const mutations: Record<string, string> = Object.fromEntries(([['create', 'createListing', 'CreateListing'], ['revise', 'updateListing', 'UpdateListing'], ['relist', 'relistListing', 'RelistListing']] as const).map(([kind, name, type]) => [kind,
  `mutation($input: ${type}Input!) { ${name}(input: $input) { __typename
    ... on ${type}Success { listing { listingId } warnings { warningMessage } }
    ... on ${type}ValidationSuccess { warnings { warningMessage } ${kind === 'revise' ? '' : 'listingFees { feeAmount { value currency } }'} }
    ... on ${type}ValidationError { errorMessage violations { ${violation} } } } }`]));
export const endMutation = `mutation($input: EndListingInput!) { endListing(input: $input) { __typename ... on EndListingValidationError { errorMessage violations { ${violation} } } } }`;
export const stockMutation = `mutation($input: BulkUpdateInventoryInput!) { bulkUpdateInventory(input: $input) { __typename
  ... on BulkUpdateInventoryFailure { errorMessage failures { violations { ${violation} } } } ... on BulkUpdateInventoryPartialFailure { errorMessage failures { violations { ${violation} } } } } }`;

// eBay refuses an alias on the first field of a query, so none of these has one.
export const listingsQuery = `query($input: SellerActiveListingSearchInput) { sellerListingSearch { result: activeListings(searchInput: $input) { __typename
  ... on SellerListingSearchInvalidInput { errorMessage }
  ... on SellerListings { pagination { nextCursor } listings { listingId listing {
    marketplace sellerProduct { title description images { ebayImageUrl externalImageUrl order } aspects { name values } categories { primaryCategory { categoryId name } } itemCondition { itemConditionId conditionDescription } }
    listingTerms { itemLocation { country location postalCode } lifecycleTerms { startAt } }
    items { sku itemSellerProduct { traits { name value } } itemTerms { availability { quantityAvailable quantitySold } pricingTerms { fixedPrice { original { value currency } } } } } } } } } } }`;

export function fromListing(entry: Any) {
  const { listing } = entry;
  const items = listing.items ?? [];
  const price = (item: Any) => Number(item.itemTerms?.pricingTerms?.fixedPrice?.original?.value) || null;
  const amount = (item: Any) => item.itemTerms?.availability?.quantityAvailable ?? 0;
  const traits = [...new Set(items.flatMap((item: Any) => (item.itemSellerProduct?.traits ?? []).map((trait: Any) => trait.name)))] as string[];
  const varied = items.length > 1 || traits.length > 0;
  const images = [...(listing.sellerProduct?.images ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(image => image.ebayImageUrl ?? image.externalImageUrl).filter(Boolean);
  const place = listing.listingTerms?.itemLocation ?? {};
  const category = listing.sellerProduct?.categories?.primaryCategory;
  return {
    item_id: entry.listingId, status: 'active', title: listing.sellerProduct?.title ?? '', sku: varied ? null : items[0]?.sku ?? null, image: images[0] ?? null, category: category?.name ?? null,
    currency: items[0]?.itemTerms?.pricingTerms?.fixedPrice?.original?.currency ?? null, sold: items.reduce((sum: number, item: Any) => sum + (item.itemTerms?.availability?.quantitySold ?? 0), 0),
    url: 'https://www.' + (hosts[listing.marketplace] ?? 'ebay.com') + '/itm/' + entry.listingId, created_at: listing.listingTerms?.lifecycleTerms?.startAt ?? null,
    content: {
      title: listing.sellerProduct?.title ?? '', description: listing.sellerProduct?.description ?? '', categoryId: category?.categoryId ?? '', categoryName: category?.name ?? '',
      conditionId: listing.sellerProduct?.itemCondition?.itemConditionId ?? '', conditionDescription: listing.sellerProduct?.itemCondition?.conditionDescription ?? '', images,
      specifics: (listing.sellerProduct?.aspects ?? []).map((aspect: Any) => ({ name: aspect.name, values: aspect.values ?? [] })), sku: varied ? '' : items[0]?.sku ?? '',
      price: varied ? null : price(items[0] ?? {}), quantity: varied ? null : amount(items[0] ?? {}),
      variations: varied ? { traits, images: {}, imageTrait: '', items: items.map((item: Any) => ({ sku: item.sku ?? '', price: price(item), quantity: amount(item), traits: Object.fromEntries((item.itemSellerProduct?.traits ?? []).map((trait: Any) => [trait.name, trait.value])) })) } : null,
      location: { country: place.country ?? '', city: place.location ?? '', postalCode: place.postalCode ?? '' }
    }
  };
}
const hosts: Record<string, string> = { EBAY_GB: 'ebay.co.uk', EBAY_DE: 'ebay.de', EBAY_AU: 'ebay.com.au', EBAY_CA: 'ebay.ca', EBAY_FR: 'ebay.fr', EBAY_IT: 'ebay.it', EBAY_ES: 'ebay.es', EBAY_IE: 'ebay.ie', EBAY_NL: 'ebay.nl', EBAY_AT: 'ebay.at', EBAY_BENL: 'benl.ebay.be', EBAY_CH: 'ebay.ch', EBAY_PL: 'ebay.pl' };
export const listingAddress = (marketplace: string, item: string) => 'https://www.' + (hosts[site(marketplace)] ?? 'ebay.com') + '/itm/' + item;

// ---------------------------------------------------------------- orders
export function fromOrder(order: Any) {
  const lines = order.lineItems ?? [];
  const value = (amount: Any) => Number(amount?.value) || 0;
  const step = order.fulfillmentStartInstructions?.[0] ?? {};
  const to = step.shippingStep?.shipTo ?? {};
  const address = to.contactAddress ?? {};
  const byLine = lines.reduce((sum: number, line: Any) => sum + (line.refunds ?? []).reduce((all: number, refund: Any) => all + value(refund.amount), 0), 0);
  const whole = (order.paymentSummary?.refunds ?? []).filter((refund: Any) => refund.refundStatus !== 'FAILED').reduce((sum: number, refund: Any) => sum + value(refund.amount), 0);
  return lines.map((line: Any, index: number) => ({
    order_id: order.orderId, line_id: line.lineItemId, item_id: line.legacyItemId ?? null, sku: line.sku ?? null, title: line.title ?? '',
    variation: (line.variationAspects ?? []).map((aspect: Any) => aspect.name + ': ' + aspect.value).join(', ') || null, quantity: line.quantity ?? 1,
    total: Number((value(line.discountedLineItemCost ?? line.lineItemCost) + value(line.deliveryCost?.shippingCost)).toFixed(2)),
    refunded: Number(((line.refunds ?? []).reduce((all: number, refund: Any) => all + value(refund.amount), 0) + (!byLine && index === 0 ? whole : 0)).toFixed(2)),
    currency: line.lineItemCost?.currency ?? order.pricingSummary?.total?.currency, buyer: order.buyer?.username ?? null,
    ship_to: { name: to.fullName ?? '', line1: address.addressLine1 ?? '', line2: address.addressLine2 ?? '', city: address.city ?? '', state: address.stateOrProvince ?? '', postcode: address.postalCode ?? '', country: address.countryCode ?? '', phone: to.primaryPhone?.phoneNumber ?? '' },
    ordered_at: order.creationDate, ship_by: line.lineItemFulfillmentInstructions?.shipByDate ?? null, deliver_by: line.lineItemFulfillmentInstructions?.maxEstimatedDeliveryDate ?? step.maxEstimatedDeliveryDate ?? null,
    cancelled: order.cancelStatus?.cancelState === 'CANCELED', shipped: line.lineItemFulfillmentStatus === 'FULFILLED'
  }));
}

export const trackingQuery = `query($input: OrdersByIdsInput!) { ordersByIds(input: $input) { __typename
  ... on OrdersByIdsSuccess { orders { ...way } } ... on OrdersByIdsPartialFailure { orders { ...way } } ... on OrdersByIdsCompleteFailure { errorMessage } } }
  fragment way on Order { orderId logistics { fulfillmentExecution { logisticsExecutionSteps { __typename ... on ShippingStep { planOrExecution { __typename ... on ShippingExecutionList { executions { trackingNumber shippingCarrier shippedAt deliveredAt } } } } } } } }`;
export function fromTracking(order: Any) {
  const parcels = (order.logistics?.fulfillmentExecution ?? []).flatMap((plan: Any) => plan.logisticsExecutionSteps ?? []).flatMap((step: Any) => step.planOrExecution?.executions ?? []);
  if (!parcels.length) return null;
  const dates = parcels.map((parcel: Any) => parcel.deliveredAt).filter(Boolean).sort();
  const first = parcels.find((parcel: Any) => parcel.trackingNumber);
  // An order in several parcels has arrived when the last of them has.
  return { order_id: order.orderId, tracking: first?.trackingNumber ?? null, carrier: first?.shippingCarrier ?? null, shipped_at: parcels.map((parcel: Any) => parcel.shippedAt).filter(Boolean).sort()[0] ?? null,
    delivered_at: dates.length === parcels.length ? dates.at(-1) : null };
}

// ---------------------------------------------------------------- returns and items not received
const lineFields = 'orderLineItem { orderReference { orderId buyer { username } } lineItem { __typename ... on ContractListingItem { item { itemId itemSellerProduct { traits { value } } } } } }';
const estimate = 'refundEstimate { sellerRefundEstimateBreakdown { totalEstimatedRefundAmount { original { value } } } }';
export const returnsQuery = `query($input: SellerOrderReturnsInput!) { sellerOrderReturns(input: $input) { __typename
  ... on ReturnActionNotPermittedError { errorMessage } ... on ReturnInvalidDateRangeError { errorMessage } ... on ReturnInvalidPageSizeError { errorMessage maxAllowedPageSize } ... on ReturnInvalidSearchInputError { errorMessage }
  ... on SellerOrderReturns { pagination { nextCursor } cases: orderReturns { id: returnId requestedAt closedAt status { displayText } cases { caseId } sellerAvailableActions { respondByAction { responseDueAt } }
    lines: returnLineItems { returnReason { displayText } ${lineFields} } ${estimate} } } } }`;
export const inquiriesQuery = `query($input: SellerOrderInquiriesInput!) { sellerOrderInquiries(input: $input) { __typename
  ... on OrderInquiryInvalidDateRangeError { errorMessage } ... on OrderInquiryInvalidPageSizeError { errorMessage maxAllowedPageSize } ... on OrderInquiryInvalidSearchInputError { errorMessage }
  ... on SellerOrderInquiries { pagination { nextCursor } cases: orderInquiries { id: inquiryId requestedAt: createdAt closedAt status { displayText } sellerAvailableActions { respondByAction { responseDueAt } }
    lines: lineItems { ${lineFields} } ${estimate} } } } }`;
export function fromCase(entry: Any, preset: string) {
  const line = entry.lines?.[0];
  const open = preset !== 'CLOSED';
  return { case_id: entry.id, order_id: line?.orderLineItem?.orderReference?.orderId ?? null, buyer: line?.orderLineItem?.orderReference?.buyer?.username ?? null, title: '',
    reason: line?.returnReason?.displayText ?? '', status: entry.status?.displayText ?? '', open, needs_action: preset === 'AWAITING_ACTION_FROM_SELLER', escalated: preset === 'AWAITING_ACTION_FROM_EBAY' || (open && Boolean(entry.cases?.length)),
    respond_by: open ? entry.sellerAvailableActions?.respondByAction?.responseDueAt ?? null : null, amount: Number(entry.refundEstimate?.sellerRefundEstimateBreakdown?.totalEstimatedRefundAmount?.original?.value) || null,
    opened_at: entry.requestedAt, closed_at: open ? null : entry.closedAt ?? null };
}

// ---------------------------------------------------------------- money and health
export function fromTransaction(entry: Any) {
  const sign = entry.bookingEntry === 'DEBIT' ? -1 : 1;
  const fee = Number(entry.totalFeeAmount?.value) || 0;
  return { kind: entry.transactionType, transaction_id: entry.transactionId, at: entry.transactionDate, order_id: entry.orderId ?? entry.references?.find((reference: Any) => reference.referenceType === 'ORDER_ID')?.referenceId ?? null,
    net: sign * Math.abs(Number(entry.amount?.value) || 0),
    // A sale is charged its fees. A refund gives fees back.
    fee: entry.transactionType === 'SALE' ? -Math.abs(fee) : ['REFUND', 'DISPUTE'].includes(entry.transactionType) ? Math.abs(fee) : 0,
    fee_type: entry.feeType ?? null, payout_id: entry.payoutId ?? null, memo: entry.transactionMemo ?? null, currency: entry.amount?.currency };
}
export const fromPayout = (entry: Any) => ({ payout_id: entry.payoutId, at: entry.payoutDate, amount: Number(entry.amount?.value) || 0, currency: entry.amount?.currency, status: entry.payoutStatus, reference: entry.bankReference ?? entry.payoutReference ?? null });

export function fromStandards(profiles: Any[]) {
  const own = profiles.filter(profile => profile.defaultProgram);
  const of = (cycle: string) => (own.length ? own : profiles).find(profile => profile.cycle?.cycleType === cycle);
  const current = of('CURRENT');
  const scalar = (value: Any): string | null => value == null ? null : typeof value === 'object' ? (value.value != null ? String(value.value) + (value.currency ? ' ' + value.currency : '') : value.numerator != null ? value.numerator + ' of ' + value.denominator : null) : String(value);
  return { level: current?.standardsLevel ?? null, projected: of('PROJECTED')?.standardsLevel ?? null,
    metrics: (current?.metrics ?? []).map((metric: Any) => ({ key: metric.metricKey, name: metric.name, level: metric.level, value: scalar(metric.value), count: metric.value?.numerator ?? null, percent: metric.type === 'RATE' || metric.value?.denominator != null, limit: scalar(metric.thresholdUpperBound) ?? scalar(metric.thresholdLowerBound) })) };
}

// ---------------------------------------------------------------- the signature that eBay needs for UK and EU sellers' money
export function signatureBase(method: string, url: string, jwe: string, created: number) {
  const { pathname, host } = new URL(url);
  const input = '("x-ebay-signature-key" "@method" "@path" "@authority");created=' + created;
  return { input, base: '"x-ebay-signature-key": ' + jwe + '\n"@method": ' + method + '\n"@path": ' + pathname + '\n"@authority": ' + host + '\n"@signature-params": ' + input };
}
