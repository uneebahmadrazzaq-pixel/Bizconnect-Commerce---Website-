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
  const looks = { wave: { name: 'Wave', pictures: 4 }, classic: { name: 'Classic', pictures: 4 }, soft: { name: 'Soft cards', pictures: 5 }, bold: { name: 'Bold', pictures: 5 }, gallery: { name: 'Gallery', pictures: 6 }, plain: { name: 'Light', pictures: 6 }, words: { name: 'No pictures', pictures: 0 } };
  const accents = { Teal: '#087e8b', Navy: '#1d3f8f', Red: '#b3202c', Green: '#1f7a45', Orange: '#b4530a', Purple: '#6b2fa0', Black: '#1b1b1b' };
  const blend = (one, two, share) => '#' + [1, 3, 5].map(at => Math.round(parseInt(one.slice(at, at + 2), 16) * (1 - share) + parseInt(two.slice(at, at + 2), 16) * share).toString(16).padStart(2, '0')).join('');
  const support = 'Your satisfaction is important to us. If you experience any issues with your order, please message us first and we will do our best to resolve the matter quickly and professionally.', hours = 'We’re available Monday - Sunday to assist you.';
  // Only inline styling, no scripts and no links: what eBay accepts, and it fits a phone.
  function describe({ look, accent, title, parts, specifics, pictures }) {
    const main = /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#087e8b', bright = blend(main, '#ffffff', 0.22), pale = blend(main, '#ffffff', 0.93), cool = blend(main, '#f2f9ff', 0.95), edge = blend(main, '#ffffff', 0.78);
    const { pictures: many } = looks[look] ?? looks.wave, shown = (pictures ?? []).filter(url => /^https:\/\/[^\s"'<>]+$/.test(url)).slice(0, many);
    const points = (parts.points ?? []).filter(point => point.name || point.text), uses = (parts.uses ?? []).filter(Boolean), box = (parts.included ?? []).filter(Boolean), short = parts.headline && parts.headline !== title ? parts.headline : '';
    const facts = specifics.filter(entry => entry.values?.length).slice(0, 30).map(entry => [entry.name, entry.values.join(', ')]);
    const dark = look === 'bold', bare = look === 'plain', cards = look === 'soft', round = bare || look === 'classic' ? 0 : 14;
    const head = text => bare ? `<h2 style="color:#1b2430;font-size:22px;margin:0 0 14px;padding-bottom:9px;border-bottom:1px solid #d5dae1">${text}</h2>` : look === 'classic' ? `<h2 style="background:${main};color:#ffffff;font-size:19px;margin:0 0 16px;padding:10px 16px">${text}</h2>` : dark ? `<h2 style="color:#1b2430;font-size:23px;font-weight:800;margin:0 0 16px;padding-left:14px;border-left:7px solid ${main}">${text}</h2>` : cards ? `<h2 style="color:${main};font-size:22px;margin:0 0 16px;text-align:center">${text}</h2>` : `<h2 style="color:${main};font-size:22px;margin:0 0 18px;border-bottom:2px solid ${bright};padding-bottom:10px">${text}</h2>`;
    const part = (body, ground) => body && `<div style="padding:26px 22px;background:${bare || look === 'classic' ? '#ffffff' : ground}">${body}</div>`;
    const card = bare || look === 'classic' ? 'padding:0 0 12px' : cards ? `background:#ffffff;padding:16px 18px;margin-bottom:12px;border-radius:12px;border-top:4px solid ${bright}` : dark ? `background:#ffffff;padding:15px 18px;margin-bottom:10px;border:1px solid #dfe3e8` : `background:#ffffff;padding:15px;margin-bottom:12px;border-left:4px solid ${bright};border-radius:8px`;
    const features = points.map(point => `<div style="${card}"><strong style="color:${main};font-size:17px">&#10004; ${safe(point.name || point.text)}</strong>${point.name && point.text && point.name !== point.text ? `<p style="margin:6px 0 0">${safe(point.text)}</p>` : ''}</div>`).join('');
    const list = items => items.map(item => `<p style="font-size:16px;margin:0 0 8px">&#10004; ${safe(item)}</p>`).join('');
    const held = items => bare || look === 'classic' ? list(items) : `<div style="background:#ffffff;padding:18px 18px 10px;border-radius:${round ? 9 : 0}px;border-left:4px solid ${bright}">${list(items)}</div>`;
    const cell = `padding:12px 13px;border:1px solid ${edge};text-align:left;vertical-align:top`;
    const rows = facts.map(([name, value], index) => `<tr style="background:${index % 2 ? '#ffffff' : blend(main, '#ffffff', 0.89)}"><td style="${cell};font-weight:bold;width:40%">${safe(name)}</td><td style="${cell}">${safe(value)}</td></tr>`).join('');
    const intro = String(parts.intro ?? '').split(/\n+/).filter(line => line.trim()).map(line => `<p style="font-size:16px;margin:0 0 10px">${safe(line)}</p>`).join('');
    const blocks = [
      (short || intro) && `<div style="padding:26px 22px;text-align:${bare ? 'left' : 'center'};background:${bare || look === 'classic' ? '#ffffff' : pale}">${short ? `<h2 style="color:${main};font-size:23px;margin:0 0 12px">${safe(short)}</h2>` : ''}${intro}</div>`,
      part(features && head('Product Features') + features, cool),
      part(rows && head('Product Specifications') + `<table style="width:100%;border-collapse:collapse;font-size:15px;background:#ffffff"><tbody>${rows}</tbody></table>`, pale),
      part(uses.length && head('Perfect For') + held(uses), cool), part(box.length && head('Package Contents') + held(box), pale), part(parts.care && head('Please Note') + `<p style="margin:0">${safe(parts.care)}</p>`, cool)
    ].filter(Boolean);
    const image = (url, number, width) => `<img src="${safe(url)}" alt="${safe(title)} ${number}" style="display:${width ? 'inline-block' : 'block'};width:${width ?? '100%'};max-width:${width ? '430px' : '700px'};height:auto;margin:${width ? '1%' : '0 auto'};border-radius:${bare ? 0 : 12}px;vertical-align:top">`;
    const frame = inside => `<div style="text-align:center;padding:22px 15px;background:#ffffff">${inside}</div>`;
    // The gallery shows its pictures two by two. The others put one after each part.
    const groups = look === 'gallery' ? [shown.slice(0, 2), shown.slice(2, 4), shown.slice(4, 6)].filter(group => group.length).map((group, at) => frame(group.map((url, index) => image(url, at * 2 + index + 1, group.length === 2 ? '47%' : '94%')).join(''))) : shown.map((url, index) => frame(image(url, index + 1)));
    const body = []; blocks.forEach((block, at) => { body.push(block); if (groups[at]) body.push(groups[at]); }); body.push(...groups.slice(blocks.length));
    const cover = dark ? '#161b22' : look === 'classic' ? main : `linear-gradient(135deg,${main},${bright})`, ground = `background:${main};background:${cover}`;
    const top = bare ? `<div style="padding:30px 22px 6px"><h1 style="color:#1b2430;font-size:26px;line-height:1.4;margin:0;font-weight:800">${safe(title)}</h1><div style="width:70px;height:5px;margin-top:16px;background:${main}"></div></div>` : `<div style="${ground};padding:32px 20px;text-align:center;border-radius:${round}px ${round}px 0 0${dark ? `;border-bottom:6px solid ${bright}` : ''}"><h1 style="color:#ffffff;font-size:25px;line-height:1.5;margin:0;font-weight:800">${safe(title)}</h1></div>`;
    const tone = bare ? '#253247' : '#ffffff', foot = (name, text) => text ? `<h2 style="font-size:21px;color:${bare ? main : tone};margin:0 0 10px;text-align:center">${name}</h2><p style="font-size:15px;line-height:1.8;margin:0 auto 20px;max-width:700px;text-align:center;color:${tone}">${safe(text)}</p>` : '';
    const ending = foot('Customer Support:', parts.support ?? support) + foot('Our Working Hours:', parts.hours ?? hours);
    return `<div style="max-width:900px;margin:0 auto;font-family:Arial,Helvetica,sans-serif;color:#253247;line-height:1.7;background:#ffffff">${top}${body.join('')}${ending && `<div style="${bare ? 'border-top:1px solid #d5dae1' : ground};padding:30px 22px 12px;text-align:center;border-radius:0 0 ${round}px ${round}px">${ending}</div>`}</div>`;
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
