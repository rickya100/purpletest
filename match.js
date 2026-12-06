// Decides which Mirage objects are Smirnoff products and which format they are.
// Edit BRANDS to add products: each brand lists its formats, and the first whose keywords appear on the label wins.
(function (root) {
  // Brands to look for. Each has its own formats; the first format whose keywords appear on the label wins.
  // Greenall's is a TEST brand so the prototype can be tried without a Smirnoff bottle: delete it before any real use.
  const BRANDS = [
    {
      name: 'Smirnoff', key: 'SMIRNOFF', fragments: /MIRN|IRNOF|SMIRN/,
      formats: [
        { id: 'ice',     name: 'Smirnoff Ice',         keywords: ['ICE', 'ORIGINAL'] },
        { id: 'seltzer', name: 'Smirnoff Seltzer',     keywords: ['SELTZER', 'SPARKLING'] },
        { id: 'mixed',   name: 'Smirnoff mixed drink', keywords: ['COLA', 'LEMONADE', 'TONIC', 'GINGER', 'LIME', 'MIXED', 'SPRITZ', 'CRUSH', 'PREMIX'] },
        { id: 'flavour', name: 'Smirnoff flavoured',   keywords: ['RASPBERRY', 'MANGO', 'PASSION', 'BERRY', 'APPLE', 'WATERMELON', 'VANILLA', 'ORANGE', 'CITRUS'] },
        { id: 'vodka',   name: 'Smirnoff vodka',       keywords: ['VODKA', 'LITER', 'LITRE', 'TRIPLE', 'DISTILLED', 'RED', 'BLACK', 'BLUE', '21', '70CL', '35CL', '1L'] }
      ]
    },
    {
      name: "Greenall's", key: 'GREENALLS', test: true, fragments: /GREENAL|REENALL|EENALLS/,
      formats: [
        { id: 'gin-tonic', name: "Greenall's gin and tonic", keywords: ['TONIC', 'CAN', 'MIXED', 'PREMIX'] },
        { id: 'gin-flav',  name: "Greenall's flavoured gin", keywords: ['BLOOD', 'ORANGE', 'BLACKBERRY', 'BERRY', 'WILD', 'SICILIAN', 'LEMON', 'PEACH', 'RHUBARB', 'PINK', 'SLOE', 'ELDERFLOWER'] },
        { id: 'gin',       name: "Greenall's gin",           keywords: ['GIN', 'LONDON', 'DRY', 'ORIGINAL', 'DISTILLED', '1761', 'BOTANICAL'] }
      ]
    }
  ];

  // Object names Mirage uses for drinks containers. Caps, labels and logos are parts, not containers.
  const CONTAINER = /\b(bottle|bottles|can|cans|tin|beverage|drink|soda|beer|alcopop|container|flask|jar)\b/i;
  const PART = /\b(cap|lid|label|logo|text|barcode|sticker)\b/i;

  function clean(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  function lev(a, b) {
    const m = a.length, n = b.length;
    const d = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++)
      for (let j = 1; j <= n; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }

  // OCR on a 22 MB model is noisy ("GMIRNOFF", "LMIRNOR", "Smirnet"), so match loosely.
  function brandScore(str, brand) {
    const s = clean(str), key = brand.key;
    if (s.length < 5) return 0;
    if (brand.fragments.test(s)) return 1;
    let best = 99;
    for (let len = key.length - 2; len <= key.length + 2; len++)
      for (let i = 0; i + len <= Math.max(s.length, len); i++)
        best = Math.min(best, lev(s.slice(i, i + len), key));
    return best <= 2 ? 1 : best === 3 ? 0.6 : 0;
  }

  function centre(b) { return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
  function inside(pt, b, pad) {
    const w = b[2] - b[0], h = b[3] - b[1];
    return pt[0] >= b[0] - w * pad && pt[0] <= b[2] + w * pad && pt[1] >= b[1] - h * pad && pt[1] <= b[3] + h * pad;
  }
  function area(b) { return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]); }

  function classify(texts, brand) {
    const tokens = texts.map(t => clean(t.string)).filter(Boolean);
    const joined = ' ' + tokens.join(' ') + ' ';
    const hit = (k) => {
      if (joined.includes(' ' + k + ' ') || (k.length >= 4 && joined.includes(k))) return true;
      if (k.length < 5) return false;
      // Tolerate one misread or a dropped last letter: "ORIOINAL", "ORIGINA".
      return tokens.some(t => t.length >= k.length - 1 && lev(t.slice(0, k.length), k) <= 1);
    };
    for (const f of brand.formats)
      for (const k of f.keywords)
        if (hit(k)) return f;
    return null;
  }

  function shape(obj) {
    const n = (obj && obj.name || '').toLowerCase();
    if (/\bcan|tin\b/.test(n)) return 'can';
    if (/bottle/.test(n)) return 'bottle';
    if (!obj) return 'pack';
    const b = obj.bbox, ratio = (b[3] - b[1]) / Math.max(1, b[2] - b[0]);
    return ratio < 2 ? 'can' : 'bottle';
  }

  // Returns [{object, mask, bbox, format, shape, confidence, brandText}]
  function findProducts(data) {
    const objects = (data && data.objects) || [];
    const texts = (data && data.text) || [];
    const brandHits = [];
    for (const t of texts)
      for (const b of BRANDS)
        if (brandScore(t.string, b) > 0) { brandHits.push({ hit: t, brand: b }); break; }
    if (!brandHits.length) return [];

    const containers = objects.filter(o => CONTAINER.test(o.name) && !PART.test(o.name) && o.bbox);
    const results = [];
    const used = new Set();

    for (const { hit, brand } of brandHits) {
      const c = centre(hit.bbox);
      let owner = containers
        .filter(o => inside(c, o.bbox, 0.08))
        .sort((a, b) => area(a.bbox) - area(b.bbox))[0];
      // No container found: fall back to the label or logo the brand text sits on.
      if (!owner) owner = objects
        .filter(o => o.bbox && /label|logo/i.test(o.name) && inside(c, o.bbox, 0.05))
        .sort((a, b) => area(b.bbox) - area(a.bbox))[0];
      if (!owner || used.has(owner)) continue;
      used.add(owner);
      const own = texts.filter(t => t.bbox && inside(centre(t.bbox), owner.bbox, 0.05));
      const fmt = classify(own, brand);
      results.push({
        object: owner,
        bbox: owner.bbox,
        mask: owner.mask && owner.mask.length >= 6 ? owner.mask : boxPoly(owner.bbox),
        brand: brand.name,
        test: !!brand.test,
        format: fmt ? fmt.name : brand.name,
        formatId: fmt ? fmt.id : 'unknown',
        shape: shape(owner),
        confidence: Math.round(Math.min(1, (owner.score || 0.5) * 0.5 + (hit.score || 0.5) * 0.6) * 100),
        brandText: hit.string
      });
    }
    return results;
  }

  function boxPoly(b) { return [b[0], b[1], b[2], b[1], b[2], b[3], b[0], b[3]]; }

  const api = { findProducts, brandScore, BRANDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SmirnoffMatch = api;
})(typeof self !== 'undefined' ? self : this);
