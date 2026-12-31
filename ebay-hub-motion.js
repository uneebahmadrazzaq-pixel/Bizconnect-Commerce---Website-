// The moving parts of eBay Reports & Listing: icons, numbers that count up, and the parcel line.
window.hubMotion = (() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const paths = {
    overview: 'M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z', accounts: 'M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9h16M9 20v-6h6v6', clients: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.5a6.5 6.5 0 013.5 5.5',
    team: 'M12 3l7.5 3v5.5c0 4.5-3 8-7.5 9.5-4.5-1.5-7.5-5-7.5-9.5V6zM9 12l2 2 4-4', setup: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', monthly: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4', back: 'M19 12H5M11 6l-6 6 6 6',
    'new-listing': 'M12 5v14M5 12h14', listings: 'M20 12.5L12.5 20 4 11.5V4h7.5zM8 8h.01', orders: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', messages: 'M4 5h16v11H9l-5 4z', health: 'M3 12h4l3-7 4 14 3-7h4',
    bank: 'M4 10l8-6 8 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18', reports: 'M5 20V10M12 20V4M19 20v-7', sync: 'M20 11a8 8 0 00-14-4.5L4 9M4 4v5h5M4 13a8 8 0 0014 4.5L20 15M20 20v-5h-5', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', wait: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
    out: 'M14 4h6v16h-6M10 8l-4 4 4 4M6 12h9', pause: 'M9 6v12M15 6v12', play: 'M8 5l11 7-11 7z', spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', link: 'M10 14a4 4 0 006 .5l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6-.5l-3 3a4 4 0 006 6l1-1', open: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6'
  };
  function icon(name) {
    const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    drawing.setAttribute('viewBox', '0 0 24 24');
    drawing.setAttribute('class', 'hub-icon');
    drawing.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', paths[name] ?? '');
    drawing.append(path);
    return drawing;
  }

  // Counts up the first time a number is shown on a page. After that it simply changes.
  const counted = new Set();
  function count(key, value, format) {
    const element = document.createElement('span');
    element.textContent = format(value);
    if (counted.has(key) || still.matches || !Number(value)) return element;
    counted.add(key);
    const began = performance.now();
    const step = now => {
      const part = Math.min(1, (now - began) / 750);
      element.textContent = format(part === 1 ? value : value * (1 - (1 - part) ** 4));
      if (part < 1) requestAnimationFrame(step);
    };
    element.textContent = format(0);
    requestAnimationFrame(step);
    // A page in the background gets no frames, so make sure that the real number arrives.
    setTimeout(() => { element.textContent = format(value); }, 1500);
    return element;
  }

  // ---------------------------------------------------------------- parcel line
  // Orders as parcels on a belt. Every pile is a real count, up to nine parcels high; red parcels are late or in dispute.
  const card = { top: '#c7ea54', left: '#8fae35', right: '#6a8325', tape: '#eef9c9' };
  const late = { top: '#ff9d8c', left: '#e2604c', right: '#b9412f', tape: '#ffd9d1' };
  const spots = [[0, 0], [-1, 0], [1, 0], [-0.5, 1], [0.5, 1], [0, 2], [-2, 0], [2, 0], [-1.5, 1]];
  let quiet = false;
  function parcelLine(stations, el) {
    const canvas = el('canvas', { 'aria-hidden': 'true' });
    const toggle = el('button', { type: 'button', class: 'hub-button hub-pause' });
    const label = () => { toggle.replaceChildren(icon(quiet ? 'play' : 'pause'), quiet ? 'Play' : 'Pause'); toggle.setAttribute('aria-label', quiet ? 'Play the animation' : 'Pause the animation'); };
    const line = el('section', { class: 'hub-line', 'aria-label': 'Orders on their way' }, el('div', { class: 'hub-line-scroll' }, el('div', { class: 'hub-line-inner' }, canvas,
      el('div', { class: 'hub-stations' }, stations.map(station => el('button', { type: 'button', class: station.bad ? 'bad' : '', onclick: station.open }, el('strong', {}, count('line-' + station.label + location.search, station.count, value => String(Math.round(value)))), el('span', {}, station.label), el('small', {}, station.note)))))), toggle);
    label();
    const pen = canvas.getContext('2d');
    const moving = [];
    let width = 0, height = 0, size = 15, began = null, last = 0, next = 1500, turn = 0, frame = 0, seen = true;
    const centre = index => (index + 0.5) * width / stations.length;
    const floor = () => height - 20;

    function parcel(x, y, side, colours, tilt = 0) {
      const w = side, h = side * 0.52;
      pen.save();
      pen.translate(x, y);
      pen.rotate(tilt);
      const face = (points, colour) => { pen.beginPath(); points.forEach(([a, b], index) => index ? pen.lineTo(a, b) : pen.moveTo(a, b)); pen.closePath(); pen.fillStyle = colour; pen.fill(); };
      face([[-w, -h * 2.9], [0, -h * 1.9], [0, 0], [-w, -h]], colours.left);
      face([[w, -h * 2.9], [0, -h * 1.9], [0, 0], [w, -h]], colours.right);
      face([[0, -h * 3.9], [w, -h * 2.9], [0, -h * 1.9], [-w, -h * 2.9]], colours.top);
      face([[-w * 0.6, -h * 3.3], [-w * 0.4, -h * 3.5], [w * 0.6, -h * 2.5], [w * 0.4, -h * 2.3]], colours.tape);
      pen.restore();
    }

    function draw(time) {
      pen.clearRect(0, 0, width, height);
      const y = floor();
      pen.lineCap = 'round';
      // The belt runs through the journey. Problems stand beside it.
      const steps = stations.filter(station => !station.apart).length;
      pen.strokeStyle = '#3a3a41'; pen.lineWidth = 3;
      pen.beginPath(); pen.moveTo(12, y + 5); pen.lineTo(centre(steps - 1) + width / stations.length * 0.42, y + 5); pen.stroke();
      pen.strokeStyle = '#92929c'; pen.lineWidth = 3; pen.setLineDash([2, 22]); pen.lineDashOffset = -time / 38;
      pen.beginPath(); pen.moveTo(12, y + 5); pen.lineTo(centre(steps - 1) + width / stations.length * 0.42, y + 5); pen.stroke(); pen.setLineDash([]);
      stations.forEach((station, index) => {
        const shown = Math.min(station.count, spots.length);
        const red = station.count ? Math.min(shown, Math.max(station.late ? 1 : 0, Math.round(shown * (station.late ?? 0) / station.count))) : 0;
        // From the back of the pile to the front, and from the bottom up.
        for (let at = 0; at < shown; at++) {
          const [across, up] = spots[at];
          const fall = Math.min(1, Math.max(0, (time - index * 90 - at * 70) / 480));
          if (!fall) continue;
          const bounce = fall < 0.7 ? (fall / 0.7) ** 2 : 1 - Math.sin((fall - 0.7) / 0.3 * Math.PI) * 0.09;
          parcel(centre(index) + across * size * 2.1, y - up * size * 1.02 - (1 - bounce) * (height - 10), size, at >= shown - red ? late : card);
        }
      });
      for (const one of moving) {
        const part = Math.min(1, (time - one.start) / 2600);
        const ease = part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2;
        parcel(centre(one.from) + (centre(one.from + 1) - centre(one.from)) * ease, y - Math.sin(part * Math.PI) * 5, size * 0.92, card, Math.sin(part * Math.PI * 2) * 0.05);
      }
    }

    function tick(now) {
      frame = 0;
      if (!canvas.isConnected) return;
      began ??= now;
      const time = now - began;
      while (moving[0] && time - moving[0].start > 2600) moving.shift();
      if (time > next) {
        const from = [0, 1, 2].filter(index => stations[index].count > 0);
        if (from.length) moving.push({ from: from[turn++ % from.length], start: time });
        next = time + 1300;
      }
      last = time;
      draw(time);
      if (!quiet && !still.matches && seen && !document.hidden) frame = requestAnimationFrame(tick);
    }
    const go = () => { if (frame || !canvas.isConnected) return; began = performance.now() - last; frame = requestAnimationFrame(tick); };
    const settle = () => { moving.length = 0; last = 5000; next = 5600; draw(5000); };
    function fit() {
      const box = canvas.getBoundingClientRect();
      if (!box.width) return;
      const scale = Math.min(2, devicePixelRatio || 1);
      width = box.width; height = box.height;
      size = Math.max(9, Math.min(17, width / stations.length / 13));
      canvas.width = width * scale; canvas.height = height * scale;
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      if (quiet || still.matches) settle(); else { draw(last); go(); }
    }
    new ResizeObserver(fit).observe(canvas);
    new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; if (seen && !quiet && !still.matches) go(); }).observe(canvas);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !quiet && !still.matches) go(); });
    toggle.addEventListener('click', () => { quiet = !quiet; label(); if (quiet) { cancelAnimationFrame(frame); frame = 0; settle(); } else go(); });
    if (still.matches) toggle.hidden = true;
    return line;
  }

  // Changes what is on the page with a short cross-fade, where the browser can.
  function change(work) {
    if (!document.startViewTransition || still.matches || document.hidden) return work();
    document.startViewTransition(work).ready.catch(() => {}); // Another change may come first.
  }
  return { icon, count, parcelLine, change };
})();
