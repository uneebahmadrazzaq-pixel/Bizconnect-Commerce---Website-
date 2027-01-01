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

  // ---------------------------------------------------------------- ready first pictures
  // "needs" says when a logo is true. A logo that is not true for the listing is never used.
  const phrases = {
    'best-seller': { text: 'Best Seller', icon: 'crown', needs: 'claim' }, 'fast-delivery': { text: 'Fast Delivery', icon: 'van', needs: 'claim' }, 'free-delivery': { text: 'Free Delivery', icon: 'van', needs: 'free' }, 'home-stock': { text: 'UK Stock', icon: 'flag', needs: 'home' },
    popular: { text: 'Popular Choice', icon: 'heart', needs: 'claim' }, quality: { text: 'Quality Checked', icon: 'tick', needs: 'claim' }, 'brand-new': { text: 'Brand New', icon: 'star', needs: 'new' }
  };
  const phraseText = (key, country) => country && country !== 'GB' ? phrases[key].text.replace('UK', country) : phrases[key].text;
  // Each place takes the first of its logos that is true.
  const ready = [
    { name: 'Seal and label', shapes: ['seal', 'pill'], words: [['best-seller'], ['fast-delivery']] },
    { name: 'White cards', shapes: ['card', 'card'], words: [['home-stock', 'best-seller'], ['free-delivery', 'fast-delivery']] },
    { name: 'Labels', shapes: ['pill', 'pill'], words: [['best-seller'], ['free-delivery', 'fast-delivery']] },
    { name: 'Side tags', shapes: ['tag', 'tag'], words: [['home-stock', 'popular'], ['fast-delivery']] },
    { name: 'White seal', shapes: ['pale', 'pill'], words: [['quality'], ['home-stock', 'fast-delivery']] },
    { name: 'Seal and card', shapes: ['seal', 'card'], words: [['popular'], ['free-delivery', 'fast-delivery']] },
    { name: 'Line below', strip: 'dark', words: [['home-stock', 'quality'], ['best-seller'], ['free-delivery', 'fast-delivery']] },
    { name: 'White line below', strip: 'light', words: [['quality'], ['home-stock', 'popular'], ['free-delivery', 'fast-delivery']] }
  ];
  const readyWords = (index, untrue) => ready[index].words.reduce((chosen, options) => [...chosen, options.find(key => !untrue[phrases[key].needs] && !chosen.includes(key))].filter(Boolean), []);
  const icons = {
    heart: 'M12 21S3 15 3 8.5C3 5.5 5.3 4 7.5 4 9.5 4 11 5 12 7c1-2 2.5-3 4.5-3C18.7 4 21 5.5 21 8.5 21 15 12 21 12 21z', star: 'M12 1.5l3.2 7 7.6.7-5.8 5 1.8 7.5L12 17.7l-6.8 4 1.8-7.5-5.8-5 7.6-.7z', crown: 'M2 7l5 4.5L12 3l5 8.5L22 7l-2.2 11H4.2zM4.2 19.5h15.6V22H4.2z', tick: 'M9.3 20L2 12.7l3-3 4.3 4.3L19 4.3l3 3z',
    van: 'M1 5h13.5v12.2H9.6a3.4 3.4 0 00-6.7 0H1zM16 8.2h4l3.6 4.2v4.8h-1.5a3.4 3.4 0 00-6.1-1.6zM6.25 15.6a2.3 2.3 0 110 4.6 2.3 2.3 0 010-4.6zM18.8 15.6a2.3 2.3 0 110 4.6 2.3 2.3 0 010-4.6z'
  };
  function unionFlag(pen, x, y, w, h) {
    pen.save(); pen.beginPath(); pen.roundRect(x, y, w, h, h * 0.14); pen.clip(); pen.fillStyle = '#012169'; pen.fillRect(x, y, w, h);
    const lines = (colour, thick, list) => { pen.strokeStyle = colour; pen.lineWidth = thick * h; list.forEach(([a, b, c, d]) => { pen.beginPath(); pen.moveTo(x + a * w, y + b * h); pen.lineTo(x + c * w, y + d * h); pen.stroke(); }); };
    const [cross, plus] = [[[0, 0, 1, 1], [0, 1, 1, 0]], [[0.5, 0, 0.5, 1], [0, 0.5, 1, 0.5]]];
    lines('#fff', 0.2, cross); lines('#c8102e', 0.07, cross); lines('#fff', 0.34, plus); lines('#c8102e', 0.2, plus); pen.restore();
  }
  const iconWide = (name, far) => name === 'flag' ? far * 1.35 : far;
  function drawIcon(pen, name, x, y, far, colour, country) {
    if (name === 'flag' && country === 'GB') { unionFlag(pen, x - far * 0.675, y - far * 0.43, far * 1.35, far * 0.86); return; }
    pen.save(); pen.translate(x - far / 2, y - far / 2); pen.scale(far / 24, far / 24); pen.fillStyle = colour; pen.fill(new Path2D(icons[name] ?? icons.tick)); pen.restore();
  }
  // ---- colours that belong to the picture
  const hex = ([h, s, l]) => { const a = s * Math.min(l, 1 - l), part = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + part(0) + part(8) + part(4); };
  const pixels = (image, size) => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const pen = canvas.getContext('2d', { willReadFrequently: true }); pen.fillStyle = '#fff'; pen.fillRect(0, 0, size, size); pen.drawImage(image, 0, 0, size, size); return pen.getImageData(0, 0, size, size).data; };
  const navy = '#1b3a5c';
  // The strongest colour of the picture, dark enough for white words on it. A picture without colour gets navy.
  function colourOf(image) {
    let data; try { data = pixels(image, 64); } catch { return navy; }
    const bins = Array.from({ length: 24 }, () => ({ weight: 0, x: 0, y: 0, s: 0 }));
    for (let at = 0; at < data.length; at += 4) {
      const [r, g, b] = [data[at] / 255, data[at + 1] / 255, data[at + 2] / 255], high = Math.max(r, g, b), low = Math.min(r, g, b), l = (high + low) / 2, d = high - low;
      if (d < 0.12 || l < 0.08 || l > 0.94) continue;
      const s = d / (1 - Math.abs(2 * l - 1)), h = ((high === r ? (g - b) / d : high === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360, weight = d * d, bin = bins[Math.floor(h / 15) % 24];
      bin.weight += weight; bin.x += Math.cos(h * Math.PI / 180) * weight; bin.y += Math.sin(h * Math.PI / 180) * weight; bin.s += s * weight;
    }
    const best = bins.reduce((one, two) => two.weight > one.weight ? two : one);
    if (best.weight < 6) return navy;
    const h = (Math.atan2(best.y, best.x) * 180 / Math.PI + 360) % 360;
    return hex([h, Math.min(0.72, Math.max(0.42, best.s / best.weight)), h > 40 && h < 190 ? 0.25 : 0.31]);
  }
  // How much is going on in a part of the picture (0 to 1 on each side). Logos go where there is least.
  function busyness(image) {
    const size = 72; let data; try { data = pixels(image, size); } catch { return () => 0; }
    const grey = Array.from({ length: size * size }, (_, at) => (data[at * 4] * 0.3 + data[at * 4 + 1] * 0.59 + data[at * 4 + 2] * 0.11) / 255);
    return (x, y, w, h) => { let sum = 0, count = 0; for (let row = Math.floor(y * size); row < Math.min(size - 1, (y + h) * size); row++) for (let col = Math.floor(x * size); col < Math.min(size - 1, (x + w) * size); col++) { const at = row * size + col; sum += Math.abs(grey[at] - grey[at + 1]) + Math.abs(grey[at] - grey[at + size]); count++; } return count ? sum / count : 1; };
  }
  const face = (pen, size) => { pen.font = '800 ' + size + 'px THICCCBOI, "Arial Black", Arial, sans-serif'; };
  // Draws the whole untouched picture. Logos go in its emptiest corners, or on a line under it.
  function drawReady(canvas, image, index, keys, country, { longest = Infinity, colour = colourOf(image) } = {}) {
    const design = ready[index], scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
    const wide = Math.round(image.naturalWidth * scale), tall = Math.round(image.naturalHeight * scale), side = Math.min(wide, tall), line = design?.strip ? Math.round(wide * 0.115) : 0;
    canvas.width = wide; canvas.height = tall + line;
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, wide, tall + line); pen.drawImage(image, 0, 0, wide, tall);
    if (!design) return canvas;
    pen.textBaseline = 'middle'; pen.textAlign = 'left';
    const texts = keys.map(key => phraseText(key, country));
    if (design.strip) {
      const dark = design.strip === 'dark', ink = dark ? '#ffffff' : colour;
      pen.fillStyle = dark ? colour : '#ffffff'; pen.fillRect(0, tall, wide, line);
      if (!dark) { pen.fillStyle = colour; pen.fillRect(0, tall, wide, Math.max(1, line * 0.05)); }
      const cell = wide / keys.length, far = line * 0.4;
      let letters = line * 0.33; face(pen, letters);
      letters *= Math.min(1, ...texts.map((text, at) => (cell * 0.8 - iconWide(phrases[keys[at]].icon, far) - far * 0.35) / pen.measureText(text).width)); face(pen, letters);
      keys.forEach((key, at) => { const icon = iconWide(phrases[key].icon, far), width = icon + far * 0.35 + pen.measureText(texts[at]).width, x = cell * at + (cell - width) / 2, y = tall + line * 0.52; drawIcon(pen, phrases[key].icon, x + icon / 2, y, far, ink, country); pen.fillStyle = ink; pen.fillText(texts[at], x + icon + far * 0.35, y + letters * 0.04); if (at) { pen.globalAlpha = 0.3; pen.fillRect(cell * at, tall + line * 0.28, Math.max(1, wide / 700), line * 0.46); pen.globalAlpha = 1; } });
      return canvas;
    }
    const boxes = keys.map((key, at) => {
      const shape = design.shapes[at], icon = phrases[key].icon;
      if (shape === 'seal' || shape === 'pale') return { shape, key, text: texts[at], icon, w: side * 0.205, h: side * 0.205 };
      const h = side * (shape === 'card' ? 0.088 : 0.078), letters = h * 0.42, far = h * 0.5; face(pen, letters);
      return { shape, key, text: texts[at], icon, h, letters, far, w: h * 0.42 + iconWide(icon, far) + h * 0.24 + pen.measureText(texts[at]).width + h * 0.52 };
    });
    const busy = busyness(image), gap = side * 0.028, corners = ['tl', 'tr', 'bl', 'br'];
    const spot = (box, corner) => { const edge = box.shape === 'tag' ? 0 : gap; return [corner[1] === 'r' ? wide - box.w - edge : edge, corner[0] === 'b' ? tall - box.h - gap : gap]; };
    const cost = (box, corner) => { const [x, y] = spot(box, corner); return busy(x / wide, y / tall, box.w / wide, box.h / tall); };
    // The usual places win when it makes little difference.
    let best = null;
    for (const one of corners) for (const two of corners) if (one !== two) { const total = cost(boxes[0], one) + (boxes[1] ? cost(boxes[1], two) : 0) + (one === 'tl' ? 0 : 0.006) + (two === 'br' ? 0 : 0.006); if (!best || total < best.total) best = { total, at: [one, two] }; }
    boxes.forEach((box, number) => {
      const corner = best.at[number], [x, y] = spot(box, corner), { shape, w, h } = box, white = shape === 'card' || shape === 'pale', ink = white ? colour : '#ffffff';
      pen.save();
      pen.shadowColor = 'rgba(15,20,30,.28)'; pen.shadowBlur = side * 0.014; pen.shadowOffsetY = side * 0.004;
      pen.fillStyle = white ? '#ffffff' : colour; pen.beginPath();
      if (shape === 'seal' || shape === 'pale') pen.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
      else if (shape === 'tag') pen.roundRect(x, y, w, h, corner[1] === 'r' ? [h * 0.3, 0, 0, h * 0.3] : [0, h * 0.3, h * 0.3, 0]);
      else pen.roundRect(x, y, w, h, shape === 'card' ? h * 0.24 : h / 2);
      pen.fill(); pen.shadowColor = 'transparent';
      if (shape === 'seal' || shape === 'pale') {
        pen.strokeStyle = ink; pen.globalAlpha = 0.75; pen.lineWidth = w * 0.012; pen.beginPath(); pen.arc(x + w / 2, y + h / 2, w * 0.445, 0, Math.PI * 2); pen.stroke(); pen.globalAlpha = 1;
        const words = box.text.split(' '); let letters = w * 0.17; face(pen, letters); letters *= Math.min(1, w * 0.72 / Math.max(...words.map(word => pen.measureText(word).width))); face(pen, letters);
        drawIcon(pen, box.icon, x + w / 2, y + h * 0.27, w * 0.17, ink, country); pen.textAlign = 'center'; pen.fillStyle = ink;
        words.forEach((word, row) => pen.fillText(word, x + w / 2, y + h * 0.5 + row * letters * 1.12 + (words.length === 1 ? letters * 0.5 : 0)));
      } else {
        const icon = iconWide(box.icon, box.far); face(pen, box.letters);
        drawIcon(pen, box.icon, x + h * 0.42 + icon / 2, y + h / 2, box.far, ink, country); pen.fillStyle = white ? '#1c2430' : ink; pen.fillText(box.text, x + h * 0.42 + icon + h * 0.24, y + h * 0.52);
      }
      pen.restore();
    });
    return canvas;
  }

  // ---------------------------------------------------------------- description designs
  const safe = text => String(text ?? '').replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]);
  const looks = { studio: { name: 'Studio', pictures: 4 }, fresh: { name: 'Fresh', pictures: 4 }, story: { name: 'Story', pictures: 5 }, premium: { name: 'Premium dark', pictures: 5 }, gallery: { name: 'Gallery', pictures: 6 }, magazine: { name: 'Magazine', pictures: 6 }, words: { name: 'No pictures', pictures: 0 } };
  const accents = { Teal: '#087e8b', Navy: '#1d3f8f', Red: '#b3202c', Green: '#1f7a45', Orange: '#b4530a', Purple: '#6b2fa0', Black: '#1b1b1b' };
  const blend = (one, two, share) => '#' + [1, 3, 5].map(at => Math.round(parseInt(one.slice(at, at + 2), 16) * (1 - share) + parseInt(two.slice(at, at + 2), 16) * share).toString(16).padStart(2, '0')).join('');
  const support = 'Your satisfaction is important to us. If you experience any issues with your order, please message us first and we will do our best to resolve the matter quickly and professionally.', hours = 'We’re available Monday - Sunday to assist you.';
  // The facts that say most in a few letters, for the row of big figures.
  const telling = ['capacity', 'volume', 'number in pack', 'number of items in set', 'quantity', 'size', 'wattage', 'battery capacity', 'item length', 'material', 'power source', 'connectivity', 'water resistance', 'number of filters', 'number of bowls', 'number of pieces', 'style', 'type', 'colour', 'pet type', 'suitable for', 'room'];
  const figuresOf = facts => telling.map(name => facts.find(([label]) => plain(label) === name)).filter(entry => entry && entry[1].length <= 20 && !useless.test(entry[1]) && !/see in|does not apply/i.test(entry[1])).slice(0, 4);

  // Only inline styling, no scripts and no links: what eBay accepts. Columns fold under each other on a phone.
  function describe({ look, accent, title, parts, specifics, pictures }) {
    const main = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#087e8b', bright = blend(main, '#ffffff', 0.28), pale = blend(main, '#ffffff', 0.93), line = blend(main, '#ffffff', 0.8), ink = '#1d2530', soft = '#5a6472';
    const pics = (pictures ?? []).filter(url => /^https:\/\/[^\s"'<>]+$/.test(url)).slice(0, (looks[look] ?? looks.studio).pictures);
    const points = (parts.points ?? []).filter(point => point.name || point.text).map(point => ({ name: point.name || point.text, text: point.name && point.text !== point.name ? point.text ?? '' : '' }));
    const uses = (parts.uses ?? []).filter(Boolean), box = (parts.included ?? []).filter(Boolean), intro = String(parts.intro ?? '').split(/\n+/).map(entry => entry.trim()).filter(Boolean);
    const facts = specifics.filter(entry => entry.values?.length && !/^(see in description|does not apply)$/i.test(entry.values.join())).slice(0, 30).map(entry => [entry.name, entry.values.join(', ')]), figures = figuresOf(facts);
    const short = parts.headline && parts.headline !== title ? parts.headline : '';
    const dark = look === 'premium', serif = look === 'premium' || look === 'magazine', letters = serif ? 'Georgia,\'Times New Roman\',serif' : '\'Helvetica Neue\',Helvetica,Arial,sans-serif';
    const text = dark ? '#d5dae1' : soft, strong = dark ? '#ffffff' : ink, tint = dark ? blend(main, '#ffffff', 0.62) : main, rule = dark ? '#333a45' : line, weight = serif ? 400 : 700, curve = { studio: 16, fresh: 22, story: 12, gallery: 14, words: 14 }[look] ?? 0;
    let number = 0;
    const photo = (url, more = '') => url ? `<img src="${safe(url)}" alt="${safe(title)} ${++number}" style="display:block;width:100%;height:auto;border-radius:${curve}px;${more}">` : '';
    const columns = (cells, { wide = 300, gap = 24, align = 'stretch', grow = [] } = {}) => `<div style="display:flex;flex-wrap:wrap;align-items:${align};margin:${-gap / 2}px">${cells.filter(Boolean).map((cell, at) => `<div style="flex:${grow[at] ?? 1} 1 ${wide}px;min-width:0;box-sizing:border-box;padding:${gap / 2}px">${cell}</div>`).join('')}</div>`;
    const part = (body, style = '') => body ? `<div style="padding:44px 34px;${style}">${body}</div>` : '';
    const head = (words, middle = false) => `<h2 style="margin:0 0 22px;font-family:${letters};font-size:${serif ? 30 : 27}px;line-height:1.25;font-weight:${weight};letter-spacing:${serif ? 0 : '-.3px'};color:${strong};text-align:${middle ? 'center' : 'left'}">${words}</h2>`;
    const words = (size = 16, colour = text) => intro.map(entry => `<p style="margin:0 0 12px;font-size:${size}px;line-height:1.7;color:${colour}">${safe(entry)}</p>`).join('');
    const tick = (ground = main, colour = '#ffffff', size = 30) => `<span style="display:inline-block;width:${size}px;height:${size}px;border-radius:50%;background:${ground};color:${colour};font-size:${Math.round(size * 0.5)}px;line-height:${size}px;text-align:center;font-weight:700">&#10003;</span>`;
    const point = (entry, { size = 18, name = strong } = {}) => `<div style="font-size:${size}px;line-height:1.35;font-weight:700;color:${name};margin:0 0 6px;font-family:${letters}">${safe(entry.name)}</div>${entry.text ? `<div style="font-size:15px;line-height:1.65;color:${text}">${safe(entry.text)}</div>` : ''}`;
    const big = (ground, colour, label, edge = '', wide = 130) => figures.length > 1 ? columns(figures.map(([name, value]) => `<div style="height:100%;box-sizing:border-box;padding:20px 14px;border-radius:${curve}px;background:${ground};text-align:center;${edge}"><div style="font-family:${letters};font-size:22px;line-height:1.2;font-weight:${weight};color:${colour}">${safe(value)}</div><div style="margin-top:6px;font-size:13px;color:${label}">${safe(name)}</div></div>`), { wide, gap: 14 }) : '';
    const table = list => `<table style="width:100%;border-collapse:collapse;font-size:15px;line-height:1.5"><tbody>${list.map(([name, value]) => `<tr><td style="padding:12px 12px 12px 0;border-bottom:1px solid ${rule};width:44%;vertical-align:top;color:${text}">${safe(name)}</td><td style="padding:12px 0;border-bottom:1px solid ${rule};vertical-align:top;font-weight:700;color:${strong}">${safe(value)}</td></tr>`).join('')}</tbody></table>`;
    const half = Math.ceil(facts.length / 2), spec = facts.length > 7 ? columns([table(facts.slice(0, half)), table(facts.slice(half))], { gap: 40 }) : facts.length ? table(facts) : '';
    const list = items => items.map(item => `<div style="padding:9px 0 9px 42px;text-indent:-42px;font-size:16px;line-height:1.5;color:${strong}"><span style="display:inline-block;width:42px;text-indent:0">${tick(dark ? '#2a313b' : pale, tint, 26)}</span>${safe(item)}</div>`).join('');
    const pills = (ground, colour) => uses.map(item => `<span style="display:inline-block;margin:0 8px 10px 0;padding:10px 20px;border-radius:30px;background:${ground};color:${colour};font-size:15px;font-weight:700">${safe(item)}</span>`).join('');
    const framed = (body, ground, edge = '') => `<div style="height:100%;box-sizing:border-box;padding:28px;border-radius:${curve}px;background:${ground};${edge}">${body}</div>`;
    const pair = (ground, edge) => { const cells = [box.length && framed(head('What’s in the box') + list(box), ground, edge), uses.length && framed(head('Made for') + list(uses), ground, edge)].filter(Boolean); return cells.length ? columns(cells) : ''; };
    const care = parts.care ? part(head('Please note') + `<p style="margin:0;font-size:15px;line-height:1.7;color:${text}">${safe(parts.care)}</p>`, 'padding-top:0') : '';
    const help = (ground, colour, quiet) => { const cells = [[ 'Customer support', parts.support ?? support], ['Our working hours', parts.hours ?? hours]].filter(([, entry]) => entry).map(([name, entry]) => `<div style="font-family:${letters};font-size:19px;font-weight:${weight};color:${colour};margin-bottom:8px">${name}</div><div style="font-size:15px;line-height:1.7;color:${quiet}">${safe(entry)}</div>`); return cells.length ? `<div style="padding:34px;background:${ground};${look === 'magazine' ? `border-top:1px solid ${ink}` : ''}">${columns(cells, { wide: 260, gap: 36, grow: [2, 1] })}</div>` : ''; };
    const h1 = (colour, size, align = 'left') => `<h1 style="margin:0;font-family:${letters};font-size:${size}px;line-height:1.25;font-weight:${weight};letter-spacing:${serif ? 0 : '-.5px'};color:${colour};text-align:${align}">${safe(title)}</h1>`;
    const sub = (colour, align = 'left') => short ? `<div style="margin:14px 0 0;font-size:18px;line-height:1.45;font-weight:${serif ? 400 : 700};color:${colour};text-align:${align}">${safe(short)}</div>` : '';
    const lit = blend(main, '#ffffff', 0.85), fade = `background:${main};background:linear-gradient(135deg,${blend(main, '#000000', 0.18)},${bright})`;
    let body;
    if (look === 'fresh') body = [
      `<div style="${fade};padding:46px 30px 120px;text-align:center">${h1('#ffffff', 30, 'center')}${sub(lit, 'center')}</div>`,
      `<div style="max-width:620px;margin:-86px auto 0;padding:0 24px">${photo(pics[0], `border:8px solid #ffffff;box-sizing:border-box;box-shadow:0 12px 34px rgba(20,30,45,.16)`)}</div>`,
      part(`<div style="max-width:680px;margin:0 auto;text-align:center">${words(17)}</div>${figures.length > 1 ? `<div style="height:22px"></div>${big(pale, main, soft)}` : ''}`),
      part(points.length && head('Why you’ll like it', true) + columns(points.map(entry => framed(`<div style="margin-bottom:14px">${tick(main, '#ffffff', 38)}</div>${point(entry)}`, '#ffffff')), { wide: points.length % 3 ? 330 : 240, gap: 18 }), `background:${pale}`),
      pics[1] && part(columns([photo(pics[1]), photo(pics[2])], { gap: 18 })),
      part(spec && head('The details') + spec, pics[1] ? 'padding-top:0' : ''),
      part(columns([photo(pics[3]), (box.length || uses.length) && `${box.length ? head('What’s in the box') + list(box) : ''}${uses.length ? `<div style="height:20px"></div>${pills('#ffffff', main)}` : ''}`], { align: 'center', gap: 34 }), `background:${pale}`), care, help(main, '#ffffff', lit)];
    else if (look === 'story') {
      const rows = Math.max(1, pics.length - 1), each = Math.ceil(points.length / rows), chapters = pics.slice(1).map((url, at) => [url, points.slice(at * each, at * each + each)]);
      const rest = pics.length > 1 ? [] : points;
      body = [
        part(h1(ink, 34, 'center') + sub(main, 'center') + `<div style="max-width:660px;margin:20px auto 0;text-align:center">${words(17)}</div>`, 'padding-bottom:30px'),
        pics[0] && `<div style="padding:0 34px">${photo(pics[0])}</div>`, part(big(ink, '#ffffff', '#b8c0cb'), 'padding-bottom:10px'),
        ...chapters.map(([url, some], at) => { const picture = photo(url), said = some.length ? some.map((entry, index) => `<div style="${index ? 'margin-top:22px' : ''}"><div style="width:44px;height:4px;background:${main};margin-bottom:14px"></div>${point(entry, { size: 21 })}</div>`).join('') : ''; return said ? part(columns(at % 2 ? [said, picture] : [picture, said], { align: 'center', gap: 44 }), 'padding-top:26px;padding-bottom:26px') : part(picture, 'padding-top:26px;padding-bottom:26px'); }),
        part(rest.length && head('Features') + rest.map(entry => `<div style="margin-bottom:18px">${point(entry)}</div>`).join('')),
        part(spec && head('Specifications') + spec, `background:#f5f6f8`), part(pair('#ffffff', `border:1px solid ${line}`)), care, help(ink, '#ffffff', '#b8c0cb')];
    } else if (look === 'premium') body = [
      part(columns([`${h1('#ffffff', 34)}${sub(tint)}<div style="width:60px;height:2px;background:${tint};margin:24px 0"></div>${words(16)}`, photo(pics[0])], { align: 'center', gap: 44 }), 'padding-top:54px;padding-bottom:54px'),
      figures.length > 1 && `<div style="padding:8px 34px;border-top:1px solid ${rule};border-bottom:1px solid ${rule}">${big('transparent', '#ffffff', tint)}</div>`,
      part(points.length && head('Features') + columns(points.map(entry => `<div style="border-top:1px solid ${tint};padding-top:18px">${point(entry, { size: 20 })}</div>`), { wide: points.length % 3 ? 330 : 240, gap: 34 })),
      pics[1] && part(columns([photo(pics[1]), photo(pics[2])], { gap: 16 }), 'padding-top:0'),
      part(columns([spec && head('Specifications') + spec], {}), `background:#1a1f27`), part(columns([photo(pics[3]), photo(pics[4])], { gap: 16 })),
      part(pair('#1a1f27'), 'padding-top:0'), care, help(blend(main, '#000000', 0.25), '#ffffff', '#dfe4ea')];
    else if (look === 'gallery') {
      const cards = pics.slice(1).map((url, at) => [url, points[at]]), more = points.slice(cards.length);
      body = [
        `<div style="padding:34px;background:${main}">${h1('#ffffff', 30)}${sub(lit)}</div>`, pics[0] && `<div style="padding:34px 34px 0">${photo(pics[0])}</div>`,
        part(columns([words(17), big(pale, main, soft, '', 160)], { align: 'center', gap: 34 })),
        part(cards.length && head('See it up close') + columns(cards.map(([url, entry]) => `<div style="height:100%;box-sizing:border-box;border:1px solid ${line};border-radius:${curve}px;overflow:hidden;background:#ffffff">${photo(url, 'border-radius:0')}${entry ? `<div style="padding:20px 22px 24px">${point(entry)}</div>` : ''}</div>`), { wide: 330, gap: 20 }), 'padding-top:0'),
        part(more.length && columns(more.map(entry => `${tick()}<div style="margin-top:12px">${point(entry)}</div>`), { wide: 230 }), 'padding-top:0'),
        part(spec && head('Specifications') + spec, `background:${pale}`), part(pair(pale)), care, help(main, '#ffffff', lit)];
    } else if (look === 'magazine') body = [
      part(`<div style="border-top:6px solid ${main};padding-top:28px">${h1(ink, 40)}${sub(main)}</div>`, 'padding-bottom:28px'), pics[0] && photo(pics[0]),
      part(columns([`<div style="font-family:${letters};font-size:21px;line-height:1.6;color:${ink}">${safe(intro.join(' '))}</div>`])),
      pics[1] && columns([photo(pics[1]), photo(pics[2])], { gap: 0 }),
      part(points.length && head('Why choose it') + points.map((entry, at) => `<div style="border-top:1px solid #d5dae1;padding:22px 0">${columns([`<div style="font-family:${letters};font-size:38px;line-height:1;color:${main}">${at + 1}</div>`, point(entry, { size: 21 })], { wide: 60, gap: 20, grow: ['0', '1'] })}</div>`).join('')),
      pics[3] && photo(pics[3]), part(spec && head('In figures') + spec), pics[4] && columns([photo(pics[4]), photo(pics[5])], { gap: 0 }),
      part(pair('#ffffff', `border:1px solid #d5dae1`)), care, help('#ffffff', ink, soft)];
    else if (look === 'words') body = [
      `<div style="${fade};padding:48px 34px;border-radius:${curve}px ${curve}px 0 0">${h1('#ffffff', 32)}${sub(lit)}</div>`, part(columns([words(17), big(pale, main, soft, '', 160)], { align: 'center', gap: 34 })),
      part(points.length && head('Features') + columns(points.map(entry => framed(`<div style="margin-bottom:12px">${tick()}</div>${point(entry)}`, '#ffffff', `border:1px solid ${line};`)), { wide: 300, gap: 18 }), `background:${pale}`),
      part(spec && head('Specifications') + spec), part(pair(pale), 'padding-top:0'), care, help(ink, '#ffffff', '#b8c0cb')];
    else body = [
      part(columns([`${h1(ink, 32)}${sub(main)}<div style="height:16px"></div>${words(16)}`, photo(pics[0], `box-shadow:0 14px 36px rgba(20,30,45,.14)`)], { align: 'center', gap: 40 }), `background:${pale};padding-top:48px;padding-bottom:48px`),
      part(big('#ffffff', main, soft, `border:1px solid ${line};`), 'padding-bottom:0'),
      part(columns([points.length && head('Key features') + points.map(entry => `<div style="display:flex;margin-bottom:22px"><div style="flex:0 0 46px">${tick()}</div><div style="flex:1;min-width:0">${point(entry)}</div></div>`).join(''), pics[1] && photo(pics[1]) + (pics[2] ? `<div style="height:20px"></div>${photo(pics[2])}` : '')], { gap: 40, align: 'center' })),
      part(columns([spec && head('Specifications') + spec]), `background:#f5f6f8`), part(columns([photo(pics[3]), (box.length || uses.length) && `${box.length ? head('What’s in the box') + list(box) : ''}${uses.length ? `<div style="height:22px"></div>${head('Made for')}${pills(pale, main)}` : ''}`], { align: 'center', gap: 40 })), care, help(main, '#ffffff', lit)];
    return `<div style="max-width:960px;margin:0 auto;overflow:hidden;font-family:${serif ? 'Arial,Helvetica,sans-serif' : letters};font-size:16px;line-height:1.6;color:${text};background:${dark ? '#12161c' : '#ffffff'};border-radius:${curve}px">${body.filter(Boolean).join('')}</div>`;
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
  const brief = text => { const cut = text.slice(0, 62); return text.length > 62 ? cut.slice(0, cut.lastIndexOf(' ')).replace(/ (for|with|and|\d+)$/i, '') : text; };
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
    const uses = [...new Set([fact('Suitable For'), kind && fact('Room') && fact('Room') + ' use'].filter(Boolean).flatMap(value => value.split(/\s*,\s*/)))].slice(0, 8);
    const contents = text => { const list = lines(text), at = list.findIndex(line => boxHeading.test(line)); if (at < 0) return []; const found = []; for (const line of list.slice(at + 1, at + 9)) { const item = tidy(line.replace(/^[^\p{L}\p{N}]+/u, '')); if (!/^(\d|1x|x\d|a )/i.test(item) || item.length > 90) break; found.push(item); } return found; };
    const ownBox = contents(source?.text);
    return { headline: brief(title), intro: [...rest, ...(rest.length ? [] : [sentences.join(' ')])].join('\n'), points, uses, included: ownBox.length ? ownBox : contents(rival?.text), care: '' };
  }

  return { readPage, makeTitle, inEnglish, fullPicture, answers, personal, same, phrases, phraseText, ready, readyWords, drawReady, colourOf, looks, accents, support, hours, describe, firstParts };
})();
