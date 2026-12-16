/* The DNA (brief: dna-animation-prompt.md), one set of glittering particles on a fixed canvas in <main>:
   in the hero they form a big neon double helix in the right column; as the page scrolls they leave it
   head-first and fall into a two-lane particle stripe that the scroll carries down the page in loops
   around the components. The hero's own canvas holds the flare at the helix's break and the dust.
   Reduced motion: no time-based motion. The [data-dna-pause] button stops and starts it. */
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const main = document.querySelector('main') || document.body;
  const anchor = document.querySelector('[data-dna-anchor]');

  const mkCanvas = (cls, parent, first) => {
    const c = document.createElement('canvas');
    c.className = cls; c.setAttribute('aria-hidden', 'true');
    first ? parent.prepend(c) : parent.append(c);
    return c;
  };
  const bg = mkCanvas('dna-canvas', main, true);
  const hero = anchor ? mkCanvas('dna-hero', anchor) : null;
  const bctx = bg.getContext('2d'), hctx = hero && hero.getContext('2d');
  if (!bctx) return;

  // neon: lime and cyan strands, a magenta rim on the far side, white-hot cores and pulses
  const LIME = [198, 255, 61], CYAN = [25, 240, 255], MAGENTA = [255, 61, 217], WHITE = [244, 255, 240];
  let W = 0, H = 0, hw = 0, hh = 0, dpr = 1, t = 0, last = performance.now(), running = !reduce, raf = 0;
  let mx = 0, my = 0, tmx = 0, tmy = 0, scrollS = scrollY;

  // one soft glow sprite per colour, drawn once, stamped many times
  const sprite = (rgb) => {
    const s = 64, c = document.createElement('canvas'); c.width = c.height = s;
    const g = c.getContext('2d'), r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, `rgba(${rgb},1)`); r.addColorStop(0.18, `rgba(${rgb},.9)`);
    r.addColorStop(0.42, `rgba(${rgb},.22)`); r.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = r; g.fillRect(0, 0, s, s); return c;
  };
  const SP = { a: sprite(LIME), b: sprite(CYAN), w: sprite(WHITE) };
  const mixc = (p, q, k) => p.map((v, i) => Math.round(v + (q[i] - v) * k));
  // the site's own colours: lime and cyan, the blends between them, and white
  const TEAL = [110, 248, 160], SEA = [60, 245, 210], LEAF = [160, 252, 110];
  // ordered across the band: lime on one side, white down the middle, cyan on the other
  const TRAILS = [LIME, LEAF, LIME, LEAF, TEAL, WHITE, WHITE, SEA, CYAN, SEA, CYAN, CYAN].map((c, i, all) => {
    const r = (n) => { const v = Math.sin((i + 1) * 12.9898 * n) * 43758.5453; return v - Math.floor(v); };
    return { c, o: (i / (all.length - 1)) * 2 - 1 + (r(1) - 0.5) * 0.12, w: 1.2 + r(2) * 1.2, ph: (r(3) - 0.5) * 0.5, a: 0.75 + r(4) * 0.25,
             dash: 30 + r(5) * 90, gap: 220 + r(6) * 380, sp: 260 + r(7) * 380 };
  });

  function size() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    bg.width = Math.round(W * dpr); bg.height = Math.round(H * dpr);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (hero) {
      hw = hero.clientWidth; hh = hero.clientHeight;      // the canvas runs past its column, top and bottom
      hero.width = Math.round(hw * dpr); hero.height = Math.round(hh * dpr);
      hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = k => k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k);

  /* ---- the stripe: past the hero the DNA's strands fuse into one neon tube that swings down the page
     in big loops around the components (the client's reference recording). The tube has a fixed
     length; the scroll moves it along a long curving path: a loop around each row of boxes, one row
     around its left side, the next around its right, sliding behind them. */
  let track = null;                                        // [{x, y, s}] every few px, s = length so far
  function rowsOf() {
    const sy = scrollY, boxes = [];
    const pick = '#review .wrap > .app, main section .frame:not(.hero__media), main section .panel';
    for (const el of document.querySelectorAll(pick)) {
      if (el.parentElement.closest('.panel, .frame, .app') || el.closest('#process')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 40) continue;
      boxes.push({ top: r.top + sy, bottom: r.bottom + sy, left: r.left, right: r.right });
    }
    // a pinned section (its content holds still while the page scrolls through it): one tall block,
    // the whole section, so the stripe glides down its side the length of the pin instead of crossing
    // content measured where it happened to sit when the page loaded
    const pin = document.querySelector('#process');
    if (pin) {
      const r = pin.getBoundingClientRect(), wr = (pin.querySelector('.wrap') || pin).getBoundingClientRect();
      boxes.push({ top: r.top + sy + 60, bottom: r.bottom + sy - 60, left: wr.left, right: wr.right, pinned: true });
    }
    boxes.sort((p, q) => p.top - q.top);
    const rows = [];
    for (const b of boxes) {
      const last = rows[rows.length - 1];
      if (last && b.top < last.bottom - 10) {
        last.bottom = Math.max(last.bottom, b.bottom); last.left = Math.min(last.left, b.left); last.right = Math.max(last.right, b.right);
      } else rows.push({ ...b });
    }
    return rows;
  }
  // text that sits straight on the page's ground (not inside a box): the stripe fades out behind it
  let textEls = [];
  const textRange = document.createRange();
  function gatherText() {
    textEls = [...document.querySelectorAll('main :is(h1, h2, h3, p, a.link, .btn-row, .rows li, .hero__kicker), footer :is(h2, h3, p, a)')]
      .filter(el => !el.closest('.ui, .frame, .panel, .app, [data-ui], .dg') && !el.parentElement.closest('.rows li, .btn-row'));
  }
  function build() {
    gatherText();
    const phone = W < 640, out0 = phone ? 8 : 84;          // how far a loop swings past the box
    const pts = [];
    if (anchor) { const r = anchor.getBoundingClientRect(); pts.push({ x: r.left + r.width / 2, y: r.top + scrollY + r.height * 0.55 }); }
    rowsOf().forEach((b, i) => {
      const w = b.right - b.left, h = b.bottom - b.top, L = b.left - out0, R = b.right + out0;
      if (i % 2 === 0) {
        // in over the top from the right, round the left side and under the box, out up the right
        pts.push({ x: b.right - w * 0.25, y: b.top - 90 }, { x: L, y: b.top + h * 0.3 },
                 { x: b.left + w * 0.3, y: b.bottom + 90 }, { x: R, y: b.bottom - h * 0.2 });
      } else {
        pts.push({ x: b.left + w * 0.25, y: b.top - 90 }, { x: R, y: b.top + h * 0.3 },
                 { x: b.right - w * 0.3, y: b.bottom + 90 }, { x: L, y: b.bottom - h * 0.2 });
      }
    });
    if (pts.length < 3) { track = null; return; }
    pts.unshift(pts[0]); pts.push(pts[pts.length - 1]);
    const out = [];
    let sLen = 0, px = null, py = null;
    for (let i = 1; i < pts.length - 2; i++) {
      const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2];
      const steps = Math.max(8, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 4));
      for (let k = 0; k < steps; k++) {
        const u = k / steps, u2 = u * u, u3 = u2 * u;
        const x = 0.5 * (2 * p1.x + (-p0.x + p2.x) * u + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * u2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * u3);
        const y = 0.5 * (2 * p1.y + (-p0.y + p2.y) * u + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * u2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * u3);
        if (px !== null) sLen += Math.hypot(x - px, y - py);
        out.push({ x, y, s: sLen }); px = x; py = y;
      }
    }
    track = out;
    // the pace: for each screen height on the page, how far along the track the stripe's head is.
    // First the raw answer (the first point of the track at or below that height, never moving back),
    // then smoothed over most of a screen, so where the track runs sideways round a corner the stripe
    // keeps an even speed instead of racing ahead
    const y0 = out[0].y, y1 = out[out.length - 1].y, step = 8, raw = [];
    for (let g = y0, i = 0; g <= y1 + step; g += step) {
      while (i < out.length - 1 && out[i].y < g) i++;
      raw.push(out[i].s);
    }
    const win = Math.max(1, Math.round(H * 0.8 / step)), sm = new Array(raw.length);
    let acc = 0;
    const pre = [0]; for (const v of raw) pre.push(acc += v);
    for (let k = 0; k < raw.length; k++) {
      const a = Math.max(0, k - win), b = Math.min(raw.length, k + win + 1);
      sm[k] = (pre[b] - pre[a]) / (b - a);
    }
    // then cap the rate: the head follows that map, but never moves faster than 2x or slower than
    // 0.4x its average speed per pixel scrolled, so it eases through a loop instead of surging
    const rate = (sm[sm.length - 1] - sm[0]) / Math.max(1, sm.length - 1), even = new Array(sm.length);
    even[0] = sm[0];
    const hi_ = rate * 2, lo_ = rate * 0.4;
    // forward: never faster than hi_; backward: start speeding up before a surge rather than after it
    for (let k = 1; k < sm.length; k++) even[k] = Math.min(even[k - 1] + hi_, Math.max(even[k - 1] + lo_, sm[k]));
    for (let k = sm.length - 2; k >= 0; k--) even[k] = Math.max(even[k], even[k + 1] - hi_);
    for (let k = 1; k < sm.length; k++) even[k] = Math.min(even[k - 1] + hi_, Math.max(even[k - 1] + lo_, even[k]));
    pace = { y0, step, sm: even };
  }
  let pace = null;
  // the head's place on the track for a given height on the page
  function headAt(g) {
    const { y0, step, sm } = pace, k = (g - y0) / step;
    if (k <= 0) return sm[0];
    if (k >= sm.length - 1) return sm[sm.length - 1];
    const i = Math.floor(k), f = k - i;
    return sm[i] + (sm[i + 1] - sm[i]) * f;
  }
  // the point on the track at length s (doc coordinates) and its unit normal
  function along(s) {
    let lo = 0, hi = track.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (track[m].s < s) lo = m; else hi = m; }
    const a = track[lo], b = track[hi], f = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    return { x: a.x + dx * f, y: a.y + dy * f, nx: -dy / d, ny: dx / d };
  }

  /* ---- one set of particles: the big DNA in the hero, and the same particles become the stripe ----
     Each particle has a place in the helix (its axis position u, its strand, its jitter) and a place in
     the stripe (v along it, w across it: lime lane on one side, cyan on the other, rungs spread across).
     As the page scrolls, the particles leave the helix head-first, swirl across and fall into the
     stripe, which the scroll then carries down the page in loops around the components. */
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const parts = [], dust = [];
  const LANES = 12;
  const lanes = [];                                        // per lane, its particles in order along the helix
  function makeParts(n, turns) {
    parts.length = 0; dust.length = 0; seed = 7;
    for (let st = 0; st < 2; st++) for (let i = 0; i < n * 6; i++) {
      const local = Math.floor(rnd() * 6);                 // its lane across this strand's thickness
      const lane = st ? 6 + local : local;
      parts.push({ rung: false, st, lane, u: rnd(), ja: (rnd() - 0.5) * 0.02, jr: (local / 5 - 0.5) * 0.12 + (rnd() - 0.5) * 0.01,
                   jl: (rnd() - 0.5) * 3, size: 0.35 + rnd() ** 3 * 1.1, ph: rnd() * 6.28, white: rnd() < 0.2 });
    }
    const rungs = Math.round(turns * 13);
    for (let j = 0; j < rungs; j++) {
      const u0 = (j + 0.5) / rungs;
      for (let i = 0; i < 60; i++) {
        const f = rnd();
        parts.push({ rung: true, u: u0 + (rnd() - 0.5) * 0.01, u0, f, lane: Math.round(f * (LANES - 1)), jx: (rnd() - 0.5) * 2,
                     jl: (rnd() - 0.5) * 4, size: 0.45 + rnd() ** 3 * 1.1, ph: rnd() * 6.28, white: rnd() < 0.25 });
      }
    }
    lanes.length = 0;
    for (let k = 0; k < LANES; k++) lanes.push([]);
    for (const p of parts) if (!p.rung) lanes[p.lane].push(p);   // lines follow a strand; rung particles ride along as sparkles
    for (const l of lanes) l.sort((a, b) => a.u - b.u);
    for (let i = 0; i < 90; i++) dust.push({ x: rnd(), y: rnd(), size: 0.3 + rnd() * 0.9, ph: rnd() * 6.28, sp: 0.2 + rnd() * 0.6 });
  }
  let partsKey = '';
  const twist = s => Math.cos(s * 0.0032 + t * 0.35);   // the band's slow twist, shared by every line
  // can this browser blur on a canvas? (for the soft holes behind text)
  const canBlur = (() => { try { bctx.filter = 'blur(2px)'; const ok = bctx.filter === 'blur(2px)'; bctx.filter = 'none'; return ok; } catch { return false; } })();

  // the stripe's window on the track: its head where the track passes 70% of the screen, a fixed length behind
  function stripeSpan(phone) {
    if (!track) return null;
    const total = track[track.length - 1].s;
    // the head keeps level with the middle of the screen, through the pre-smoothed pace (even speed)
    const head = Math.min(total, Math.max(0, headAt(scrollS + H * 0.5))), len = Math.max(1, Math.min(head, H * (phone ? 1.1 : 1.5)));   // it grows out of the hero, then keeps its length
    return { head, len, width: phone ? 30 : 56 };
  }

  function frame() {
    const phone = W < 640;
    scrollS = lerp(scrollS, scrollY, reduce ? 1 : 0.12);
    mx = lerp(mx, tmx, 0.05); my = lerp(my, tmy, 0.05);
    const spin = t * 0.25;                                // a slow, steady turn; scrolling never spins it faster
    const turns = phone ? 1.4 : 1.7, n = phone ? 160 : 300, dot = phone ? 4 : 5;   // few, long twists over a tall helix
    const key = n + ':' + turns;
    if (key !== partsKey) { makeParts(n, turns); partsKey = key; }

    // the helix, in viewport coordinates: the hero canvas's box
    const hr = hero ? hero.getBoundingClientRect() : { left: W * 0.55, top: 0, width: W * 0.4, height: H };
    const cx = hr.left + hr.width / 2 + mx * 14, cy = hr.top + hr.height / 2 + my * 10;
    const len = hr.height * 0.96, radius = Math.min(phone ? 76 : 180, hr.width * 0.32);
    const tilt = -0.14 + mx * 0.05, cosT = Math.cos(tilt), sinT = Math.sin(tilt);
    const M = ease((scrollS - H * 0.08) / (H * 0.7));    // 0: all helix .. 1: all stripe
    const gap = 0.035;                                    // the break at the centre
    const at = (u, ang, rr, jl) => {
      const along_ = (u - 0.5) * len + jl, x = Math.cos(ang) * rr, z = Math.sin(ang) * rr, persp = 1400 / (1400 - z);
      return { x: cx + (x * cosT - along_ * sinT) * persp, y: cy + (x * sinT + along_ * cosT) * persp, z, persp };
    };
    const span = M > 0.001 ? stripeSpan(phone) : null;

    bctx.clearRect(0, 0, W, H);
    bctx.globalCompositeOperation = 'lighter';
    const draw = (sp, x, y, r, a) => { if (a > 0.004 && x > -20 && x < W + 20 && y > -20 && y < H + 20) { bctx.globalAlpha = a; bctx.drawImage(sp, x - r, y - r, r * 2, r * 2); } };

    // every particle: its place in the helix, its place in the ribbon, and where it is between them.
    // The change runs as one wave along the helix (head end first), so neighbours stay neighbours and the
    // whole structure bends, unwinds and stretches into the ribbon instead of breaking up
    const tail = span ? span.head - span.len : 0;
    for (const p of parts) {
      let hx, hy, hz, hp;
      if (p.rung) {
        const ang = p.u0 * turns * Math.PI * 2 + spin;
        const A = at(p.u0, ang, radius, p.jl), B = at(p.u0, ang + Math.PI, radius, p.jl);
        hx = A.x + (B.x - A.x) * p.f + p.jx; hy = A.y + (B.y - A.y) * p.f; hz = A.z + (B.z - A.z) * p.f; hp = (A.persp + B.persp) / 2;
      } else {
        const q = at(p.u, p.u * turns * Math.PI * 2 + spin + p.st * Math.PI + p.ja, radius * (1 + p.jr), p.jl);
        hx = q.x; hy = q.y; hz = q.z; hp = q.persp;
      }
      const d = Math.abs(p.u - 0.5);
      // the break at the centre: its scattered particles drift back into the strands gently as you start to scroll
      if (d < gap) { const b = 1 - d / gap, f = b * b * 60 * (1 - ease(M / 0.3)); hx += Math.cos(p.ph) * f; hy += Math.sin(p.ph) * f; }
      const front = (hz / radius + 1) / 2;
      p.tw = 0.6 + 0.4 * Math.sin(t * 3.4 + p.ph);
      p.taper = Math.max(0, Math.min(1, Math.sin(Math.PI * p.u) * 2.4));
      p.a0 = (p.rung ? 0.55 + front * 0.45 : 0.25 + front * 0.75) * p.tw * p.taper;
      p.r0 = dot * p.size * hp * (0.7 + front * 0.5);
      const m = span ? ease((M - (1 - p.u) * 0.35) / 0.65) : 0;
      p.m = m;
      if (m <= 0) { p.x = hx; p.y = hy; continue; }
      const sPos = Math.max(0, tail + p.u * span.len);
      const q = along(sPos);
      const lat = (p.lane / (LANES - 1) * 2 - 1) * span.width / 2 * twist(sPos);
      const rx = q.x + q.nx * lat, ry = q.y - scrollS + q.ny * lat;
      p.x = hx + (rx - hx) * m; p.y = hy + (ry - hy) * m;
    }
    // the lanes become lines: neighbours along a lane are joined once the shape has started to stretch,
    // and only where they sit close together, so the lines grow out of the particles themselves
    bctx.lineCap = 'round';
    const laneCol = k => k <= 4 ? LIME : k >= 7 ? CYAN : WHITE;
    for (let k = 0; k < LANES; k++) {
      const l = lanes[k], col = laneCol(k);
      const segs = [[], [], [], []];
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1], b = l[i];
        const mm = Math.min(a.m, b.m);
        if (mm < 0.12) continue;
        const dx = b.x - a.x, dy = b.y - a.y, sl = Math.hypot(dx, dy);
        const join = ease((mm - 0.12) / 0.5) * Math.max(0, Math.min(1, 1 - (sl - 10) / 24));
        const al = join * Math.min(a.taper + 0.4, 1) * Math.min(b.taper + 0.4, 1);
        if (al < 0.05) continue;
        segs[Math.min(3, Math.floor(al * 4))].push(a.x, a.y, b.x, b.y);
      }
      segs.forEach((sg, i) => {
        if (!sg.length) return;
        const al = (i + 0.5) / 4;
        bctx.beginPath();
        for (let j = 0; j < sg.length; j += 4) { bctx.moveTo(sg[j], sg[j + 1]); bctx.lineTo(sg[j + 2], sg[j + 3]); }
        bctx.globalAlpha = 1;
        bctx.strokeStyle = `rgba(${col},${al * 0.16})`; bctx.lineWidth = 5; bctx.stroke();
        bctx.strokeStyle = `rgba(${col},${al * 0.9})`; bctx.lineWidth = 1.4; bctx.stroke();
      });
      // pulses of light running along each finished lane
      for (let j = 0; j < 2; j++) {
        const p = l[Math.floor(((t * 0.16 + k * 0.137 + j * 0.5) % 1) * (l.length - 1))];
        if (p && p.m > 0.6) draw(SP.w, p.x, p.y, 7, 0.8 * ease((p.m - 0.6) / 0.4));
      }
    }
    // the particles themselves stay, shrinking from glowing dots to sparkles on the lines
    for (const p of parts) {
      const m = p.m;
      const key = p.white ? 'w' : (p.rung ? (p.f < 0.5 ? 'a' : 'b') : (p.st ? 'b' : 'a'));
      const keyR = p.white ? 'w' : (p.lane <= 4 ? 'a' : p.lane >= 7 ? 'b' : 'w');
      draw(SP[m > 0.5 ? keyR : key], p.x, p.y, p.r0 * (1 - 0.65 * m), lerp(p.a0, 0.55 * p.tw, m));
    }
    bctx.globalAlpha = 1;

    // fade the stripe out behind text, with a soft edge, so every word stays clean
    bctx.globalCompositeOperation = 'destination-out';
    if (canBlur) bctx.filter = 'blur(18px)';
    for (const el of textEls) {
      textRange.selectNodeContents(el);
      const r = textRange.getBoundingClientRect();
      if (!r.width || r.bottom < -30 || r.top > H + 30) continue;
      if (canBlur) {                                       // a soft, blurred hole: no hard edges
        bctx.globalAlpha = 1;
        bctx.fillRect(r.left - 14, r.top - 10, r.width + 28, r.height + 20);
      } else for (const [pad, a] of [[30, 0.18], [22, 0.25], [14, 0.4], [6, 0.9]]) {
        bctx.globalAlpha = a;
        bctx.fillRect(r.left - pad, r.top - pad, r.width + pad * 2, r.height + pad * 2);
      }
    }
    bctx.filter = 'none';
    bctx.globalAlpha = 1; bctx.globalCompositeOperation = 'source-over';

    // the hero's own canvas: the flare at the break and the dust around the helix, fading as it leaves
    if (hctx && hw && hh) {
      hctx.clearRect(0, 0, hw, hh);
      const k = 1 - ease(M * 1.8);                         // the flare and dust go early, with the first particles
      if (k > 0.01) {
        hctx.globalCompositeOperation = 'lighter';
        for (const d0 of dust) {
          const x = d0.x * hw, y = ((d0.y * hh - t * 8 * d0.sp) % hh + hh) % hh, r = d0.size * 2.2;
          hctx.globalAlpha = (0.15 + 0.25 * (Math.sin(t * 1.5 + d0.ph) + 1) / 2) * k;
          hctx.drawImage(SP.w, x - r, y - r, r * 2, r * 2);
        }
        const mxp = hw / 2 + mx * 14, myp = hh / 2 + my * 10, fr = radius * 1.1 * (0.8 + 0.2 * Math.sin(t * 2.2));
        const g = hctx.createRadialGradient(mxp, myp, 0, mxp, myp, fr);
        g.addColorStop(0, `rgba(${WHITE},${0.9 * k})`); g.addColorStop(0.08, `rgba(${CYAN},${0.55 * k})`);
        g.addColorStop(0.35, `rgba(${LIME},${0.12 * k})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        hctx.globalAlpha = 1; hctx.fillStyle = g; hctx.fillRect(mxp - fr, myp - fr, fr * 2, fr * 2);
        hctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (running) t += dt;
    frame();
    raf = running || Math.abs(scrollS - scrollY) > 0.5 ? requestAnimationFrame(loop) : 0;
  }
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } };

  size(); build(); frame();
  addEventListener('resize', () => { size(); build(); frame(); kick(); });
  // the page settles (fonts, pictures, moments): measure the components again
  addEventListener('load', () => { build(); kick(); });
  if ('ResizeObserver' in window) new ResizeObserver(() => { build(); kick(); }).observe(main);
  if (hero && 'ResizeObserver' in window) new ResizeObserver(() => { size(); frame(); }).observe(anchor);
  addEventListener('scroll', () => reduce ? frame() : kick(), { passive: true });
  addEventListener('pointermove', e => { if (reduce) return; tmx = e.clientX / W - 0.5; tmy = e.clientY / H - 0.5; kick(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else kick(); });

  const btn = document.querySelector('[data-dna-pause]');
  if (btn) {
    if (reduce) btn.hidden = true;
    btn.addEventListener('click', () => {
      running = !running;
      btn.setAttribute('aria-pressed', String(!running));
      btn.setAttribute('aria-label', running ? 'Pause animation' : 'Play animation');
      kick();
    });
  }
  if (running) kick();
})();
