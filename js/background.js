// ============================================================
// Анимированный фон: медленно дрейфующие геометрические символы
// геймпада PlayStation (○ △ ✕ □) в фиолетово-синей палитре.
// ============================================================

const GLYPHS = ['○', '△', '✕', '□'];
const COLORS = ['#7c3aed', '#2563eb', '#a855f7', '#e11d8f', '#38bdf8'];

export function initBackground(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let symbols = [];

  function makeSymbol() {
    return {
      glyph: GLYPHS[(Math.random() * GLYPHS.length) | 0],
      x: Math.random() * w,
      y: Math.random() * h,
      size: 14 + Math.random() * 46,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.004,
      vx: (Math.random() - 0.5) * 0.18,
      vy: (Math.random() - 0.5) * 0.18,
      color: COLORS[(Math.random() * COLORS.length) | 0],
      alpha: 0.05 + Math.random() * 0.13
    };
  }

  function build() {
    const count = Math.max(14, Math.min(90, Math.round((w * h) / 42000)));
    symbols = Array.from({ length: count }, makeSymbol);
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth || window.innerWidth;
    h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    build();
  }

  let last = performance.now();

  function frame(now) {
    const dt = Math.min(48, now - last);
    last = now;

    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const s of symbols) {
      s.x += s.vx * dt * 0.06;
      s.y += s.vy * dt * 0.06;
      s.rot += s.vr * dt * 0.06;

      const pad = 90;
      if (s.x < -pad) s.x = w + pad;
      if (s.x > w + pad) s.x = -pad;
      if (s.y < -pad) s.y = h + pad;
      if (s.y > h + pad) s.y = -pad;

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = s.color;
      ctx.font = `${s.size}px 'Orbitron', sans-serif`;
      ctx.fillText(s.glyph, 0, 0);
      ctx.restore();
    }

    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);
}
