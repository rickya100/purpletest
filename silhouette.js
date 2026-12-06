// Turns Mirage's rough outline into a clean, symmetrical bottle or can silhouette.
// Works in Mirage's 0..1000 coordinates. aspect = image height / image width, so widths
// and heights are compared in real proportions.
(function (root) {
  const ROWS = 120;

  // Left and right edge of the polygon on each scan row (outer extent).
  function scanRows(mask, y0, y1) {
    const n = mask.length / 2, rows = [];
    for (let r = 0; r < ROWS; r++) {
      const y = y0 + (r + 0.5) * (y1 - y0) / ROWS;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) {
        const ax = mask[2 * i], ay = mask[2 * i + 1];
        const bx = mask[2 * ((i + 1) % n)], by = mask[2 * ((i + 1) % n) + 1];
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          const x = ax + (y - ay) * (bx - ax) / (by - ay);
          if (x < lo) lo = x;
          if (x > hi) hi = x;
        }
      }
      rows.push(lo < hi ? [lo, hi] : null);
    }
    return rows;
  }

  function median(a) { const s = a.slice().sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; }

  function medianFilter(a, k) {
    return a.map((_, i) => median(a.slice(Math.max(0, i - k), Math.min(a.length, i + k + 1)).filter(v => v > 0)));
  }
  function meanFilter(a, k) {
    return a.map((_, i) => { const w = a.slice(Math.max(0, i - k), Math.min(a.length, i + k + 1)); return w.reduce((s, v) => s + v, 0) / w.length; });
  }

  // Returns {mask, profile} or null. profile = {y0, y1, axisA, axisB, hw[]} for smoothing over time.
  function build(mask, bbox, aspect) {
    if (!mask || mask.length < 12) return null;
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < mask.length; i += 2) { y0 = Math.min(y0, mask[i]); y1 = Math.max(y1, mask[i]); }
    if (y1 - y0 < 20) return null;
    const rows = scanRows(mask, y0, y1);

    // Centre axis: straight line fitted through row centres of the widest (body) rows, so slight tilt is allowed.
    const widths = rows.map(r => r ? r[1] - r[0] : 0);
    const maxW = Math.max(...widths);
    const body = [];
    rows.forEach((r, i) => { if (r && widths[i] > 0.75 * maxW) body.push([i, (r[0] + r[1]) / 2]); });
    if (body.length < 5) return null;
    const mi = body.reduce((s, p) => s + p[0], 0) / body.length, mc = body.reduce((s, p) => s + p[1], 0) / body.length;
    let num = 0, den = 0;
    for (const [i, c] of body) { num += (i - mi) * (c - mc); den += (i - mi) ** 2; }
    let axisB = den ? num / den : 0;
    axisB = Math.max(-1.2, Math.min(1.2, axisB));       // tilt limit, in x per row
    const axisA = mc - axisB * mi;
    const axis = i => axisA + axisB * i;

    // Half-width per row: the narrower side, so a blob on one side is ignored.
    let hw = rows.map((r, i) => r ? Math.max(0, Math.min(axis(i) - r[0], r[1] - axis(i))) : 0);
    hw = meanFilter(medianFilter(hw, 4), 2);

    // Shoulder: first row (from the top) that reaches 92% of the body width.
    const bodyHW = median(hw.filter((v, i) => widths[i] > 0.75 * maxW));
    let shoulder = hw.findIndex(v => v >= 0.92 * bodyHW);
    if (shoulder < 0) shoulder = Math.floor(ROWS * 0.4);

    // Straight sides from the shoulder down; above it the bottle may only narrow going up.
    for (let i = shoulder; i < ROWS; i++) hw[i] = bodyHW;
    for (let i = shoulder - 1; i >= 0; i--) hw[i] = Math.min(hw[i], hw[i + 1]);
    // Necks and caps are at least a fifth of the body width, never zero mid-bottle.
    let top = hw.findIndex(v => v > 0.05 * bodyHW);
    if (top < 0) top = 0;
    for (let i = top; i < shoulder; i++) hw[i] = Math.max(hw[i], 0.2 * bodyHW);
    hw = meanFilter(hw, 1);

    return { profile: { y0, y1, axisA, axisB, hw, top }, mask: toMask({ y0, y1, axisA, axisB, hw, top }, aspect) };
  }

  function toMask(p, aspect) {
    const { y0, y1, axisA, axisB, hw, top } = p;
    const rowY = i => y0 + (i + 0.5) * (y1 - y0) / ROWS;
    const left = [], right = [];
    const yTop = y0 + top * (y1 - y0) / ROWS;
    const capR = hw[top] * 0.25;                         // slightly rounded cap corners
    left.push([axisA + axisB * top - hw[top] + capR, yTop]);
    right.push([axisA + axisB * top + hw[top] - capR, yTop]);
    for (let i = top; i < ROWS; i++) {
      const c = axisA + axisB * i;
      left.push([c - hw[i], rowY(i)]);
      right.push([c + hw[i], rowY(i)]);
    }
    // Rounded base: pull the bottom corners in a little.
    const last = ROWS - 1, c = axisA + axisB * last, r = hw[last];
    const lift = Math.min((y1 - y0) * 0.02, r * 0.12 / Math.max(0.2, aspect || 1));
    left.push([c - r * 0.94, y1 - lift * 0.3], [c - r * 0.8, y1]);
    right.push([c + r * 0.94, y1 - lift * 0.3], [c + r * 0.8, y1]);
    const pts = left.concat(right.reverse());
    const out = [];
    for (const [x, y] of pts) out.push(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
    return out;
  }

  // Blend a new profile into the previous one (live mode) so the outline doesn't jitter.
  function blend(prev, next, k) {
    if (!prev) return next;
    const lerp = (a, b) => a + (b - a) * k;
    return {
      y0: lerp(prev.y0, next.y0), y1: lerp(prev.y1, next.y1),
      axisA: lerp(prev.axisA, next.axisA), axisB: lerp(prev.axisB, next.axisB),
      hw: next.hw.map((v, i) => lerp(prev.hw[i], v)),
      top: Math.round(lerp(prev.top, next.top))
    };
  }

  const api = { build, blend, toMask };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Silhouette = api;
})(typeof self !== 'undefined' ? self : this);
