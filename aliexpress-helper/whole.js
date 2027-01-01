// AliExpress loads the lower half of a product page only when someone scrolls to it. In the quiet tab nobody scrolls,
// so there every part counts as on the screen. Pages that you open yourself are left alone.
if (location.hash === '#bizconnect') {
  window.IntersectionObserver = class {
    #call; #seen = new Set(); root = null; rootMargin = '0px'; thresholds = [0];
    constructor(call) { this.#call = call; }
    observe(part) { this.#seen.add(part); setTimeout(() => { if (!this.#seen.has(part)) return; const box = part.getBoundingClientRect(); this.#call([{ target: part, isIntersecting: true, intersectionRatio: 1, boundingClientRect: box, intersectionRect: box, rootBounds: null, time: performance.now() }], this); }); }
    unobserve(part) { this.#seen.delete(part); }
    disconnect() { this.#seen.clear(); }
    takeRecords() { return []; }
  };
}
