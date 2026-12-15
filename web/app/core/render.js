/* ============================================================
   render.js — GPU mesh warp + 2D mouth-interior compositing
   The photo is warped on an offscreen WebGL canvas, then composited
   onto the visible 2D canvas together with the mouth cavity, teeth
   and tongue that a pure warp can never produce.
   ============================================================ */
window.TAS = window.TAS || {};
(function (T) {
  "use strict";
  const { clamp, smoothstep } = T.dsp;
  /* Mesh density: displacement is computed per vertex and interpolated across
     each triangle, so the head/background boundary can only be as smooth as the
     grid. At 84x84 a cell spans ~7 px and the moving edge shows as a polyline.
     140x140 puts ~4 vertices across the mask feather, which resolves it.
     Supersampling then removes what aliasing remains along that edge. */
  /* 200 cells ≈ 3.0 px per cell on a 608 px portrait: the mask weight is
     evaluated PER VERTEX, so the silhouette can only be as smooth as the
     cell size — 140 and then 160 still left visible staircase steps on the
     moving head/neck edge against a contrasting background (user, twice).
     SS raised 2 → 3 with it: the warp renders at 3× and averages down, so
     what sub-cell shear remains is antialiased away in the downsample. */
  const COLS = 200, ROWS = 200;
  const SS = 3;

  /**
   * Rigid transform inside a soft ellipse mask (head or torso region), with
   * optional anisotropic scaling in the face frame so yaw/pitch can be
   * suggested by foreshortening rather than by sliding the whole head.
   */
  function region(x, y, r, out) {
    let m;
    if (r.mask) {
      /* Pixel-accurate head+hair coverage: every hair pixel travels with the
         skull regardless of silhouette, which an ellipse can never do. The
         threshold is applied here rather than baked into the mask so the
         size slider can dilate or erode it without re-segmenting. */
      const mk = r.mask;
      const u = (x / mk.iw) * mk.w, v = (y / mk.ih) * mk.h;
      const x0 = Math.floor(u), y0 = Math.floor(v);
      if (x0 < -1 || y0 < -1 || x0 > mk.w || y0 > mk.h) { out[0] = x; out[1] = y; return; }
      const cx0 = x0 < 0 ? 0 : x0 >= mk.w ? mk.w - 1 : x0;
      const cy0 = y0 < 0 ? 0 : y0 >= mk.h ? mk.h - 1 : y0;
      const cx1 = cx0 + 1 >= mk.w ? mk.w - 1 : cx0 + 1;
      const cy1 = cy0 + 1 >= mk.h ? mk.h - 1 : cy0 + 1;
      const fx = u - x0 < 0 ? 0 : u - x0 > 1 ? 1 : u - x0;
      const fy = v - y0 < 0 ? 0 : v - y0 > 1 ? 1 : v - y0;
      const d = mk.data;
      const top = d[cy0 * mk.w + cx0] * (1 - fx) + d[cy0 * mk.w + cx1] * fx;
      const bot = d[cy1 * mk.w + cx0] * (1 - fx) + d[cy1 * mk.w + cx1] * fx;
      const b = top * (1 - fy) + bot * fy;
      // a wide band keeps the weight ramp gradual across several mesh cells,
      // which is what stops the moving boundary reading as a hard jagged line
      // (widened 0.30 → 0.36 with the finer grid: ~6 vertices now span the
      // ramp, so the moving silhouette blends instead of stepping)
      const thr = r.maskThr === undefined ? 0.55 : r.maskThr;
      // ±0.36 → ±0.44 (user screenshot still showed steps at the jawline):
      // a longer ramp crosses more mesh cells, so the displacement falls off
      // over ~8 vertices instead of kinking
      m = smoothstep(thr - 0.44, thr + 0.44, b);
    } else {
      const ex = (x - r.cx) / r.rx, ey = (y - r.cy) / r.ry;
      // core: rigid out to here (a head is a solid object); edge: blend ends here
      const core = r.core === undefined ? 0.85 : r.core;
      const edge = r.edge === undefined ? 1.55 : r.edge;
      m = 1 - smoothstep(core, edge, ex * ex + ey * ey);
    }
    if (m <= 0.001) { out[0] = x; out[1] = y; return; }
    let px = x - r.cx, py = y - r.cy;
    if (r.sx !== undefined && (r.sx !== 1 || r.sy !== 1)) {
      // project onto the face axes, squash, project back — all weighted by mask
      const u = px * r.axx + py * r.axy;          // across the face
      const v = px * r.dxx + py * r.dxy;          // down the face
      const su = u * (1 + (r.sx - 1) * m);
      const sv = v * (1 + (r.sy - 1) * m);
      px = su * r.axx + sv * r.dxx;
      py = su * r.axy + sv * r.dxy;
    }
    const a = r.ang * m, c = Math.cos(a), s = Math.sin(a);
    const sc = 1 + (r.scale - 1) * m;
    out[0] = r.cx + (px * c - py * s) * sc + r.tx * m;
    out[1] = r.cy + (px * s + py * c) * sc + r.ty * m;
  }

  /** Displacement shared by the mesh and by any single point we need warped. */
  function displace(x, y, cps, jaw, head, out, torso) {
    for (let j = 0; j < cps.length; j++) {
      const cp = cps[j];
      const ddx = x - cp.x, ddy = y - cp.y, d2 = ddx * ddx + ddy * ddy, rr = cp.r * cp.r;
      if (d2 > rr * 9) continue;
      let w;
      if (cp.e) {
        /* Elliptical falloff: wide along one axis, tight along the other.
           Needed by the eyelids — a lid travels almost uniformly across the
           eye's WIDTH (pivoting at the canthi) but must shear steeply down
           the face, or the iris just rides along with it. A circular
           Gaussian cannot be both at once. */
        const u = ddx * cp.eax + ddy * cp.eay;
        const v = ddx * cp.edx + ddy * cp.edy;
        w = Math.exp(-(u * u / (2 * cp.ru * cp.ru) + v * v / (2 * cp.rv * cp.rv)));
      } else {
        w = Math.exp(-d2 / (2 * rr));
      }
      x += cp.dx * w; y += cp.dy * w;
    }
    if (jaw && jaw.amount > 0.0001) {
      const px = x - jaw.hx, py = y - jaw.hy;
      const t = (px * jaw.ux + py * jaw.uy) / jaw.len;
      if (t > 0) {
        const lat = (px * jaw.sx + py * jaw.sy) / jaw.half;
        const ex = (x - jaw.cx) / jaw.rx, ey = (y - jaw.cy) / jaw.ry;
        const mask = 1 - smoothstep(0.9, 1.6, ex * ex + ey * ey);
        /* The field must END below the throat. t is distance below the hinge
           in face-heights: the chin sits near t≈0.85, the larynx ~1.0–1.2,
           and the trapezius/shoulder line beyond ~1.4. Without the upper
           fade the ellipse mask let the jaw drop tug the trapezius on every
           syllable (user report) — the throat may move with speech, the
           shoulders may not. */
        /* Lower fade 1.02–1.38 → 0.95–1.18 face-heights (user: trapezius must
           not move with speech): the field now dies just past the larynx,
           well clear of the shoulder line. */
        let w = smoothstep(0.04, 0.42, t) * (1 - smoothstep(0.95, 1.18, t))
              * (1 - smoothstep(0.82, 1.30, Math.abs(lat))) * mask;
        // nothing above the mouth line belongs to the jaw
        if (jaw.gw) {
          const dp = (x - jaw.gx) * jaw.ux + (y - jaw.gy) * jaw.uy;
          w *= smoothstep(0, jaw.gw, dp);
        }
        if (w > 0.001) {
          const drop = jaw.amount * jaw.len * t * w;
          x += jaw.ux * drop; y += jaw.uy * drop;
          const pull = -lat * jaw.amount * 0.20 * jaw.len * t * w;   // jaw narrows as it opens
          x += jaw.sx * pull; y += jaw.sy * pull;
        }
      }
    }
    const tmp = [x, y];
    if (torso) { region(tmp[0], tmp[1], torso, tmp); }   // body first, head rides on top
    if (head) { region(tmp[0], tmp[1], head, tmp); }
    out[0] = tmp[0]; out[1] = tmp[1];
  }

  const R = {
    gl: null, glCanvas: null, out: null, ctx: null, prog: null, tex: null,
    base: null, pos: null, uv: null, bufPos: null, bufUV: null, bufIdx: null, count: 0,
    w: 0, h: 0, ready: false, blurOK: false,

    init(visible) {
      this.out = visible;
      this.ctx = visible.getContext("2d");
      this.glCanvas = document.createElement("canvas");
      const gl = this.glCanvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: true, preserveDrawingBuffer: true });
      if (!gl) throw new Error("WebGL is not available in this browser.");
      this.gl = gl;
      const mk = (type, src) => {
        const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER,
        "attribute vec2 aPos; attribute vec2 aUV; varying vec2 vUV;" +
        "void main(){ vUV=aUV; gl_Position=vec4(aPos,0.0,1.0); }"));
      gl.attachShader(p, mk(gl.FRAGMENT_SHADER,
        "precision mediump float; varying vec2 vUV; uniform sampler2D uTex;" +
        "void main(){ gl_FragColor = texture2D(uTex, vUV); }"));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      this.prog = p; gl.useProgram(p);
      this.bufPos = gl.createBuffer(); this.bufUV = gl.createBuffer(); this.bufIdx = gl.createBuffer();
      this.buildGrid();
      this.tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      try { this.ctx.filter = "blur(1px)"; this.blurOK = this.ctx.filter !== "none"; } catch (e) { this.blurOK = false; }
      this.ctx.filter = "none";
    },

    buildGrid() {
      const gl = this.gl, n = (COLS + 1) * (ROWS + 1);
      this.base = new Float32Array(n * 2);
      this.pos = new Float32Array(n * 2);
      this.uv = new Float32Array(n * 2);
      let k = 0;
      for (let r = 0; r <= ROWS; r++) {
        for (let c = 0; c <= COLS; c++) {
          const u = c / COLS, v = r / ROWS;
          this.base[k] = u; this.base[k + 1] = v;
          this.uv[k] = u; this.uv[k + 1] = v;
          k += 2;
        }
      }
      const tri = new Uint16Array(COLS * ROWS * 6);
      let t = 0;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const a = r * (COLS + 1) + c, b = a + 1, d = a + COLS + 1, e = d + 1;
          tri[t++] = a; tri[t++] = b; tri[t++] = d;
          tri[t++] = b; tri[t++] = e; tri[t++] = d;
        }
      }
      this.count = tri.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufUV);
      gl.bufferData(gl.ARRAY_BUFFER, this.uv, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bufIdx);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tri, gl.STATIC_DRAW);
    },

    setImage(img, w, h) {
      const gl = this.gl;
      this.w = w; this.h = h;
      // render the warp larger than it is shown, then average down on composite
      this.glCanvas.width = w * SS; this.glCanvas.height = h * SS;
      this.out.width = w; this.out.height = h;
      this.ctx = this.out.getContext("2d");
      this.ctx.imageSmoothingEnabled = true;
      this.ctx.imageSmoothingQuality = "high";
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);      // a cut-out portrait keeps clean edges
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.viewport(0, 0, w * SS, h * SS);
      // undeformed copy, so rigid parts (teeth) can be stamped back unstretched
      this.srcCanvas = this.srcCanvas || document.createElement("canvas");
      this.srcCanvas.width = w; this.srcCanvas.height = h;
      this.srcCanvas.getContext("2d").drawImage(img, 0, 0, w, h);
      this.ready = true;
    },

    warpPoint(p, f) {
      const o = [0, 0];
      displace(p.x, p.y, f.cps, f.jaw, f.head, o, f.torso);
      return { x: o[0], y: o[1] };
    },

    /** f = {cps, jaw, head}; interior = null or {pts, geo, mouth, strength} */
    frame(f, interior) {
      const gl = this.gl, w = this.w, h = this.h;
      const base = this.base, pos = this.pos, n = base.length >> 1;
      const o = [0, 0];
      for (let i = 0, k = 0; i < n; i++, k += 2) {
        displace(base[k] * w, base[k + 1] * h, f.cps, f.jaw, f.head, o, f.torso);
        // the picture's own border must not come into view when the body moves away from it
        if (base[k + 1] === 1 && o[1] < h) o[1] = h;
        if (base[k] === 0 && o[0] > 0) o[0] = 0; else if (base[k] === 1 && o[0] < w) o[0] = w;
        pos[k] = (o[0] / w) * 2 - 1;
        pos[k + 1] = 1 - (o[1] / h) * 2;
      }
      gl.useProgram(this.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufPos);
      gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
      const aPos = gl.getAttribLocation(this.prog, "aPos");
      gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufUV);
      const aUV = gl.getAttribLocation(this.prog, "aUV");
      gl.enableVertexAttribArray(aUV); gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1i(gl.getUniformLocation(this.prog, "uTex"), 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.bufIdx);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);

      const ctx = this.ctx;
      ctx.filter = "none";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(this.glCanvas, 0, 0, w, h);      // SSx downsample = antialiasing
      if (interior && interior.strength > 0) this.mouthInterior(f, interior);
      if (interior) this.drawSeam(f, interior);
    },

    /* Closed-lips painter for a warped-shut mouth (f.mouth.close > 0, see
       rig's mouthClose). The curtain warp closes only ~two thirds of the
       photo's aperture — sealing entirely by warp pinched the centre into
       a spindle (user screenshot) — so the residual band still shows
       compressed teeth/interior. Paint that band as VERMILION: a lens from
       corner to corner through the (warped, padded) inner margins, filled
       with a vertical gradient of the portrait's own lip colour — upper
       lip in shadow above, a fuller lower lip below — and the seam line
       through its waist. Reads as lips resting together, and fades out
       with the closure as speech opens the mouth. */
    drawSeam(f, it) {
      const mcc = (f.mouth && f.mouth.close) || 0;
      if (mcc < 0.25 || !it.pts) return;
      const ctx = this.ctx;
      const L = this.warpPoint(it.pts.mouthL, f), R = this.warpPoint(it.pts.mouthR, f);
      const Tp = this.warpPoint(it.pts.mouthTop, f), Bp = this.warpPoint(it.pts.mouthBot, f);
      const dn = it.down || { x: 0, y: 1 };
      const gap = Math.max(0, (Bp.x - Tp.x) * dn.x + (Bp.y - Tp.y) * dn.y);
      const cx2 = (Tp.x + Bp.x) / 2, cy2 = (Tp.y + Bp.y) / 2;
      const lip = (it.palette && it.palette.lip) || [150, 105, 95];
      const sh = (rgb, k) => "rgb(" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))).join(",") + ")";
      ctx.save();
      ctx.globalAlpha = Math.min(1, mcc * 1.1);
      if (this.blurOK) ctx.filter = "blur(" + Math.max(0.8, gap * 0.16).toFixed(2) + "px)";
      // pad past the margins so the blurred edge lands on real lip pixels
      const pad = Math.max(1.5, gap * 0.30);
      const mx = (L.x + R.x) / 2, my = (L.y + R.y) / 2;
      const qT = { x: 2 * (Tp.x - dn.x * pad) - mx, y: 2 * (Tp.y - dn.y * pad) - my };
      const qB = { x: 2 * (Bp.x + dn.x * pad) - mx, y: 2 * (Bp.y + dn.y * pad) - my };
      const lens = new Path2D();
      lens.moveTo(L.x, L.y);
      lens.quadraticCurveTo(qT.x, qT.y, R.x, R.y);
      lens.quadraticCurveTo(qB.x, qB.y, L.x, L.y);
      lens.closePath();
      const gspan = gap / 2 + pad;
      const lg = ctx.createLinearGradient(cx2 - dn.x * gspan, cy2 - dn.y * gspan,
                                          cx2 + dn.x * gspan, cy2 + dn.y * gspan);
      lg.addColorStop(0, sh(lip, 0.86));      // underside of the upper lip
      lg.addColorStop(0.45, sh(lip, 0.70));   // seam shadow
      lg.addColorStop(0.62, sh(lip, 1.03));   // lower lip catches the light
      lg.addColorStop(1, sh(lip, 0.96));
      ctx.fillStyle = lg;
      ctx.fill(lens);
      // the seam itself, through the lens waist
      const roof = (it.palette && it.palette.roof) || [64, 38, 34];
      ctx.strokeStyle = "rgba(" + roof.join(",") + "," + (0.45 * mcc).toFixed(2) + ")";
      ctx.lineWidth = Math.max(1.0, (it.mouthWidth || 60) * 0.016);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(L.x, L.y);
      ctx.quadraticCurveTo(2 * cx2 - mx, 2 * cy2 - my, R.x, R.y);
      ctx.stroke();
      ctx.restore();
      ctx.filter = "none";
    },

    /**
     * Teeth are bone: they translate, they never stretch. The mesh warp has no
     * way to know that — it deforms every pixel inside the mouth, so as the jaw
     * drops the teeth in the photograph get pulled longer and longer. Stamp
     * them back from the undeformed source instead, moved but not deformed:
     * the upper row rides the skull, the lower row rides the jaw, each shifted
     * by the warp's displacement at its own centre.
     */
    stampTeeth(f, it) {
      const col = it.colours;
      if (!col || !col.visible || !this.srcCanvas) return;
      const ctx = this.ctx;
      const dnS = it.down || { x: 0, y: 1 };
      /* The two rows sit only a few pixels apart, so sampling the warp at each
         centroid moved them together (1.1 px of separation at any opening) and
         no gap ever opened between them. Assign them anatomically instead: the
         upper row is bolted to the skull, the lower rides the mandible, so the
         lower one gets an explicit jaw drop on top of the shared motion. */
      const jawDrop = clamp(it.mouth.open, 0, 1.3) * 0.16 * (it.mouthWidth || 0);
      /* Teeth show only at the CENTRE of the mouth (user reference): the
         detected polygon spans whatever the photo's smile spanned, often corner
         to corner, so intersect the stamp with a band around the mouth centre —
         same 0.21 half-width the generated rows use — leaving the corners to
         the dark cavity. */
      const MLs = this.warpPoint(it.pts.mouthL, f), MRs = this.warpPoint(it.pts.mouthR, f);
      const msx = (MLs.x + MRs.x) / 2, msy = (MLs.y + MRs.y) / 2;
      const acrS = { x: -dnS.y, y: dnS.x };
      const hCs = (it.mouthWidth || 60) * 0.21, hDs = (it.mouthWidth || 60);
      /* MOUTH-FRAME transform (user: "the mouth with the teeth should move as
         one unit — the teeth do not move along"). The stamp used to be a pure
         TRANSLATION from one sampled point, so when the head rolled or the
         mouth rotated/scaled under the warp, the teeth stayed axis-aligned to
         the original photograph and visibly detached from the mouth. Build the
         full similarity transform (translate + rotate + uniform scale) that
         carries the UNWARPED mouth corners onto their WARPED positions, and
         draw the teeth through it: the rows now ride the mouth's rigid frame
         exactly, while the jaw drop and lip-occlusion clip stay layered on
         top. */
      const L0 = it.pts.mouthL, R0 = it.pts.mouthR;
      const c0x = (L0.x + R0.x) / 2, c0y = (L0.y + R0.y) / 2;
      const rot = Math.atan2(MRs.y - MLs.y, MRs.x - MLs.x)
                - Math.atan2(R0.y - L0.y, R0.x - L0.x);
      const scl = Math.hypot(MRs.x - MLs.x, MRs.y - MLs.y)
                / Math.max(1, Math.hypot(R0.x - L0.x, R0.y - L0.y));
      for (const poly of [col.upperPoly, col.lowerPoly]) {
        if (!poly || poly.length < 6) continue;
        const isLower = poly === col.lowerPoly;
        ctx.save();
        /* Occlusion: clip to the current warped inner-lip aperture, so the
           lips always cover the teeth as they move (in warped space, before
           the mouth-frame transform is applied). */
        const ring = this.apertureRing;
        if (ring && ring.length > 5) {
          ctx.beginPath();
          ctx.moveTo(ring[0].x, ring[0].y);
          for (let k = 1; k < ring.length; k++) ctx.lineTo(ring[k].x, ring[k].y);
          ctx.closePath();
          ctx.clip();
        }
        ctx.beginPath();
        ctx.moveTo(msx - acrS.x * hCs - dnS.x * hDs, msy - acrS.y * hCs - dnS.y * hDs);
        ctx.lineTo(msx + acrS.x * hCs - dnS.x * hDs, msy + acrS.y * hCs - dnS.y * hDs);
        ctx.lineTo(msx + acrS.x * hCs + dnS.x * hDs, msy + acrS.y * hCs + dnS.y * hDs);
        ctx.lineTo(msx - acrS.x * hCs + dnS.x * hDs, msy - acrS.y * hCs + dnS.y * hDs);
        ctx.closePath();
        ctx.clip();
        // enter the mouth frame: unwarped mouth centre -> warped centre,
        // rotated and scaled with the corners; lower row adds the jaw drop
        const jx = isLower ? dnS.x * jawDrop : 0, jy = isLower ? dnS.y * jawDrop : 0;
        ctx.translate(msx + jx, msy + jy);
        ctx.rotate(rot);
        ctx.scale(scl, scl);
        ctx.translate(-c0x, -c0y);
        ctx.beginPath();
        ctx.moveTo(poly[0].x, poly[0].y);
        for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(this.srcCanvas, 0, 0);
        ctx.restore();
      }
    },

    /**
     * A warp stretches lip pixels across the opening instead of revealing a
     * mouth. Painting a cavity, teeth and tongue between the warped lip
     * landmarks is what makes an open mouth read as open.
     */
    mouthInterior(f, it) {
      const ctx = this.ctx, m = it.mouth;
      // reset each frame so an early return never leaves a stale occluder
      this.apertureRing = null;
      const alpha = smoothstep(0.01, 0.22, m.open) * it.strength;
      if (alpha <= 0.004) return;

      const WT = this.warpPoint(it.pts.mouthTop, f);
      const WB = this.warpPoint(it.pts.mouthBot, f);
      const WL = this.warpPoint(it.pts.mouthL, f);
      const WR = this.warpPoint(it.pts.mouthR, f);
      const cx = (WT.x + WB.x) / 2, cy = (WT.y + WB.y) / 2;
      const width = Math.hypot(WR.x - WL.x, WR.y - WL.y);
      const gap = Math.hypot(WB.x - WT.x, WB.y - WT.y);
      const ang = Math.atan2(WR.y - WL.y, WR.x - WL.x);
      const rx = width * (0.365 + 0.03 * m.wide - 0.06 * m.round);
      const ry = Math.max(gap * 0.46, width * 0.02);

      /* Preferred path: the real inner-lip ring, warped point by point, so the
         cavity lands exactly inside this face's lips — cupid's bow, flat lower
         lip, corners and all — instead of inside an ellipse that only roughly
         agrees with them. Falls back to the ellipse when there is no mesh. */
      if (it.lipInner && it.lipInner.length > 6) {
        const P = it.lipInner.map((q) => this.warpPoint(q, f));
        /* The RAW warped inner-lip ring — the true aperture this frame. Saved
           for stampTeeth, which clips the rigid photo-teeth stamp to it so the
           LIPS always occlude the teeth: the upper lip covers the skull-fixed
           upper row as it comes down, the lower lip covers the jaw-riding
           lower row as it rises. Must be P, not the teeth-inset PP below —
           clipping to PP would cut away the teeth themselves. */
        this.apertureRing = P;
        let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
        for (const q of P) {
          if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
          if (q.y < minY) minY = q.y; if (q.y > maxY) maxY = q.y;
        }
        const col = it.colours;
        /* If the photograph already shows teeth, the cavity belongs ONLY in the
           dark gap between the upper and lower sets — filling the whole
           aperture would grey out teeth that are really there. The contour's
           first 11 points run along the upper inner lip and the rest along the
           lower, so inset each chain by the teeth thickness measured from the
           photo. Teeth do not change size as the mouth opens, so these insets
           stay fixed and the gap between them grows on its own. */
        let PP = P, splitTeeth = false, synthSeam = false, centreGap = 0;
        if (col && col.visible && col.upperPoly && this.srcCanvas) {
          /* Bound the cavity by where the teeth ACTUALLY END UP — the bottom
             edge of the rigid upper stamp and the top edge of the rigid lower
             one. Because the lower stamp travels down with the jaw while the
             upper stays with the skull, this gap opens on its own as the mouth
             does. Tracing it on the resting photo instead pinned it at ~13% of
             the aperture; filling the whole aperture made it a grey triangle
             over the lips. */
          // same anatomical split the stamps use, so the ring tracks them exactly
          const dnR = it.down || { x: 0, y: 1 };
          const jawDropR = clamp(m.open, 0, 1.3) * 0.16 * width;
          const rigid = (poly, lower) => {
            let cx0 = 0, cy0 = 0;
            for (const q of poly) { cx0 += q.x; cy0 += q.y; }
            cx0 /= poly.length; cy0 /= poly.length;
            const c2 = this.warpPoint({ x: cx0, y: cy0 }, f);
            let ddx = c2.x - cx0, ddy = c2.y - cy0;
            if (lower) { ddx += dnR.x * jawDropR; ddy += dnR.y * jawDropR; }
            return poly.map((q) => ({ x: q.x + ddx, y: q.y + ddy }));
          };
          const U = rigid(col.upperPoly, false);
          const uh = U.length >> 1;
          const upBottom = U.slice(uh).reverse();               // left → right
          let loTop;
          if (col.lowerPoly) {
            const L = rigid(col.lowerPoly, true);
            loTop = L.slice(0, L.length >> 1);                  // left → right
          } else {
            loTop = P.slice(11).slice().reverse();              // fall back to the lower lip
          }
          if (upBottom.length > 2 && loTop.length > 2) {
            PP = upBottom.concat(loTop.slice().reverse());
            splitTeeth = true;
          }
        } else if (col && col.visible && (col.upperBand > 0.5 || col.lowerBand > 0.5)) {
          const dn = it.down || { x: 0, y: 1 };
          /* Taper the inset to nothing at the commissures. A uniform inset is
             wrong there: the aperture closes to a point at the corners, so a
             fixed 3 px push from both sides crosses over itself and lands the
             grey back on top of the teeth. Teeth do not reach the corners
             anyway, so the inset should vanish with the aperture. */
          const upN = 11, loN = P.length - 11;
          const upC = P.slice(0, upN).map((q, i) => {
            const k = col.upperBand * Math.sin(Math.PI * (i / (upN - 1)));
            return { x: q.x + dn.x * k, y: q.y + dn.y * k };
          });
          const loC = P.slice(11).map((q, i) => {
            const k = col.lowerBand * Math.sin(Math.PI * (i / (loN - 1)));
            return { x: q.x - dn.x * k, y: q.y - dn.y * k };
          });
          PP = upC.concat(loC);
          splitTeeth = true;
        } else {
          /* No teeth in the photo. If the lips are pressed together the warp
             cannot open them: a Gaussian control cannot split a sub-pixel seam
             — both lips sit inside both radii and move as one, so the inner
             ring stays a hairline however far the jaw drops. Build the
             aperture ourselves instead: take the WARPED upper-lip chain as the
             seam line and open a ring around it, 25% upward and 75% downward
             (the jaw carries most of a real opening), tapered to the corners.
             Everything drawn inside — teeth band, cavity, tongue — then scales
             directly with the jaw. */
          const dn0 = it.down || { x: 0, y: 1 };
          if (m.gapRatio < 0.05 && P.length === 20) {
            // Track both margins. This keeps the dark line of a closed
            // portrait inside the new opening even as the lips round.
            const U = P.slice(0, 11).map((q, i) => {
              const other = P[(20 - i) % 20];
              return { x: (q.x + other.x) / 2, y: (q.y + other.y) / 2 };
            });
            /* 0.32 → 0.26: on a pressed-lips portrait the synthesised opening
               was outsized — at the parted rest pose it already spanned ~25%
               of the mouth width, more cavity than a naturally parted mouth
               shows (user request: proportionate, not big). */
            /* 0.26 → 0.21 (user, with screenshot): the painted opening still
               read as an extension of the lips — a resting mouth parts by a
               few millimetres, not a fifth of its width. */
            const A = clamp(m.open, 0, 1.2) * 0.21 * width;
            /* The opening must stay INSIDE the lips: cap the upward reach well
               short of the upper lip's outer edge and the downward reach short
               of the lower lip's — otherwise a wide vowel paints grey past the
               vermilion border onto skin, which reads as cavity sitting on the
               lips. The outer lip landmarks are warped so the caps follow the
               mouth wherever the head pose moves it. */
            let capUp = A * 0.25, capDn = A * 0.75;
            const ext = it.pts && it.pts.ext;
            if (ext && ext.lipOuterTop && ext.lipOuterBot) {
              let sx0 = 0, sy0 = 0;
              for (const q of U) { sx0 += q.x; sy0 += q.y; }
              sx0 /= U.length; sy0 /= U.length;
              const wot = this.warpPoint(ext.lipOuterTop, f);
              const wob = this.warpPoint(ext.lipOuterBot, f);
              const dUp = Math.abs((wot.x - sx0) * dn0.x + (wot.y - sy0) * dn0.y);
              const dDn = Math.abs((wob.x - sx0) * dn0.x + (wob.y - sy0) * dn0.y);
              /* Stop inside the vermilion so a rim of lip always frames the
                 opening — but let that rim NARROW as speech opens the mouth,
                 the way real lips stretch thin over an open jaw. At rest most
                 of the lip survives; at a full vowel only a slim edge does. */
              /* The jaw field stretches the lower-lip band as it opens, so a
                 cap tied to the opening alone loses the race and the rim grows
                 back. Inflate the opening allowance with speech so the
                 lip-fraction cap becomes the binding one, and the rim thins
                 monotonically: ~14 px at rest to ~10 px at a full vowel. */
              const spk = clamp((m.open - 0.15) / 0.85, 0, 1);
              /* Rest fractions trimmed (0.30→0.24 up, 0.42→0.34 down) so the
                 resting parting is a modest natural gap; speech still opens
                 toward the old reach through the spk terms. */
              /* Rest fractions trimmed again 0.24/0.34 → 0.19/0.27 (user,
                 with screenshot: the cavity read as more lip) — the resting
                 parting keeps a thick intact rim of both lips; speech still
                 opens toward the old reach through the spk terms. */
              capUp = Math.min(capUp * (1 + 1.2 * spk), dUp * (0.19 + 0.40 * spk));
              capDn = Math.min(capDn * (1 + 1.2 * spk), dDn * (0.27 + 0.46 * spk));
            }
            centreGap = capUp + capDn;
            const taper = i => Math.pow(Math.sin(Math.PI * i / 10), 1 + 1.8 * m.round);
            const top = U.map((q, i) => {
              const t = taper(i);
              return { x: q.x - dn0.x * capUp * t, y: q.y - dn0.y * capUp * t };
            });
            const bot = U.map((q, i) => {
              const t = taper(i);
              return { x: q.x + dn0.x * capDn * t, y: q.y + dn0.y * capDn * t };
            });
            PP = top.concat(bot.slice().reverse());
            synthSeam = true;
          }
        }
        let aMinX = 1e9, aMaxX = -1e9, aMinY = 1e9, aMaxY = -1e9;
        for (const q of PP) {
          if (q.x < aMinX) aMinX = q.x; if (q.x > aMaxX) aMaxX = q.x;
          if (q.y < aMinY) aMinY = q.y; if (q.y > aMaxY) aMaxY = q.y;
        }
        /* All aperture measurements project onto the face-down axis. Bounding
           -box height is wrong on any tilted head: a mouth 0.8 px open on a
           20-degree tilt spans 25 px of image Y, which inflated the resting
           reference and held back the cavity, tongue and generated teeth until
           the mouth was enormous. */
        const dnA = it.down || { x: 0, y: 1 };
        const spanDown = (pts) => {
          let lo = 1e9, hi = -1e9;
          for (const q of pts) { const v = q.x * dnA.x + q.y * dnA.y; if (v < lo) lo = v; if (v > hi) hi = v; }
          return hi - lo;
        };
        const gapPx = synthSeam ? centreGap : spanDown(PP);

        let alpha2;
        if (splitTeeth) {
          /* Fade in on how far the gap has opened BEYOND its resting size, so a
             mouth that is already showing teeth gets nothing painted on it. If
             the teeth are pressed together in the photo the resting gap is
             zero, and grey only appears once they genuinely part. Measure the
             reference through the identical tapered inset on the unwarped
             contour, so it is a like-for-like comparison. */
          let restGap = 0;
          if (col.upperPoly && this.srcCanvas) {
            // resting gap between the UNWARPED teeth rows — like-for-like with PP
            const chains = [];
            const U0 = col.upperPoly, uh0 = U0.length >> 1;
            chains.push(...U0.slice(uh0));
            if (col.lowerPoly) {
              const L0 = col.lowerPoly, lh0 = L0.length >> 1;
              chains.push(...L0.slice(0, lh0));
            }
            restGap = spanDown(chains);
          } else {
            restGap = Math.max(0, spanDown(it.lipInner) - (col.upperBand || 0) - (col.lowerBand || 0));
          }
          alpha2 = smoothstep(restGap + 0.6, restGap + width * 0.06, gapPx) * it.strength;
        } else if (synthSeam) {
          // the ring is ours, so the gap is exactly the synthesised opening
          alpha2 = smoothstep(width * 0.003, width * 0.035, gapPx) * it.strength;
        } else {
          /* No teeth in shot. Many portraits still have the lips parted, so the
             photo already contains an interior — fade in on the opening added
             BEYOND the resting aperture rather than from zero. */
          const restPx = spanDown(it.lipInner);
          alpha2 = smoothstep(restPx + 0.6, restPx + width * 0.07, gapPx) * it.strength;
        }
        if (alpha2 <= 0.004 || gapPx < 0.6) return;

        // work in the (possibly teeth-inset) region from here on
        minX = aMinX; maxX = aMaxX; minY = aMinY; maxY = aMaxY;
        const openPx = gapPx;

        const path = new Path2D();          // smooth: quadratics through midpoints
        const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        const st = mid(PP[PP.length - 1], PP[0]);
        path.moveTo(st.x, st.y);
        for (let i = 0; i < PP.length; i++) {
          const cur = PP[i], nxt = PP[(i + 1) % PP.length], mp = mid(cur, nxt);
          path.quadraticCurveTo(cur.x, cur.y, mp.x, mp.y);
        }
        path.closePath();

        /* No invented teeth. The interior is a neutral grey shadow with a hint
           of pink low down for the tongue. Where the photograph already shows
           teeth, the top of the cavity is tinted toward the colour sampled from
           THAT mouth, so the region reads as the subject's own teeth in shadow
           rather than as a black hole or a set of fake white ones. */
        /* Colour. When the region is the gap BETWEEN the teeth it is simply
           shadow, so it stays neutral grey. Only when teeth fill the aperture
           and we could not separate them do we tint toward their sampled colour,
           so the area still reads as their teeth rather than as a void. */
        /* Contrast-aware interior. The cavity is a TINT, so whether it reads at
           all depends entirely on how much darker it is than the lips it is
           drawn over — and a fixed 10% grey has nothing to bite against on a
           dark-lipped portrait, which is exactly where it disappeared. Aim the
           interior at a fraction of the lip's OWN measured luminance and solve
           for the alpha that yields a visible gap, rather than trusting one
           constant to work for every mouth. `medianLum` is measured inside the
           resting lip contour, which on a sealed mouth IS the lip. */
        const lipLum = (col && typeof col.medianLum === "number" && col.medianLum > 0)
          ? col.medianLum : 150;
        const shade = (rgb, lum) => {
          const l = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
          const k = lum / Math.max(1, l);
          return "rgb(" + rgb.map((c) => Math.max(0, Math.min(255, Math.round(c * k)))).join(",") + ")";
        };
        /* Interior colours sampled from THIS portrait (app.buildInteriorPalette):
           the lip's own hue pushed toward mucosa red and darkened against the
           subject's own lighting. Fixed constants read as pasted-on — grey on
           deep skin tones, a black hole on pale ones. Null on a demo face or
           if sampling failed, and every use below falls back to the constant
           that shipped before. */
        const pal = it.palette || null;
        /* Enamel for the SYNTHESISED rows, scaled off the portrait's own
           teeth colour (measured when the photo shows teeth, otherwise
           enamel under this subject's lighting). A fixed cream is the giveaway
           on a warm-lit or deep-toned face. */
        const enamel = (k) => {
          const b = pal ? pal.teeth : [222, 212, 190];
          return "rgb(" + b.map((v) => clamp(Math.round(v * k), 0, 255)).join(",") + ")";
        };
        // a real mouth interior sits well below the lip, but never becomes a void
        const interiorLum = clamp(lipLum * 0.50, 24, 118);
        // 1 = dark lips, where grey alone cannot carry the read and the warm
        // tongue and cream teeth have to do more of the work (user's request)
        const darkLip = 1 - smoothstep(95, 165, lipLum);
        /* ADAPTIVE tint by lip shade, halved again 2026-07-31 (user: still
           too dark): pale lips 2.5%, darkest 10%. The corner-dark overlay
           scales with fillA as before. */
        const fillA = 0.025 + 0.075 * darkLip;

        /* Roof of the cavity: WARM deep brown, not grey. In both reference
           portraits the shadow directly under the upper teeth is a rich
           red-brown — grey there read as painted. */
        let topCol = pal ? "rgb(" + pal.roof.join(",") + ")"
                         : shade([106, 78, 72], interiorLum * 1.12);
        if (col && col.visible && !splitTeeth) {
          const t = col.teeth;
          topCol = "rgb(" + Math.round(t[0] * 0.82) + "," + Math.round(t[1] * 0.82) + "," + Math.round(t[2] * 0.82) + ")";
        }
        /* Compose the cavity on its own layer, then ERASE the teeth from it
           before compositing. Punching out on the main canvas would cut a hole
           through the photograph underneath; on a separate layer the teeth
           simply survive untouched. This is a guarantee rather than a
           tolerance: whatever the geometry does, no grey can land on a pixel
           the teeth mask covers. */
        const pad = 8;
        const bx = Math.floor(minX - pad), by = Math.floor(minY - pad);
        const bw = Math.ceil((maxX - minX) + pad * 2), bh = Math.ceil((maxY - minY) + pad * 2);
        if (bw < 2 || bh < 2) return;
        const oc = this.mouthCv || (this.mouthCv = document.createElement("canvas"));
        if (oc.width !== bw || oc.height !== bh) { oc.width = bw; oc.height = bh; }
        const octx = oc.getContext("2d");
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, bw, bh);
        octx.translate(-bx, -by);

        /* Keep everything inside the actual lip opening. The between-stamps
           ring is built from the teeth, and the lower stamp rides the jaw — at
           a wide vowel its top edge can pass below the warped inner lip, which
           painted grey onto the lower lip. Clipping the whole layer to the
           warped inner-lip ring makes that impossible. The synthetic (pressed
           -lips) ring is exempt: there the photo's own aperture is a hairline
           and the ring itself is the opening, already capped at the vermilion
           borders above. */
        if (splitTeeth) {
          const ap = new Path2D();
          const midA = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          const stA = midA(P[P.length - 1], P[0]);
          ap.moveTo(stA.x, stA.y);
          for (let i = 0; i < P.length; i++) {
            const cur = P[i], nxt = P[(i + 1) % P.length], mp = midA(cur, nxt);
            ap.quadraticCurveTo(cur.x, cur.y, mp.x, mp.y);
          }
          ap.closePath();
          octx.clip(ap);
        }

        if (this.blurOK) octx.filter = "blur(" + (synthSeam ? 0.45 : Math.max(0.6, openPx * 0.06)).toFixed(2) + "px)";
        /* A faded grey, not a black hole. The interior of a mouth in a lit
           portrait is a soft shadow, and painting it near-black reads as a gap
           punched through the face. */
        /* Generated teeth geometry is computed up front so the grey can be cut
           away from underneath it: the cavity then lives strictly BETWEEN the
           teeth line and the lower lip rim, overlapping neither. Its shape is
           whatever the ring leaves available — the ring is already fitted to
           the lips, so the grey adapts with it. */
        let genT = null, genL = null;
        /* If the PHOTOGRAPH's mouth is already open, its own interior — real
           teeth or not — is visible in the source pixels, and generated teeth
           would be painted over the photograph's actual mouth (user request:
           do not generate in that case). Measured on the UNWARPED landmarks,
           so speech opening the mouth at runtime never trips it. */
        const dnG = it.down || { x: 0, y: 1 };
        const srcGap = (it.pts.mouthBot.x - it.pts.mouthTop.x) * dnG.x
                     + (it.pts.mouthBot.y - it.pts.mouthTop.y) * dnG.y;
        const photoOpen = srcGap > width * 0.085;
        if (!splitTeeth && !photoOpen && it.generateTeeth !== false) {
          const dnT = it.down || { x: 0, y: 1 };
          /* Each row of teeth is revealed by ITS OWN lip moving off it, so gate
             them on the lips' actual travel rather than on a single "how open
             is the mouth" number. Measure each lip's centre against the line
             through the two mouth CORNERS: the commissures are the hinge and
             barely move, so the upper lip arching above that line is exactly
             "the upper lip has lifted", and the lower centre falling below it is
             "the lower lip has dropped". Taking both from the same warped frame
             makes the measure immune to head motion, which a comparison against
             the unwarped contour would have picked up as false lip travel.
             Both are ~0 on a sealed mouth, so both rows start hidden. */
          const projT = (q) => q.x * dnT.x + q.y * dnT.y;
          const cornerV = (projT(PP[0]) + projT(PP[10])) / 2;
          const riseU = cornerV - projT(PP[5]);          // upper lip above the corner line
          const dropL = projT(PP[15]) - cornerV;         // lower lip below it
          /* Gate on travel BEYOND the resting pose. The rest pose is
             deliberately parted (restOpen), so riseU/dropL are already large
             before a word is spoken — gating on them directly left both rows
             permanently on. They are also wildly portrait-dependent: at rest
             riseU is 1.9% of mouth width on one test photo and 9.1% on another,
             so no fixed fraction hides both. `m.open` is the portrait-invariant
             one — measured at 0.401 at rest on both, rising past 1.2 on a wide
             vowel — because restOpen and openScale are fixed on this path.
             Thresholds sit just above that floor, so each row is hidden until
             its lip actually travels, then eases in. */
          /* The upper row is FULL at the parted rest pose — the user's reference
             image shows the resting mouth with a clear band of upper teeth, and
             rest m.open lands between ~0.33 and ~0.55 depending on portrait
             geometry, so the fade completes below that whole range. The gate only
             matters on the way down: as the mouth closes toward a true seal the
             band fades out instead of a bright line surviving between shut lips. */
          /* Visibility follows the LIPS' phonetic state, not the aperture
             alone (user request): retraction — sibilants (m.teeth) and spread
             vowels — shows more of the row; rounding draws the lips over the
             teeth and fades it. This is what makes speech read as lips
             working over teeth rather than a hole opening and closing. */
          const lipShow = clamp(1 + 0.50 * m.teeth + 0.28 * m.wide - 0.55 * m.round, 0.15, 1.30);
          const showU = smoothstep(0.16, 0.42, m.open) * lipShow;
          if (showU > 0.01 && gapPx > 0.8) {
            /* The chain used to be RAISED into the lower edge of the upper lip
               (a "bite" meant to thin the lip), which painted teeth ON the lip.
               The user's reference shows the opposite: the lip's own edge stays
               intact and the teeth emerge from BEHIND it, strictly inside the
               opening. So the chain is the inner lip contour as-is; teethBand
               additionally insets the band a hair into the cavity. */
            const chain = PP.slice(0, 11);
            /* The width cap used to be 0.026, which on a ~80 px mouth clamped
               the band to 2 px — drawn, gated correctly, and still invisible.
               The user's reference shows the upper row as roughly a third of
               the aperture, so let the gap share dominate and keep the width
               cap only as a guard against a gaping vowel showing a wall of teeth. */
            genT = { dn: dnT, showU, chain, cL: chain[0], cR: chain[10],
                     /* Thinner, and capped so inset + band always leaves the
                        lower ~half of the opening to cavity and tongue — the
                        band can never reach across to the lower lip. */
                     T: Math.min(gapPx * 0.28, width * 0.044, Math.max(0.8, gapPx * 0.55 - 1.0)) };
          }
          /* Lower teeth. The mirror of the above: the lower lip travels DOWN as
             the jaw drops, and a lip pulling away from the teeth should uncover
             a little of them. Absent at the resting pose — a closed mouth shows
             no lower teeth — and fading in only once speech genuinely opens the
             gap. Kept thinner than the upper row, because in a real mouth the
             lower incisors sit further back and catch less light. */
          /* The lower row stays absent at the parted rest pose — the reference
             shows upper teeth only — and fades in when the jaw genuinely drops. */
          // same phonetic gating as the upper row: spread reveals the lower
          // teeth a touch earlier, rounding covers them with the lower lip.
          // Window raised 0.55–0.90 → 0.64–0.98 (user): the row appears ONLY
          // when the lower lip genuinely drops during speech, never at the
          // parted rest pose or on a half-open syllable.
          const showL = smoothstep(0.64, 0.98, m.open) * clamp(1 + 0.35 * m.wide - 0.60 * m.round, 0.10, 1.25);
          if (showL > 0.01 && gapPx > 1.2) {
            /* Same rule as the upper row: no bite into the lip. The lower teeth
               emerge from behind the lower lip's intact inner edge. */
            const chainL = PP.slice(11, 20);                // lower inner lip, right -> left
            genL = { dn: dnT, showL, chain: chainL,
                     T: Math.min(gapPx * 0.18, width * 0.026) };   // thinner than the upper row — subtler
          }
          /* Instrumentation. The opening on a real portrait can be under ten
             pixels tall, which is far too coarse to recover these values back
             out of the rendered image — three separate pixel probes reached
             wrong conclusions before this existed. Read via TAS.render.teethDbg. */
          this.teethDbg = {
            riseU: +riseU.toFixed(2), dropL: +dropL.toFixed(2),
            showU: +showU.toFixed(3), showL: +showL.toFixed(3),
            gapPx: +gapPx.toFixed(2), width: +width.toFixed(1), open: +m.open.toFixed(3),
            riseFrac: +(riseU / width).toFixed(4), dropFrac: +(dropL / width).toFixed(4),
            upperDrawn: !!genT, lowerDrawn: !!genL,
            upperT: genT ? +genT.T.toFixed(2) : 0, lowerT: genL ? +genL.T.toFixed(2) : 0,
          };
        }

        /* If a Gemini-generated interior exists, sample it instead of painting.
           The generated image is the SAME portrait with the mouth opened by the
           model, so the patch around its mouth centre contains real teeth,
           tongue and cavity in the portrait's own style. Mapped by the warped
           mouth corners (centre, scale, rotation) and clipped to the ring, it
           replaces every painted element below. */
        const aiOn = !!(it.aiMouth && it.aiMouth.img);
        /* If the PHOTO already shows teeth, skip the painted interior entirely
           (user request): the photograph's own mouth — its real teeth, tongue
           and cavity — is the most natural interior there is. Only the rigid
           teeth stamp stays active, keeping the real rows anchored while the
           jaw moves. This supersedes the earlier 0.80-alpha cover for
           warp-stretched photo teeth. */
        const noPaint = aiOn || !!(col && col.visible);
        if (aiOn) {
          const ai = it.aiMouth;
          const MLa = this.warpPoint(it.pts.mouthL, f), MRa = this.warpPoint(it.pts.mouthR, f);
          const acx = (MLa.x + MRa.x) / 2, acy = (MLa.y + MRa.y) / 2;
          const destW = Math.hypot(MRa.x - MLa.x, MRa.y - MLa.y);
          const ang2 = Math.atan2(MRa.y - MLa.y, MRa.x - MLa.x);
          octx.save();
          octx.clip(path);
          /* Ride the ring's own aperture fade: at the resting pose the
             photograph shows through untouched and the interior emerges only
             as the lips genuinely part. Painting the patch at full strength
             regardless of aperture is what made the mouth read as a decal. */
          octx.globalAlpha = Math.min(1, alpha2 * 1.2);
          const sMeas = ai.src;
          if (sMeas && sMeas.gap > 1) {
            /* APERTURE-MAPPED interior. The generated image shows a mouth at
               ONE fixed opening; the live mouth changes every frame. Anchor
               the generated inner-ring TOP to the live ring top (teeth hang
               from the upper lip), keep the teeth zone RIGID so enamel never
               stretches, and stretch only the zone below it — cavity and
               tongue — to fill whatever opening the jaw provides. This is
               what couples the interior to the jaw: as the jaw drops, the
               cavity grows between fixed teeth and the receding lower lip. */
            const sc2 = destW / Math.max(1, sMeas.w);
            const dn2 = it.down || { x: 0, y: 1 };
            let topV = 1e9;
            for (const q of PP) { const v = q.x * dn2.x + q.y * dn2.y; if (v < topV) topV = v; }
            const slide = topV - (acx * dn2.x + acy * dn2.y);
            const ax0 = acx + dn2.x * slide, ay0 = acy + dn2.y * slide;
            const openD = Math.max(1, openPx);
            /* Teeth depth comes from the MEASURED bands when the trace found
               them (see measureAIMouth) — the 0.38 share is only a fallback.
               Guessing put the enamel/cavity boundary mid-tooth, so teeth
               pixels were stretched into the cavity (user screenshot). */
            const tb = clamp(sMeas.upperBand > 0.5 ? sMeas.upperBand : sMeas.gap * 0.38,
                             sMeas.gap * 0.10, sMeas.gap * 0.62);
            const lbS = sMeas.lowerBand > 0.5 ? Math.min(sMeas.lowerBand, sMeas.gap * 0.45) : 0;
            const tbD = Math.min(tb * sc2, openD * 0.55);    // rigid dest reach, never past mid-opening
            const lbD = lbS ? Math.min(lbS * sc2, (openD - tbD) * 0.5) : 0;
            const cav0 = tb, cav1 = Math.max(cav0 + 1, sMeas.gap - lbS);
            /* Stretch capped at 3.2x: a thin source cavity smeared without
               limit is mostly inner-lip pixels, and the zone then reads as
               MORE LIP rather than interior (user screenshot). */
            const svCav = Math.min(3.2, Math.max(0.05, (openD - lbD - tbD) / (cav1 - cav0)));
            const acr2 = { x: -dn2.y, y: dn2.x }, hw2 = width;
            const band = (d0, d1) => {
              const p = new Path2D();
              p.moveTo(ax0 + dn2.x * d0 - acr2.x * hw2, ay0 + dn2.y * d0 - acr2.y * hw2);
              p.lineTo(ax0 + dn2.x * d0 + acr2.x * hw2, ay0 + dn2.y * d0 + acr2.y * hw2);
              p.lineTo(ax0 + dn2.x * d1 + acr2.x * hw2, ay0 + dn2.y * d1 + acr2.y * hw2);
              p.lineTo(ax0 + dn2.x * d1 - acr2.x * hw2, ay0 + dn2.y * d1 - acr2.y * hw2);
              p.closePath();
              return p;
            };
            /* Affine chain mapping the generated mouth frame onto the live
               one: srcOff along the generated down-axis lands at dstOff along
               the live down-axis, horizontal scale sc2, vertical scale k. */
            const mapDraw = (srcOff, dstOff, k) => {
              octx.save();
              octx.translate(ax0 + dn2.x * dstOff, ay0 + dn2.y * dstOff);
              octx.rotate(ang2);
              octx.scale(sc2, k);
              octx.rotate(-sMeas.ang);
              octx.translate(-(sMeas.tx + sMeas.dn.x * srcOff), -(sMeas.ty + sMeas.dn.y * srcOff));
              octx.drawImage(ai.img, 0, 0);
              octx.restore();
            };
            /* Draw order: cavity, then lower teeth, then upper teeth, so
               enamel always occludes cavity at the shared edges.
               UPPER teeth are anchored by their INCISAL EDGE (source offset
               tb → dest tbD), not by the gum line: through a barely-parted
               mouth you see the biting edge of the upper teeth, and the gums
               only appear as the mouth opens wide. Top-anchoring showed the
               gum-line pixels in the slit — the "teeth placed wrongly" bug
               in the user's screenshot. The ring clip hides whatever sticks
               above the opening. */
            octx.save(); octx.clip(band(tbD, openD - lbD + 0.5));
            mapDraw(cav0, tbD, svCav);
            /* Shallow neutral-dark wash over the stretched zone only, painted
               source-atop so it lands solely on pixels the map produced: the
               interior must sit visibly darker than the lips around it. */
            octx.globalCompositeOperation = "source-atop";
            // halved (user: cavity read as an unnatural dark hole) — a hint
            // of depth, not a shadow bath
            octx.fillStyle = "rgba(34,22,20," + (0.06 + 0.05 * darkLip).toFixed(2) + ")";
            octx.fill(band(tbD, openD - lbD + 0.5));
            octx.globalCompositeOperation = "source-over";
            octx.restore();
            if (lbD > 0.4) {   // lower teeth: rigid, their top edge riding the jaw
              octx.save(); octx.clip(band(openD - lbD, openD * 1.08)); mapDraw(cav1, openD - lbD, sc2); octx.restore();
            }
            octx.save(); octx.clip(band(-openD * 0.08, tbD)); mapDraw(tb, tbD, sc2); octx.restore();
          } else {
            /* No measurement (old cache records, or the face mesh found no
               face in the generated image): centre-anchored patch fallback. */
            const sc2 = destW / Math.max(1, ai.w);
            const sw = ai.w * 1.7, sh = ai.w * 1.25;
            octx.translate(acx, acy); octx.rotate(ang2); octx.scale(sc2, sc2);
            octx.drawImage(ai.img, ai.cx - sw / 2, ai.cy - sh / 2, sw, sh, -sw / 2, -sh / 2, sw, sh);
          }
          octx.restore();
        }
        const g2 = octx.createLinearGradient(0, minY, 0, maxY);
        g2.addColorStop(0, topCol);
        /* Palette matched to the user's sample portraits: the cavity is a deep
           WARM red-brown (maroon-tinted), never neutral grey — the references
           show the interior falling toward the colour of shadowed inner lip,
           with the red channel clearly leading green and blue. */
        /* Toward neutral shadow (user, with screenshot): the maroon/rose pair
           sat close enough to lip colour that the cavity read as lip. */
        g2.addColorStop(0.42, pal ? "rgb(" + pal.midCav.join(",") + ")"
                                  : shade([88, 56, 50], interiorLum * 0.92));  // mid-cavity, shadowed
        g2.addColorStop(1, pal ? "rgb(" + pal.back.join(",") + ")"
                               : shade([112, 68, 62], interiorLum * 0.90));    // toward the tongue
        octx.fillStyle = g2;
        /* Still a TINT, not paint — the photograph shows through and the opening
           reads as shadowed lips rather than a grey shape. But the strength is
           now solved per portrait (see fillA above) instead of a flat 0.12, so a
           dark mouth gets enough to separate from the lips and a pale one is
           left as restrained as before. */
        /* On a portrait whose photo already shows teeth, the warp stretches
           those bright teeth pixels across the whole opening — a lip-contrast
           tint only dims them and the mouth reads as a corner-to-corner grin.
           Cover them properly; the central stamp and the erase bands then
           re-reveal teeth only in the middle, as in the user's reference. */
        if (!noPaint) {
          /* Base fill RESTORED, aperture-proportional (user: "remove the
             greyish part"). The ring interior is warped PHOTO pixels — on a
             sealed-lips portrait a speaking vowel stretches the grey lip
             seam across the whole opening, and no corner shadow or pink
             glow can hide that smear. The 2026-07-31 removal made sense
             when the resting pose was permanently parted (the fill sat on
             the face all day); the mouth now closes at rest, so the fill
             only ever exists mid-speech. Alpha rides the aperture: a small
             parting keeps the restrained tint look, a genuine vowel gets a
             near-solid warm cavity — the palette gradient derived from this
             portrait's own lips — instead of smeared pixels. */
          /* 0.85 → 0.55, onset 0.10 → 0.14 (user: "remove the mouth cavity,
             make it natural") — near-solid paint read as a dark hole. A
             translucent tint keeps the warped photo visible underneath, so
             the opening reads as the subject's own mouth in shadow; the
             strength still grows with the aperture so the seam smear stays
             covered at wide vowels. */
          const baseA = synthSeam ? 1 : smoothstep(0.14, 0.48, openPx / Math.max(1, width)) * 0.55 * it.strength;
          if (synthSeam) {
            // A closed photo has no interior pixels. Mask its original
            // seam with a soft, warm shadow that follows the head angle.
            const top = PP[5], bottom = PP[16];
            const shade = octx.createLinearGradient(top.x, top.y, bottom.x, bottom.y);
            shade.addColorStop(0, "#451e23");
            shade.addColorStop(0.38, "#32161c");
            shade.addColorStop(1, "#74373e");
            octx.fillStyle = shade;
          }
          if (baseA > 0.01) {
            octx.globalAlpha = Math.min(1, baseA);
            octx.fill(path);          // fillStyle is g2, set above
          }
          /* The corner gradient carries the commissure shadow on top, and
             the centre keeps the tongue's pink glow. */
          /* Colour shaping (user request): the cavity reads GREYER toward the
             mouth corners and lighter pinkish-grey at the centre, in the pocket
             between the two teeth rows — which is how a real mouth shades, the
             corners falling into neutral shadow while the centre picks up the
             tongue's warmth. Two overlays on the same ring fill:
             corner grey along the mouth axis, then a soft central pink glow. */
          const cnL = PP[0], cnR = PP[10];
          const hg = octx.createLinearGradient(cnL.x, cnL.y, cnR.x, cnR.y);
          /* corners: darkest of the whole cavity, and WARM — in both sample
             portraits they fall toward near-black brown, never neutral grey */
          const cornerDark = pal
            ? "rgba(" + pal.roof.join(",") + ",0.60)"
            : "rgba(" + shade([62, 40, 36], interiorLum * 0.72).match(/\d+/g).join(",") + ",0.60)";
          /* stops 0.30/0.70 → 0.18/0.82: on a small mouth the old reach put
             grey over 60% of the opening and swamped the pink middle (user
             screenshot) — the shadow now hugs the commissures only */
          hg.addColorStop(0, cornerDark);
          hg.addColorStop(0.18, "rgba(0,0,0,0)");
          hg.addColorStop(0.82, "rgba(0,0,0,0)");
          hg.addColorStop(1, cornerDark);
          // commissure shadow only — trimmed with the rest of the cavity
          // (user: natural, not painted)
          octx.globalAlpha = Math.min(1, fillA * 1.5);
          octx.fillStyle = hg;
          octx.fill(path);
          /* the lighter pinkish warmth sits LOW, at the inner rim of the lower
             lip where the samples show it — not at the geometric mouth centre */
          const dnP = it.down || { x: 0, y: 1 };
          const pcx = (cnL.x + cnR.x) / 2 + dnP.x * openPx * 0.22;
          const pcy = (cnL.y + cnR.y) / 2 + dnP.y * openPx * 0.22;
          // radius 0.30 → 0.38·width: the pink must own the whole middle of
          // a small mouth, not just a spot at its centre
          /* Radius 0.38 → 0.29, alpha 0.48 → 0.30, and a duller pink (user,
             with screenshot): the glow was broad and rosy enough to read as
             MORE LIP. The interior of a mouth is darker and more neutral
             than its lips — the pink is only a hint of tongue warmth. */
          const pg = octx.createRadialGradient(pcx, pcy, 1, pcx, pcy, Math.max(4, width * 0.29));
          const pink = pal ? "rgb(" + pal.tongue.join(",") + ")"
                           : shade([168, 118, 112], Math.min(140, interiorLum * 1.35));
          pg.addColorStop(0, pink);
          pg.addColorStop(1, "rgba(0,0,0,0)");
          octx.globalAlpha = synthSeam ? 0.09 : 0.30;
          octx.fillStyle = pg;
          octx.fill(path);
          /* DEPTH VIGNETTE shaped by the aperture itself (user reference pair):
             a real mouth interior darkens gradually from behind the lips — the
             darkness follows the lens shape of the opening and scales with it.
             An elliptical gradient aligned to the mouth axis, radiusX = mouth
             half-width, radiusY = half the aperture: transparent over the
             central teeth/tongue zone, deepening warm-dark toward the rim.
             Because it is sized by (width, openPx) per frame, the cavity's
             shading tracks the size and shape of the opening while speaking. */
          const mang = Math.atan2(cnR.y - cnL.y, cnR.x - cnL.x);
          const eg = octx.createRadialGradient(0, 0, width * 0.06, 0, 0, width * 0.52);
          const rimRGB = pal ? pal.roof.join(",")
                             : shade([56, 34, 30], interiorLum * 0.55).match(/\d+/g).join(",");
          /* rim 0.55 → 0.30 → 0.20 across three user passes: barely more
             than an edge hint now — the corners carry the only real shadow */
          eg.addColorStop(0, "rgba(" + rimRGB + ",0)");
          eg.addColorStop(0.60, "rgba(" + rimRGB + ",0)");
          eg.addColorStop(1, "rgba(" + rimRGB + ",0.14)");
          /* clip to the ring in untransformed space, THEN enter the mouth
             frame — the gradient's circle becomes the aperture's ellipse */
          octx.save();
          octx.clip(path);
          octx.translate((cnL.x + cnR.x) / 2, (cnL.y + cnR.y) / 2);
          octx.rotate(mang);
          octx.scale(1, Math.max(0.12, openPx / width));
          octx.globalAlpha = 1;
          octx.fillStyle = eg;
          octx.fillRect(-width, -width / Math.max(0.12, openPx / width), width * 2, (width / Math.max(0.12, openPx / width)) * 2);
          octx.restore();
        }
        octx.globalAlpha = 1;
        /* A straight band across the opening, anchored at one edge of the ring
           and clipped to it. Shared by the tint-erase here and the strip drawn
           further down, so the two can never disagree — when they did, a fringe
           of grey survived around the teeth. `dir` is +1 for the upper row
           (anchored at the opening's highest point, growing downward) and -1 for
           the lower row (anchored at its lowest point, growing upward). */
        const teethBand = (gen, dir) => {
          const dnE = gen.dn, TE = gen.T * dir;
          const projE = (q) => q.x * dnE.x + q.y * dnE.y;
          let best = dir > 0 ? 1e9 : -1e9;
          for (const q of gen.chain) {
            const v = projE(q);
            if (dir > 0 ? v < best : v > best) best = v;
          }
          /* The band used to be centred on the chain's EXTREME point, which on
             an asymmetric or tilted mouth sits off to one side, sliding the
             teeth toward a corner. Centre it on the mouth width instead: take
             the warped mouth centre and slide it along the face axis until it
             touches the band's own edge of the opening — right under the top
             lip for the upper row, right above the lower lip for the lower,
             both inside the mouth and both centred across it. */
          const MLb = this.warpPoint(it.pts.mouthL, f), MRb = this.warpPoint(it.pts.mouthR, f);
          const mbx = (MLb.x + MRb.x) / 2, mby = (MLb.y + MRb.y) / 2;
          /* UPPER row: touches the lip's inner edge from inside — no dark gap
             (user request with reference portraits); only an anti-alias hair
             of inset. LOWER row: the opposite (later user request) — it must
             NEVER sit on or below the lower lip, so it is set well back
             INSIDE the mouth, behind the lip's inner margin, and reads as a
             subtle hint deeper in the cavity. */
          if (synthSeam) best = projE(dir > 0 ? PP[5] : PP[16]);
          const inset = synthSeam ? -0.5 * dir : (dir > 0 ? 0.35 : clamp(openPx * 0.10, 1.2, 3.0)) * dir;
          const slide = best + inset - (mbx * dnE.x + mby * dnE.y);
          const ex0 = mbx + dnE.x * slide, ey0 = mby + dnE.y * slide;
          /* Half-LENGTH of the band across the mouth. 0.75 spanned the whole
             aperture and left the ring clip to trim it, so teeth ran corner to
             corner. The user's reference shows them as a small central patch —
             the mouth corners stay dark cavity — so the band now covers only
             the middle of the opening. The anchor is the chain's extreme point,
             which sits at the arch centre, so ±halfE is centred on the mouth.
             Shared by the tint-erase and the draw, so the grey still never
             sits on a tooth and the corners keep their cavity. */
          const acrossE = { x: -dnE.y, y: dnE.x }, halfE = width * (synthSeam ? 0.27 : 0.21);
          const p0 = { x: ex0 - acrossE.x * halfE, y: ey0 - acrossE.y * halfE };
          const p1 = { x: ex0 + acrossE.x * halfE, y: ey0 + acrossE.y * halfE };
          return { p0, p1, p2: { x: p1.x + dnE.x * TE, y: p1.y + dnE.y * TE },
                   p3: { x: p0.x + dnE.x * TE, y: p0.y + dnE.y * TE } };
        };
        const bandPath = (b) => {
          octx.beginPath();
          octx.moveTo(b.p0.x, b.p0.y); octx.lineTo(b.p1.x, b.p1.y);
          octx.lineTo(b.p2.x, b.p2.y); octx.lineTo(b.p3.x, b.p3.y);
          octx.closePath();
        };
        // lift the tint out of BOTH teeth bands, so grey never sits on a tooth
        for (const [gen, dir] of [[genT, 1], [genL, -1]]) {
          if (!gen || noPaint || synthSeam) continue;
          octx.globalCompositeOperation = "destination-out";
          octx.fillStyle = "#000";
          bandPath(teethBand(gen, dir));
          octx.fill();
          octx.globalCompositeOperation = "source-over";
        }
        octx.filter = "none";

        octx.save();
        octx.clip(path);
        // tongue: a soft, low-contrast pink, never a bright shape
        /* The tongue used to need an opening of 6-18% of the mouth width before
           it appeared at all. On a pressed-lips portrait the synthetic ring is
           capped against the outer vermilion so a rim of lip always survives,
           which can hold the opening below that gate — the teeth strip then
           filled the whole aperture and no tongue ever showed. Bring the window
           down so it fades in over a narrow opening too. */
        const lower = smoothstep(width * 0.028, width * 0.105, openPx);
        if (!noPaint && lower > 0.01) {
          /* On a dark mouth the grey has little room to separate from the lips,
             so the tongue carries more of the read — it is warm and chromatic
             where the lips and cavity are both dark and neutral, which is a cue
             luminance alone cannot give. Brightened as well as strengthened, so
             it stays visible against a dark interior rather than merging with it. */
          octx.globalAlpha = lower * (synthSeam ? 0.58 : 0.72 + 0.24 * darkLip);
          /* Place the tongue in the FACE frame, not in image space. The old code
             centred it at ((minX+maxX)/2, maxY) — raw bounding-box coordinates.
             On a tilted head the bbox's lowest point is a mouth CORNER, not the
             middle of the lower lip, so the tongue was being drawn at the
             commissure and then clipped away by the ring: it rendered on an
             upright portrait and vanished on a tilted one. Anchor it at the
             ring's centroid pushed down the face axis instead, and rotate the
             ellipse to match, so it sits in the opening whatever the head does. */
          const dnT2 = it.down || { x: 0, y: 1 };
          let ccx = 0, ccy = 0;
          for (const q of PP) { ccx += q.x; ccy += q.y; }
          ccx /= PP.length; ccy /= PP.length;
          /* Sit the tongue BETWEEN the two teeth rows and set it back in the
             mouth, rather than pushing it down onto the lower lip. Its band is
             the opening minus whatever each teeth strip occupies, so it stays
             clear of both rows by construction and re-centres itself as the
             jaw moves. Narrower than the aperture too — the tongue is a body
             deeper in the mouth, not a fill across the whole opening. */
          const projG = (q) => q.x * dnT2.x + q.y * dnT2.y;
          let loV = 1e9, hiV = -1e9;
          for (const q of PP) { const v = projG(q); if (v < loV) loV = v; if (v > hiV) hiV = v; }
          const tTop = loV + (genT ? genT.T : 0), tBot = hiV - (genL ? genL.T : 0);
          const bandH = Math.max(1, tBot - tTop);
          /* Land the tongue LOW in the band, not dead centre — in the reference
             it rests behind the lower lip with the grey cavity above it, which
             is also where a real tongue lies when the mouth hangs slightly open. */
          const shift = (tTop + bandH * 0.62) - (ccx * dnT2.x + ccy * dnT2.y);
          const tgx = ccx + dnT2.x * shift, tgy = ccy + dnT2.y * shift;
          const tAng = Math.atan2(dnT2.y, dnT2.x) - Math.PI / 2;
          const trx = width * (0.24 + 0.03 * darkLip), trY = bandH * 0.42;
          const tgd = octx.createRadialGradient(tgx, tgy, Math.max(1, openPx * 0.05),
                                                tgx, tgy, Math.max(3, trx * 1.05));
          tgd.addColorStop(0, darkLip > 0.5 ? "#b96f78" : "#a4626a");
          tgd.addColorStop(1, "rgba(140,88,94,0)");
          octx.fillStyle = tgd;
          octx.beginPath();
          octx.ellipse(tgx, tgy, Math.max(1, trx), Math.max(1, trY), tAng, 0, Math.PI * 2);
          octx.fill();
          octx.globalAlpha = 1;
          /* Same reasoning as teethDbg: this is unrecoverable from the rendered
             image on a small mouth. Record whether the ellipse centre actually
             lands inside the ring it is clipped to — if it does not, the fill
             is entirely clipped away and nothing appears however strong it is. */
          this.tongueDbg = {
            gate: +lower.toFixed(3), alpha: +(lower * (0.62 + 0.30 * darkLip)).toFixed(3),
            cx: +tgx.toFixed(1), cy: +tgy.toFixed(1),
            rx: +trx.toFixed(1), ry: +trY.toFixed(1),
            openPx: +openPx.toFixed(1), width: +width.toFixed(1),
            // isPointInPath takes coordinates in the canvas space UNAFFECTED by
            // the current transform, and this context is translated by (-bx,-by)
            centreInRing: octx.isPointInPath(path, tgx - bx, tgy - by),
            layerX: [Math.round(bx), Math.round(by), bw, bh],
          };
        }

        /* Closed-mouth portrait: the photograph has no teeth to reveal, so a
           mouth that only ever opened onto a grey void would look like a hole.
           Draw a restrained set instead — warm off-white, never the bluish
           white of a toothpaste advert — riding the warped lip contours so they
           follow this mouth's own curve. Drawn AFTER the tongue because teeth
           sit in front of it, and clipped to the aperture so they can never
           spill past the lips. */
        if (!noPaint && (genT || genL)) {
          /* A straight band laid across the opening and CLIPPED to it. Bounding
             the strip between the curved lip chain and a straight chord through
             the corners does not work: on a mouth that curves below that chord
             the polygon inverts at the centre and the teeth appear only at the
             two corners — which is exactly what a pressed-lips portrait showed.
             Anchoring the band to the opening's highest point and letting the
             clip trim its ends gives a straight biting edge that is widest at
             the centre and fades out toward the commissures, as teeth do. */
          octx.save();
          /* Clip to the raw aperture ring. Its boundary IS the lip's inner
             edge, which is exactly where the teeth should stop: the enamel
             runs flush up to the lip and the lip occludes it beyond that —
             touching from inside, never painted over the lip (user request;
             an earlier inset ring left a dark gap between lip and teeth,
             which the reference portraits do not show). */
          octx.clip(path);
          /* Upper row first, then the lower one. Each is drawn from its own edge
             of the opening, so as the upper lip lifts and the lower lip drops
             the two rows part with the mouth instead of sliding together.

             Teeth visibility is now precisely tied to lip positions:
             - Upper teeth fade in as upper lip rises (more visible when opened)
             - Lower teeth fade in as lower lip drops (more visible when opened)
             - Cavity remains behind and between the teeth for depth. */
          /* GENERATED DENTAL ARCH — a flat cream rectangle does not read as
             teeth (user feedback, with reference photos). What the references
             actually show: individual teeth with narrow dark separations,
             central incisors widest and a touch longer, neighbours stepping
             narrower and slightly shorter toward the corners, warm ivory with
             the sides falling into shadow, incisal edges gently rounded. All
             of it is generated per portrait: sized by the band (mouth width ×
             aperture), aligned to the face axes, tinted harder on dark lips. */
          for (const [gen, dir, amt] of [[genT, 1, genT && genT.showU], [genL, -1, genL && genL.showL]]) {
            if (!gen || !(amt > 0.01)) continue;
            const b = teethBand(gen, dir);
            /* Teeth visibility opacity is driven by lip position via showU/showL:
               - Upper teeth: fade in as mouth opens (showU uses smoothstep on m.open)
               - Lower teeth: appear only on genuine speech opening (showL gated higher)
               - Both are modulated by lip shape (wide, round, teeth articulation)
               - Result: teeth hide behind lips at rest, reveal naturally during speech */
            // upper row deliberately more SUBTLE than the lower (user request):
            // it sits in shadow under the lip, so it should suggest, not shine
            // lower row markedly softer (user: subtle, a hint behind the lip)
            octx.globalAlpha = Math.min(1, amt * (dir > 0 ? 0.50 + 0.14 * darkLip
                                                          : (0.82 + 0.16 * darkLip) * 0.55));
            const dnE = gen.dn, acr = { x: -dnE.y, y: dnE.x };
            const Lb = Math.hypot(b.p1.x - b.p0.x, b.p1.y - b.p0.y);
            const Tt = gen.T;
            octx.save();
            octx.translate(b.p0.x, b.p0.y);
            octx.rotate(Math.atan2(acr.y, acr.x));
            /* local frame: +x runs across the mouth. After the rotate, local +y
               points UP the face (−dn), so the upper row (growing down into the
               opening, +dn) needs one flip and the lower row (growing up, −dn)
               needs none. */
            octx.scale(1, dir > 0 ? -1 : 1);
            if (dir > 0) {
              /* NATURAL UPPER ARCH (user request, with reference portraits):
                 not a flat band under one smooth curve but six front teeth
                 modelled individually inside ONE continuous fill — separations
                 are shading, never gaps, because gapped teeth read as chiclets
                 against the dark cavity (rejected earlier). Central incisors
                 widest and longest, laterals a step shorter, canines shorter
                 again; the incisal edge scallops down over each tooth and
                 lifts into a shallow cusp at every contact, which is what a
                 real smile line does. Incisal depth stays capped at Tt. */
              const wF = [0.14, 0.16, 0.20, 0.20, 0.16, 0.14];  // canine..centrals..canine
              const lF = [0.76, 0.90, 1.00, 1.00, 0.90, 0.76];  // relative lengths
              const cum = [0]; for (let i = 0; i < 6; i++) cum.push(cum[i] + wF[i]);
              // Recess the sides of the arch in shadow. Extend the enamel
              // behind the upper lip and let the curved opening clip it.
              const ug = octx.createLinearGradient(0, 0, Lb, 0);
              ug.addColorStop(0, "rgba(168,135,123,0)");
              ug.addColorStop(0.22, enamel(0.89));
              ug.addColorStop(0.50, enamel(1.04));
              ug.addColorStop(0.78, enamel(0.89));
              ug.addColorStop(1, "rgba(168,135,123,0)");
              octx.fillStyle = ug;
              octx.beginPath();
              octx.moveTo(0, -Tt);
              octx.lineTo(Lb, -Tt);
              octx.lineTo(Lb, Tt * lF[5] * 0.62);
              for (let i = 5; i >= 0; i--) {
                const xL = cum[i] * Lb, xR = cum[i + 1] * Lb, w = xR - xL;
                const d = Tt * lF[i];
                const cusp = i === 0 ? Tt * lF[0] * 0.62
                                     : Tt * Math.min(lF[i], lF[i - 1]) * 0.78;
                octx.quadraticCurveTo(xR - w * 0.15, d, xL + w * 0.5, d);
                octx.quadraticCurveTo(xL + w * 0.15, d, xL, cusp);
              }
              octx.closePath();
              octx.fill();
              if (Tt >= 3) {
                /* contact shading exactly at the modelled tooth boundaries */
                octx.strokeStyle = "rgba(120,100,86,0.32)";
                octx.lineWidth = 0.7;
                for (let i = 1; i < 6; i++) {
                  const sx = cum[i] * Lb;
                  octx.beginPath();
                  octx.moveTo(sx, Tt * 0.12);
                  octx.lineTo(sx, Tt * Math.min(lF[i], lF[i - 1]) * 0.72);
                  octx.stroke();
                }
              }
            } else if (Tt >= 1.8) {
              /* LOWER row (user: "looking a bit odd"): at ~2 px tall, individual
                 mini-teeth with gaps read as a dotted line of floating squares.
                 A real lower row at a slight opening is a soft CONTINUOUS band —
                 the incisors are narrower and mostly merged at this scale — so
                 draw one rounded band, slightly shorter at the ends, and only
                 hint at separations with faint lines once the band is thick
                 enough for them to read as teeth rather than noise. Skipped
                 entirely below 1.8 px, where any structure is just speckle. */
              const rr = Math.min(Lb * 0.06, Tt * 0.6);
              const ug = octx.createLinearGradient(0, 0, 0, Tt);
              ug.addColorStop(0, enamel(0.963));
              ug.addColorStop(1, enamel(0.838));
              octx.fillStyle = ug;
              octx.beginPath();
              octx.moveTo(rr, 0);
              octx.lineTo(Lb - rr, 0);
              octx.quadraticCurveTo(Lb, 0, Lb, Tt * 0.55);
              octx.lineTo(Lb, Tt - rr);
              octx.quadraticCurveTo(Lb, Tt, Lb - rr, Tt);
              octx.lineTo(rr, Tt);
              octx.quadraticCurveTo(0, Tt, 0, Tt - rr);
              octx.lineTo(0, Tt * 0.55);
              octx.quadraticCurveTo(0, 0, rr, 0);
              octx.closePath();
              octx.fill();
              if (Tt >= 3) {
                octx.strokeStyle = "rgba(120,100,86,0.30)";
                octx.lineWidth = 0.7;
                const nSep = 6;
                for (let i = 1; i < nSep; i++) {
                  const sx = (Lb / nSep) * i;
                  octx.beginPath();
                  octx.moveTo(sx, Tt * 0.18);
                  octx.lineTo(sx, Tt * 0.88);
                  octx.stroke();
                }
              }
            }
            octx.restore();
          }
          octx.restore();
          octx.globalAlpha = 1;
        }
        octx.restore();

        /* Cut the teeth out of the cavity so it shows only BELOW the top row
           and ABOVE the bottom one. The cut must use the same RIGID placement
           the stamp uses — the teeth's true size shifted by the displacement at
           their centre — not their warped, stretched outline. Cutting at the
           stretched outline while stamping at true size is what left a fringe
           of elongated teeth around the stamp. */
        const stamped = !!(col && col.visible && col.upperPoly && this.srcCanvas);
        const polys = [];
        if (col && col.upperPoly) polys.push(col.upperPoly);
        if (col && col.lowerPoly) polys.push(col.lowerPoly);
        if (!noPaint && polys.length) {
          octx.save();
          const dnC = it.down || { x: 0, y: 1 };
          /* Same central band the stamp is clipped to: the grey must only be
             cut away where teeth will actually be stamped, or the corners of
             the mouth turn bright instead of staying dark cavity. */
          {
            const MLc = this.warpPoint(it.pts.mouthL, f), MRc = this.warpPoint(it.pts.mouthR, f);
            const mcx2 = (MLc.x + MRc.x) / 2, mcy2 = (MLc.y + MRc.y) / 2;
            const acrC = { x: -dnC.y, y: dnC.x };
            const hCc = width * 0.21, hDc = width;
            octx.beginPath();
            octx.moveTo(mcx2 - acrC.x * hCc - dnC.x * hDc, mcy2 - acrC.y * hCc - dnC.y * hDc);
            octx.lineTo(mcx2 + acrC.x * hCc - dnC.x * hDc, mcy2 + acrC.y * hCc - dnC.y * hDc);
            octx.lineTo(mcx2 + acrC.x * hCc + dnC.x * hDc, mcy2 + acrC.y * hCc + dnC.y * hDc);
            octx.lineTo(mcx2 - acrC.x * hCc + dnC.x * hDc, mcy2 - acrC.y * hCc + dnC.y * hDc);
            octx.closePath();
            octx.clip();
          }
          octx.globalCompositeOperation = "destination-out";
          octx.fillStyle = "#000";
          const jawDropC = clamp(m.open, 0, 1.3) * 0.16 * width;
          for (const poly of polys) {
            let Q;
            if (stamped) {
              const lower = poly === col.lowerPoly;
              let cx0 = 0, cy0 = 0;
              for (const q of poly) { cx0 += q.x; cy0 += q.y; }
              cx0 /= poly.length; cy0 /= poly.length;
              const c2 = this.warpPoint({ x: cx0, y: cy0 }, f);
              let ddx = c2.x - cx0, ddy = c2.y - cy0;
              if (lower) { ddx += dnC.x * jawDropC; ddy += dnC.y * jawDropC; }
              Q = poly.map((q) => ({ x: q.x + ddx, y: q.y + ddy }));
            } else {
              Q = poly.map((q) => this.warpPoint(q, f));
            }
            octx.beginPath();
            octx.moveTo(Q[0].x, Q[0].y);
            for (let i = 1; i < Q.length; i++) octx.lineTo(Q[i].x, Q[i].y);
            octx.closePath();
            octx.fill();
            // a hair of outset so antialiased edges leave no grey fringe
            octx.lineWidth = 1.6; octx.strokeStyle = "#000"; octx.stroke();
          }
          octx.globalCompositeOperation = "source-over";
          octx.restore();
        }

        octx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = alpha2;
        ctx.drawImage(oc, bx, by);
        ctx.globalAlpha = 1; ctx.filter = "none";
        if (!aiOn) this.stampTeeth(f, it);
        return;
      }

      if (rx < 2 || ry < 1) return;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.globalAlpha = alpha;

      const cavity = new Path2D();
      cavity.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      if (this.blurOK) ctx.filter = "blur(" + Math.max(1, ry * 0.14).toFixed(2) + "px)";
      const col2 = it.colours;
      let topCol2 = "rgba(78,74,78,1)";
      if (col2 && col2.visible) {
        const t = col2.teeth;
        topCol2 = "rgb(" + Math.round(t[0] * 0.82) + "," + Math.round(t[1] * 0.82) + "," + Math.round(t[2] * 0.82) + ")";
      }
      const grd = ctx.createLinearGradient(0, -ry, 0, ry);
      grd.addColorStop(0, topCol2);
      grd.addColorStop(0.42, "#3c3a3d");
      grd.addColorStop(1, "#4a3236");
      ctx.fillStyle = grd;
      ctx.fill(cavity);
      ctx.filter = "none";

      ctx.save();
      ctx.clip(cavity);
      // tongue only — no generated teeth
      const lower = smoothstep(0.28, 0.70, m.open);
      if (lower > 0.01) {
        ctx.globalAlpha = alpha * lower * 0.55;
        const tgd = ctx.createRadialGradient(0, ry, ry * 0.1, 0, ry, Math.max(3, rx * 0.9));
        tgd.addColorStop(0, "#a4626a");
        tgd.addColorStop(1, "rgba(140,88,94,0)");
        ctx.fillStyle = tgd;
        ctx.beginPath();
        ctx.ellipse(0, ry * 0.55, rx * 0.75, ry * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.filter = "none";
    },
  };

  T.render = R;
  T.displace = displace;
})(window.TAS);
