// The acetate: every lyric line is cut as one groove. Bumps = syllables, colour = rhyme family, wide land = new section.
(function () {
  const TAU = Math.PI * 2;
  window.Disc = function (canvas, opts = {}) {
    const ctx = canvas.getContext('2d');
    const face = document.createElement('canvas'), f = face.getContext('2d');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rows = [], size = 0, angle = 0, cut = 1, rings = [], cutting = false, tx = 0, ty = 0, raf = 0, last = 0;

    function seed(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; }
    function layout() {
      let gap = 0; const out = [];
      rows.forEach((r) => { if (r.head) gap += 1; else if (!r.blank) out.push({ ...r, slot: out.length + gap * 1.6 }); });
      const span = Math.max(14, out.length ? out[out.length - 1].slot + 1 : 1);
      const R = size / 2, outer = R * .93, inner = R * .36, step = (outer - inner) / span;
      rings = out.map((r) => ({ ...r, r: outer - r.slot * step, step }));
    }
    function groove(g, ring, portion) {
      const c = size / 2, n = Math.max(1, ring.syl), start = seed(ring.text) * TAU, pts = 300;
      const amp = Math.min(ring.step * .42, size * .011);
      g.beginPath();
      for (let i = 0; i <= pts * portion; i++) {
        const t = i / pts, a = start + t * TAU;
        const inSyl = (t * n) % 1, ch = ring.text.charCodeAt(Math.floor(t * ring.text.length)) || 32;
        const env = t < .86 ? Math.pow(Math.sin(inSyl * Math.PI), 2) : 0;
        const r = ring.r + env * amp * Math.sin(inSyl * TAU * (3 + (ch % 5))) ;
        const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    function paintFace() {
      const c = size / 2, R = c;
      face.width = face.height = size; f.clearRect(0, 0, size, size);
      const base = f.createRadialGradient(c, c, R * .3, c, c, R);
      base.addColorStop(0, '#17171a'); base.addColorStop(.85, '#0b0b0d'); base.addColorStop(1, '#202024');
      f.fillStyle = base; f.beginPath(); f.arc(c, c, R * .985, 0, TAU); f.fill();
      f.strokeStyle = 'rgba(255,255,255,.045)'; f.lineWidth = 1;
      for (let r = R * .35; r < R * .95; r += Math.max(3, size / 190)) { f.beginPath(); f.arc(c, c, r, 0, TAU); f.stroke(); }
      f.lineWidth = Math.max(1.2, size / 560); f.lineJoin = 'round';
      rings.forEach((ring, i) => {
        f.strokeStyle = ring.family < 0 ? 'rgba(214,210,200,.55)' : window.Lyric.METALS[ring.family % window.Lyric.METALS.length];
        groove(f, ring, i === rings.length - 1 ? cut : 1);
      });
      const lab = f.createLinearGradient(c - R * .3, c - R * .3, c + R * .3, c + R * .3);
      lab.addColorStop(0, '#d9a441'); lab.addColorStop(.5, '#8a6420'); lab.addColorStop(1, '#e8c174');
      f.fillStyle = lab; f.beginPath(); f.arc(c, c, R * .3, 0, TAU); f.fill();
      f.fillStyle = '#140f06'; f.textAlign = 'center';
      f.font = `700 ${R * .045}px Unbounded, sans-serif`; f.fillText('LYRICFORGE', c, c - R * .12);
      f.font = `${R * .036}px PlexMono, monospace`;
      f.fillText((opts.title ? opts.title() : 'BLANK ACETATE').slice(0, 22).toUpperCase(), c, c + R * .13);
      f.fillText(`${rings.length} GROOVES`, c, c + R * .2);
      f.fillStyle = '#08080a'; f.beginPath(); f.arc(c, c, R * .028, 0, TAU); f.fill();
    }
    function draw() {
      const c = size / 2;
      ctx.clearRect(0, 0, size, size);
      ctx.save(); ctx.translate(c, c); ctx.rotate(angle); ctx.drawImage(face, -c, -c); ctx.restore();
      if (ctx.createConicGradient) { // fixed light on a turning surface
        const s = ctx.createConicGradient(-.9 + tx * .5, c, c);
        [[0, 0], [.07, .17], [.14, 0], [.5, 0], [.57, .11], [.64, 0], [1, 0]].forEach(([p, a]) => s.addColorStop(p, `rgba(235,225,255,${a})`));
        ctx.fillStyle = s; ctx.beginPath(); ctx.arc(c, c, c * .985, 0, TAU); ctx.arc(c, c, c * .3, 0, TAU, true); ctx.fill();
      }
      const ring = rings[rings.length - 1], r = ring ? ring.r : c * .93; // cutting head rides the newest groove
      const hx = c + Math.cos(-.55) * r, hy = c + Math.sin(-.55) * r, px = size * .97, py = size * .07;
      ctx.strokeStyle = '#b9b6ae'; ctx.lineWidth = size / 90; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(hx + size * .04, hy - size * .09); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = '#2b2b30'; ctx.beginPath(); ctx.arc(px, py, size * .032, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff5630'; ctx.beginPath(); const d = size * .018;
      ctx.moveTo(hx, hy - d * 1.3); ctx.lineTo(hx + d, hy); ctx.lineTo(hx, hy + d * 1.3); ctx.lineTo(hx - d, hy); ctx.fill();
    }
    function tick(t) {
      raf = 0;
      if (!canvas.isConnected) return;
      const dt = Math.min(50, t - last || 16); last = t;
      if (!still) angle += dt * (cutting ? .0042 : .00016);
      if (cut < 1) { cut = Math.min(1, cut + dt / 450); paintFace(); }
      draw();
      if (!still || cut < 1) raf = requestAnimationFrame(tick);
    }
    const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };
    function resize() {
      const w = Math.round(Math.min(1100, canvas.clientWidth * Math.min(2, devicePixelRatio || 1)));
      if (!w || w === size) return;
      size = canvas.width = canvas.height = w; layout(); paintFace(); wake();
    }
    new ResizeObserver(resize).observe(canvas);
    canvas.addEventListener('pointermove', (e) => {
      const b = canvas.getBoundingClientRect(); tx = (e.clientX - b.left) / b.width - .5; ty = (e.clientY - b.top) / b.height - .5;
      if (!still) canvas.style.transform = `perspective(1100px) rotateX(${14 - ty * 16}deg) rotateY(${tx * 18}deg)`;
      wake();
    });
    canvas.addEventListener('click', (e) => { // tap a groove to read its line
      if (!opts.onPick || !rings.length) return;
      const x = e.offsetX / canvas.clientWidth - .5, y = e.offsetY / canvas.clientHeight - .5, d = Math.hypot(x, y) * size;
      const best = rings.reduce((a, b) => Math.abs(b.r - d) < Math.abs(a.r - d) ? b : a);
      opts.onPick(best.text, best.syl);
    });
    return {
      set(text) {
        const before = rings.length; rows = window.Lyric.analyse(text);
        if (size) { layout(); if (rings.length > before && !still) cut = 0; paintFace(); wake(); }
      },
      cutting(v) { cutting = v; wake(); },
      image() { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.drawImage(face, 0, 0); return c; }
    };
  };
})();
