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

    // Options with a picture, such as colours. Sold out ones stay out.
    const label = lines.map(line => /^(colou?r|size|style|type|model|length|plug|quantity|pack(age)?|set|power|voltage|capacity|material|specification)s?\s*[:：]\s*(.+)$/i.exec(line)).find(Boolean);
    const seen = new Set();
    const values = [...page.querySelectorAll('[class*="sku-item"]')].filter(item => !/soldout/i.test(item.className)).map(item => { const image = item.querySelector('img'); return { name: tidy(image?.getAttribute('alt') || item.getAttribute('title') || item.textContent).slice(0, 65), image: fullPicture(image?.getAttribute('src')) }; })
      .filter(option => option.name && !seen.has(option.name.toLowerCase()) && seen.add(option.name.toLowerCase()));
    const options = values.length > 1 ? { name: /^colou?r/i.test(label?.[1] ?? 'color') ? 'Colour' : tidy(label[1]).replace(/^./, first => first.toUpperCase()), values: values.slice(0, 60) } : null;

    const gallery = pictures('[class*="slider--img"] img');
    const inText = pictures('[class*="description"] img, #product-description img, .detailmodule_image img');
    const images = [...new Set([...(gallery.length ? gallery : pictures('img')), ...inText])].slice(0, 24);

    // The supplier's own words. Reviews, prices and menus are not part of them.
    const part = (from, to) => { const start = lines.findLastIndex(line => from.test(line)); if (start < 0) return []; const end = lines.findIndex((line, index) => index > start && to.test(line)); return lines.slice(start + 1, end < 0 ? start + 200 : end); };
    const story = [...page.querySelectorAll('[class*="description--"] p, #product-description')].map(node => tidy(node.textContent));
    const told = [...part(/^ai overview of item$/i, /^(view (more|less)|customer reviews.*)$/i).filter(line => !/^disclaimer/i.test(line)), ...story, ...part(/^description$/i, /^(report|view (more|less)|sold by|store|more to love|message)$/i)];
    const price = tidy(page.querySelector('[class*="price-default--current"]')?.textContent) || lines.find(line => /^(£|\$|€|US ?\$|GBP|Rs\.?|PKR)\s?[\d,.]+$/i.test(line)) || '';
    return { title, facts, options, images, price, text: [...new Set(told.filter(line => line.length > 12))].join('\n').slice(0, 12000) };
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
  // What each source says about one specific.
  function answers(aspect, source) {
    const find = facts => { const list = facts ?? []; return list.find(fact => plain(fact.name) === plain(aspect.name)) ?? list.find(fact => same(fact.name, aspect.name)); };
    const [own, other] = [find(source?.facts), find(source?.competitor?.facts)];
    const isBrand = /^brand$/i.test(aspect.name);
    const supplier = own ? fitting(aspect, own.value) : [];
    const competitor = other ? fitting(aspect, other.value) : [];
    const safe = !personal.test(aspect.name) || (isBrand && /^(unbranded|does not apply|generic)$/i.test(competitor[0] ?? ''));
    return { supplier, competitor, safe };
  }

  // ---------------------------------------------------------------- logos for the first picture
  // "needs" says when a logo is true. The page does not offer one that is not.
  const phrases = {
    'free-delivery': { lines: ['FREE', 'DELIVERY'], icon: 'van', needs: 'free' }, 'free-postage': { lines: ['FREE', 'POSTAGE'], icon: 'van', needs: 'free' }, 'home-stock': { lines: ['UK', 'STOCK'], icon: 'flag', needs: 'home' }, 'home-seller': { lines: ['UK', 'SELLER'], icon: 'flag', needs: 'home' }, 'sent-home': { lines: ['SENT', 'FROM UK'], icon: 'flag', needs: 'home' },
    fast: { lines: ['FAST', 'DISPATCH'], icon: 'clock', needs: 'fast' }, returns: { lines: ['EASY', 'RETURNS'], icon: 'back', needs: 'returns' }, multi: { lines: ['BUY MORE', 'SAVE MORE'], icon: 'percent', needs: 'multi' }, 'brand-new': { lines: ['BRAND', 'NEW'], icon: 'star', needs: 'new' }, 'top-seller': { lines: ['TOP RATED', 'SELLER'], icon: 'shield', needs: 'top' },
    'best-seller': { lines: ['BEST', 'SELLER'], icon: 'star', needs: 'claim' }, 'hot-seller': { lines: ['HOT', 'SELLER'], icon: 'flame', needs: 'claim' }, 'hot-sale': { lines: ['HOT', 'SALE'], icon: 'flame', needs: 'claim' }, popular: { lines: ['POPULAR', 'CHOICE'], icon: 'heart', needs: 'claim' }, value: { lines: ['GREAT', 'VALUE'], icon: 'percent' }, quality: { lines: ['QUALITY', 'CHECKED'], icon: 'shield', needs: 'claim' }
  };
  const phraseLines = (key, country) => phrases[key].lines.map(line => country && country !== 'GB' ? line.replace('UK', country).replace('POSTAGE', 'SHIPPING') : line);
  // Two logos each: shape, colours (back, text, edge) and corner.
  const badges = [
    ['Red ribbon', 'ribbon', ['#d7263d', '#fff', '#8f1022'], 'pill', ['#111', '#fff', '#fff'], 'tl', 'br'], ['Royal seal', 'seal', ['#1d3f8f', '#fff', '#f2c14e'], 'seal', ['#c9252d', '#fff', '#fff'], 'tl', 'br'], ['Green tag', 'tag', ['#1f8a4c', '#fff', '#0f5a2f'], 'tag', ['#ffd447', '#1b1b1b', '#c89a00'], 'tl', 'bl'],
    ['Sun burst', 'burst', ['#ff8a00', '#fff', '#c75f00'], 'pill', ['#1b1b1b', '#ffd447', '#ffd447'], 'tr', 'bl'], ['Night pills', 'pill', ['#111', '#fff', '#c7ea54'], 'pill', ['#c7ea54', '#111', '#111'], 'tl', 'tr'], ['Blue shield', 'shield', ['#0b5cad', '#fff', '#fff'], 'strip', ['#0b5cad', '#fff', '#083d74'], 'tr', 'bl'],
    ['Post stamp', 'stamp', ['#fff', '#b3202c', '#b3202c'], 'stamp', ['#fff', '#1d3f8f', '#1d3f8f'], 'tl', 'br'], ['Gold medal', 'seal', ['#d9a21b', '#2a1c00', '#fff2c2'], 'strip', ['#2a1c00', '#ffd76a', '#120c00'], 'tr', 'bl'], ['Corner block', 'corner', ['#d7263d', '#fff', '#d7263d'], 'corner', ['#1d3f8f', '#fff', '#1d3f8f'], 'tl', 'br'],
    ['Violet hexagon', 'hexagon', ['#5a2ca0', '#fff', '#d9c5ff'], 'hexagon', ['#fff', '#5a2ca0', '#5a2ca0'], 'tl', 'br'], ['Paper ticket', 'ticket', ['#fff4d6', '#3a2a00', '#d9a21b'], 'ticket', ['#d7263d', '#fff', '#fff'], 'tl', 'br'], ['Speech bubble', 'bubble', ['#00857a', '#fff', '#fff'], 'pill', ['#fff', '#00857a', '#00857a'], 'tr', 'bl'],
    ['Black Friday', 'burst', ['#111', '#ffd447', '#ffd447'], 'strip', ['#ffd447', '#111', '#c89a00'], 'tl', 'br'], ['Soft pastel', 'pill', ['#ffd9e2', '#8f1748', '#f29ab5'], 'seal', ['#d7ecff', '#12487d', '#8fc1ee'], 'tl', 'br'], ['Flag strip', 'strip', ['#1d3f8f', '#fff', '#12295e'], 'strip', ['#c9252d', '#fff', '#861319'], 'tl', 'bl'],
    ['Lime ribbon', 'ribbon', ['#c7ea54', '#111', '#8fae35'], 'pill', ['#111', '#c7ea54', '#c7ea54'], 'tr', 'bl'], ['Copper seal', 'seal', ['#a4522a', '#fff', '#ffd9c2'], 'tag', ['#2b2b2b', '#fff', '#000'], 'tr', 'bl'], ['Bottom bar', 'bar', ['#111', '#fff', '#d7263d'], 'pill', ['#d7263d', '#fff', '#fff'], 'b', 'tl'],
    ['Teal shield', 'shield', ['#0f766e', '#fff', '#99f6e4'], 'ticket', ['#0f766e', '#fff', '#99f6e4'], 'tl', 'br'], ['Clean outline', 'pill', ['#fff', '#111', '#111'], 'pill', ['#fff', '#d7263d', '#d7263d'], 'tl', 'tr']
  ].map(([name, first, one, second, two, from, to]) => ({ name, first, one, second, two, from, to }));

  const icons = { van: 'M1 6h12v10H1zM13 9h5l4 4v3h-9zM5 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z', flag: 'M4 2v20M4 3h16l-4 5 4 5H4z', clock: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 3', back: 'M9 5L3 11l6 6M3 11h11a6 6 0 010 11h-3', percent: 'M5 19L19 5M7.5 10a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM16.5 19a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
    star: 'M12 2l3 7 7.5.6-5.7 5 1.8 7.4L12 18l-6.6 4 1.8-7.4-5.7-5L9 9z', shield: 'M12 2l9 3v6c0 5.5-3.7 9.5-9 11-5.3-1.5-9-5.5-9-11V5zM8 12l3 3 5-6', flame: 'M12 22c-4.5 0-7-3-7-6.5C5 11 9 9 9 3c4 2 5 5 5 7 1-.5 1.5-1.5 1.5-3C18 9 19 12 19 15.5 19 19 16.5 22 12 22z', heart: 'M12 21S3 15 3 8.5C3 5.5 5.3 4 7.5 4 9.5 4 11 5 12 7c1-2 2.5-3 4.5-3C18.7 4 21 5.5 21 8.5 21 15 12 21 12 21z' };
  function outline(pen, shape, w, h) {
    pen.beginPath();
    const round = (x, y, wide, tall, r) => pen.roundRect(x, y, wide, tall, r);
    if (shape === 'pill') round(0, 0, w, h, h / 2);
    else if (shape === 'seal') { for (let step = 0; step <= 72; step++) { const angle = step / 72 * Math.PI * 2, far = w / 2 * (step % 4 < 2 ? 1 : 0.94); pen.lineTo(w / 2 + Math.cos(angle) * far, h / 2 + Math.sin(angle) * far); } }
    else if (shape === 'burst') { for (let step = 0; step < 32; step++) { const angle = step / 32 * Math.PI * 2, far = w / 2 * (step % 2 ? 0.84 : 1); pen.lineTo(w / 2 + Math.cos(angle) * far, h / 2 + Math.sin(angle) * far); } }
    else if (shape === 'stamp') round(0, 0, w, h, h * 0.12);
    else if (shape === 'tag') { pen.moveTo(0, 0); pen.lineTo(w * 0.86, 0); pen.lineTo(w, h / 2); pen.lineTo(w * 0.86, h); pen.lineTo(0, h); }
    else if (shape === 'strip') { pen.moveTo(0, 0); pen.lineTo(w, 0); pen.lineTo(w * 0.92, h / 2); pen.lineTo(w, h); pen.lineTo(0, h); }
    else if (shape === 'shield') { pen.moveTo(0, h * 0.08); pen.lineTo(w / 2, 0); pen.lineTo(w, h * 0.08); pen.lineTo(w, h * 0.58); pen.quadraticCurveTo(w * 0.95, h * 0.86, w / 2, h); pen.quadraticCurveTo(w * 0.05, h * 0.86, 0, h * 0.58); }
    else if (shape === 'hexagon') { [[0.25, 0.04], [0.75, 0.04], [1, 0.5], [0.75, 0.96], [0.25, 0.96], [0, 0.5]].forEach(([x, y]) => pen.lineTo(w * x, h * y)); }
    else if (shape === 'ticket') { const r = h * 0.14; pen.moveTo(0, 0); pen.lineTo(w, 0); pen.lineTo(w, h / 2 - r); pen.arc(w, h / 2, r, -Math.PI / 2, Math.PI / 2, true); pen.lineTo(w, h); pen.lineTo(0, h); pen.lineTo(0, h / 2 + r); pen.arc(0, h / 2, r, Math.PI / 2, -Math.PI / 2, true); }
    else if (shape === 'bubble') { round(0, 0, w, h * 0.84, h * 0.2); pen.moveTo(w * 0.6, h * 0.8); pen.lineTo(w * 0.8, h); pen.lineTo(w * 0.8, h * 0.8); }
    else round(0, 0, w, h, 0);
    if (shape !== 'bubble') pen.closePath();
  }
  // Wide shapes have the icon beside the words, square ones above them.
  const sizes = { pill: [0.46, 0.13], tag: [0.48, 0.145], strip: [0.48, 0.14], ticket: [0.47, 0.15], stamp: [0.32, 0.24], bubble: [0.33, 0.27], corner: [0.34, 0.24], bar: [1, 0.13], seal: [0.32, 0.32], burst: [0.36, 0.36], shield: [0.29, 0.34], hexagon: [0.35, 0.31], ribbon: [0.7, 0.115] };
  function badge(pen, side, wide, tall, shape, [back, ink, edge], place, key, country) {
    const lines = phraseLines(key, country);
    const [w, h] = shape === 'bar' ? [wide, side * sizes.bar[1]] : sizes[shape].map(part => part * side);
    const gap = ['corner', 'bar', 'strip', 'tag'].includes(shape) ? 0 : side * 0.025;
    pen.save();
    if (shape === 'ribbon') {
      const right = place.includes('r');
      pen.translate(right ? wide - side * 0.19 : side * 0.19, side * 0.19);
      pen.rotate(right ? Math.PI / 4 : -Math.PI / 4);
      pen.translate(-w / 2, -h / 2);
    } else {
      const edgeGap = ['strip', 'tag'].includes(shape) ? side * 0.05 : gap;
      pen.translate(place.includes('r') ? wide - w - gap : place === 'b' ? 0 : gap, place.includes('b') ? tall - h - edgeGap : edgeGap);
      if (shape === 'stamp') { pen.translate(w / 2, h / 2); pen.rotate(-0.09); pen.translate(-w / 2, -h / 2); }
    }
    outline(pen, shape, w, h);
    pen.shadowColor = 'rgba(0,0,0,.28)'; pen.shadowBlur = side * 0.012; pen.shadowOffsetY = side * 0.004;
    pen.fillStyle = back; pen.fill(); pen.shadowColor = 'transparent';
    pen.lineWidth = Math.max(1.5, side * 0.0055); pen.strokeStyle = edge; pen.lineJoin = 'round';
    if (shape === 'bar') { pen.fillStyle = edge; pen.fillRect(0, 0, w, h * 0.07); } else if (shape === 'seal') { pen.beginPath(); pen.arc(w / 2, h / 2, w * 0.41, 0, Math.PI * 2); pen.stroke(); }
    else { if (shape === 'stamp') pen.setLineDash([side * 0.012, side * 0.008]); pen.stroke(); pen.setLineDash([]); }

    const square = w / h < 1.5, line = !square || shape === 'ribbon' || shape === 'bar';
    const text = line ? [lines.join(' ')] : lines;
    const room = shape === 'bubble' ? h * 0.84 : shape === 'shield' ? h * 0.9 : h;
    const mark = line ? h * 0.46 : room * 0.24;
    const space = (shape === 'ribbon' ? w * 0.62 : square ? w * (shape === 'burst' ? 0.6 : 0.65) : w * (shape === 'tag' || shape === 'strip' ? 0.8 : 0.86)) - (line ? mark * 1.35 : 0);
    let size = line ? h * 0.46 : room * 0.25;
    const font = () => { pen.font = '800 ' + size + 'px THICCCBOI, Arial, sans-serif'; };
    font();
    const widest = Math.max(...text.map(words => pen.measureText(words).width));
    if (widest > space) { size *= space / widest; font(); }
    pen.fillStyle = ink; pen.textBaseline = 'middle'; pen.textAlign = line ? 'left' : 'center';
    const draw = (x, y, far) => { pen.save(); pen.translate(x, y); pen.scale(far / 24, far / 24); pen.lineWidth = 2.4; pen.lineCap = 'round'; pen.lineJoin = 'round'; pen.strokeStyle = ink; const path = new Path2D(icons[phrases[key].icon]); if (['star', 'flame', 'heart', 'van', 'flag'].includes(phrases[key].icon)) pen.fill(path); pen.stroke(path); pen.restore(); };
    if (line) {
      const total = mark * 1.35 + pen.measureText(text[0]).width, middle = shape === 'tag' ? w * 0.45 : shape === 'strip' ? w * 0.47 : w / 2;
      draw(middle - total / 2, h / 2 - mark / 2, mark);
      pen.fillText(text[0], middle - total / 2 + mark * 1.35, h / 2 + size * 0.05);
    } else {
      const block = mark + room * 0.05 + size * 1.02 * text.length, top = (room - block) / 2;
      draw(w / 2 - mark / 2, top, mark);
      text.forEach((words, index) => pen.fillText(words, w / 2, top + mark + room * 0.05 + size * (0.55 + index * 1.02)));
    }
    pen.restore();
  }
  // Draws the untouched picture and the two logos over its corners.
  function drawLogos(canvas, image, template, keys, country, longest = Infinity) {
    const scale = Math.min(1, longest / Math.max(image.naturalWidth, image.naturalHeight));
    const [wide, tall] = [Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale)];
    canvas.width = wide; canvas.height = tall;
    const pen = canvas.getContext('2d'), side = Math.min(wide, tall);
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, wide, tall); pen.drawImage(image, 0, 0, wide, tall);
    const { first, one, second, two, from, to } = badges[template] ?? badges[0];
    if (keys[0]) badge(pen, side, wide, tall, first, one, from, keys[0], country);
    if (keys[1]) badge(pen, side, wide, tall, second, two, to, keys[1], country);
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
  // A first version without ChatGPT: only what the supplier said.
  const firstParts = (title, source) => ({ headline: title, intro: '', points: (source?.facts ?? []).slice(0, 6).map(fact => ({ name: fact.name, text: fact.value })), uses: [], included: [], care: '' });

  return { readPage, fullPicture, answers, personal, phrases, phraseLines, badges, drawLogos, looks, accents, describe, firstParts, same };
})();
