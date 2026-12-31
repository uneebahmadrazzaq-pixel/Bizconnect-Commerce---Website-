// What New Listing needs to turn two sources into one listing: reading a copied product page, filling in specifics, picture logos and description designs.
window.listingStudio = (() => {
  // ---------------------------------------------------------------- a copied AliExpress page
  const tidy = text => String(text ?? '').replace(/\s+/g, ' ').trim();
  // The address of the full picture behind a small one. Icons are left out.
  function fullPicture(address) {
    const url = String(address ?? '').replace(/^(http:)?\/\//, 'https://');
    if (!/^https:\/\/([a-z0-9-]+\.)*(alicdn\.com|aliexpress-media\.com)\/kf\//.test(url) || /\/\d+x\d+\.(png|gif|jpg)/i.test(url)) return null;
    return /^.*?\.(jpe?g|png|webp)/i.exec(url)?.[0] ?? null;
  }
  const useless = /^(none|null|no|n\/a|other|others|see description|as shown|noenname_null)$/i;
  function readPage(html, text) {
    const page = new DOMParser().parseFromString(html || '', 'text/html');
    page.querySelectorAll('script,style,noscript').forEach(node => node.remove());
    const lines = String(text || page.body.textContent).split(/[\n\t]/).map(tidy).filter(Boolean);
    const pictures = selector => [...new Set([...page.querySelectorAll(selector)].map(image => fullPicture(image.getAttribute('src') || image.dataset.src)).filter(Boolean))];

    const heading = tidy((page.querySelector('[data-pl="product-title"]') ?? page.querySelector('h1'))?.textContent);
    const aboveReviews = lines.findIndex(line => /^[\d,.]+\+? (reviews?|sold)\b/i.test(line));
    const title = heading.length > 10 ? heading : lines.slice(0, aboveReviews > 0 ? aboveReviews : 60).reduce((best, line) => line.length > best.length && line.length < 260 ? line : best, '');

    // Specifications come as pairs. Without the page's own marks, a name and its value are on lines below each other.
    let facts = [...page.querySelectorAll('[class*="specification--prop"]')].map(entry => ({ name: tidy(entry.querySelector('[class*="specification--title"]')?.textContent), value: tidy(entry.querySelector('[class*="specification--desc"]')?.textContent) }));
    if (!facts.length) {
      const stop = /^(view (more|less)|item guides.*|description|report|store|more to love|related items|sold by|customer reviews.*)$/i;
      for (let at = lines.findIndex(line => /^specifications$/i.test(line)); at >= 0; at = lines.findIndex((line, index) => index > at && /^specifications$/i.test(line))) {
        const block = [];
        for (const line of lines.slice(at + 1)) { if (stop.test(line)) break; block.push(line); }
        const pairs = [];
        for (let index = 0; index + 1 < block.length; index += 2) pairs.push({ name: block[index].replace(/[:：]$/, ''), value: block[index + 1] });
        if (pairs.length > facts.length) facts = pairs;
      }
    }
    // A supplier without a brand writes NONE there.
    facts = facts.map(fact => /^brand( name)?$/i.test(fact.name) && useless.test(fact.value) ? { name: 'Brand', value: 'Unbranded' } : fact).filter(fact => fact.name && fact.value && fact.name.length <= 65 && !useless.test(fact.value) && !/high-concerned chemical|hign-concerned|choice|semi_choice/i.test(fact.name))
      .filter((fact, index, all) => all.findIndex(other => other.name.toLowerCase() === fact.name.toLowerCase()) === index).slice(0, 80);

    // What a buyer can choose, one group for each row, such as colour and size. Sold out ones stay out.
    const groupName = text => /^colou?r/i.test(text) ? 'Colour' : tidy(text).replace(/^./, first => first.toUpperCase()).slice(0, 40);
    const optionsOf = items => { const seen = new Set(); return items.filter(item => !/soldout/i.test(item.className)).map(item => { const image = item.querySelector('img'); return { name: tidy(image?.getAttribute('alt') || item.getAttribute('title') || item.textContent).slice(0, 65), image: fullPicture(image?.getAttribute('src')) }; }).filter(option => option.name && !seen.has(option.name.toLowerCase()) && seen.add(option.name.toLowerCase())).slice(0, 60); };
    const label = lines.map(line => /^(colou?r|size|style|type|model|length|plug|quantity|pack(age)?|set|power|voltage|capacity|material|specification)s?\s*[:：]\s*(.+)$/i.exec(line)).find(Boolean);
    const rows = [...page.querySelectorAll('[data-sku-row]')].map(row => ({ name: groupName(tidy(row.closest('[class*="sku-item--property"]')?.querySelector('[class*="sku-item--title"]')?.textContent).split(/[:：]/)[0] || 'Style'), values: optionsOf([...row.querySelectorAll('[data-sku-col]')]) }));
    const options = (rows.length ? rows : [{ name: groupName(label?.[1] ?? 'color'), values: optionsOf([...page.querySelectorAll('[class*="sku-item"]')]) }]).filter(group => group.values.length > 1).slice(0, 2);

    const gallery = pictures('[class*="slider--img"] img');
    const inText = pictures('[class*="description"] img, #product-description img, .detailmodule_image img');
    const images = [...new Set([...(gallery.length ? gallery : pictures('img')), ...inText])].slice(0, 24);

    // The supplier's own words. Reviews, prices and menus are not part of them.
    const part = (from, to) => { const start = lines.findLastIndex(line => from.test(line)); if (start < 0) return []; const end = lines.findIndex((line, index) => index > start && to.test(line)); return lines.slice(start + 1, end < 0 ? start + 200 : end); };
    const written = [...page.querySelectorAll('[class*="description--"] p, #product-description p, #product-description li')], story = (written.length ? written : [...page.querySelectorAll('#product-description')]).map(node => tidy(node.textContent)).filter(line => line.length < 2500);
    const told = [...part(/^ai overview of item$/i, /^(view (more|less)|customer reviews.*)$/i).filter(line => !/^disclaimer/i.test(line)), ...story, ...part(/^description$/i, /^(report|view (more|less)|sold by|store|more to love|message)$/i)];
    const price = tidy(page.querySelector('[class*="price-default--current"]')?.textContent) || lines.find(line => /^(£|\$|€|US ?\$|GBP|Rs\.?|PKR)\s?[\d,.]+$/i.test(line)) || '';
    return { title, facts, options, images, price, text: [...new Set(told.filter(line => line.length > (story.includes(line) ? 2 : 12)))].join('\n').slice(0, 12000) };
  }

  // ---------------------------------------------------------------- item specifics: AliExpress first, then the competitor
  const plain = name => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const alike = [['color', 'colour', 'main colour', 'main color'], ['brand', 'brand name'], ['type', 'product type', 'item type'], ['material', 'main material', 'item material', 'enclosure material', 'body material', 'shell material'], ['country of origin', 'country/region of manufacture', 'country of manufacture', 'origin', 'place of origin'],
    ['power source', 'power supply', 'power mode'], ['features', 'feature', 'special features', 'function', 'functions'], ['wattage', 'power', 'rated power'], ['voltage', 'input voltage', 'rated voltage'], ['item length', 'length'], ['item width', 'width'], ['item height', 'height'], ['item weight', 'weight', 'net weight'],
    ['size', 'dimensions', 'product size'], ['style', 'design style'], ['number of items in set', 'number of pieces', 'quantity', 'number of items'], ['connectivity', 'connection', 'hardware interface', 'interface type', 'connector type'], ['suitable for', 'applicable scene', 'use', 'usage', 'application'], ['theme', 'pattern'],
    ['room', 'applicable room'], ['shape', 'item shape'], ['battery capacity', 'battery capacity(mah)'], ['compatible brand', 'for brand'], ['compatible model', 'for model'], ['department', 'gender'], ['age group', 'age level', 'recommended age range'], ['season', 'seasons'], ['water resistance', 'water resistance level', 'waterproof']].map(group => new Set(group.map(plain)));
  const same = (one, two) => plain(one) === plain(two) || alike.some(group => group.has(plain(one)) && group.has(plain(two)));
  // These say who made the product. Another seller's answer may be wrong or theirs alone, so they are only shown as a hint.
  const personal = /^(brand|mpn|manufacturer part number|ean|upc|isbn|gtin|model|product line|country.*|custom bundle|bundle description|unit (type|quantity))$/i;
  function fitting(aspect, raw) {
    const parts = aspect.several ? String(raw).split(/\s*[,|;、]\s*/) : [String(raw)];
    const values = parts.map(tidy).filter(value => value && !useless.test(value)).map(value => {
      const known = aspect.values.find(entry => entry.toLowerCase() === value.toLowerCase());
      return known ?? (aspect.fixed ? null : value.replace(/^\p{Ll}/u, first => first.toUpperCase()));
    }).filter(value => value && value.length <= 65);
    return [...new Set(values)].slice(0, aspect.several ? 10 : 1);
  }
  // Many descriptions have a list such as "Capacity: 2.2 L", or the name on one line and the value on the next.
  const listOf = new Map();
  function factsIn(text) {
    if (!text) return [];
    if (!listOf.has(text)) {
      const lines = text.split('\n').map(line => tidy(line.replace(/^[^\p{L}\p{N}]+/u, ''))).filter(Boolean), found = [];
      lines.forEach((line, at) => { const pair = /^([\p{L}][^:：]{1,40})\s*[:：]\s*(.{1,65})$/u.exec(line); if (pair) found.push({ name: pair[1], value: pair[2] }); else if (line.length <= 30 && lines[at + 1]?.length <= 65) found.push({ name: line, value: lines[at + 1], loose: true }); });
      listOf.set(text, found);
    }
    return listOf.get(text);
  }
  // Some suppliers fill in German. eBay UK wants English.
  const english = { edelstahl: 'Stainless Steel', kunststoff: 'Plastic', holz: 'Wood', glas: 'Glass', baumwolle: 'Cotton', leder: 'Leather', keramik: 'Ceramic', silikon: 'Silicone', schwarz: 'Black', weiß: 'White', silber: 'Silver', grau: 'Grey', blau: 'Blue', rot: 'Red', grün: 'Green', gelb: 'Yellow', metall: 'Metal' };
  const inEnglish = text => String(text).replace(/^mainland china$/i, 'China').replace(/\p{L}+/gu, word => english[word.toLowerCase()] ?? word);
  // What each source says about one specific.
  function answers(aspect, source) {
    const find = facts => { const list = facts ?? []; return list.find(fact => plain(fact.name) === plain(aspect.name)) ?? list.find(fact => same(fact.name, aspect.name)); };
    const told = text => { const list = factsIn(text); return list.find(fact => plain(fact.name) === plain(aspect.name)) ?? list.find(fact => !fact.loose && same(fact.name, aspect.name)); };
    const [own, other] = [find(source?.facts) ?? told(source?.text), find(source?.competitor?.facts) ?? told(source?.competitor?.text)];
    const isBrand = /^brand$/i.test(aspect.name);
    const supplier = own ? fitting(aspect, inEnglish(own.value)) : [];
    const competitor = other ? fitting(aspect, other.value) : [];
    const safe = !personal.test(aspect.name) || (isBrand && /^(unbranded|does not apply|generic)$/i.test(competitor[0] ?? ''));
    return { supplier, competitor, safe };
  }

  // ---------------------------------------------------------------- logos for the first picture
  // "needs" says when a logo is true. One that the listing already contradicts is not offered.
  const phrases = {
    'best-seller': { lines: ['BEST', 'SELLER'], icon: 'crown', needs: 'claim' }, 'fast-delivery': { lines: ['FAST', 'DELIVERY'], icon: 'van', needs: 'claim' }, 'free-delivery': { lines: ['FREE', 'DELIVERY'], icon: 'van', needs: 'free' }, 'free-postage': { lines: ['FREE', 'POSTAGE'], icon: 'van', needs: 'free' }, 'home-stock': { lines: ['UK', 'STOCK'], icon: 'flag', needs: 'home' },
    'home-seller': { lines: ['UK', 'SELLER'], icon: 'flag', needs: 'home' }, 'sent-home': { lines: ['SENT', 'FROM UK'], icon: 'flag', needs: 'home' }, 'hot-sale': { lines: ['HOT', 'SALE'], icon: 'flame', needs: 'claim' }, 'hot-seller': { lines: ['HOT', 'SELLER'], icon: 'flame', needs: 'claim' }, popular: { lines: ['POPULAR', 'CHOICE'], icon: 'heart', needs: 'claim' },
    fast: { lines: ['FAST', 'DISPATCH'], icon: 'van', needs: 'fast' }, returns: { lines: ['EASY', 'RETURNS'], icon: 'back', needs: 'returns' }, multi: { lines: ['BUY MORE', 'SAVE MORE'], icon: 'percent', needs: 'multi' }, 'brand-new': { lines: ['BRAND', 'NEW'], icon: 'star', needs: 'new' }, 'top-seller': { lines: ['TOP RATED', 'SELLER'], icon: 'crown', needs: 'top' },
    value: { lines: ['GREAT', 'VALUE'], icon: 'percent' }, quality: { lines: ['QUALITY', 'CHECKED'], icon: 'tick', needs: 'claim' }
  };
  const phraseLines = (key, country) => phrases[key].lines.map(line => country && country !== 'GB' ? line.replace('UK', country).replace('POSTAGE', 'SHIPPING') : line);
  // The metal of an edge runs from light to dark and back, which makes it shine.
  const metals = { gold: ['#fff6c8', '#e9b93a', '#9a6410', '#f7d774', '#b57a18'], silver: ['#ffffff', '#c9ced6', '#7d8590', '#eef1f5', '#969da8'], rose: ['#ffe9df', '#e3a58c', '#94523c', '#f4c8b5', '#b06a51'], bronze: ['#ffe0b8', '#c98544', '#70400f', '#e5ab6d', '#8f571f'], white: ['#ffffff', '#ffffff', '#e4e7eb', '#ffffff', '#f1f3f5'] };
  // Surfaces: light, dark, and the colour of the words.
  const paints = { black: ['#4a4a4a', '#050505', '#ffffff'], blue: ['#2f6be0', '#0a2a86', '#ffffff'], red: ['#f0394a', '#97081a', '#ffffff'], green: ['#2fae5f', '#0a5a2c', '#ffffff'], teal: ['#1fb3a5', '#07574f', '#ffffff'], purple: ['#8a55e0', '#3a1382', '#ffffff'], orange: ['#ffa02e', '#d44a00', '#ffffff'], yellow: ['#fff06a', '#f5b400', '#1b1300'], white: ['#ffffff', '#e8ebef', '#15181d'], gold: ['#ffe58a', '#c98a16', '#2a1900'], navy: ['#27477f', '#071634', '#ffffff'], lime: ['#dcf787', '#a3c935', '#11150a'], pink: ['#ff6fa5', '#b3134f', '#ffffff'] };
  // Two logos each: shape, metal, surface, colour of the ribbon or bow, then the corners they start in.
  const badges = [
    ['Gold medal and blue plate', ['medal', 'gold', 'black', 'red'], ['pill', 'gold', 'blue'], 'tl', 'br'], ['Gold medal and red plate', ['medal', 'gold', 'red', 'blue'], ['pill', 'gold', 'red'], 'tl', 'br'], ['Silver medal and black plate', ['medal', 'silver', 'navy', 'navy'], ['pill', 'silver', 'black'], 'tl', 'br'], ['Royal blue medal', ['medal', 'gold', 'blue', 'blue'], ['banner', 'gold', 'blue'], 'tl', 'br'],
    ['Green medal', ['medal', 'gold', 'green', 'green'], ['pill', 'gold', 'green'], 'tl', 'br'], ['Rose gold', ['medal', 'rose', 'black', 'pink'], ['pill', 'rose', 'black'], 'tl', 'br'], ['Red burst and black plate', ['burst', 'gold', 'red'], ['pill', 'gold', 'black'], 'tl', 'br'], ['Yellow burst and red ribbon', ['burst', 'white', 'yellow'], ['banner', 'white', 'red'], 'tl', 'br'],
    ['Orange burst and blue plate', ['burst', 'white', 'orange'], ['pill', 'white', 'blue'], 'tl', 'br'], ['Gold shield', ['shield', 'gold', 'navy'], ['pill', 'gold', 'navy'], 'tl', 'br'], ['Silver shield and red ribbon', ['shield', 'silver', 'red'], ['banner', 'silver', 'red'], 'tl', 'br'], ['Teal shield', ['shield', 'white', 'teal'], ['pill', 'white', 'teal'], 'tl', 'br'],
    ['Solid gold', ['medal', 'bronze', 'gold', 'black'], ['pill', 'bronze', 'gold'], 'tl', 'br'], ['Purple rosette', ['rosette', 'gold', 'purple', 'purple'], ['pill', 'gold', 'purple'], 'tl', 'br'], ['Red rosette and blue tag', ['rosette', 'white', 'red', 'red'], ['tag', 'white', 'blue'], 'tl', 'br'], ['Black Friday', ['burst', 'gold', 'black'], ['tag', 'gold', 'black'], 'tl', 'br'],
    ['White and red', ['round', 'white', 'red'], ['pill', 'white', 'white'], 'tl', 'br'], ['Lime and black', ['round', 'white', 'lime'], ['pill', 'white', 'black'], 'tl', 'br'], ['Gold ribbon', ['round', 'gold', 'black'], ['banner', 'bronze', 'gold'], 'tl', 'br'], ['Corner sash and plate', ['sash', 'gold', 'red'], ['pill', 'gold', 'blue'], 'tl', 'br']
  ].map(([name, one, two, from, to]) => ({ name, one, two, from, to, colours: [one, two].map(([, metal, paint]) => [paints[paint][1] === '#e8ebef' ? '#ffffff' : paints[paint][1], paints[paint][2], metals[metal][1] === '#ffffff' ? paints[paint][0] : metals[metal][1]]) }));

  // Drawn on a field 100 wide. The badge is then scaled to the picture.
  const icons = {
    flame: 'M12 23c-4.7 0-7.5-3-7.5-7C4.5 11 9 9 8.5 2c4.5 2 6 5.5 6 8 1-.6 1.7-1.8 1.7-3.3C18.5 9 19.5 12 19.5 16c0 4-2.8 7-7.5 7z', heart: 'M12 21S3 15 3 8.5C3 5.5 5.3 4 7.5 4 9.5 4 11 5 12 7c1-2 2.5-3 4.5-3C18.7 4 21 5.5 21 8.5 21 15 12 21 12 21z',
    star: 'M12 1.5l3.2 7 7.6.7-5.8 5 1.8 7.5L12 17.7l-6.8 4 1.8-7.5-5.8-5 7.6-.7z', crown: 'M2 7l5 4.5L12 3l5 8.5L22 7l-2.2 11H4.2zM4.2 19.5h15.6V22H4.2z', back: 'M9.5 3L2 9.5 9.5 16v-4h5a4 4 0 010 8H7v3.5h7.5a7.5 7.5 0 000-15h-5z', tick: 'M9.3 20L2 12.7l3-3 4.3 4.3L19 4.3l3 3z',
    percent: 'M18.3 3l2.7 2.7L5.7 21 3 18.3zM7 3a4 4 0 110 8 4 4 0 010-8zm0 2.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM17 13a4 4 0 110 8 4 4 0 010-8zm0 2.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z'
  };
  const shine = (pen, colours, x1, y1, x2, y2) => { const made = pen.createLinearGradient(x1, y1, x2, y2); colours.forEach((colour, at) => made.addColorStop(at / (colours.length - 1), colour)); return made; };
  function unionFlag(pen, x, y, w, h, r) {
    pen.save(); pen.beginPath(); if (r) pen.roundRect(x, y, w, h, r); else pen.arc(x + w / 2, y + h / 2, h / 2, 0, Math.PI * 2); pen.clip();
    pen.fillStyle = '#012169'; pen.fillRect(x, y, w, h);
    const lines = (colour, thick, list) => { pen.strokeStyle = colour; pen.lineWidth = thick * h; list.forEach(([a, b, c, d]) => { pen.beginPath(); pen.moveTo(x + a * w, y + b * h); pen.lineTo(x + c * w, y + d * h); pen.stroke(); }); };
    const [cross, plus] = [[[0, 0, 1, 1], [0, 1, 1, 0]], [[0.5, 0, 0.5, 1], [0, 0.5, 1, 0.5]]];
    lines('#fff', 0.2, cross); lines('#c8102e', 0.07, cross); lines('#fff', 0.34, plus); lines('#c8102e', 0.2, plus);
    pen.restore();
  }
  // A picture beside or above the words, "far" high, with its middle at x and y. Gives back how wide it is.
  const iconWidth = (name, far, country) => name === 'van' ? far * 1.75 : name === 'flag' ? (country === 'GB' ? far * 1.5 : 0) : far;
  function drawIcon(pen, name, x, y, far, colour, country) {
    pen.save();
    if (name === 'flag') { if (country === 'GB') { unionFlag(pen, x - far * 0.75, y - far / 2, far * 1.5, far, far * 0.12); } }
    else if (name === 'van') {
      const unit = far / 16; pen.translate(x - far * 0.875, y - far / 2); pen.scale(unit, unit); pen.fillStyle = colour; pen.strokeStyle = colour; pen.lineCap = 'round';
      pen.lineWidth = 1.3; [[0.7, 3, 6.5], [2.5, 6.2, 6.5], [0.7, 9.4, 6.5]].forEach(([from, height, to]) => { pen.beginPath(); pen.moveTo(from, height); pen.lineTo(to, height); pen.stroke(); });
      pen.beginPath(); pen.roundRect(8, 0.8, 11, 11.2, 1); pen.fill();
      pen.beginPath(); pen.moveTo(19.8, 3.6); pen.lineTo(23.8, 3.6); pen.lineTo(27.5, 7.6); pen.lineTo(27.5, 12); pen.lineTo(19.8, 12); pen.closePath(); pen.moveTo(21.2, 5); pen.lineTo(21.2, 7.9); pen.lineTo(25.7, 7.9); pen.lineTo(23.2, 5); pen.closePath(); pen.fill('evenodd');
      [12, 23.5].forEach(wheel => { pen.beginPath(); pen.arc(wheel, 12.6, 3, 0, Math.PI * 2); pen.save(); pen.globalCompositeOperation = 'source-over'; pen.fillStyle = colour; pen.fill(); pen.lineWidth = 1; pen.strokeStyle = pen.back; pen.stroke(); pen.beginPath(); pen.arc(wheel, 12.6, 1.1, 0, Math.PI * 2); pen.fillStyle = pen.back; pen.fill(); pen.restore(); });
    } else { pen.translate(x - far / 2, y - far / 2); pen.scale(far / 24, far / 24); pen.fillStyle = colour; pen.fill(new Path2D(icons[name]), 'evenodd'); }
    pen.restore();
  }
  function write(pen, text, x, y, size, room, colour, { slant = 0, edge = null } = {}) {
    const font = big => { pen.font = '800 ' + big + 'px THICCCBOI, "Arial Black", Arial, sans-serif'; };
    font(size); const wide = pen.measureText(text).width; if (wide > room) font(size * room / wide);
    pen.save(); pen.translate(x, y); if (slant) pen.transform(1, 0, slant, 1, 0, 0);
    if (edge) { pen.lineJoin = 'round'; pen.lineWidth = size * 0.13; pen.strokeStyle = edge; pen.strokeText(text, 0, 0); }
    pen.fillStyle = colour; pen.fillText(text, 0, 0); pen.restore();
  }
  const fits = (pen, texts, size, room) => { pen.font = '800 ' + size + 'px THICCCBOI, "Arial Black", Arial, sans-serif'; return size * Math.min(1, room / Math.max(...texts.map(text => pen.measureText(text).width))); };
  const wavy = (pen, x, y, far, count, depth) => { pen.beginPath(); for (let step = 0; step <= count * 8; step++) { const angle = step / (count * 8) * Math.PI * 2, r = far * (1 - depth / 2 + depth / 2 * Math.cos(angle * count)); pen.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r); } pen.closePath(); };
  const spiky = (pen, x, y, far, count, depth) => { pen.beginPath(); for (let step = 0; step < count * 2; step++) { const angle = step / count * Math.PI - Math.PI / 2, r = step % 2 ? far * (1 - depth) : far; pen.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r); } pen.closePath(); };
  const circle = (pen, x, y, r) => { pen.beginPath(); pen.arc(x, y, r, 0, Math.PI * 2); };
  const shieldPath = (pen, x, y, w, h) => { pen.beginPath(); pen.moveTo(x, y + h * 0.1); pen.quadraticCurveTo(x + w * 0.3, y + h * 0.1, x + w / 2, y); pen.quadraticCurveTo(x + w * 0.7, y + h * 0.1, x + w, y + h * 0.1); pen.lineTo(x + w, y + h * 0.55); pen.quadraticCurveTo(x + w * 0.96, y + h * 0.85, x + w / 2, y + h); pen.quadraticCurveTo(x + w * 0.04, y + h * 0.85, x, y + h * 0.55); pen.closePath(); };
  const heights = { medal: 118, rosette: 124, burst: 100, shield: 112, round: 100, sash: 100, pill: 31, banner: 32, tag: 30 };
  const spans = { medal: 0.27, rosette: 0.27, burst: 0.3, shield: 0.25, round: 0.26, sash: 0.4, pill: 0.42, banner: 0.46, tag: 0.42 };

  function badge(pen, side, wide, tall, [shape, metalName, paintName, tailName], place, key, country, size = 1) {
    const [metal, [light, dark, ink]] = [metals[metalName], paints[paintName]], lines = phraseLines(key, country), icon = phrases[key].icon;
    const scale = spans[shape] * size * side / 100, w = 100 * scale, h = heights[shape] * scale, gap = shape === 'sash' ? 0 : side * 0.03;
    const right = place.includes('r'), low = place.includes('b');
    pen.save(); pen.translate(right ? wide - w - gap : gap, low ? tall - h - gap : gap); pen.scale(scale, scale); pen.back = dark;
    const shade = on => { pen.shadowColor = on ? 'rgba(0,0,0,.38)' : 'transparent'; pen.shadowBlur = on ? 5 * scale : 0; pen.shadowOffsetY = on ? 2 * scale : 0; };
    const fill = (style, shadow) => { shade(shadow); pen.fillStyle = style; pen.fill(); shade(false); };
    const edge = shine(pen, metal, 0, 0, 100, heights[shape]), goldInk = metalName === 'white' ? ink : metalName === 'bronze' ? ink : shine(pen, [metal[0], metal[3], metal[1]], 0, 20, 0, 80);
    pen.textBaseline = 'middle'; pen.textAlign = 'center';

    if (['pill', 'banner', 'tag'].includes(shape)) {
      const H = heights[shape];
      const path = inset => { pen.beginPath(); if (shape === 'pill') pen.roundRect(inset, inset, 100 - inset * 2, H - inset * 2, H / 2 - inset); else if (shape === 'tag') { pen.moveTo(inset * 1.6, inset); pen.lineTo(88, inset); pen.lineTo(100 - inset * 1.4, H / 2); pen.lineTo(88, H - inset); pen.lineTo(inset * 1.6, H - inset); pen.closePath(); } else pen.roundRect(9 + inset, inset, 82 - inset * 2, 27 - inset * 2, 1.5); };
      if (shape === 'banner') for (const flip of [1, -1]) { pen.save(); if (flip < 0) { pen.translate(100, 0); pen.scale(-1, 1); } pen.beginPath(); pen.moveTo(0, 6); pen.lineTo(18, 6); pen.lineTo(18, 32); pen.lineTo(0, 32); pen.lineTo(6, 19); pen.closePath(); fill(shine(pen, [dark, light, dark], 0, 0, 18, 0), true); pen.beginPath(); pen.moveTo(9, 27); pen.lineTo(18, 27); pen.lineTo(18, 32); pen.closePath(); fill('rgba(0,0,0,.55)'); pen.restore(); }
      path(0); fill(edge, true);
      path(1.7); fill(shine(pen, [light, dark], 0, 0, 0, H));
      // The light on the upper half.
      pen.save(); path(1.7); pen.clip(); pen.beginPath(); pen.ellipse(50, -H * 0.12, 62, H * 0.58, 0, 0, Math.PI * 2); pen.fillStyle = shine(pen, ['rgba(255,255,255,.42)', 'rgba(255,255,255,.04)'], 0, 0, 0, H * 0.46); pen.fill(); pen.restore();
      const middle = shape === 'banner' ? 13.5 : H / 2, left = shape === 'banner' ? 14 : shape === 'tag' ? 6 : 9, end = shape === 'banner' ? 86 : shape === 'tag' ? 89 : 93;
      const far = H * 0.52, span = iconWidth(icon, far, country), room = end - left - (span ? span + 4 : 0), letters = fits(pen, lines, H * 0.42, room);
      pen.font = '800 ' + letters + 'px THICCCBOI, "Arial Black", Arial, sans-serif';
      const words = Math.max(...lines.map(line => pen.measureText(line).width)), start = left + (end - left - words - (span ? span + 4 : 0)) / 2;
      if (span) drawIcon(pen, icon, start + span / 2, middle, far, ink, country);
      const centre = start + (span ? span + 4 : 0) + words / 2;
      lines.forEach((line, at) => write(pen, line, centre, middle + (at - 0.5) * letters * 0.98 + 0.4, letters, room, ink, { slant: -0.14 }));
    } else if (shape === 'sash') {
      pen.beginPath(); pen.rect(0, 0, 100, 100); pen.clip(); if (right) { pen.translate(100, 0); } pen.translate(right ? -34 : 34, 34); pen.rotate(right ? Math.PI / 4 : -Math.PI / 4);
      pen.beginPath(); pen.rect(-75, -13, 150, 26); fill(edge, true); pen.beginPath(); pen.rect(-75, -10.8, 150, 21.6); fill(shine(pen, [light, dark], 0, -11, 0, 11)); pen.beginPath(); pen.rect(-75, -10.8, 150, 9); fill('rgba(255,255,255,.16)');
      write(pen, lines.join(' '), 0, 0.8, 14, 78, ink);
    } else {
      const cx = 50, cy = 50;
      if (shape === 'medal' || shape === 'rosette') {
        const [tailLight, tailDark] = paints[tailName];
        for (const flip of [1, -1]) { pen.save(); pen.translate(cx, cy); pen.scale(flip, 1); pen.rotate(0.34); pen.beginPath(); pen.moveTo(-12, 24); pen.lineTo(13, 24); pen.lineTo(13, 71); pen.lineTo(0.5, 62); pen.lineTo(-12, 71); pen.closePath(); fill(shine(pen, [tailDark, tailLight, tailDark], -12, 0, 13, 0), true); pen.restore(); }
      }
      if (shape === 'medal') { wavy(pen, cx, cy, 49, 26, 0.07); fill(edge, true); circle(pen, cx, cy, 42.5); fill(shine(pen, [...metal].reverse(), 0, 0, 100, 100)); }
      else if (shape === 'rosette') { const [a, b] = [light, dark]; wavy(pen, cx, cy, 49.5, 14, 0.16); fill(shine(pen, [a, b], 0, 0, 100, 100), true); for (let step = 0; step < 28; step++) { const angle = step / 28 * Math.PI * 2; pen.beginPath(); pen.moveTo(cx, cy); pen.lineTo(cx + Math.cos(angle) * 47, cy + Math.sin(angle) * 47); pen.lineWidth = 0.7; pen.strokeStyle = 'rgba(0,0,0,.28)'; pen.stroke(); } circle(pen, cx, cy, 41); fill(edge, true); }
      else if (shape === 'burst') { spiky(pen, cx, cy, 50, 22, 0.13); fill(edge, true); spiky(pen, cx, cy, 47, 22, 0.13); fill(shine(pen, [light, dark], 15, 5, 85, 95)); }
      else if (shape === 'shield') { shieldPath(pen, 2, 0, 96, 112); fill(edge, true); shieldPath(pen, 6, 5, 88, 102); fill(shine(pen, [...metal].reverse(), 0, 0, 100, 112)); shieldPath(pen, 8, 7.5, 84, 97); }
      else { circle(pen, cx, cy, 49); fill(edge, true); }
      const inner = { medal: 39, rosette: 37.5, burst: 0, shield: 0, round: 45 }[shape];
      if (inner) circle(pen, cx, cy, inner);
      if (shape !== 'burst') { fill(shine(pen, [light, dark], 20, 8, 80, 95)); }
      pen.save(); if (inner) circle(pen, cx, cy, inner); else if (shape === 'shield') shieldPath(pen, 8, 7.5, 84, 97); else { spiky(pen, cx, cy, 47, 22, 0.13); } pen.clip();
      pen.beginPath(); pen.ellipse(cx - 8, cy - 40, 52, 38, -0.2, 0, Math.PI * 2); pen.fillStyle = shine(pen, ['rgba(255,255,255,.34)', 'rgba(255,255,255,.03)'], 0, 0, 0, 50); pen.fill(); pen.restore();
      if (inner) { circle(pen, cx, cy, inner - 3); pen.lineWidth = 0.8; pen.strokeStyle = goldInk; pen.stroke(); }
      const room = { medal: 62, rosette: 60, burst: 70, shield: 72, round: 76 }[shape], letters = fits(pen, lines, 20, room), mid = shape === 'shield' ? 53 : 52;
      const isFlag = icon === 'flag' && country !== 'GB';
      if (!isFlag) drawIcon(pen, icon, cx, mid - letters - 9.5, icon === 'van' ? 12 : 15, goldInk, country);
      lines.forEach((line, at) => write(pen, line, cx, mid + (at - 0.5) * letters * 1.03 + 1, letters, room, goldInk, { edge: metalName !== 'white' && metalName !== 'bronze' ? 'rgba(0,0,0,.35)' : null }));
      const starsAt = mid + letters + 8; [[-9, 5], [0, 7], [9, 5]].forEach(([x, big]) => drawIcon(pen, 'star', cx + x, starsAt - Math.abs(x) * 0.12, big, goldInk));
      if (shape === 'medal' || shape === 'round') { const reach = inner - 6.5; for (const flip of [1, -1]) for (let leaf = 0; leaf < 7; leaf++) { const angle = 0.42 + leaf * 0.17; pen.save(); pen.translate(cx + flip * Math.sin(Math.PI - angle) * reach * 1, cy + Math.cos(angle) * reach); if (Math.cos(angle) * reach < letters + 5) { pen.restore(); continue; } pen.rotate(flip * (Math.PI / 2 - angle + 0.5)); pen.beginPath(); pen.ellipse(0, 0, 1.1, 2.8, 0, 0, Math.PI * 2); pen.fillStyle = goldInk; pen.fill(); pen.restore(); } }
    }
    pen.restore();
  }
  // Draws the untouched picture and the two logos over its corners.
  function drawLogos(canvas, image, template, keys, country, { longest = Infinity, places = [], size = 1 } = {}) {
    const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
    const [wide, tall] = [Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale)];
    canvas.width = wide; canvas.height = tall;
    const pen = canvas.getContext('2d'), side = Math.min(wide, tall);
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, wide, tall); pen.drawImage(image, 0, 0, wide, tall);
    const { one, two, from, to } = badges[template] ?? badges[0];
    if (phrases[keys[0]]) badge(pen, side, wide, tall, one, places[0] || from, keys[0], country, size);
    if (phrases[keys[1]]) badge(pen, side, wide, tall, two, places[1] || to, keys[1], country, size);
    return canvas;
  }

  // ---------------------------------------------------------------- description designs
  const safe = text => String(text ?? '').replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]);
  const looks = { clean: 'Clean', magazine: 'Magazine', cards: 'Cards', compact: 'Compact' };
  const accents = { Navy: '#1d3f8f', Red: '#b3202c', Green: '#1f7a45', Teal: '#0f766e', Orange: '#b4530a', Black: '#1b1b1b' };
  // Only inline styling, no scripts, no links: what eBay accepts, and it folds into one column on a phone.
  function describe({ look, accent, parts, specifics, delivery, logos }) {
    const colour = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#1d3f8f';
    const points = (parts.points ?? []).filter(point => point.name || point.text), uses = (parts.uses ?? []).filter(Boolean), box = (parts.included ?? []).filter(Boolean);
    const facts = specifics.filter(entry => entry.values?.length).slice(0, 30).map(entry => [entry.name, entry.values.join(', ')]);
    const paragraphs = String(parts.intro ?? '').split(/\n+/).filter(line => line.trim()).map(line => `<p style="margin:0 0 12px">${safe(line)}</p>`).join('');
    const items = (list, mark = '&#10003;') => list.map(entry => `<div style="padding:5px 0 5px 24px;text-indent:-24px"><span style="display:inline-block;width:24px;text-indent:0;color:${colour};font-weight:bold">${mark}</span>${safe(entry)}</div>`).join('');
    const rows = facts.map(([name, value], index) => `<tr style="background:${index % 2 ? '#ffffff' : '#f4f5f7'}"><td style="padding:8px 12px;width:40%;font-weight:bold;vertical-align:top">${safe(name)}</td><td style="padding:8px 12px;vertical-align:top">${safe(value)}</td></tr>`).join('');
    const spec = rows && `<table style="width:100%;border-collapse:collapse;font-size:15px">${rows}</table>`;
    const chips = logos?.length ? logos.map(({ text, colours: [back, ink, edge] }) => `<span style="display:inline-block;margin:0 8px 8px 0;padding:7px 15px;border-radius:20px;border:2px solid ${edge};background:${back};color:${ink};font-weight:bold;font-size:14px">${safe(text)}</span>`).join('') : '';
    const wrap = (inside, extra = '') => `<div style="max-width:960px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#222222;${extra}">${inside}</div>`;
    const each = render => points.map(render).join('');
    const text = point => point.name ? `<b>${safe(point.name)}</b>${point.text ? '<br>' + safe(point.text) : ''}` : safe(point.text);
    const part = (title, body, heading) => body ? heading(title) + body : '';
    if (look === 'magazine') {
      const heading = title => `<h2 style="margin:30px 0 12px;font-family:Georgia,serif;font-size:24px;font-weight:normal;color:${colour}">${title}</h2>`;
      return wrap(`<div style="padding:34px 26px;background:${colour};color:#ffffff"><h1 style="margin:0;font-family:Georgia,serif;font-size:32px;line-height:1.2;font-weight:normal">${safe(parts.headline)}</h1></div><div style="padding:24px 26px">${chips}<div style="font-size:18px">${paragraphs}</div>`
        + part('What you will like', each(point => `<div style="padding:12px 0;border-bottom:1px solid #dddddd">${text(point)}</div>`), heading) + part('Good for', items(uses, '&#8226;'), heading) + part('Details', spec, heading) + part('In the box', items(box), heading) + part('Good to know', parts.care && `<p style="margin:0">${safe(parts.care)}</p>`, heading) + part('Delivery and returns', items(delivery), heading) + '</div>');
    }
    if (look === 'cards') {
      const card = (title, body) => body ? `<div style="display:inline-block;vertical-align:top;box-sizing:border-box;width:100%;margin:0 0 14px;padding:18px 20px;border:1px solid #d9dce1;border-top:4px solid ${colour};border-radius:8px;background:#ffffff"><h2 style="margin:0 0 10px;font-size:19px;color:${colour}">${title}</h2>${body}</div>` : '';
      return wrap(`<h1 style="margin:0 0 14px;font-size:27px;line-height:1.25">${safe(parts.headline)}</h1>${chips}${card('About this item', paragraphs)}${card('Features', each(point => `<div style="padding:7px 0">${text(point)}</div>`))}${card('Uses', items(uses, '&#8226;'))}${card('Specification', spec)}${card('What is included', items(box))}${card('Safety and care', parts.care && safe(parts.care))}${card('Delivery and returns', items(delivery))}`, 'padding:16px;box-sizing:border-box;background:#f1f3f6;');
    }
    if (look === 'compact') {
      const heading = title => `<h2 style="margin:18px 0 6px;font-size:16px">${title}</h2>`;
      return wrap(`<h1 style="margin:0 0 8px;font-size:21px;line-height:1.3;color:${colour}">${safe(parts.headline)}</h1>${chips}${paragraphs}${items(points.map(point => [point.name, point.text].filter(Boolean).join(': ')))}` + part('Uses', uses.length && `<p style="margin:0">${safe(uses.join(', '))}</p>`, heading) + part('Specification', spec, heading) + part('In the box', box.length && `<p style="margin:0">${safe(box.join(', '))}</p>`, heading) + part('Care', parts.care && `<p style="margin:0">${safe(parts.care)}</p>`, heading) + part('Delivery and returns', items(delivery), heading), 'font-size:15px;');
    }
    const heading = title => `<h2 style="margin:28px 0 12px;padding-bottom:7px;border-bottom:3px solid ${colour};font-size:20px">${title}</h2>`;
    return wrap(`<h1 style="margin:0 0 14px;font-size:28px;line-height:1.25;color:${colour}">${safe(parts.headline)}</h1>${chips}${paragraphs}` + part('Key features', each(point => `<div style="padding:7px 0 7px 26px;text-indent:-26px"><span style="display:inline-block;width:26px;text-indent:0;color:${colour};font-weight:bold">&#10003;</span>${text(point)}</div>`), heading) + part('Ideal for', items(uses, '&#8226;'), heading) + part('Specification', spec, heading) + part('What is in the box', items(box), heading) + part('Safety and care', parts.care && `<p style="margin:0">${safe(parts.care)}</p>`, heading) + part('Delivery and returns', items(delivery), heading));
  }
  // ---------------------------------------------------------------- a first title and description, without ChatGPT
  const small = new Set('a an and as at by for from in of on or the to use with your'.split(' '));
  const proud = word => small.has(word.toLowerCase()) ? word.toLowerCase() : word.replace(/^\p{Ll}/u, first => first.toUpperCase());
  // The supplier's words without repeats, then the words buyers' favourites use, as long as the sources say they are true.
  function makeTitle(source, market = []) {
    const words = String(source?.title || '').replace(/[,;|/()[\]]+/g, ' ').split(/\s+/).map(word => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%"]+$/gu, '')).filter(Boolean);
    const stem = word => word.toLowerCase().replace(/(?<=\p{L}{3})s$/u, '');
    const used = new Set(), kept = [];
    let title = '';
    const add = word => { const longer = title ? title + ' ' + word : word; if (longer.length > 80) return false; title = longer; kept.push(word); return true; };
    words.forEach((word, at) => {
      const low = word.toLowerCase();
      if (small.has(low)) { const next = words[at + 1]; if (low === 'for' && !used.has('for') && next && !used.has(stem(next)) && !small.has(next.toLowerCase())) { used.add('for'); add('for'); } return; }
      if (used.has(stem(word)) || /^(new|hot|sale|\d{4})$/i.test(word) && kept.length > 3) return;
      used.add(stem(word)); add(proud(word));
    });
    const true_ = (' ' + [source?.title, source?.text, ...(source?.facts ?? []).map(fact => fact.value), ...(source?.competitor?.facts ?? []).map(fact => fact.value)].join(' ').toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ') + ' ');
    for (const { word } of market) if (!word.includes(' ') && !used.has(stem(word)) && true_.includes(' ' + word + ' ')) { used.add(stem(word)); add(proud(word)); }
    return title.replace(/ (for|with|and)$/i, '');
  }
  const boxHeading = /^(package (includes?|contents?)|packing list|what.?s (in the box|included)|in the box|box contents?|included)\s*[:：]?$/i;
  function firstParts(title, source) {
    const lines = text => String(text ?? '').split('\n').map(line => tidy(line)).filter(Boolean);
    const own = lines(source?.text), rival = source?.competitor, facts = [...(source?.facts ?? []), ...(rival?.facts ?? [])];
    const fact = (...names) => inEnglish(facts.find(entry => names.some(name => same(entry.name, name)))?.value ?? '');
    // "Name: a sentence" is how suppliers write their selling points.
    const points = own.map(line => /^([^:：]{3,60})[:：]\s*(.{15,})$/.exec(line)).filter(Boolean).map(([, name, text]) => ({ name: tidy(name), text: tidy(text) })).slice(0, 8);
    const rest = own.filter(line => line.length > 60 && !/^[^:：]{3,60}[:：]/.test(line)).slice(0, 2);
    if (points.length < 3) for (const entry of facts) if (points.length < 7 && !personal.test(entry.name) && !points.some(point => same(point.name, entry.name)) && !/personali|unit/i.test(entry.name)) points.push({ name: entry.name, text: inEnglish(entry.value) });
    const kind = fact('Type').toLowerCase(), made = fact('Material'), holds = fact('Capacity'), power = fact('Power Source'), features = fact('Features').split(/\s*,\s*/).filter(Boolean).slice(0, 3).join(', ');
    const sentences = [title && title + '.', [made && 'Made of ' + made.toLowerCase(), holds && (made ? 'with a capacity of ' : 'Capacity ') + holds, power && (made || holds ? 'powered by ' : 'Powered by ') + power].filter(Boolean).join(', '), features && 'It has: ' + features + '.'].filter(Boolean).map(line => /[.!]$/.test(line) ? line : line + '.');
    const uses = [...new Set([fact('Suitable For'), kind && fact('Room') && 'Use: ' + fact('Room')].filter(Boolean).flatMap(value => value.split(/\s*,\s*/)))].slice(0, 8);
    const contents = text => { const list = lines(text), at = list.findIndex(line => boxHeading.test(line)); if (at < 0) return []; const found = []; for (const line of list.slice(at + 1, at + 9)) { const item = tidy(line.replace(/^[^\p{L}\p{N}]+/u, '')); if (!/^(\d|1x|x\d|a )/i.test(item) || item.length > 90) break; found.push(item); } return found; };
    const ownBox = contents(source?.text);
    return { headline: title, intro: [...rest, ...(rest.length ? [] : [sentences.join(' ')])].join('\n'), points, uses, included: ownBox.length ? ownBox : contents(rival?.text), care: '' };
  }

  // ---------------------------------------------------------------- "Get product", the button in the bookmarks bar
  // It runs only when the person presses it, on the AliExpress product they are looking at, and brings that page's product back here.
  // The product travels after the # of the address, which browsers do not send to any server.
  const grab = async home => {
    if (!/(^|\.)aliexpress\.(com|us|ru)$/.test(location.hostname) || !/\/item\//.test(location.pathname)) { alert('Open a product on AliExpress first, then press Get product.'); return; }
    const wait = time => new Promise(done => setTimeout(done, time)), all = (where, from = document) => [...from.querySelectorAll(where)];
    const note = document.createElement('div');
    note.textContent = 'Getting the product. This takes a few seconds…';
    note.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:24px;transform:translateX(-50%);padding:16px 26px;border-radius:40px;background:#111;color:#c7ea54;font:700 17px Arial;box-shadow:0 6px 30px #0008';
    document.body.append(note);
    const told = () => all('#product-description, [class*="description--product-description"]').flatMap(box => [box, ...all('*', box)]).map(node => node.shadowRoot).find(Boolean);
    // AliExpress loads the description once its place has been on the screen, without moving, for a few seconds.
    for (let step = 0; step < 50 && !told()?.textContent.trim(); step++) { if (step % 16 === 0) (document.querySelector('#nav-description .lazy-load') ?? document.querySelector('#nav-description') ?? document.body).scrollIntoView({ block: 'center' }); await wait(300); }
    all('#nav-specification button, [class*="specification"] button, [class*="sku-item"] button, [class*="extend--wrap"] button').filter(button => /view more|show more/i.test(button.textContent)).forEach(button => button.click());
    await wait(700);
    const heading = document.querySelector('[data-pl="product-title"]') ?? document.querySelector('h1');
    const pieces = [...all('[class*="slider--img"]'), ...all('[class*="sku-item--property"]'), ...all('[class*="specification--prop"]'), ...all('[class*="price-default--current"]').slice(0, 1)].map(node => node.outerHTML);
    const shadow = told(), light = document.querySelector('#product-description');
    const words = (shadow ?? light)?.innerHTML ?? '';
    const html = '<h1>' + (heading?.textContent ?? '').replace(/[<&]/g, ' ') + '</h1>' + pieces.join('') + '<div id="product-description">' + words.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/ style="[^"]*"/gi, '') + '</div>';
    const product = JSON.stringify({ url: location.origin + location.pathname, html: html.slice(0, 400000), text: document.body.innerText.slice(0, 40000) });
    const packed = new Uint8Array(await new Response(new Blob([product]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let letters = '';
    for (let at = 0; at < packed.length; at += 8000) letters += String.fromCharCode(...packed.subarray(at, at + 8000));
    location.href = home + '#' + btoa(letters).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const bookmark = home => 'javascript:' + encodeURIComponent('(' + grab.toString().replace(/^\s*\/\/.*$/gm, '').replace(/\n\s+/g, '\n') + ')(' + JSON.stringify(home) + ')');

  return { readPage, makeTitle, bookmark, inEnglish, fullPicture, answers, personal, phrases, phraseLines, badges, drawLogos, looks, accents, describe, firstParts, same };
})();
