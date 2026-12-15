/* ============================================================
   dsp.js — audio → articulation + prosody track
   Everything here is plain DSP: no models, no network.
   ============================================================ */
// This file is also the player's background worker entry point. Reuse the
// same analysis and viseme code without accessing the DOM in the worker.
if (typeof window === "undefined" && typeof importScripts === "function") {
  self.window = self;
  importScripts("viseme.js");
  self.onmessage = ({data: {channels, sampleRate, opts}}) => {
    const track = self.TAS.dsp.analyse({
      length: channels[0].length, numberOfChannels: channels.length, sampleRate,
      getChannelData: i => channels[i]
    }, opts);
    delete track.feat;
    self.postMessage(track);
  };
}
window.TAS = window.TAS || {};
(function (T) {
  "use strict";
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const norm = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
  const smoothstep = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const ur = re[i + k], ui = im[i + k];
          const br = re[i + k + half], bi = im[i + k + half];
          const vr = br * cr - bi * ci, vi = br * ci + bi * cr;
          re[i + k] = ur + vr; im[i + k] = ui + vi;
          re[i + k + half] = ur - vr; im[i + k + half] = ui - vi;
          const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
  }

  const FPS = 60;

  /* Downsample to ~8 kHz so pitch tracking by autocorrelation stays cheap. */
  function decimate(x, sr, target) {
    const factor = Math.max(1, Math.floor(sr / target));
    const outLen = Math.floor(x.length / factor);
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      let s = 0;
      for (let k = 0; k < factor; k++) s += x[i * factor + k];
      out[i] = s / factor;
    }
    return { data: out, sr: sr / factor };
  }

  /* Normalised autocorrelation pitch estimate. Returns [hz, confidence]. */
  function pitch(x, start, N, sr) {
    const minLag = Math.floor(sr / 400), maxLag = Math.floor(sr / 70);
    if (start < 0 || start + N + maxLag >= x.length) return [0, 0];
    let e0 = 0;
    for (let i = 0; i < N; i++) e0 += x[start + i] * x[start + i];
    if (e0 < 1e-7) return [0, 0];
    let bestLag = 0, best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let s = 0, e1 = 0;
      for (let i = 0; i < N; i++) {
        const a = x[start + i], b = x[start + i + lag];
        s += a * b; e1 += b * b;
      }
      const r = s / Math.sqrt(e0 * e1 + 1e-12);
      if (r > best) { best = r; bestLag = lag; }
    }
    return best > 0.32 && bestLag ? [sr / bestLag, best] : [0, best];
  }

  /* Strongest spectral peak inside a band, parabolically interpolated. */
  function peakIn(mag, binHz, loHz, hiHz, avoidHz) {
    const lo = Math.max(1, Math.floor(loHz / binHz)), hi = Math.min(mag.length - 2, Math.ceil(hiHz / binHz));
    let bi = -1, bv = -1;
    for (let k = lo; k <= hi; k++) {
      if (avoidHz && Math.abs(k * binHz - avoidHz) < 160) continue;
      if (mag[k] > bv && mag[k] >= mag[k - 1] && mag[k] >= mag[k + 1]) { bv = mag[k]; bi = k; }
    }
    if (bi < 0) return 0;
    const a = mag[bi - 1], b = mag[bi], c = mag[bi + 1];
    const d = (a - c) / (2 * (a - 2 * b + c) || 1e-9);
    return (bi + clamp(d, -1, 1)) * binHz;
  }

  /**
   * Analyse an AudioBuffer into a per-frame articulation track.
   * Vowel shape comes from the first two formants — F1 opens the jaw,
   * F2 spreads or rounds the lips — which is far closer to how mouths
   * actually move than a single loudness envelope.
   */
  function analyse(buffer, opts) {
    const sr = buffer.sampleRate, L = buffer.length, chs = buffer.numberOfChannels;
    const mono = new Float32Array(L);
    for (let c = 0; c < chs; c++) { const d = buffer.getChannelData(c); for (let i = 0; i < L; i++) mono[i] += d[i]; }
    if (chs > 1) for (let i = 0; i < L; i++) mono[i] /= chs;

    const low = decimate(mono, sr, 8000);
    const hop = sr / FPS, N = 2048, half = N >> 1, binHz = sr / N;
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const n = Math.max(1, Math.ceil(L / hop));

    const rms = new Float32Array(n), f1 = new Float32Array(n), f2 = new Float32Array(n);
    const hfr = new Float32Array(n), f0 = new Float32Array(n), voiced = new Float32Array(n);
    const cen = new Float32Array(n);
    const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(half);
    const sm = new Float32Array(half);
    const lowHop = low.sr / FPS, lowWin = Math.floor(low.sr * 0.032);

    for (let f = 0; f < n; f++) {
      const start = Math.round(f * hop - half);
      let s = 0;
      for (let i = 0; i < N; i++) {
        const idx = start + i;
        const v = (idx >= 0 && idx < L) ? mono[idx] : 0;
        re[i] = v * win[i]; im[i] = 0; s += v * v;
      }
      rms[f] = Math.sqrt(s / N);
      // Pitch first: the harmonic spacing it reports sets the smoothing width below.
      const [hz, conf] = pitch(low.data, Math.round(f * lowHop - lowWin / 2), lowWin, low.sr);
      f0[f] = hz; voiced[f] = hz > 0 ? clamp((conf - 0.32) * 3, 0, 1) : 0;

      fft(re, im);
      for (let k = 0; k < half; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);

      /* A voiced spectrum is a formant envelope multiplied by a harmonic comb
         spaced F0 apart. Peak-picking the raw spectrum therefore returns the
         loudest HARMONIC near a formant, not the formant — and as F0 drifts,
         which harmonic wins jumps about, so F1/F2 rattle between discrete
         values and the mouth jitters. Averaging over exactly one harmonic
         spacing cancels the comb while leaving the envelope intact. The old
         fixed 5-bin window only did that for F0 ≈ 120 Hz; a 220 Hz voice needs
         ~9 bins, so half its harmonic structure survived. */
      const spacing = hz > 0 ? hz / binHz : 5;
      let W = Math.round(spacing); if (W < 3) W = 3; if (W > 41) W = 41;
      if (!(W & 1)) W++;                                   // odd, so it stays centred
      const halfW = (W - 1) >> 1;
      let acc = 0;
      for (let k = 0; k <= halfW; k++) acc += mag[k];      // running sum: O(n), not O(n·W)
      let cnt = halfW + 1;
      for (let k = 0; k < half; k++) {
        sm[k] = acc / cnt;
        const add = k + halfW + 1, rem = k - halfW;
        if (add < half) { acc += mag[add]; cnt++; }
        if (rem >= 0) { acc -= mag[rem]; cnt--; }
      }
      const a = peakIn(sm, binHz, 220, 1000, 0);
      f1[f] = a;
      f2[f] = peakIn(sm, binHz, Math.max(700, a + 200), 3200, a);
      let hi = 0, tot = 0;
      const b1 = Math.floor(80 / binHz), b2 = Math.floor(3400 / binHz), b3 = Math.min(half - 1, Math.floor(8000 / binHz));
      for (let k = b1; k <= b3; k++) { tot += sm[k]; if (k >= b2) hi += sm[k]; }
      hfr[f] = tot > 1e-9 ? hi / tot : 0;

      /* Spectral centroid of the frication band. This is what separates the
         PLACE of a fricative, and place decides what the lips do: /s/ and /z/
         are alveolar — a narrow jet against the teeth, lips SPREAD, centroid
         up around 5-7 kHz. /ʃ/ /ʒ/ /tʃ/ ("sh", "ch", "j") are postalveolar,
         made further back with a bigger front cavity, so the centroid drops to
         ~2.5-4 kHz — and English speakers ROUND and protrude the lips for
         them. Lumping both under one "fricative" flag spread the lips on every
         "sh", which is the opposite gesture. */
      let cw = 0, cs = 0;
      const c1 = Math.max(1, Math.floor(1800 / binHz));
      for (let k = c1; k <= b3; k++) { cw += sm[k]; cs += sm[k] * k * binHz; }
      cen[f] = cw > 1e-9 ? cs / cw : 0;
    }

    /* Formant tracks still carry frame-scale noise on weak or transitional
       frames. A 5-tap median removes isolated outliers without rounding off the
       genuine step changes at phone boundaries, which a mean filter would. */
    const med5 = (arr) => {
      const src = Float32Array.from(arr), b = [0, 0, 0, 0, 0];
      for (let f = 2; f < n - 2; f++) {
        for (let d = -2; d <= 2; d++) b[d + 2] = src[f + d];
        b.sort((x, y) => x - y);
        arr[f] = b[2];
      }
    };
    med5(f1); med5(f2);

    /* ---- normalise loudness and pitch against this clip ---- */
    const sorted = Float32Array.from(rms).sort();
    const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))] || 1e-6;
    const vf = [];
    for (let f = 0; f < n; f++) if (f0[f] > 0) vf.push(f0[f]);
    vf.sort((a, b) => a - b);
    const medF0 = vf.length ? vf[vf.length >> 1] : 150;

    const jaw = new Float32Array(n), wide = new Float32Array(n), round = new Float32Array(n);
    const teeth = new Float32Array(n), energy = new Float32Array(n), pitchN = new Float32Array(n), accent = new Float32Array(n);

    const seal = new Float32Array(n), activity = new Float32Array(n), pclock = new Float32Array(n);
    /* Two passes. The first decides where each articulator WANTS to be on
       every frame (targets); the second moves it there with mass and
       anticipation (dynamics). Splitting them lets viseme.js replace the
       targets with text-informed ones — when the sentence is known — and
       still get exactly the same motion model on top. */
    const tg = { jaw: new Float32Array(n), wide: new Float32Array(n), round: new Float32Array(n),
                 teeth: new Float32Array(n), seal: new Float32Array(n) };
    let j = 0, w = 0, r = 0, te = 0, sl = 0, envSlow = 0, acc = 0, act = 0;
    let silRun = 0, pc = 0;
    for (let f = 0; f < n; f++) {
      const loud = clamp(rms[f] / p95, 0, 1.3);
      energy[f] = loud;
      const gate = smoothstep(0.045, 0.17, loud);
      const v = voiced[f];

      // F1 ≈ how open the jaw is; F2 ≈ how spread or rounded the lips are
      const openF = norm(f1[f], 300, 760);
      let jawT = (0.62 * openF + 0.38 * Math.pow(loud, 0.7)) * gate;
      if (v < 0.25) jawT = 0.42 * gate * Math.pow(loud, 0.8);       // unvoiced: loudness only
      const spread = norm(f2[f], 1150, 2350) * v;
      /* Rounding needs BOTH a low F2 and a low F1. Keying it on F2 alone made
         open back vowels round: /a/ sits at F1≈730, F2≈1090, which the old
         F2-only rule scored at 0.64 rounding — on the most open vowel there is.
         The F1 term is what separates /u/ (300,870) and /o/ (570,840), which
         really are rounded, from /a/, which is not. */
      const backness = 1 - norm(f2[f], 700, 1400);
      const lowF1 = 1 - norm(f1[f], 420, 700);
      const rnd = backness * lowF1 * v;
      // spread and pucker are antagonists: never let both fire at once
      let wideT = clamp(spread - rnd * 0.8, 0, 1) * gate;
      let roundT = clamp(rnd - spread * 0.8, 0, 1) * gate;
      /* Fricatives — narrow slit, jaw nearly closed. What the LIPS do depends
         on place of articulation, which the centroid above measures: alveolar
         /s z/ spread, postalveolar /ʃ ʒ tʃ dʒ/ round and protrude. The old
         single flag spread the lips for both, so every "sh", "ch" and "j"
         pulled the mouth into a grin at exactly the moment it should pucker. */
      const fric = clamp((hfr[f] - 0.34) * 3.2, 0, 1) * gate * (1 - v * 0.7);
      /* Window measured, not guessed: over real speech the frication centroid
         in this band runs 3.8-5.9 kHz (median 5.2), and synthetic bursts shaped
         like /ʃ/ and /s/ land at 4.4 and 5.9. 4200-5300 puts the median firmly
         on the /s/ side and reserves rounding for the low tail, which matches
         /ʃ ʒ tʃ/ being much rarer than /s z/ in English. */
      const post = 1 - norm(cen[f], 4200, 5300);        // 1 = "sh", 0 = "s"
      /* /f/ and /θ/ are broadband too and their centroid sits right on top of
         /ʃ/, so centroid alone would round the lips for "f" — it shouldn't;
         /f/ is labiodental and roughly lip-neutral. What separates them is
         level: /ʃ/ is a sibilant with a high-energy jet, /f/ is ~12 dB weaker.
         Gate the rounding on strength so only real sibilants pucker. */
      const sib = smoothstep(0.16, 0.34, loud);
      const fricSh = fric * post * sib, fricS = fric * (1 - post);
      // /s/ bares the teeth; for /ʃ/ the protruded lips largely cover them
      const teethT = clamp(fricS + fricSh * 0.35 + spread * 0.25 * gate, 0, 1);
      if (fric > 0.2) {
        jawT = Math.min(jawT, 0.30);
        wideT = Math.max(wideT * (1 - post * 0.7), fricS * 0.70);
        roundT = Math.max(roundT * 0.3, fricSh * 0.55);
      }

      /* Lip seal (/p/ /b/ /m/) is its own articulatory event, not "the level
         dipped". Two ways in: a near-silent stop gap, or a nasal murmur, which
         stays voiced and audible but has almost no high-frequency energy and a
         very low F1 because the mouth is shut and sound leaves via the nose. */
      const stopGap = 1 - smoothstep(0.055, 0.16, loud);
      const nasal = (v > 0.45 && f1[f] < 420 && hfr[f] < 0.16)
        ? clamp(1 - smoothstep(0.18, 0.55, loud), 0, 1) : 0;
      const sealT = clamp(Math.max(stopGap, nasal), 0, 1);
      if (sealT > 0.5) { jawT = 0; wideT *= 1 - sealT; roundT *= 1 - sealT; }

      tg.jaw[f] = jawT; tg.wide[f] = wideT; tg.round[f] = roundT; tg.teeth[f] = teethT; tg.seal[f] = sealT;
    }

    /* Text-informed targets, when the caller knows what was said. */
    let align = null;
    if (opts && (opts.text || opts.phones) && T.viseme && T.viseme.enabled) {
      try {
        align = T.viseme.fuse({ n, fps: FPS, loud: energy, voiced, hfr, f1, f2, cen }, tg, opts);
      } catch (err) { align = null; if (typeof console !== "undefined") console.warn("viseme alignment failed", err); }
    }

    for (let f = 0; f < n; f++) {
      const loud = energy[f];
      const jawT = tg.jaw[f], wideT = tg.wide[f], roundT = tg.round[f], teethT = tg.teeth[f], sealT = tg.seal[f];
      /* Articulator inertia. The mandible is a bone with mass; the lips are
         light muscle. The old constants had this backwards (jaw 0.62 vs lips
         0.34), which let the jaw chatter faster than the lips could move.
         alpha = 1 - exp(-dt/tau) at 60 fps: jaw tau~45 ms, lips tau~25 ms. */
      j += (jawT - j) * (jawT > j ? 0.31 : 0.22);
      w += (wideT - w) * 0.49;
      r += (roundT - r) * 0.49;
      te += (teethT - te) * 0.42;
      sl += (sealT - sl) * (sealT > sl ? 0.55 : 0.30);
      jaw[f] = j; wide[f] = w; round[f] = r; teeth[f] = te; seal[f] = sl;

      /* Speech activity: rises fast when talking starts, decays slowly so it
         rides over the stop gaps and short pauses INSIDE a phrase and only
         falls away at a genuine silence. This is what tells the head when the
         conversation actually needs movement. */
      const talkT = smoothstep(0.06, 0.22, loud);
      act += (talkT - act) * (talkT > act ? 0.30 : 0.018);   // ~0.9 s release
      activity[f] = act;

      /* Posture clock. People do not re-settle their head on a timer — they
         hold a pose for the length of a phrase and shift at the boundary,
         while drawing breath. The old rig re-settled every 4.6-6.7 s of wall
         clock, uncorrelated with the speech, so shifts landed mid-syllable.
         This clock advances ~3 units/second while the speaker is actually
         quiet and is nearly frozen while they talk, so the rig can index its
         posture by it and shift only in the gaps. A stop closure inside a word
         is far too short to move it; a phrase break moves it most of a step. */
      if (loud < 0.06) silRun++; else silRun = 0;
      const pause = smoothstep(6, 14, silRun);       // needs ~100-230 ms of quiet
      pc += (0.03 + 3.0 * pause) / FPS;
      pclock[f] = pc;

      pitchN[f] = f0[f] > 0 ? clamp(Math.log2(f0[f] / medF0) * 12 / 6, -1, 1) : 0;
      envSlow += (loud - envSlow) * 0.04;
      const spike = clamp((loud - envSlow - 0.16) * 3.5, 0, 1);   // stressed syllable
      acc = Math.max(acc * 0.90, spike);
      accent[f] = acc;
    }
    // light smoothing of the pitch contour
    for (let pass = 0; pass < 3; pass++) {
      for (let f = 1; f < n - 1; f++) pitchN[f] = (pitchN[f - 1] + 2 * pitchN[f] + pitchN[f + 1]) / 4;
    }

    /* Anticipatory coarticulation. Lip rounding for /u/ begins during the
       consonants BEFORE it — speakers pre-position articulators for phones they
       have not reached yet. The one-pole filters above are causal, so they can
       only lag. Because the whole clip is analysed offline, a backward pass is
       free: sweep from the end and let each frame borrow from the frame after
       it. Lips anticipate strongly, the jaw far less (it is slower and mostly
       reactive), which is why the coefficients differ. */
    const antic = (arr, k) => {
      for (let f = n - 2; f >= 0; f--) arr[f] = Math.max(arr[f], arr[f + 1] * k);
    };
    antic(round, 0.86);        // ~50 ms of pre-rounding
    antic(wide, 0.78);
    antic(seal, 0.60);         // lips start closing before the stop lands
    antic(jaw, 0.55);

    // A closure is a contact constraint. The low-pass filters otherwise
    // leave a small gap on short stops and keep the next vowel half shut.
    const contact = align?.contact;
    if (contact) {
      for (let f = 0; f < n; f++) {
        if (contact[f]) seal[f] = 1;
        else if (contact[f - 1]) seal[f] = Math.min(seal[f], 0.35);
        else if (contact[f - 2]) seal[f] = Math.min(seal[f], 0.15);
      }
    }

    /* Anticipation smears each channel backwards independently, which lets
       spread and pucker overlap again even though they were made antagonistic
       per-frame above. Re-impose the constraint AFTER the smear: whichever
       gesture dominates wins, the other is suppressed rather than both being
       cancelled toward zero. */
    for (let f = 0; f < n; f++) {
      const w0 = wide[f], r0 = round[f];
      if (w0 >= r0) { wide[f] = clamp(w0 - r0 * 0.65, 0, 1); round[f] = r0 * 0.12; }
      else { round[f] = clamp(r0 - w0 * 0.65, 0, 1); wide[f] = w0 * 0.12; }
    }

    return { fps: FPS, n, dur: L / sr, jaw, wide, round, teeth, seal, contact, energy, activity, pclock, pitch: pitchN, accent,
             align: align && align.used ? align : null, alignTried: align,
             feat: { voiced, hfr, f1, f2, cen, f0 } };
  }

  const KEYS_T = ["jaw", "wide", "round", "teeth", "seal", "contact", "energy", "activity", "pclock", "pitch", "accent"];
  const ZERO = { jaw: 0, wide: 0, round: 0, teeth: 0, seal: 0, energy: 0, activity: 0, pclock: 0, pitch: 0, accent: 0 };
  /* Channels that must HOLD past the end of the clip rather than decay to zero.
     pclock is a monotonic clock, not a pose: fading it out would run the head's
     posture backwards through every shift it made, in 180 ms. */
  const HOLD = { pclock: 1 };
  function sample(track, t) {
    if (!track || t < 0) return ZERO;
    const f = t * track.fps, i = Math.floor(f);
    const last = track.n - 1;
    // Past the end, ease the last pose out over ~180 ms instead of snapping to
    // zero — a hard cut leaves the mouth visibly jumping shut on the last frame.
    if (i >= last) {
      const over = (t - last / track.fps);
      const k = clamp(1 - over / 0.18, 0, 1);
      const o = {};
      for (const key of KEYS_T) {
        const v = track[key] ? track[key][last] : 0;
        o[key] = HOLD[key] ? v : v * k;
      }
      return o;
    }
    const k = f - i, o = {};
    for (const key of KEYS_T) {
      if (!track[key]) { o[key] = 0; continue; }
      o[key] = lerp(track[key][i], track[key][i + 1], k);
    }
    return o;
  }

  /* Formant-based synthetic speech — lets the whole pipeline be tested offline. */
  function demoSpeech(context, seconds) {
    const sr = context.sampleRate, L = Math.floor(sr * seconds);
    const buf = context.createBuffer(1, L, sr);
    const d = buf.getChannelData(0);
    const vowels = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [660, 1720]];
    let i = 0, ph0 = 0, p1 = 0, p2 = 0, f0v = 120;
    while (i < L) {
      const syllable = Math.random() > 0.22;
      const dur = Math.floor(sr * (syllable ? 0.11 + Math.random() * 0.15 : 0.05 + Math.random() * 0.09));
      const [F1, F2] = vowels[(Math.random() * vowels.length) | 0];
      f0v = clamp(f0v + (Math.random() - 0.5) * 30, 95, 190);
      for (let k = 0; k < dur && i < L; k++, i++) {
        const env = Math.sin(Math.PI * clamp(k / dur, 0, 1));
        if (syllable) {
          ph0 += 2 * Math.PI * f0v / sr; p1 += 2 * Math.PI * F1 / sr; p2 += 2 * Math.PI * F2 / sr;
          const glottal = Math.max(0, Math.sin(ph0)) - 0.28;
          d[i] = env * 0.55 * (glottal * (0.6 * Math.sin(p1) + 0.32 * Math.sin(p2) + 0.35));
        } else {
          d[i] = env * 0.09 * (Math.random() * 2 - 1);
        }
      }
      if (Math.random() > 0.84) i += Math.floor(sr * (0.13 + Math.random() * 0.28));
    }
    return buf;
  }

  T.dsp = { fft, analyse, sample, demoSpeech, FPS, clamp, lerp, norm, smoothstep };
})(window.TAS);
