/* ============================================================
   lips.js — puts the detected lip line exactly on the photo's lips
   The face mesh knows roughly where a mouth is. On many portraits its line
   between the lips is a few pixels off, usually too high, and everything built
   on it then cuts into the upper lip: the mouth opens through the lip and the
   teeth are painted on it. The photo itself shows the real line, so trace it.
   ============================================================ */
(function (T) {
  "use strict";
  const PX = 260;                    // mouth width the analysis works at

  /** Straightened, magnified copy of the mouth: corners level, `PX` apart. */
  function strip(img, w, h, L, R) {
    const mw = Math.hypot(R.x - L.x, R.y - L.y), k = PX / mw, ang = Math.atan2(R.y - L.y, R.x - L.x);
    const W = Math.round(PX * 1.1), H = Math.round(PX * 0.9), x0 = (W - PX) / 2, y0 = H / 2;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.translate(x0, y0); g.scale(k, k); g.rotate(-ang); g.translate(-L.x, -L.y);
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, W, H).data, n = W * H, ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    const lum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = d[i * 4], gr = d[i * 4 + 1], b = d[i * 4 + 2];
      ch[0][i] = r; ch[1][i] = gr; ch[2][i] = b; lum[i] = 0.299 * r + 0.587 * gr + 0.114 * b;
    }
    const cs = Math.cos(ang), sn = Math.sin(ang);
    return {
      W, H, lum, ch,
      to: (p) => ({ x: ((p.x - L.x) * cs + (p.y - L.y) * sn) * k + x0, y: (-(p.x - L.x) * sn + (p.y - L.y) * cs) * k + y0 }),
      from: (p) => { const u = (p.x - x0) / k, v = (p.y - y0) / k; return { x: L.x + u * cs - v * sn, y: L.y + u * sn + v * cs }; },
    };
  }

  /** Mean over a small window, so film grain and lip creases do not steer the trace. */
  function smooth(f, W, H, rx, ry) {
    const a = new Float32Array(f.length), o = new Float32Array(f.length);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let s = 0, n = 0;
        for (let q = Math.max(0, x - rx); q <= Math.min(W - 1, x + rx); q++) { s += f[y * W + q]; n++; }
        a[y * W + x] = s / n;
      }
    }
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) {
        let s = 0, n = 0;
        for (let q = Math.max(0, y - ry); q <= Math.min(H - 1, y + ry); q++) { s += a[q * W + x]; n++; }
        o[y * W + x] = s / n;
      }
    }
    return o;
  }

  /** Height of a chain of points at column x. */
  function heightAt(chain, x) {
    if (x <= chain[0].x) return chain[0].y;
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1], b = chain[i];
      if (x <= b.x) return a.y + (b.y - a.y) * (x - a.x) / Math.max(1e-6, b.x - a.x);
    }
    return chain[chain.length - 1].y;
  }

  /**
   * Cheapest smooth path from the left to the right end of `guess`, at most
   * `reach` away from it. score(x, y) is high where the wanted line is.
   */
  function trace(guess, reach, score, pull, calm) {
    const xs = Math.ceil(guess[0].x), xe = Math.floor(guess[guess.length - 1].x), n = xe - xs + 1, m = 2 * reach + 1;
    if (n < 20) return null;
    const cost = new Float32Array(n * m), from = new Int16Array(n * m), base = [];
    for (let i = 0; i < n; i++) {
      const x = xs + i, u = i / (n - 1);
      base.push(Math.round(heightAt(guess, x)));
      const room = reach * Math.min(1, 0.35 + 3 * Math.min(u, 1 - u));          // corners are already well placed
      for (let j = 0; j < m; j++) {
        const off = j - reach;
        let best = 0, at = j;
        if (i) {
          best = 1e9;
          const step = base[i] - base[i - 1];
          for (let d = -2; d <= 2; d++) {
            const p = j + step + d;                                              // same height one column earlier, ±2
            if (p < 0 || p >= m) continue;
            const c = cost[(i - 1) * m + p] + 0.9 * d * d;
            if (c < best) { best = c; at = p; }
          }
        }
        from[i * m + j] = at;
        cost[i * m + j] = best - score(x, base[i] + off) + pull * (off / reach) * (off / reach) + (Math.abs(off) > room ? 1e4 : 0);
      }
    }
    let j = 0;
    for (let q = 1; q < m; q++) if (cost[(n - 1) * m + q] < cost[(n - 1) * m + j]) j = q;
    const off = new Float32Array(n);
    for (let i = n - 1; i >= 0; i--) { off[i] = base[i] + j - reach - heightAt(guess, xs + i); j = from[i * m + j]; }
    /* The mesh has the SHAPE of a mouth right and is only displaced, so the
       correction has to vary slowly along the lip; a wobble is a lip crease. */
    let sum = 0, was = 0;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let q = Math.max(0, i - calm); q <= Math.min(n - 1, i + calm); q++) { const w = calm + 1 - Math.abs(q - i); s += off[q] * w; c += w; }
      const y0 = heightAt(guess, xs + i);
      out[i] = y0 + s / c; sum += score(xs + i, out[i]); was += score(xs + i, y0);
    }
    return { at: (x) => out[Math.max(0, Math.min(n - 1, Math.round(x) - xs))], mean: sum / n, gain: (sum - was) / n };
  }

  /* Lightness and redness, coarsely binned: enough to tell lip from teeth and
     shadow, and unlike RGB it does not care how strongly the mouth is lit. */
  const LB = 16, CB = 20;
  function bins(s) {
    const [r, g, b] = s.ch, o = new Uint16Array(r.length);
    for (let i = 0; i < o.length; i++) {
      const sum = r[i] + g[i] + b[i] + 12;
      const red = (r[i] - g[i]) / sum, l = Math.sqrt(s.lum[i] / 255);          // sqrt: more bins for shadows
      o[i] = Math.min(LB - 1, l * LB | 0) * CB + Math.max(0, Math.min(CB - 1, (red + 0.04) / 0.36 * CB | 0));
    }
    return o;
  }
  /** Smoothed histogram of the pixels `each` visits, as probabilities. */
  function model(each) {
    const h = new Float32Array(LB * CB), o = new Float32Array(LB * CB);
    let n = 0;
    each((bin) => { h[bin]++; n++; });
    if (n < 60) return null;
    let t = 0;
    for (let l = 0; l < LB; l++) {
      for (let c = 0; c < CB; c++) {
        let v = 0;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const a = l + i, b = c + j;
          if (a >= 0 && b >= 0 && a < LB && b < CB) v += h[a * CB + b] * (i || j ? 0.5 : 1);
        }
        o[l * CB + c] = v + n * 0.0015; t += o[l * CB + c];
      }
    }
    for (let i = 0; i < o.length; i++) o[i] /= t;
    return o;
  }

  /**
   * One margin of parted lips: the line that best separates lip-coloured pixels
   * on its one side from teeth and shadow on the other. Looking for an edge
   * instead does not work, a row of teeth is nothing but edges.
   * dir: -1 the lip lies above the line (upper lip), +1 below it.
   */
  function margin(s, bin, guess, outer, far, dir) {
    const { W, H } = s, xa = guess[0].x, xb = guess[guess.length - 1].x, at = (x, y) => bin[y * W + x];
    const between = (p, q, from, to, x0, x1) => (put) => {
      for (let x = Math.ceil(xa + (xb - xa) * x0); x <= xa + (xb - xa) * x1; x++) {
        const u = heightAt(p, x), v = heightAt(q, x);
        let lo = u + (v - u) * from, hi = u + (v - u) * to;
        if (lo > hi) [lo, hi] = [hi, lo];
        for (let y = Math.max(0, Math.ceil(lo)); y <= Math.min(H - 1, hi); y++) put(at(x, y));
      }
    };
    const lip = model(between(guess, outer, 0.35, 0.85, 0.12, 0.88)), inside = model(between(guess, far, 0.12, 0.60, 0.12, 0.88));
    if (!lip || !inside) return null;
    const llr = new Float32Array(lip.length);                  // > 0: more like lip
    for (let i = 0; i < llr.length; i++) llr[i] = Math.max(-2.5, Math.min(2.5, Math.log(lip[i] / inside[i])));
    let apart = 0;                                               // do the two colours differ at all?
    for (let i = 0; i < llr.length; i++) apart += (lip[i] - inside[i]) * llr[i];
    if (apart < 2.5) return null;                               // blurred or tiny photo: the mesh knows better
    const sum = new Float32Array((H + 1) * W);                   // running total down each column
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) sum[(y + 1) * W + x] = sum[y * W + x] + llr[at(x, y)];
    const reach = Math.round(PX * 0.075), win = Math.round(PX * 0.05);
    const run = (x, a, b) => sum[Math.max(0, Math.min(H, b)) * W + x] - sum[Math.max(0, Math.min(H, a)) * W + x];
    const score = (x, y) => {
      const yy = Math.round(y), up = run(x, yy - win, yy), down = run(x, yy, yy + win);
      return (dir < 0 ? up - down : down - up) * 0.5;
    };
    const t = trace(guess, reach, score, 4, Math.round(PX * 0.045));
    return t && t.mean > win * 0.35 ? t : null;
  }

  /**
   * ring: the 20 inner-lip points of rig.fromMesh (0 left corner, 1-9 upper
   * margin, 10 right corner, 11-19 lower margin, right to left); outer: the same
   * for the outer lip border. Returns {ring, mode, shift}; a margin stays where
   * the mesh put it when the photo gives no clear answer.
   */
  function refine(img, w, h, ring, outer) {
    const none = { ring, mode: "mesh", shift: 0 };
    const L = ring[0], R = ring[10];
    if (Math.hypot(R.x - L.x, R.y - L.y) < 8) return none;
    const s = strip(img, w, h, L, R), { W, H } = s, P = ring.map(s.to);
    const top = (r) => r.slice(0, 11), bottom = (r) => [r[0], ...r.slice(11).reverse(), r[10]];
    const upper = top(P), lower = bottom(P);
    let gap = 0;
    for (let i = 1; i < 10; i++) gap = Math.max(gap, heightAt(lower, P[i].x) - P[i].y);
    const out = P.map((p) => ({ x: p.x, y: p.y }));
    const get = (f, x, y) => f[Math.max(0, Math.min(H - 1, Math.round(y))) * W + Math.max(0, Math.min(W - 1, Math.round(x)))];
    let mode = "mesh";

    /* Lips apart: each margin is where lip colour changes to teeth or shadow.
       Whether they ARE apart is not left to the mesh, which shows a slightly
       open mouth as closed: if the colours reveal an opening, there is one. */
    let parted = gap >= PX * 0.12;
    if (outer && gap > PX * 0.025) {
      const O = outer.map(s.to), bin = bins({ ...s, ch: s.ch.map((c) => smooth(c, W, H, 1, 1)), lum: smooth(s.lum, W, H, 1, 1) });
      const a = margin(s, bin, upper, top(O), lower, -1), b = margin(s, bin, lower, bottom(O), upper, 1);
      const open = a && b ? b.at((P[0].x + P[10].x) / 2) - a.at((P[0].x + P[10].x) / 2) : 0;
      if (parted || open > PX * 0.07) {
        parted = true;
        if (a) for (let i = 1; i < 10; i++) out[i].y = a.at(P[i].x);
        if (b) for (let i = 11; i < 20; i++) out[i].y = b.at(P[i].x);
        if (a || b) mode = (a ? "upper " : "") + (b ? "lower " : "") + "margin";
        for (let i = 1; i < 10; i++) if (out[20 - i].y - out[i].y < 1) { out[i].y = P[i].y; out[20 - i].y = P[20 - i].y; }
      }
    }
    if (!parted && gap < PX * 0.06) {                            // in between and unclear: leave it to the mesh
      /* Lips together: one thin line, darker than the lip right above AND right
         below it. Thin matters: a whole upper lip in shadow is dark too. */
      const f = smooth(s.lum, W, H, 3, 1), k = Math.round(PX * 0.022);
      const valley = (x, y) => Math.min(get(f, x, y - k), get(f, x, y + k)) - get(f, x, y);
      const mid = upper.map((p) => ({ x: p.x, y: (p.y + heightAt(lower, p.x)) / 2 }));
      const t = trace(mid, Math.round(PX * 0.05), (x, y) => Math.max(-4, Math.min(24, valley(x, y))), 12, Math.round(PX * 0.12));
      if (t && t.mean > 3 && t.gain > 0) {
        for (let i = 1; i < 20; i++) {
          if (i === 10) continue;
          // sealed lips have no opening; keep a hair's breadth so the ring stays a ring
          out[i].y = t.at(P[i].x) + (i < 10 ? -0.6 : 0.6);
        }
        mode = "seam";
      }
    }
    let shift = 0;
    for (let i = 1; i < 20; i++) shift += Math.abs(out[i].y - P[i].y) / 18;
    return { ring: out.map(s.from), mode, shift: shift / PX };
  }

  T.lips = { refine };
})(window.TAS);
