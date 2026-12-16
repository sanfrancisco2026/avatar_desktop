/* ============================================================
   matte.js — cuts the person out of the photo
   The person detector works on a 256-pixel picture, so its outline is blocky
   and ignores hair. Three steps make a usable cut-out of it: keep only the
   person the avatar uses, pull the outline onto the photo's own edges (guided
   filter, He et al. 2010), and take the old background's colour out of the
   half-transparent rim.
   ============================================================ */
(function (T) {
  "use strict";
  const { clamp, smoothstep } = T.dsp;
  const MAX = 1400;                                  // longest side of the cut-out

  /** Mean over a (2r+1)² window, independent of r. */
  function box(f, w, h, r) {
    const a = new Float32Array(f.length), o = new Float32Array(f.length);
    for (let y = 0; y < h; y++) {
      let s = 0, n = 0;
      for (let x = 0; x < Math.min(r, w); x++) { s += f[y * w + x]; n++; }
      for (let x = 0; x < w; x++) {
        if (x + r < w) { s += f[y * w + x + r]; n++; }
        if (x - r - 1 >= 0) { s -= f[y * w + x - r - 1]; n--; }
        a[y * w + x] = s / n;
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let y = 0; y < Math.min(r, h); y++) { s += a[y * w + x]; n++; }
      for (let y = 0; y < h; y++) {
        if (y + r < h) { s += a[(y + r) * w + x]; n++; }
        if (y - r - 1 >= 0) { s -= a[(y - r - 1) * w + x]; n--; }
        o[y * w + x] = s / n;
      }
    }
    return o;
  }

  function resize(f, w, h, W, H) {
    if (w === W && h === H) return Float32Array.from(f);
    const o = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      const v = clamp((y + 0.5) * h / H - 0.5, 0, h - 1), y0 = v | 0, y1 = Math.min(h - 1, y0 + 1), fy = v - y0;
      for (let x = 0; x < W; x++) {
        const u = clamp((x + 0.5) * w / W - 0.5, 0, w - 1), x0 = u | 0, x1 = Math.min(w - 1, x0 + 1), fx = u - x0;
        o[y * W + x] = (f[y0 * w + x0] * (1 - fx) + f[y0 * w + x1] * fx) * (1 - fy)
                     + (f[y1 * w + x0] * (1 - fx) + f[y1 * w + x1] * fx) * fy;
      }
    }
    return o;
  }

  /** Remove everybody (and everything) that is not connected to the person at (sx, sy). */
  function onlyPerson(p, w, h, sx, sy) {
    const seen = new Uint8Array(w * h), todo = [];
    const add = (x, y) => { const i = y * w + x; if (x >= 0 && y >= 0 && x < w && y < h && !seen[i] && p[i] > 0.4) { seen[i] = 1; todo.push(i); } };
    for (let r = 0; r < 12 && !todo.length; r++) for (let d = -r; d <= r; d++) { add(sx + d, sy + r); add(sx + d, sy - r); add(sx + r, sy + d); add(sx - r, sy + d); }
    if (!todo.length) return p;
    while (todo.length) { const i = todo.pop(), x = i % w, y = (i / w) | 0; add(x + 1, y); add(x - 1, y); add(x, y + 1); add(x, y - 1); }
    const near = box(Float32Array.from(seen), w, h, 5);                  // keep its own soft rim
    return p.map((v, i) => (near[i] > 0 ? v : 0));
  }

  const pixels = (img, w, h) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, w, h);
    return { c, g, d: g.getImageData(0, 0, w, h) };
  };

  /** Reject solid rectangles and empty mattes. Used only to validate a
      cutout, never as the decision to skip segmentation on an upload. */
  function hasAlpha(img) {
    const { d } = pixels(img, 64, 64);
    let clear = 0, solid = 0;
    for (let i = 3; i < d.data.length; i += 4) {
      if (d.data[i] < 8) clear++;
      if (d.data[i] > 180) solid++;
    }
    return clear > 12 && solid > 80;
  }

  /**
   * person: {data 0..1, w, h} from the detector; at: the face, as fractions.
   * Returns a canvas with the person on a transparent background.
   */
  function cut(img, person, at) {
    const nw = img.naturalWidth || img.width, nh = img.naturalHeight || img.height, k = Math.min(1, MAX / Math.max(nw, nh));
    const W = Math.round(nw * k), H = Math.round(nh * k);
    // the outline is refined at a moderate size, then applied at full size
    const q = Math.min(1, 560 / Math.max(W, H)), w = Math.round(W * q), h = Math.round(H * q), n = w * h;
    const ps = Math.min(1, 256 / Math.max(person.w, person.h)), pw = Math.round(person.w * ps), ph = Math.round(person.h * ps);
    let p = resize(person.data, person.w, person.h, pw, ph);
    p = resize(onlyPerson(p, pw, ph, Math.round(at.x * pw), Math.round(at.y * ph)), pw, ph, w, h);
    const px = pixels(img, w, h).d.data, I = [0, 1, 2].map((c) => { const f = new Float32Array(n); for (let i = 0; i < n; i++) f[i] = px[i * 4 + c] / 255; return f; });
    const r = Math.max(3, Math.round(Math.max(w, h) / 256 * 3)), eps = 4e-4, mul = (a, b) => a.map((v, i) => v * b[i]);
    const mI = I.map((c) => box(c, w, h, r)), mp = box(p, w, h, r), mIp = I.map((c) => box(mul(c, p), w, h, r));
    const pair = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => box(mul(I[a], I[b]), w, h, r));
    const A = [0, 1, 2].map(() => new Float32Array(n)), B = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const m0 = mI[0][i], m1 = mI[1][i], m2 = mI[2][i];
      const a = pair[0][i] - m0 * m0 + eps, b = pair[1][i] - m0 * m1, c = pair[2][i] - m0 * m2;
      const d = pair[3][i] - m1 * m1 + eps, e = pair[4][i] - m1 * m2, f = pair[5][i] - m2 * m2 + eps;
      const v0 = mIp[0][i] - m0 * mp[i], v1 = mIp[1][i] - m1 * mp[i], v2 = mIp[2][i] - m2 * mp[i];
      const c0 = d * f - e * e, c1 = c * e - b * f, c2 = b * e - c * d, det = a * c0 + b * c1 + c * c2 || 1e-12;
      A[0][i] = (c0 * v0 + c1 * v1 + c2 * v2) / det;
      A[1][i] = (c1 * v0 + (a * f - c * c) * v1 + (b * c - a * e) * v2) / det;
      A[2][i] = (c2 * v0 + (b * c - a * e) * v1 + (a * d - b * b) * v2) / det;
      B[i] = mp[i] - A[0][i] * m0 - A[1][i] * m1 - A[2][i] * m2;
    }
    const up = (f) => resize(box(f, w, h, r), w, h, W, H), A2 = A.map(up), B2 = up(B), rough = resize(p, w, h, W, H);
    const { c, g, d } = pixels(img, W, H), D = d.data, N = W * H, alpha = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const v = (A2[0][i] * D[i * 4] + A2[1][i] * D[i * 4 + 1] + A2[2][i] * D[i * 4 + 2]) / 255 + B2[i];
      // certain areas stay certain: a shirt in the background's colour must not turn into a hole
      alpha[i] = rough[i] > 0.97 ? Math.max(smoothstep(0.12, 0.88, v), smoothstep(0.97, 0.995, rough[i])) : rough[i] < 0.02 ? 0 : smoothstep(0.12, 0.88, v);
    }
    // the rim still holds the old background's colour: take the nearest solid colour instead
    const R = Math.max(3, Math.round(Math.max(W, H) / 120)), solid = alpha.map((v) => (v > 0.96 ? 1 : 0)), den = box(solid, W, H, R);
    for (let ch = 0; ch < 3; ch++) {
      const f = new Float32Array(N);
      for (let i = 0; i < N; i++) f[i] = D[i * 4 + ch] * solid[i];
      const s = box(f, W, H, R);
      for (let i = 0; i < N; i++) if (!solid[i] && alpha[i] > 0 && den[i] > 0.004) D[i * 4 + ch] += (s[i] / den[i] - D[i * 4 + ch]) * Math.min(1, (1 - alpha[i]) * 1.4);
    }
    // Intersect with the original alpha. A pre-existing hole or wispy
    // edge can never turn opaque when the person mask is applied.
    for (let i = 0; i < N; i++) D[i * 4 + 3] = Math.round(alpha[i] * D[i * 4 + 3]);
    g.putImageData(d, 0, 0);
    return c;
  }

  T.matte = { cut, hasAlpha };
})(window.TAS);
