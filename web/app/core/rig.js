/* ============================================================
   rig.js — face geometry, deformation rig, expression model
   Seven user-editable landmarks define everything; brows, cheeks
   and the jaw hinge are derived from them.
   ============================================================ */
window.TAS = window.TAS || {};
(function (T) {
  "use strict";
  const { clamp, lerp, smoothstep } = T.dsp;

  /* Smooth 1-D value noise. Real idle head motion is aperiodic drift, not a
     sum of sinusoids — pure sine sway is the single biggest "it's a robot"
     tell. Hash-based so it's deterministic per seed with zero state. */
  function vnoise(seed, t) {
    const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
    const h = (n) => { const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); };
    return (h(i) * (1 - u) + h(i + 1) * u) * 2 - 1;
  }
  /* Two octaves of drift + a faster tremor octave, all incommensurate. */
  function drift(seed, t) {
    return 0.62 * vnoise(seed, t * 0.42) + 0.28 * vnoise(seed + 7, t * 1.31) + 0.10 * vnoise(seed + 13, t * 3.7);
  }

  /* Posture: people re-settle into a slightly different base pose every few
     seconds and HOLD it — drift alone still orbits one center. Piecewise
     targets per time segment, held for ~85% of the segment, then eased to
     the next. Hash-based, so no state and export stays deterministic. */
  function posture(seed, t, period) {
    const seg = Math.floor(t / period), f = t / period - seg;
    const h = (n) => { const x = Math.sin(n * 157.31 + seed * 269.5) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
    const u = smoothstep(0.85, 1.0, f);
    return h(seg) * (1 - u) + h(seg + 1) * u;
  }

  /* The same held-then-eased posture, but indexed by dsp's PHRASE CLOCK instead
     of wall time. That clock only advances while the speaker is quiet, so the
     ease below — deliberately spread across almost the whole segment rather
     than crammed into the last 15% — happens entirely inside the pause. The
     head therefore holds one pose for the length of a phrase and re-settles at
     the boundary, which is what people actually do; a shift landing mid-word is
     one of the strongest "this is a puppet" tells. */
  function postureAt(seed, x) {
    const seg = Math.floor(x), f = x - seg;
    const h = (n) => { const x2 = Math.sin(n * 157.31 + seed * 269.5) * 43758.5453; return (x2 - Math.floor(x2)) * 2 - 1; };
    const u = smoothstep(0.10, 0.95, f);
    return h(seg) * (1 - u) + h(seg + 1) * u;
  }

  const KEYS = ["eyeL", "eyeR", "mouthL", "mouthR", "mouthTop", "mouthBot", "chin"];
  const META = {
    eyeL: ["left eye", "#6ea8ff"], eyeR: ["right eye", "#6ea8ff"],
    mouthL: ["mouth corner", "#f87171"], mouthR: ["mouth corner", "#f87171"],
    mouthTop: ["upper lip", "#fbbf24"], mouthBot: ["lower lip", "#fbbf24"],
    chin: ["chin", "#4ade80"],
  };

  function defaults(w, h) {
    return {
      eyeL: { x: w * 0.385, y: h * 0.400 }, eyeR: { x: w * 0.615, y: h * 0.400 },
      mouthL: { x: w * 0.432, y: h * 0.660 }, mouthR: { x: w * 0.568, y: h * 0.660 },
      mouthTop: { x: w * 0.500, y: h * 0.640 }, mouthBot: { x: w * 0.500, y: h * 0.684 },
      chin: { x: w * 0.500, y: h * 0.800 },
    };
  }

  /**
   * MediaPipe FaceMesh (478 points) → the seven editable points PLUS an `ext`
   * block of directly MEASURED anatomy. Everything in ext used to be guessed
   * from fixed multiples of the eye span, which is wrong for any face whose
   * proportions differ from the assumed ones (children, glasses, long chins,
   * tilted heads). Measuring it is both more accurate and free — the mesh
   * already contains these points.
   */
  function fromMesh(L, w, h) {
    const P = (i) => ({ x: L[i].x * w, y: L[i].y * h });
    const mid = (...pts) => {
      let x = 0, y = 0;
      for (const p of pts) { x += p.x; y += p.y; }
      return { x: x / pts.length, y: y / pts.length };
    };
    const has = (i) => L.length > i;
    const eyeL = mid(P(33), P(133)), eyeR = mid(P(362), P(263));
    const ext = {
      // brow ridge: centre of each brow arc, plus the inner heads (furrow anchors)
      browL: mid(P(70), P(63), P(105), P(66)), browR: mid(P(300), P(293), P(334), P(296)),
      browInL: P(107), browInR: P(336),
      // eyelid margins — real aperture, so blinks close by the right amount
      lidL: P(159), lidR: P(386), underL: P(145), underR: P(374),
      eyeOuterL: P(33), eyeInnerL: P(133), eyeOuterR: P(263), eyeInnerR: P(362),
      // iris centres (present in the 478-point model) — the anchor for gaze
      irisL: has(468) ? P(468) : eyeL, irisR: has(473) ? P(473) : eyeR,
      // cheek mass that lifts with a smile
      cheekL: P(205), cheekR: P(425),
      nose: P(1), noseBase: P(2),
      // face oval: forehead top, chin, and the two jaw sides at their widest
      top: P(10), jawL: P(234), jawR: P(454),
      // mandible angle ≈ the ear-side jaw corners: the real hinge line
      hingeL: P(132), hingeR: P(361),
      // outer lip contour, for a cavity that reaches the commissures
      lipOuterTop: P(0), lipOuterBot: P(17),
      /* The full inner-lip ring, in order around the aperture. Drawing the
         mouth cavity as an ellipse between four points can never match a real
         mouth — it misses the cupid's bow, the flatter lower lip and the
         corners, so the dark interior sits slightly off the actual lips. This
         is the true opening, straight from the mesh. */
      lipInner: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308,
                 324, 318, 402, 317, 14, 87, 178, 88, 95].map(P),
      // the outer lip border, same order
      lipOuter: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291,
                 375, 321, 405, 314, 17, 84, 181, 91, 146].map(P),
    };
    return {
      eyeL, eyeR,
      mouthL: P(61), mouthR: P(291), mouthTop: P(13), mouthBot: P(14), chin: P(152),
      ext,
    };
  }

  /** Derive the working coordinate frame and the implied anatomy.
   *  `hair` scales the head region to cover the actual hair volume. */
  function derive(p, hair) {
    const midEyeX = (p.eyeL.x + p.eyeR.x) / 2, midEyeY = (p.eyeL.y + p.eyeR.y) / 2;
    let ax = p.eyeR.x - p.eyeL.x, ay = p.eyeR.y - p.eyeL.y;
    const eyeSpan = Math.hypot(ax, ay) || 60;
    ax /= eyeSpan; ay /= eyeSpan;              // unit vector across the face
    const dx = -ay, dy = ax;                   // unit vector down the face
    const mouthCx = (p.mouthL.x + p.mouthR.x) / 2, mouthCy = (p.mouthL.y + p.mouthR.y) / 2;
    const mouthW = Math.hypot(p.mouthR.x - p.mouthL.x, p.mouthR.y - p.mouthL.y) || eyeSpan * 0.55;
    // Measure across the lips, not from the top of a smile to its corners.
    // The same pose works for tilted portraits and different face sizes.
    const gapRatio = Math.max(0, ((p.mouthBot.x - p.mouthTop.x) * dx +
      (p.mouthBot.y - p.mouthTop.y) * dy) / mouthW);
    const faceH = Math.max((p.chin.x - midEyeX) * dx + (p.chin.y - midEyeY) * dy, eyeSpan * 0.9);
    // temporomandibular joint sits just in front of the ears, a little below eye level
    const hingeOff = eyeSpan * 0.20;
    const off = (bx, by, along, down) => ({ x: bx + ax * along + dx * down, y: by + ay * along + dy * down });
    const e = p.ext || null;                      // measured anatomy when a face was detected
    const pick = (measured, fallback) => (measured || fallback);

    // Hinge line: measured mandible angles if available, else the old estimate.
    /* Hinge HEIGHT is anatomical, not landmark-derived. Mesh points 132/361 sit
       at the angle of the mandible, well below the temporomandibular joint —
       using them put the hinge almost level with the mouth, so `t` at the lower
       lip came out near 0.05 and the jaw field's smoothstep gave it essentially
       no weight. The mouth then refused to open at all on some faces. The real
       joint is just in front of the ear, a little below the eye line, which is
       what this offset expresses. The landmarks are still the best source for
       how far APART the two joints are. */
    const hinge = { x: midEyeX + dx * hingeOff, y: midEyeY + dy * hingeOff };
    let hingeHalf;
    if (e && e.hingeL && e.hingeR) {
      hingeHalf = Math.max(Math.hypot(e.hingeR.x - e.hingeL.x, e.hingeR.y - e.hingeL.y) / 2, eyeSpan * 0.6);
    } else {
      hingeHalf = eyeSpan * 1.02;
    }

    /* Head ellipse. It must hug the actual head: the mask in render.js fades
       out only at e=1.55, i.e. ~1.24x the radii, so an over-large ellipse drags
       the shoulders and background along with the head — and swallows the torso
       region entirely, cancelling its lag. Fit it to the face oval when we have
       one, and keep it tight when we do not. */
    /* The face oval is NOT the head. Landmark 10 sits at the top of the
       forehead, and 234/454 at the jaw — so an ellipse fitted to them excludes
       the cranium, the hair and the ears, leaving them behind while the face
       turns. Extend it by anthropometric proportion: the skull rises roughly
       0.34x the forehead-to-chin distance above the hairline, and the head
       including ears is ~1.18x the mandible width. Hair volume cannot be
       inferred from face landmarks at all, so `hair` scales those margins. */
    const hairK = hair === undefined ? 1 : clamp(hair, 0.6, 2.2);
    let head;
    if (e && e.top && e.jawL && e.jawR) {
      const halfW = Math.hypot(e.jawR.x - e.jawL.x, e.jawR.y - e.jawL.y) / 2;
      const topD = (e.top.x - midEyeX) * dx + (e.top.y - midEyeY) * dy;   // negative, up
      const chinD = (p.chin.x - midEyeX) * dx + (p.chin.y - midEyeY) * dy;
      const ovalH = Math.max(chinD - topD, halfW);
      const upD = topD - ovalH * 0.34 * hairK;        // cranium + hair
      const downD = chinD + ovalH * 0.12;             // under the jaw, into the neck
      const midD = (upD + downD) / 2;
      head = {
        cx: midEyeX + dx * midD, cy: midEyeY + dy * midD,
        rx: halfW * 1.18 * hairK, ry: (downD - upD) / 2,
      };
    } else {
      const up = -faceH * 0.85 * hairK, down = faceH * 1.12;
      const midD = (up + down) / 2;
      head = {
        cx: midEyeX + dx * midD, cy: midEyeY + dy * midD,
        rx: eyeSpan * 1.30 * hairK, ry: (down - up) / 2,
      };
    }
    /* Rigid to the ellipse edge, then a long blend outward. A head is a solid
       object: hair, ears and skull must travel with the face as ONE piece, and
       the only place that should stretch is the neck. */
    head.core = 1.0; head.edge = 1.95;
    // Neck pivot: the head rotates about the top of the spine, well below the
    // chin — pivoting at the face centre is what makes 2D heads look like they
    // are sliding rather than turning.
    const neck = { x: p.chin.x + dx * faceH * 0.55, y: p.chin.y + dy * faceH * 0.55 };

    /* Torso: shoulders and chest, starting below the head. Its upper falloff
       and the head's lower falloff meet in the neck, which is what lets the
       neck stretch and twist between them instead of tearing. */
    const torso = {
      cx: p.chin.x + dx * faceH * 1.55, cy: p.chin.y + dy * faceH * 1.55,
      rx: Math.max(head.rx * 1.9, eyeSpan * 2.4), ry: faceH * 1.50,
      core: 0.80, edge: 1.60,
    };

    return {
      ax, ay, dx, dy, eyeSpan, mouthW, faceH, gapRatio,
      midEye: { x: midEyeX, y: midEyeY },
      mouthC: { x: mouthCx, y: mouthCy },
      hinge, hingeHalf, neck, measured: !!e,
      browL: pick(e && e.browL, off(p.eyeL.x, p.eyeL.y, 0, -eyeSpan * 0.34)),
      browR: pick(e && e.browR, off(p.eyeR.x, p.eyeR.y, 0, -eyeSpan * 0.34)),
      browInL: pick(e && e.browInL, off(p.eyeL.x, p.eyeL.y, eyeSpan * 0.22, -eyeSpan * 0.32)),
      browInR: pick(e && e.browInR, off(p.eyeR.x, p.eyeR.y, -eyeSpan * 0.22, -eyeSpan * 0.32)),
      cheekL: pick(e && e.cheekL, off(p.mouthL.x, p.mouthL.y, -eyeSpan * 0.10, -eyeSpan * 0.30)),
      cheekR: pick(e && e.cheekR, off(p.mouthR.x, p.mouthR.y, eyeSpan * 0.10, -eyeSpan * 0.30)),
      lidL: pick(e && e.lidL, off(p.eyeL.x, p.eyeL.y, 0, -eyeSpan * 0.11)),
      lidR: pick(e && e.lidR, off(p.eyeR.x, p.eyeR.y, 0, -eyeSpan * 0.11)),
      underL: pick(e && e.underL, off(p.eyeL.x, p.eyeL.y, 0, eyeSpan * 0.12)),
      underR: pick(e && e.underR, off(p.eyeR.x, p.eyeR.y, 0, eyeSpan * 0.12)),
      irisL: pick(e && e.irisL, p.eyeL), irisR: pick(e && e.irisR, p.eyeR),
      // eye corners: the lid's elliptical falloff spans the measured eye width
      eyeOuterL: pick(e && e.eyeOuterL, off(p.eyeL.x, p.eyeL.y, -eyeSpan * 0.16, 0)),
      eyeInnerL: pick(e && e.eyeInnerL, off(p.eyeL.x, p.eyeL.y, eyeSpan * 0.16, 0)),
      eyeOuterR: pick(e && e.eyeOuterR, off(p.eyeR.x, p.eyeR.y, eyeSpan * 0.16, 0)),
      eyeInnerR: pick(e && e.eyeInnerR, off(p.eyeR.x, p.eyeR.y, -eyeSpan * 0.16, 0)),
      lipInner: (e && e.lipInner) || null,
      // eye aperture drives how far a blink has to travel to actually close
      apertureL: e && e.lidL && e.underL ? Math.hypot(e.underL.x - e.lidL.x, e.underL.y - e.lidL.y) : eyeSpan * 0.23,
      apertureR: e && e.lidR && e.underR ? Math.hypot(e.underR.x - e.lidR.x, e.underR.y - e.lidR.y) : eyeSpan * 0.23,
      head, torso,
    };
  }

  // phrase-scale smoothers for the speech-coupled head terms (see build)
  let nodSm = 0, pitSmS = 0, nodT = -1;
  // one-shot bob at phrase boundaries (see build): when the phrase clock
  // advances through a pause, most boundaries get a single gradual nod
  let bobT = -10, bobAmp = 0, bobPc = -1, bobAcc = 0, bobFired = false;

  /* Emotion basis, after EmoSpeaker's design (Fan et al. — the released repo
     holds no code yet, so this is the paper's approach re-done procedurally):
     CONTENT (lip sync) is decoupled from an EMOTION BASIS of fine-grained
     facial offsets, and the basis is scaled by a CONTINUOUS INTENSITY that
     tracks prosody — the face carries the mood harder on emphasized phrases
     and relaxes toward baseline in quiet stretches, instead of wearing one
     frozen expression.
     Dimensions beyond the original four: `browIn` lifts the inner brow heads
     (grief in `sad`, mild concern in `surprised`); `cheek` is a standing
     cheek raise/slack independent of the smile; `pulse` is how strongly
     prosodic emphasis modulates this emotion's intensity; `headGain` scales
     the head-motion style (a sad speaker moves less, a surprised one more). */
  const EMOTIONS = {
    neutral:   { smile: 0.00, brow: 0.00, squint: 0.00, furrow: 0.00, gain: 1.00, browIn: 0,    cheek: 0,     pulse: 0.20, headGain: 1.00 },
    friendly:  { smile: 0.34, brow: 0.10, squint: 0.06, furrow: 0.00, gain: 1.05, browIn: 0,    cheek: 0.10,  pulse: 0.35, headGain: 1.00 },
    happy:     { smile: 0.78, brow: 0.24, squint: 0.28, furrow: 0.00, gain: 1.15, browIn: 0,    cheek: 0.22,  pulse: 0.50, headGain: 1.10 },
    serious:   { smile: -0.10, brow: -0.12, squint: 0.10, furrow: 0.22, gain: 0.90, browIn: 0,  cheek: -0.05, pulse: 0.15, headGain: 0.80 },
    sad:       { smile: -0.42, brow: 0.14, squint: -0.05, furrow: 0.30, gain: 0.85, browIn: 0.35, cheek: -0.12, pulse: 0.15, headGain: 0.65 },
    surprised: { smile: 0.06, brow: 0.85, squint: -0.35, furrow: 0.00, gain: 1.10, browIn: 0.15, cheek: 0,   pulse: 0.60, headGain: 1.15 },
  };

  /**
   * Build the frame's deformation from an articulation sample plus user gains.
   * a: {jaw, wide, round, teeth, energy, pitch, accent}
   * o: {gain, jawGain, sway, expr, emotion, blink, smileBias}
   */
  function build(p, g, a, o, t) {
    const mw = g.mouthW, es = g.eyeSpan;
    const em = EMOTIONS[o.emotion] || EMOTIONS.neutral;
    const expr = o.expr;

    const contact = clamp(a.contact || 0, 0, 1);
    const seal = clamp(Math.max(contact, a.seal || 0), 0, 1);
    // Rounding narrows the aperture a little, but the old 0.34 factor fought the
    // jaw on every back vowel. A hard lip seal is what actually closes the mouth.
    /* `openScale` lets the app compensate per photograph. A portrait whose lips
       are already parted needs less travel to read as speaking than one shot
       with the lips pressed together, where the same motion barely cracks them
       apart — so the closed case is given more, and everything is trimmed a
       little overall to keep the delivery conversational rather than gaping. */
    const openScale = o.openScale === undefined ? 1 : o.openScale;
    // Blend from a slight parting into a full vowel. A hard minimum would
    // make every soft syllable below that minimum look motionless.
    const rawJaw = clamp(a.jaw * o.gain * o.jawGain, 0, 1.15);
    const closed = 1 - smoothstep(0.005, 0.05, g.gapRatio);
    const rest = o.restOpen ?? 0.155 * closed;
    // Bound the stretch on closed portraits so the lower lip stays visible.
    const jawIn = rest + lerp(rawJaw, 0.56 * Math.tanh(1.8 * rawJaw), closed);
    const jawOpen = jawIn * (1 - 0.12 * a.round) * (1 - seal) * openScale;
    const wide = clamp(a.wide * o.gain, 0, 1) * (1 - seal);
    const round = clamp(a.round * o.gain, 0, 1) * (1 - 0.5 * seal) * (1 - contact);
    const teeth = clamp(a.teeth, 0, 1) * (1 - seal);

    /* Phrase-scale emphasis smoother (0.45 s) — needed here for the emotion
       intensity, and again below for the head couplings. */
    const dtN = nodT < 0 ? 0.016 : Math.min(Math.max(t - nodT, 0), 0.05);
    nodT = t;
    const kN = 1 - Math.exp(-dtN / 0.45);
    nodSm += ((a.accent * 0.4 + a.energy * 0.2) - nodSm) * kN;
    pitSmS += (a.pitch - pitSmS) * kN;

    // Expression: a static emotional baseline plus prosody-driven motion,
    // the same split SadTalker makes between identity expression and audio-driven motion.
    /* EmoSpeaker-style continuous intensity: the emotion basis breathes with
       phrase-scale emphasis (nodSm ∈ ~[0, 0.6]) by each emotion's `pulse`.
       At rest the face relaxes a little below baseline; on an emphasized
       stretch it leans into the mood. */
    const emoInt = expr * (1 + (em.pulse || 0) * (nodSm * 1.5 - 0.30));
    /* ---- naturalness layer (user: speaking expressions feel mechanical) ----
       Three things a real speaking face does that the symmetric channels
       below cannot: (1) the two SIDES never match — one brow leads and the
       smile hangs a few percent lopsided, and the imbalance WANDERS over
       seconds instead of being a fixed offset; (2) emphasis engages the
       EYES (Duchenne): a stressed phrase narrows them slightly, so they
       take part in the speech instead of staying glassy; (3) the brows
       carry a slow conversational wander on top of pure accent-following,
       so two readings of the same line never move identically. Everything
       is gated on speech activity — a silent avatar keeps a calm, nearly
       symmetric face — and the amplitudes sit well under each channel's
       main motion so none of it reads as a tic. */
    const act0 = clamp(a.activity === undefined ? 1 : a.activity, 0, 1);
    const sideB = 0.16 * vnoise(44, t * 0.14);            // brow imbalance, ±16%
    const sideS = 0.12 * vnoise(45, t * 0.11);            // mouth-corner imbalance, ±12%
    const browWander = 0.10 * vnoise(46, t * 0.5) * act0 * expr;
    const duch = nodSm * 0.30 * act0;                     // emphasis narrows the eyes
    // Relax the corners during lip contact and the rounded W in "why".
    const smile = clamp(em.smile * emoInt + o.smileBias + a.energy * 0.06 * expr, -0.8, 1.1)
                * (1 - 0.65 * Math.max(contact, round));
    /* Brows respond to EMPHASIS, not to every wiggle of f0. Tracking pitch
       continuously made them flutter at syllable rate, and because the brow
       control point overlaps the eye socket that flutter was being transmitted
       into the eyeball — most of the "eye movement" was actually the brows. */
    /* o.browBoost: a short raise at the START of a sentence (computed by the
       app from the activity envelope's rising edge) — people flag a new
       thought with their brows before the first stressed syllable. */
    const brow = clamp(em.brow * emoInt + (a.pitch * 0.16 + a.accent * 0.26 + (o.browBoost || 0)) * expr
                       + browWander, -0.7, 1.2);
    const furrow = clamp(em.furrow * emoInt, 0, 1);
    const squint = clamp(em.squint * emoInt + smile * 0.22 + duch, -0.5, 0.8);

    const cps = [];
    const push = (pt, alongV, downV, r) => {
      if (Math.abs(alongV) < 1e-4 && Math.abs(downV) < 1e-4) return;
      cps.push({
        x: pt.x, y: pt.y,
        dx: g.ax * alongV + g.dx * downV,
        dy: g.ay * alongV + g.dy * downV,
        r,
      });
    };
    /* Elliptical control point: falloff radius `ru` along the face's ACROSS
       axis and `rv` along its DOWN axis (see displace in render.js). */
    const pushE = (pt, alongV, downV, ru, rv) => {
      if (Math.abs(alongV) < 1e-4 && Math.abs(downV) < 1e-4) return;
      cps.push({
        x: pt.x, y: pt.y,
        dx: g.ax * alongV + g.dx * downV,
        dy: g.ay * alongV + g.dy * downV,
        r: Math.max(ru, rv), e: 1,
        eax: g.ax, eay: g.ay, edx: g.dx, edy: g.dy,
        ru, rv,
      });
    };

    /* ---- lips ---- */
    /* The two lip controls push in opposite directions, so their radii must be
       small relative to their separation or they simply cancel. They were 6 px
       apart with 25-34 px radii — overlapping almost completely, which is why
       the lips barely parted however far the jaw dropped, and why most of the
       opening was coming from the jaw field alone. */
    /* Wider separation and tighter radii than before. The lower-lip control was
       still reaching the upper lip — both inner margins travelled down together
       (+60.1 vs +60.9 px at a wide vowel), so the mouth barely opened and the
       upper lip descended, which is anatomically backwards. At 0.15 separation
       with a 0.12 radius the lower control's influence at the upper lip is a
       few percent, so each lip is driven only by its own control. */
    const sep = 0.15 * mw;
    const lipTop = { x: p.mouthTop.x - g.dx * sep, y: p.mouthTop.y - g.dy * sep };
    const lipBot = { x: p.mouthBot.x + g.dx * sep, y: p.mouthBot.y + g.dy * sep };
    /* Modest displacement in a moderate radius. Driving the lower lip hard
       through a tight radius concentrated ~76 px of travel inside a 14 px
       falloff and smeared the lip into a funnel. The visible opening on a
       pressed-lips portrait is DRAWN by the renderer, so the warp only has to
       carry the lip with the jaw — it does not have to prise the mouth apart. */
    /* EMPHATIC lips (user request): lip travel rides the stress. Unlike the
       head — which must NOT bob per syllable — the lips are articulators and
       legitimately move at syllable rate: a stressed syllable pulls them
       further off the teeth, an unstressed one stays lazier. */
    const emph = 1 + 0.35 * clamp(a.accent, 0, 1);
    push(lipBot, 0, jawOpen * 0.14 * emph * mw, 0.17 * mw);   // lower lip goes DOWN
    push(lipTop, 0, -jawOpen * 0.08 * emph * mw - round * 0.03 * mw, 0.15 * mw);   // upper lip only ever UP
    // corners: outward when spread, inward and forward when rounded, up when smiling
    const cornerOut = (wide * 0.10 - round * 0.17) * mw + smile * 0.11 * mw;
    const cornerUp = -smile * 0.14 * mw - wide * 0.02 * mw;
    /* Rounding raised 0.055 → 0.075: a rounded vowel now draws the lips
       together over the teeth visibly — COVERING them — instead of only
       narrowing the corners (the renderer's teeth bands fade in step). */
    const pucker = round * 0.075 * mw;
    // lopsided by sideS (±12%, wandering) — a perfectly symmetric smile is
    // the strongest single CG tell on a speaking face (naturalness layer)
    push(p.mouthL, -cornerOut * (1 + sideS), cornerUp * (1 + sideS), 0.34 * mw);
    push(p.mouthR, cornerOut * (1 - sideS), cornerUp * (1 - sideS), 0.34 * mw);
    if (round > 0.01) {                                        // pucker pushes both lips toward the middle
      push(lipTop, 0, pucker * 0.5, 0.16 * mw);
      push(lipBot, 0, -pucker * 0.5, 0.16 * mw);
    }
    // upper lip lifts off the teeth — harder on sibilants (teeth channel) and
    // spread vowels, so retraction visibly SHOWS more of the upper row
    if (teeth > 0.01 || wide > 0.01) push(lipTop, 0, -(teeth * 0.070 + wide * 0.025) * mw, 0.17 * mw);

    /* ---- SMILE NEUTRALISATION (user request, with example portrait) ----
       A portrait shot mid-laugh — wide smile, both teeth rows fully bared —
       is the wrong base pose for speech: every viseme then plays on top of
       a grin. o.smileReduce (0..1, measured by the app from how far the
       mouth corners sit ABOVE the lip centre line) applies a constant
       counter-pose: corners come in and down, the upper lip settles DOWN
       over the upper teeth and the lower lip rises over the lower row, and
       the cheeks relax. This is a static base correction, deliberately
       outside the "upper lip only moves up" articulation rule — that rule
       governs speech motion on top of the (now neutral) base. The warped
       inner-lip ring shrinks with it, so the teeth stamps are clipped
       tighter and genuinely show less enamel. */
    const sr = clamp(o.smileReduce || 0, 0, 1);
    if (sr > 0.01) {
      push(p.mouthL, sr * 0.080 * mw, sr * 0.070 * mw, 0.32 * mw);
      push(p.mouthR, -sr * 0.080 * mw, sr * 0.070 * mw, 0.32 * mw);
      push(lipTop, 0, sr * 0.055 * mw, 0.15 * mw);
      push(lipBot, 0, -sr * 0.075 * mw, 0.17 * mw);
      push(g.cheekL, sr * 0.020 * es, sr * 0.040 * es, 0.30 * es);
      push(g.cheekR, -sr * 0.020 * es, sr * 0.040 * es, 0.30 * es);
    }
    /* ---- MOUTH CLOSURE for open-mouth portraits (user request) ----
       The photo's lips are parted; before the avatar speaks — and again
       after the talk — the mouth must be CLOSED. o.mouthClose (0..1,
       speech-gated by the app: 1 at rest, easing to 0 as speech starts)
       draws the lips together over the photo's own resting gap: the lower
       lip rises over most of it (closing is mandible work) and the upper
       settles the remainder, with a slight overshoot so the inner ring
       truly seals through the control points' falloff. A base correction
       like smileReduce, outside the "upper lip only moves up" articulation
       rule. The collapsed ring does the rest: every interior element —
       photo teeth stamp, cavity, tongue, AI patch — is clipped or faded by
       the aperture, so the closed mouth shows none of them. */
    // Even at zero jaw opening, a portrait can show teeth. Close that
    // original gap on bilabials too. Don't paint a seam on already shut lips.
    const gapRest = (p.mouthBot.x - p.mouthTop.x) * g.dx + (p.mouthBot.y - p.mouthTop.y) * g.dy;
    const mc = Math.max(clamp(o.mouthClose || 0, 0, 1), contact * smoothstep(0.006, 0.025, gapRest / mw));
    if (mc > 0.01) {
      if (gapRest > 0.5) {
        /* CURTAIN closure, deliberately partial. Fully sealing by warp is
           impossible without artifacts: tight opposing margin pushes closed
           the centre first and folded the compressed texture into a pinched
           spindle (user screenshot). Instead the two margins converge
           UNIFORMLY across the whole mouth — elliptical controls, wide
           along the mouth axis, tight down it — closing about two thirds
           of the gap with a vertical gradient well under the fold limit.
           The renderer's drawSeam then paints the residual band as closed
           vermilion, which a warp cannot fake but a fill trivially can. */
        pushE(p.mouthBot, 0, -mc * gapRest * 0.50, 0.45 * mw, 0.15 * mw);
        pushE(p.mouthTop, 0, mc * gapRest * 0.32, 0.45 * mw, 0.14 * mw);
        // the lip BODIES follow their margins so the vermilion compresses
        // gently instead of being left behind
        push(lipBot, 0, -mc * gapRest * 0.30, 0.18 * mw);
        push(lipTop, 0, mc * gapRest * 0.20, 0.16 * mw);
        // corners tuck inward a touch — lips lengthen slightly as they meet
        push(p.mouthL, mc * gapRest * 0.08, 0, 0.20 * mw);
        push(p.mouthR, -mc * gapRest * 0.08, 0, 0.20 * mw);
      }
    }
    /* Lips stretch THIN over an open jaw. The inner edges already move into
       the lips as the mouth opens; drawing the outer vermilion edges toward
       the seam squeezes the band from both sides, which is what a speaking
       mouth actually does. Small and tightly localised, so the skin above and
       the chin below stay put. */
    if (p.ext && p.ext.lipOuterTop && p.ext.lipOuterBot && jawOpen > 0.01) {
      /* The upper lip lifts — it must never descend. It thins because its INNER
         margin rides up as the opening grows, not because its outer border is
         dragged down; pushing that border down was making the whole lip travel
         the wrong way. The lower lip's outer border rides down with the jaw,
         and its own slight lift is what thins it as it stretches. */
      push(p.ext.lipOuterTop, 0, -jawOpen * 0.055 * mw, 0.16 * mw);
      push(p.ext.lipOuterBot, 0, -jawOpen * 0.090 * mw, 0.16 * mw);
    }

    /* ---- cheeks lift with a smile ---- */
    /* duch: the emphasis eye-narrowing is a CHEEK raise as much as a lid
       squeeze — without this component it reads as wincing, with it as
       engagement (naturalness layer). */
    if (Math.abs(smile) > 0.01 || duch > 0.01) {
      const lift = smile * 0.075 + duch * 0.030;
      push(g.cheekL, -smile * 0.03 * es, -lift * es, 0.34 * es);
      push(g.cheekR, smile * 0.03 * es, -lift * es, 0.34 * es);
    }
    /* Standing per-emotion cheek raise (happy/friendly) or slack (sad,
       serious) — independent of the moment-to-moment smile. */
    if (em.cheek) {
      const ck = em.cheek * emoInt;
      push(g.cheekL, -ck * 0.02 * es, -ck * 0.055 * es, 0.32 * es);
      push(g.cheekR, ck * 0.02 * es, -ck * 0.055 * es, 0.32 * es);
    }
    /* ---- cheeks stretch with the jaw (user request) ---- */
    /* A wide-open mouth pulls the cheek mass slightly inward and down — the
       skin between cheekbone and jaw flattens as the mandible drops. Driven
       by the RAW articulation jaw, not jawOpen: jawOpen is floored at the
       parted rest pose (0.48–0.82 depending on portrait), which would leave
       the cheeks permanently stretched at rest. a.jaw is zero at rest, so
       the resting face is untouched and the cheeks travel gradually from a
       small opening to a wide vowel. */
    const cheekJaw = smoothstep(0.30, 0.95, clamp(a.jaw * o.gain * o.jawGain, 0, 1.15)) * (1 - seal);
    if (cheekJaw > 0.01) {
      push(g.cheekL, cheekJaw * 0.016 * es, cheekJaw * 0.030 * es, 0.30 * es);
      push(g.cheekR, -cheekJaw * 0.016 * es, cheekJaw * 0.030 * es, 0.30 * es);
    }

    /* ---- brows ---- */
    if (Math.abs(brow) > 0.005) {
      // tighter falloff so the brow lifts the brow, not the eyeball beneath it
      // one side leads (sideB wanders ±16% over ~7 s) — see naturalness layer
      push(g.browL, 0, -brow * (1 + sideB) * 0.050 * es, 0.21 * es);
      push(g.browR, 0, -brow * (1 - sideB) * 0.050 * es, 0.21 * es);
    }
    if (furrow > 0.005) {
      push(g.browInL, furrow * 0.020 * es, furrow * 0.026 * es, 0.20 * es);
      push(g.browInR, -furrow * 0.020 * es, furrow * 0.026 * es, 0.20 * es);
    }
    /* Inner brow heads UP — the grief/concern shape (sad, mild in surprised).
       Distinct from `brow` (whole brow) and `furrow` (inner heads knit DOWN):
       obliquely raised inner corners are the one configuration the old basis
       could not express, and they are most of what reads as "sad". */
    if (em.browIn) {
      const bi = em.browIn * emoInt;
      push(g.browInL, bi * 0.012 * es, -bi * 0.042 * es, 0.17 * es);
      push(g.browInR, -bi * 0.012 * es, -bi * 0.042 * es, 0.17 * es);
    }

    /* ---- eyes: blink, squint, widening ---- */
    const blink = clamp(o.blink, 0, 1);
    if (blink > 0.002) {
      /* A blink must CLOSE the eye, not lower it (user: "looks like the
         avatar is looking down"). What closes an eye in a warp is the
         RELATIVE travel between lid margin and iris — with a wide radius
         the iris receives ~88% of the lid's displacement and the whole eye
         simply translates down, which IS the glancing-down artifact. So:
         travel is scaled by each eye's own measured aperture (es multiples
         under-closed large-eyed portraits), and the radii are TIGHT
         fractions of that aperture, so the lid margin outruns the iris and
         actually covers it; the lower lid rises to meet it. */
      const apL = Math.hypot(g.underL.x - g.lidL.x, g.underL.y - g.lidL.y) || 0.16 * es;
      const apR = Math.hypot(g.underR.x - g.lidR.x, g.underR.y - g.lidR.y) || 0.16 * es;
      const eyeWL = (g.eyeOuterL && g.eyeInnerL)
        ? Math.hypot(g.eyeOuterL.x - g.eyeInnerL.x, g.eyeOuterL.y - g.eyeInnerL.y) : 1.6 * apL;
      const eyeWR = (g.eyeOuterR && g.eyeInnerR)
        ? Math.hypot(g.eyeOuterR.x - g.eyeInnerR.x, g.eyeOuterR.y - g.eyeInnerR.y) : 1.6 * apR;
      /* Elliptical: wide across the eye (σ ≈ 0.42·eyeW — travel is greatest
         mid-lid and falls off toward the canthi, as a real lid's does), tight
         down the face (σ ≈ 0.40·aperture — the margin outruns the iris and
         covers it instead of carrying it along). A circular radius could not
         do both: tight smeared the lash line into a V, wide dragged the
         whole eye down. */
      pushE(g.lidL, 0, blink * 0.92 * apL, 0.42 * eyeWL, 0.40 * apL);
      pushE(g.lidR, 0, blink * 0.92 * apR, 0.42 * eyeWR, 0.40 * apR);
      pushE(g.underL, 0, -blink * 0.30 * apL, 0.38 * eyeWL, 0.34 * apL);
      pushE(g.underR, 0, -blink * 0.30 * apR, 0.38 * eyeWR, 0.34 * apR);
    }
    if (Math.abs(squint) > 0.01) {
      push(g.underL, 0, -squint * 0.035 * es, 0.15 * es);
      push(g.underR, 0, -squint * 0.035 * es, 0.15 * es);
      if (squint < 0) {                                        // negative squint = eyes widen
        push(g.lidL, 0, squint * 0.030 * es, 0.15 * es);
        push(g.lidR, 0, squint * 0.030 * es, 0.15 * es);
      }
    }

    /* ---- jaw: a hinge rotation, not a translation ---- */
    const jaw = {
      hx: g.hinge.x, hy: g.hinge.y, ux: g.dx, uy: g.dy, sx: g.ax, sy: g.ay,
      len: g.faceH, amount: jawOpen * 0.115, half: g.hingeHalf,
      cx: g.head.cx, cy: g.head.cy, rx: g.head.rx, ry: g.head.ry,
      /* The mandible starts at the mouth line. Everything above it — upper lip,
         nose, cheeks — is fixed to the skull and must NOT be carried down when
         the jaw drops. Without this gate the jaw field pulled the upper lip
         down as the mouth opened, which is the opposite of how a mouth works:
         the upper lip lifts slightly and returns, it never descends. */
      /* The hand-off must be SHORT. A wide transition suppressed the jaw for
         tens of pixels below the mouth line, which froze the lower teeth and
         lower lip along with the upper — so no gap ever opened between the
         rows. Zero at the mouth line, essentially full a short way below it. */
      gx: p.mouthTop.x, gy: p.mouthTop.y, gw: 0.16 * mw,
    };

    /* ---- head pose: aperiodic drift, engagement lean, accent nods ---- */
    // emotion-conditioned motion style: a sad speaker moves less, a
    // surprised one more (EmoSpeaker treats pose style as part of emotion)
    const s = o.sway * (em.headGain || 1);
    /* The nod and pitch couplings used to take accent/energy/f0 RAW, which
       pulse per syllable — the head and neck bobbed at speaking pace (user:
       make it subtle, not at the pace of the speech). Low-pass them (~0.45 s)
       so they carry phrase-scale emphasis: a stressed phrase still leans in,
       but individual syllables no longer jog the head. */
    // smoothers already advanced this frame, before the expression block
    const nod = nodSm, pitSm = pitSmS;
    /* Move the head when the conversation calls for it, not on a timer. `act`
       is the speech-activity envelope: it rides over short gaps inside a phrase
       and falls away at a real silence. A listening head is nearly still —
       constant idle drift is what makes an avatar look like a bobbling toy. */
    const act = clamp(a.activity === undefined ? 1 : a.activity, 0, 1);
    // floors lowered with the amplitude raise: bigger speech motion must not
    // mean a restless listener — rest keeps only a breath of drift
    const live = 0.06 + 0.94 * act;
    /* Posture: a held base pose that re-settles between phrases. When a track
       is playing we index it by dsp's phrase clock, so the shift happens in the
       pause; with no audio (idle preview) we fall back to the old wall-clock
       periods. The three axes share the clock — a real postural shift turns and
       tilts together — but sit at different offsets within it, so a short pause
       may move only one of them and a long one moves all three. */
    const pc = a.pclock || 0;
    const byPhrase = pc > 0;
    const pYaw = byPhrase ? postureAt(31, pc) : posture(31, t, 6.7);
    const pPitch = byPhrase ? postureAt(32, pc + 0.37) : posture(32, t, 4.6);
    const pRoll = byPhrase ? postureAt(33, pc + 0.71) : posture(33, t, 5.3);

    /* One-shot BOB at phrase boundaries (user request): when the phrase clock
       jumps — a genuine pause, i.e. punctuation — roughly half the boundaries
       trigger a single slow nod, eased over ~0.7 s so it reads as settling
       into the next sentence rather than a twitch. Hash of the boundary index
       decides both whether it fires and how big it is, so export replays
       identically. */
    if (bobPc < 0) bobPc = pc;
    /* pclock advances GRADUALLY through a real pause (~0.05/frame), so a
       per-frame delta never crosses 0.30 — accumulate the advance and fire
       once when a pause's total depth passes 0.30 (~100 ms). The old
       per-frame compare only ever fired on synthetic jumps. */
    const dBob = pc - bobPc;
    bobPc = pc;
    if (dBob > 0.005) bobAcc += dBob; else { bobAcc = 0; bobFired = false; }
    if (bobAcc > 0.30 && !bobFired && t - bobT > 1.4) {
      bobFired = true;
      const hb = Math.sin(Math.floor(pc * 41.3) * 91.17) * 43758.5453;
      const rb = hb - Math.floor(hb);
      // fires on ~70% of boundaries, amplitude 0.75–1.2 (user: barely
      // noticeable at 55% / 0.55–1.0)
      if (rb < 0.70) { bobT = t; bobAmp = 0.75 + 0.45 * rb; }
    }
    const eBob = t - bobT;
    // slightly longer arc — a slow settle reads as intent, a quick dip as noise
    const bob = (eBob > 0 && eBob < 0.85) ? Math.sin(Math.PI * (eBob / 0.85)) * bobAmp : 0;

    /* Real heads rotate about the top of the spine in yaw and pitch; they do not
       slide. Drive yaw/pitch/roll as ANGLES about the neck, then derive the
       translation from that rotation, so the axes are coupled the way a neck
       couples them instead of being three independent noise channels. */
    // posture only re-settles while engaged; a still listener holds its pose
    const pg = 0.06 + 0.94 * act;
    /* Conversational head rotation is small — roughly +/-10 deg of yaw. Larger
       swings have to be faked with translation, and translating a head across a
       still photograph smears the background it uncovers, because a 2D warp
       cannot invent the pixels behind a head. Keeping the angles honest is what
       keeps the silhouette clean. */
    /* Amplitudes raised ~1.8x (user: head/body motion was imperceptible while
       speaking). Peak conversational yaw is now ~6 deg at slider 1 — clearly
       visible, still well inside the +/-10 deg conversational range; the
       sliders scale it either way. */
    // yaw posture 0.100 → 0.125 (user: slight head TURN, eyes still on the
    // viewer — the VOR below counter-rotates the irises so gaze holds)
    const yaw = s * (pg * 0.125 * pYaw + live * 0.070 * drift(2, t) + 0.020 * pitSm * act);
    const pitchA = s * (pg * 0.085 * pPitch + live * 0.055 * drift(3, t) + 0.090 * nod
                        - 0.032 * pitSm * act + 0.075 * bob);
    // a turned head naturally counter-rolls slightly — that coupling is what
    // reads as "turning to address you" rather than "drifting".
    // Roll posture 0.016 → 0.028 → 0.045 (user twice: tilt hard to notice):
    // a gradual random head TILT that re-settles at phrase boundaries —
    // ~2.6° peak at slider 1, clearly visible, still an honest tilt.
    const roll = s * (pg * 0.045 * pRoll + live * 0.012 * drift(1, t)) - yaw * 0.055;

    /* Eye contact. When a head turns, the eyes counter-rotate to hold fixation
       — the vestibulo-ocular reflex — which is why someone can glance around
       while still looking at you. Without it the eyes are welded to the skull
       and the avatar reads as staring past the viewer. The iris sits on a
       sphere, so holding gaze while the head yaws by t displaces it within the
       eye opening by about R*sin(t) AGAINST the turn. Applied here, before the
       head transform, so the head carries it. */
    if (o.eyeContact !== false) {
      const R = es * 0.115;                       // eyeball radius in pixels
      /* Compensate only the SLOW part of the head pose — the held posture and
         its drift — not the fast accent nods and pitch wobble. Tracking those
         made the iris twitch a pixel-and-a-half per frame, which reads as
         darting eyes; real fixation is a smooth glide. Gains are deliberately
         gentle: the eye only has to shift a little to stay on the viewer. */
      // MUST mirror the slow terms of `yaw` above — a mismatch makes the eyes
      // drift off gaze exactly when the head moves more
      const yawSlow = s * (pg * 0.125 * pYaw + live * 0.070 * drift(2, t));
      const pitchSlow = s * (pg * 0.048 * pPitch + live * 0.033 * drift(3, t));
      // both against the head's motion: nodding down rolls the eyes up
      const gx = -Math.sin(yawSlow) * R * 1.0;
      const gy = -Math.sin(pitchSlow) * R * 0.9;
      const rad = es * 0.105;                     // tight: move the iris, not the lids
      push(g.irisL, gx, gy, rad);
      push(g.irisR, gx, gy, rad);
    }

    const armLen = Math.hypot(g.head.cx - g.neck.x, g.head.cy - g.neck.y) || g.faceH;
    // Rotating about the neck displaces the head centre by arm*sin(angle):
    // yaw slides it across the face axis, pitch along the down axis.
    // most of the turn should read as foreshortening, not as sliding
    /* Translation coefficients 0.30/0.22 → 0.17/0.12 (user: the neck moves
       too much). The neck is the blend zone between the rigid head and the
       still torso, so every pixel of head translation is neck stretch —
       carry more of the turn as foreshortening instead. */
    const dYaw = armLen * Math.sin(yaw) * 0.17;
    const dPitch = armLen * Math.sin(pitchA) * 0.12;
    const head = {
      cx: g.head.cx, cy: g.head.cy, rx: g.head.rx, ry: g.head.ry,
      core: g.head.core, edge: g.head.edge,
      ang: roll,
      tx: g.ax * dYaw + g.dx * dPitch,
      ty: g.ay * dYaw + g.dy * dPitch,
      scale: 1,
      // foreshortening in the FACE frame: a turned face narrows across,
      // a nodding face shortens vertically. This is the cue that separates
      // "turning to look at you" from "sliding sideways".
      // exaggerate the foreshortening past the literal cosine: it carries the
      // sense of a turn that we deliberately stopped carrying with translation
      sx: Math.cos(yaw * 2.2), sy: Math.cos(pitchA * 2.2),
      axx: g.ax, axy: g.ay, dxx: g.dx, dxy: g.dy,
      yaw, pitch: pitchA,
    };

    /* ---- torso: breathing only ---- */
    const br = o.breathe ? 1 : 0;
    /* The shoulders/trapezius must NOT move with speech (user request):
       speech-coupled sway, pitch lean and the emphasis shoulder-lift are
       gone. The torso keeps only breathing — which is what makes stillness
       read as alive — scaled by the Body motion slider. The head alone
       carries the conversation. */
    const bodyK = (o.body === undefined ? 0.35 : o.body);
    const torso = {
      cx: g.torso.cx, cy: g.torso.cy, rx: g.torso.rx, ry: g.torso.ry,
      core: g.torso.core, edge: g.torso.edge,
      ang: 0,
      tx: 0,
      ty: br * g.eyeSpan * (0.012 * Math.sin(t * 0.85) + 0.005 * vnoise(21, t * 0.3)) * Math.max(0.5, bodyK),
      scale: 1,
    };

    return { cps, jaw, head, torso, mouth: { open: jawOpen, wide, round, teeth, smile, close: mc, gapRatio: g.gapRatio },
             /* the HELD component of the yaw posture — the app's perspective
                switcher picks the Gemini view (left / front / right) from it
                at phrase boundaries; drift and nods deliberately excluded */
             headYawSlow: s * pg * 0.125 * pYaw };
  }

  // postureAt exported so the neural client can precompute the same
  // phrase-boundary view schedule the live preview follows
  T.rig = { KEYS, META, defaults, fromMesh, derive, build, EMOTIONS, postureAt };
})(window.TAS);
