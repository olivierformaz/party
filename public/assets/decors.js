/* Tapis Rouge — décors animés (cinéma et fêtes) et ouvertures.
   Tout est dessiné par le navigateur (aucun fichier, dessins originaux). */
(function () {
  'use strict';
  const TR = (window.TR = window.TR || {});
  const h = TR.h;
  const W = 1920, H = 1080, TAU = Math.PI * 2;
  const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function offscreen(w, hh, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = hh;
    draw(c.getContext('2d'), c);
    return c;
  }
  // point lumineux flou (poussière, étoiles, paillettes)
  const glow = (r, g, b) => offscreen(32, 32, (x) => {
    const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.35, `rgba(${r},${g},${b},.55)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
  });

  // Toile animée : une boucle par décor, en pause quand la scène n'est pas affichée
  function canvasLoop(o, init, frame, fps) {
    const k = o.preview ? 0.5 : 1;
    const cv = h('canvas', { class: 'dc-cv', width: W * k, height: H * k });
    const g = cv.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    const st = init(g) || {};
    let raf = 0, alive = true, last = 0, acc = 0;
    const loop = (ts) => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      const t = ts / 1000;
      let dt = last ? Math.min(0.1, t - last) : 1 / 60;
      last = t;
      if (cv.offsetParent === null) return;
      if (fps) { acc += dt; if (acc < 1 / fps) return; dt = acc; acc = 0; }
      frame(g, dt, t, st);
    };
    if (reduce()) frame(g, 0, 0, st); else raf = requestAnimationFrame(loop);
    return { el: cv, stop() { alive = false; cancelAnimationFrame(raf); } };
  }

  const D = {};

  // ---------------------------------------------------------------- lumière de scène
  D.lumiere = {
    label: 'Lumière de scène', layer: 'back',
    make: (o) => canvasLoop(o, () => {
      const AX = W / 2, AY = -160;
      const cone = offscreen(W, H, (c) => {
        for (let i = 0; i < 8; i++) {
          const hw = 780 - i * 64, top = 26 - i * 2;
          const gr = c.createLinearGradient(0, 0, 0, H);
          gr.addColorStop(0, 'rgba(255,240,205,.075)'); gr.addColorStop(0.5, 'rgba(255,232,185,.04)'); gr.addColorStop(1, 'rgba(255,226,175,0)');
          c.fillStyle = gr;
          c.beginPath(); c.moveTo(AX - top, AY); c.lineTo(AX + top, AY); c.lineTo(AX + hw, H + 60); c.lineTo(AX - hw, H + 60); c.closePath(); c.fill();
        }
        const rg = c.createRadialGradient(AX, 0, 0, AX, 0, 300);
        rg.addColorStop(0, 'rgba(255,246,222,.45)'); rg.addColorStop(1, 'rgba(255,246,222,0)');
        c.fillStyle = rg; c.fillRect(0, 0, W, 420);
      });
      const spot = glow(255, 236, 196);
      const n = o.preview ? 70 : 170;
      const mk = (any) => ({ x: AX + rnd(-760, 760), y: any ? rnd(0, H) : rnd(-20, H), vx: rnd(-9, 9), vy: rnd(-12, 5), r: rnd(1.4, 4.2), ph: rnd(0, TAU), f: rnd(0.6, 2.2) });
      return { cone, spot, AX, AY, dust: Array.from({ length: n }, () => mk(true)), mk, fl: 1, flT: 0 };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      s.flT -= dt;
      if (s.flT <= 0) { s.fl = 0.82 + Math.random() * 0.18; s.flT = 1 / 12; }
      const sway = Math.sin(t * 0.3) * 0.02;
      g.save(); g.globalAlpha = s.fl;
      g.translate(s.AX, s.AY); g.rotate(sway); g.translate(-s.AX, -s.AY);
      g.drawImage(s.cone, 0, 0, W, H);
      g.restore();
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < s.dust.length; i++) {
        const d = s.dust[i];
        d.x += d.vx * dt; d.y += d.vy * dt; d.ph += d.f * dt;
        if (d.y < -20 || d.y > H + 20 || d.x < 60 || d.x > W - 60) { s.dust[i] = s.mk(true); continue; }
        const hw = 24 + ((d.y - s.AY) / (H + 60 - s.AY)) * 756;
        const rel = Math.abs(d.x - s.AX - sway * (d.y - s.AY)) / hw;
        if (rel >= 1) continue;
        g.globalAlpha = Math.max(0, (1 - rel * rel) * (0.45 + 0.45 * Math.sin(d.ph)) * (1 - (d.y / H) * 0.55));
        const r = d.r * 3;
        g.drawImage(s.spot, d.x - r, d.y - r, r * 2, r * 2);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }),
  };

  // ---------------------------------------------------------------- projecteurs d'avant-première
  D.gala = {
    label: 'Projecteurs d’avant-première', layer: 'back',
    make: () => {
      const el = h('div', { class: 'dc-gala' });
      for (const [x, a, d, delay] of [[16, 26, 7.5, -1], [37, 20, 9.4, -6], [63, 22, 8.6, -3], [84, 27, 10.2, -8]]) {
        el.appendChild(h('div', { class: 'dc-beam', style: `left:${x}%;--a:${a}deg;animation-duration:${d}s;animation-delay:${delay}s` }));
      }
      el.appendChild(h('div', { class: 'dc-gala-glow' }));
      return { el, stop() {} };
    },
  };

  // ---------------------------------------------------------------- ampoules de marquise
  D.marquise = {
    label: 'Ampoules de marquise', layer: 'back', rootClass: 'dc-no-frame',
    make: () => {
      const el = h('div', { class: 'dc-marquise' });
      const x0 = 152, x1 = 1768, y0 = 36, y1 = 1044, nx = 40, ny = 25;
      const pts = [];
      for (let i = 0; i < nx; i++) pts.push([x0 + (i * (x1 - x0)) / nx, y0]);
      for (let i = 0; i < ny; i++) pts.push([x1, y0 + (i * (y1 - y0)) / ny]);
      for (let i = 0; i < nx; i++) pts.push([x1 - (i * (x1 - x0)) / nx, y1]);
      for (let i = 0; i < ny; i++) pts.push([x0, y1 - (i * (y1 - y0)) / ny]);
      pts.forEach(([x, y], i) => el.appendChild(h('i', { class: 'b' + (i % 3), style: `left:${x}px;top:${y}px` })));
      el.appendChild(h('div', { class: 'dc-marq-line' }));
      return { el, stop() {} };
    },
  };

  // ---------------------------------------------------------------- pellicule
  D.pellicule = {
    label: 'Pellicule qui défile', layer: 'back',
    make: () => {
      const el = h('div', { class: 'dc-film' },
        h('div', { class: 'dc-strip s1' }, h('div', { class: 'dc-reel' })),
        h('div', { class: 'dc-strip s2' }, h('div', { class: 'dc-reel' })));
      return { el, stop() {} };
    },
  };

  // ---------------------------------------------------------------- pluie de paillettes
  D.paillettes = {
    label: 'Pluie de paillettes dorées', layer: 'front',
    make: (o) => canvasLoop(o, () => {
      const cols = ['#f7d77e', '#e9b949', '#fff1c4', '#cf9a33', '#ffe08f'];
      const spark = glow(255, 244, 214);
      const mk = (any) => ({ x: rnd(150, W - 150), y: any ? rnd(-H, H) : rnd(-160, -20), vy: rnd(55, 120), sw: rnd(18, 60), swf: rnd(0.4, 1.3), swp: rnd(0, TAU), rot: rnd(0, TAU), vr: rnd(-2.2, 2.2), fl: rnd(0, TAU), vf: rnd(3, 8), w: rnd(10, 18), hh: rnd(6, 10), col: pick(cols), dot: Math.random() < 0.22 });
      return { mk, spark, p: Array.from({ length: o.preview ? 55 : 140 }, () => mk(true)) };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      for (let i = 0; i < s.p.length; i++) {
        const p = s.p[i];
        p.y += p.vy * dt; p.rot += p.vr * dt; p.fl += p.vf * dt;
        if (p.y > H + 30) { s.p[i] = s.mk(false); continue; }
        if (p.y < -30) continue;
        const x = p.x + Math.sin(t * p.swf + p.swp) * p.sw;
        const c = Math.cos(p.fl), shine = Math.abs(c);
        if (p.dot) {
          g.globalAlpha = 0.35 + 0.65 * shine;
          const r = 7 + shine * 5;
          g.drawImage(s.spark, x - r, p.y - r, r * 2, r * 2);
          continue;
        }
        g.save();
        g.translate(x, p.y); g.rotate(p.rot); g.scale(1, Math.max(0.08, shine));
        g.globalAlpha = 0.6 + 0.4 * shine;
        g.fillStyle = p.col; g.fillRect(-p.w / 2, -p.hh / 2, p.w, p.hh);
        if (shine > 0.9) { g.globalAlpha = (shine - 0.9) * 8; g.fillStyle = '#fffdf2'; g.fillRect(-p.w / 2, -p.hh / 2, p.w, p.hh); }
        g.restore();
      }
      g.globalAlpha = 1;
    }),
  };

  // ---------------------------------------------------------------- pop-corn
  D.popcorn = {
    label: 'Pop-corn qui saute', layer: 'back',
    make: (o) => canvasLoop(o, () => {
      const sprites = [0, 1, 2, 3].map(() => offscreen(96, 96, (c) => {
        c.translate(48, 48);
        const blobs = Array.from({ length: 6 }, () => [rnd(-16, 16), rnd(-14, 14), rnd(11, 19)]);
        for (const [x, y, r] of blobs) {
          const gr = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
          gr.addColorStop(0, '#fffdf6'); gr.addColorStop(0.6, '#fbeed0'); gr.addColorStop(1, '#e3c486');
          c.fillStyle = gr; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
        }
        c.fillStyle = '#b7782c';
        for (let i = 0; i < 2; i++) { c.beginPath(); c.ellipse(rnd(-10, 10), rnd(6, 16), rnd(4, 7), rnd(2, 4), rnd(0, 3), 0, TAU); c.fill(); }
        c.fillStyle = 'rgba(214,160,60,.35)';
        c.beginPath(); c.arc(rnd(-6, 6), rnd(-6, 6), 5, 0, TAU); c.fill();
      }));
      return { sprites, p: [], next: 0.2 };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      s.next -= dt;
      const max = o.preview ? 16 : 34;
      if (s.next <= 0 && s.p.length < max) {
        const burst = Math.random() < 0.3 ? 3 : 1;
        const x0 = rnd(260, W - 260);
        for (let k = 0; k < burst; k++) s.p.push({ x: x0 + rnd(-40, 40), y: H + 50, vx: rnd(-170, 170), vy: rnd(-1250, -820), rot: rnd(0, TAU), vr: rnd(-7, 7), sz: rnd(58, 92), sp: pick(s.sprites) });
        s.next = rnd(0.12, 0.45);
      }
      for (let i = s.p.length - 1; i >= 0; i--) {
        const p = s.p[i];
        p.vy += 1500 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.y > H + 80 && p.vy > 0) { s.p.splice(i, 1); continue; }
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        g.drawImage(p.sp, -p.sz / 2, -p.sz / 2, p.sz, p.sz);
        g.restore();
      }
    }),
  };

  // ---------------------------------------------------------------- flashs des photographes
  D.flashs = {
    label: 'Flashs des photographes', layer: 'front',
    make: (o) => canvasLoop(o, () => {
      const sprite = offscreen(320, 320, (c) => {
        const gr = c.createRadialGradient(160, 160, 0, 160, 160, 160);
        gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.08, 'rgba(255,255,255,.95)'); gr.addColorStop(0.25, 'rgba(235,242,255,.35)'); gr.addColorStop(1, 'rgba(220,232,255,0)');
        c.fillStyle = gr; c.fillRect(0, 0, 320, 320);
        c.translate(160, 160);
        for (const a of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
          c.save(); c.rotate(a);
          const len = a % (Math.PI / 2) === 0 ? 158 : 90;
          const lg = c.createLinearGradient(-len, 0, len, 0);
          lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.5, 'rgba(255,255,255,.9)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
          c.fillStyle = lg; c.fillRect(-len, -2, len * 2, 4);
          c.restore();
        }
      });
      return { sprite, f: [], next: 0.4, dirty: true };
    }, (g, dt, t, s) => {
      s.next -= dt;
      if (s.next <= 0) {
        const n = Math.random() < 0.3 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const z = Math.random();
          const x = z < 0.55 ? rnd(170, W - 170) : z < 0.78 ? rnd(160, 430) : rnd(W - 430, W - 160);
          const y = z < 0.55 ? rnd(800, 1040) : rnd(160, 1020);
          s.f.push({ x, y, age: -k * 0.09, life: rnd(0.22, 0.34), sz: rnd(0.55, 1.15) });
        }
        s.next = rnd(0.18, 1.2);
      }
      if (!s.f.length && !s.dirty) return;
      g.clearRect(0, 0, W, H);
      s.dirty = false;
      let veil = 0;
      g.globalCompositeOperation = 'lighter';
      for (let i = s.f.length - 1; i >= 0; i--) {
        const f = s.f[i];
        f.age += dt;
        if (f.age < 0) continue;
        const k = 1 - f.age / f.life;
        if (k <= 0) { s.f.splice(i, 1); s.dirty = true; continue; }
        const a = k * k;
        veil = Math.max(veil, a);
        g.globalAlpha = a;
        const r = 200 * f.sz * (0.8 + 0.2 * k);
        g.drawImage(s.sprite, f.x - r, f.y - r, r * 2, r * 2);
      }
      g.globalCompositeOperation = 'source-over';
      if (veil > 0) { g.globalAlpha = veil * 0.06; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); }
      g.globalAlpha = 1;
    }),
  };

  // ---------------------------------------------------------------- ciel étoilé
  D.etoiles = {
    label: 'Ciel étoilé et étoiles filantes', layer: 'back',
    make: (o) => canvasLoop(o, () => {
      const dot = glow(255, 246, 226);
      const stars = Array.from({ length: o.preview ? 90 : 190 }, () => ({ x: rnd(140, W - 140), y: H * 0.86 * Math.pow(Math.random(), 1.35), r: rnd(1.2, 3.4), base: rnd(0.2, 0.75), tw: rnd(0.7, 2.8), ph: rnd(0, TAU), big: Math.random() < 0.07 }));
      return { dot, stars, shoot: null, next: rnd(2, 5) };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      for (const st of s.stars) {
        const a = Math.max(0, Math.min(1, st.base + 0.35 * Math.sin(t * st.tw + st.ph)));
        g.globalAlpha = a;
        const r = st.r * (st.big ? 3.2 : 2.2);
        g.drawImage(s.dot, st.x - r, st.y - r, r * 2, r * 2);
        if (st.big) {
          g.globalAlpha = a * 0.55; g.fillStyle = '#fff6e0';
          g.fillRect(st.x - 16, st.y - 0.75, 32, 1.5); g.fillRect(st.x - 0.75, st.y - 16, 1.5, 32);
        }
      }
      s.next -= dt;
      if (!s.shoot && s.next <= 0) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        s.shoot = { x: dir > 0 ? rnd(250, 900) : rnd(1020, 1670), y: rnd(60, 330), vx: dir * rnd(900, 1250), vy: rnd(260, 420), age: 0, life: rnd(0.7, 1.1) };
        s.next = rnd(4, 9);
      }
      if (s.shoot) {
        const m = s.shoot;
        m.age += dt; m.x += m.vx * dt; m.y += m.vy * dt;
        const k = 1 - m.age / m.life;
        if (k <= 0) s.shoot = null;
        else {
          const tx = m.x - m.vx * 0.22, ty = m.y - m.vy * 0.22;
          const gr = g.createLinearGradient(tx, ty, m.x, m.y);
          gr.addColorStop(0, 'rgba(255,240,210,0)'); gr.addColorStop(1, `rgba(255,250,235,${0.9 * k})`);
          g.globalAlpha = 1; g.strokeStyle = gr; g.lineWidth = 2.5; g.lineCap = 'round';
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(m.x, m.y); g.stroke();
          g.globalAlpha = k; g.drawImage(s.dot, m.x - 9, m.y - 9, 18, 18);
        }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }),
  };

  // ---------------------------------------------------------------- vieux film
  function noiseTiles(n, w, hh) {
    return Array.from({ length: n }, () => offscreen(w, hh, (c) => {
      const im = c.createImageData(w, hh), d = im.data;
      for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = Math.random() < 0.5 ? 255 : 0; }
      c.putImageData(im, 0, 0);
    }));
  }
  function filmDamage(g, s, dt, strength) {
    g.globalAlpha = 0.07 * strength;
    g.drawImage(pick(s.tiles), 0, 0, W, H);
    if (Math.random() < 0.08 && s.scr.length < 2) s.scr.push({ x: rnd(220, W - 220), life: Math.floor(rnd(3, 14)), a: rnd(0.12, 0.32), dark: Math.random() < 0.4 });
    for (let i = s.scr.length - 1; i >= 0; i--) {
      const c = s.scr[i];
      c.x += rnd(-2.5, 2.5);
      g.globalAlpha = c.a * strength; g.fillStyle = c.dark ? '#000' : '#fff6e6';
      g.fillRect(c.x, 0, c.dark ? 2 : 1.6, H);
      if (--c.life <= 0) s.scr.splice(i, 1);
    }
    const specks = Math.random() < 0.5 ? Math.floor(rnd(0, 4)) : 0;
    for (let i = 0; i < specks; i++) {
      g.globalAlpha = rnd(0.25, 0.6) * strength; g.fillStyle = Math.random() < 0.6 ? '#000' : '#fff8ea';
      g.beginPath(); g.ellipse(rnd(160, W - 160), rnd(40, H - 40), rnd(1.5, 5), rnd(1.5, 4), rnd(0, 3), 0, TAU); g.fill();
    }
    if (Math.random() < 0.025) {
      g.globalAlpha = 0.45 * strength; g.strokeStyle = '#0a0806'; g.lineWidth = 1.6;
      const x = rnd(250, W - 250), y = rnd(80, H - 200);
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + rnd(-60, 60), y + rnd(20, 60), x + rnd(-60, 60), y + rnd(60, 120), x + rnd(-40, 40), y + rnd(100, 170)); g.stroke();
    }
    g.globalAlpha = Math.random() * 0.05 * strength; g.fillStyle = '#fff2d8'; g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
  }
  D.vieuxfilm = {
    label: 'Vieux film (grain et rayures)', layer: 'front', rootClass: 'dc-weave',
    make: (o) => {
      const c = canvasLoop(o, () => ({ tiles: noiseTiles(5, 640, 360), scr: [] }), (g, dt, t, s) => {
        g.clearRect(0, 0, W, H);
        filmDamage(g, s, dt, 1);
      }, 18);
      const el = h('div', { class: 'dc-oldfilm' }, c.el, h('div', { class: 'dc-vignette' }));
      return { el, stop: c.stop };
    },
  };


  // ================================================================ décors des fêtes (anniversaire, enfants, mariage, Noël)
  // Leurs couleurs suivent le thème de la soirée (TR.theme.current).
  const themeCols = () => {
    const T = TR.theme;
    const th = T && T.current;
    return th ? T.confetti(th) : ['#d4af5a', '#f5e3a8', '#8e1622', '#fff3c9'];
  };
  const accentCol = () => { const th = TR.theme && TR.theme.current; return th ? th.colors.accent : '#d4af5a'; };

  // confettis qui tombent en virevoltant
  D.confettis = {
    label: 'Confettis', layer: 'front',
    make: (o) => canvasLoop(o, () => {
      const cols = themeCols();
      const P = [];
      for (let i = 0; i < 110; i++) P.push({ x: rnd(0, W), y: rnd(-H, H), w: rnd(9, 17), hh: rnd(5, 9), r: rnd(0, TAU), vr: rnd(-3, 3), f: rnd(0, TAU), vf: rnd(3, 7), vy: rnd(55, 120), sway: rnd(18, 50), ph: rnd(0, TAU), c: pick(cols) });
      return { P };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      for (const p of s.P) {
        p.y += p.vy * dt; p.r += p.vr * dt; p.f += p.vf * dt;
        if (p.y > H + 30) { p.y = -30; p.x = rnd(0, W); }
        const x = p.x + Math.sin(t * 1.3 + p.ph) * p.sway;
        g.save(); g.translate(x, p.y); g.rotate(p.r); g.scale(1, Math.cos(p.f));
        g.globalAlpha = 0.85; g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.hh / 2, p.w, p.hh);
        g.restore();
      }
    }),
  };

  // ballons qui montent doucement sur les côtés
  D.ballons = {
    label: 'Ballons', layer: 'back',
    make: (o) => canvasLoop(o, () => {
      const cols = themeCols();
      const B = [];
      for (let i = 0; i < 16; i++) {
        const side = i % 2 ? rnd(W - 330, W - 40) : rnd(40, 330);
        B.push({ x: side, y: rnd(0, H + 400), r: rnd(38, 66), vy: rnd(28, 52), ph: rnd(0, TAU), c: pick(cols) });
      }
      return { B };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      for (const b of s.B) {
        b.y -= b.vy * dt;
        if (b.y < -b.r * 3) { b.y = H + b.r * 2 + rnd(0, 300); }
        const x = b.x + Math.sin(t * 0.7 + b.ph) * 14, y = b.y, r = b.r;
        // ficelle
        g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(x, y + r * 1.15);
        g.bezierCurveTo(x + Math.sin(t + b.ph) * 12, y + r * 1.8, x - Math.sin(t + b.ph) * 12, y + r * 2.4, x + 4, y + r * 3.1); g.stroke();
        // ballon (un peu ovale), nœud, reflet
        g.globalAlpha = 0.9;
        const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.15);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.18, b.c); gr.addColorStop(1, 'rgba(0,0,0,.55)');
        g.fillStyle = b.c; g.beginPath(); g.ellipse(x, y, r * 0.88, r, 0, 0, TAU); g.fill();
        g.globalAlpha = 0.55; g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r * 0.88, r, 0, 0, TAU); g.fill();
        g.globalAlpha = 0.9; g.fillStyle = b.c;
        g.beginPath(); g.moveTo(x - 6, y + r + 8); g.lineTo(x + 6, y + r + 8); g.lineTo(x, y + r - 2); g.closePath(); g.fill();
        g.globalAlpha = 0.5; g.fillStyle = '#ffffff';
        g.beginPath(); g.ellipse(x - r * 0.38, y - r * 0.42, r * 0.12, r * 0.22, -0.5, 0, TAU); g.fill();
        g.globalAlpha = 1;
      }
    }),
  };

  // bulles irisées
  D.bulles = {
    label: 'Bulles', layer: 'back',
    make: (o) => canvasLoop(o, () => {
      const P = [];
      for (let i = 0; i < 34; i++) P.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(10, 46), vy: rnd(20, 60), ph: rnd(0, TAU), hue: rnd(0, 360) });
      return { P };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      for (const p of s.P) {
        p.y -= p.vy * dt;
        if (p.y < -p.r * 2) { p.y = H + p.r * 2; p.x = rnd(0, W); }
        const x = p.x + Math.sin(t * 0.9 + p.ph) * 22;
        const gr = g.createRadialGradient(x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.1, x, p.y, p.r);
        gr.addColorStop(0, 'rgba(255,255,255,.04)'); gr.addColorStop(0.75, `hsla(${(p.hue + t * 40) % 360},90%,75%,.10)`); gr.addColorStop(1, `hsla(${(p.hue + 120 + t * 40) % 360},90%,80%,.45)`);
        g.fillStyle = gr; g.beginPath(); g.arc(x, p.y, p.r, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(x - p.r * 0.4, p.y - p.r * 0.45, p.r * 0.16, p.r * 0.09, -0.6, 0, TAU); g.fill();
      }
    }),
  };

  // flocons de neige (trois profondeurs)
  D.flocons = {
    label: 'Flocons de neige', layer: 'front',
    make: (o) => canvasLoop(o, () => {
      const dot = glow(255, 255, 255);
      const P = [];
      for (let i = 0; i < 150; i++) { const z = rnd(0.3, 1); P.push({ x: rnd(0, W), y: rnd(0, H), z, ph: rnd(0, TAU), star: z > 0.82 && Math.random() < 0.5 }); }
      return { P, dot };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      for (const p of s.P) {
        p.y += (25 + 60 * p.z) * dt;
        if (p.y > H + 20) { p.y = -20; p.x = rnd(0, W); }
        const x = p.x + Math.sin(t * 0.6 + p.ph) * 30 * p.z, sz = 6 + 16 * p.z;
        g.globalAlpha = 0.35 + 0.55 * p.z;
        if (p.star) {
          g.strokeStyle = '#ffffff'; g.lineWidth = 1.6; g.save(); g.translate(x, p.y); g.rotate(t * 0.3 + p.ph);
          for (let k = 0; k < 6; k++) { g.rotate(TAU / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, sz * 0.9); g.moveTo(0, sz * 0.5); g.lineTo(sz * 0.22, sz * 0.7); g.moveTo(0, sz * 0.5); g.lineTo(-sz * 0.22, sz * 0.7); g.stroke(); }
          g.restore();
        } else g.drawImage(s.dot, x - sz / 2, p.y - sz / 2, sz, sz);
      }
      g.globalAlpha = 1;
    }),
  };

  // pétales qui tombent en tournoyant
  D.petales = {
    label: 'Pétales', layer: 'front',
    make: (o) => canvasLoop(o, () => {
      const cols = themeCols();
      const P = [];
      for (let i = 0; i < 46; i++) P.push({ x: rnd(0, W), y: rnd(-H, H), s: rnd(12, 24), r: rnd(0, TAU), vr: rnd(-1.4, 1.4), f: rnd(0, TAU), vf: rnd(1.5, 3), vy: rnd(40, 80), ph: rnd(0, TAU), c: pick(cols) });
      return { P };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      for (const p of s.P) {
        p.y += p.vy * dt; p.r += p.vr * dt; p.f += p.vf * dt;
        if (p.y > H + 40) { p.y = -40; p.x = rnd(0, W); }
        const x = p.x + Math.sin(t * 0.8 + p.ph) * 60;
        g.save(); g.translate(x, p.y); g.rotate(p.r); g.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(p.f)));
        g.globalAlpha = 0.8; g.fillStyle = p.c;
        g.beginPath(); g.moveTo(0, -p.s); g.bezierCurveTo(p.s * 0.9, -p.s * 0.5, p.s * 0.6, p.s * 0.7, 0, p.s); g.bezierCurveTo(-p.s * 0.6, p.s * 0.7, -p.s * 0.9, -p.s * 0.5, 0, -p.s); g.fill();
        g.globalAlpha = 0.25; g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(-p.s * 0.15, -p.s * 0.2, p.s * 0.15, p.s * 0.45, 0.3, 0, TAU); g.fill();
        g.restore();
      }
      g.globalAlpha = 1;
    }),
  };

  // guirlande lumineuse en haut de l'écran, ampoules qui scintillent
  D.guirlande = {
    label: 'Guirlande lumineuse', layer: 'front',
    make: (o) => canvasLoop(o, () => {
      const cols = themeCols();
      const L = [];
      const swags = [[150, 960, 34, 120], [960, 1770, 34, 120], [-40, 560, 70, 90], [1360, 1960, 70, 90]];
      for (const [x0, x1, y0, sag] of swags) {
        const n = Math.round((x1 - x0) / 62);
        for (let i = 0; i <= n; i++) { const k = i / n; L.push({ x: x0 + (x1 - x0) * k, y: y0 + Math.sin(Math.PI * k) * sag, c: cols[(L.length) % cols.length], ph: rnd(0, TAU), sp: rnd(1.5, 3.2) }); }
      }
      return { L, swags };
    }, (g, dt, t, s) => {
      g.clearRect(0, 0, W, H);
      g.strokeStyle = 'rgba(20,20,20,.9)'; g.lineWidth = 2.2;
      for (const [x0, x1, y0, sag] of s.swags) {
        g.beginPath();
        for (let i = 0; i <= 40; i++) { const k = i / 40, x = x0 + (x1 - x0) * k, y = y0 + Math.sin(Math.PI * k) * sag; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
        g.stroke();
      }
      for (const b of s.L) {
        const on = 0.55 + 0.45 * Math.sin(t * b.sp + b.ph);
        const gr = g.createRadialGradient(b.x, b.y + 12, 0, b.x, b.y + 12, 34);
        gr.addColorStop(0, b.c); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalAlpha = 0.35 * on; g.fillStyle = gr; g.beginPath(); g.arc(b.x, b.y + 12, 34, 0, TAU); g.fill();
        g.globalAlpha = 0.6 + 0.4 * on; g.fillStyle = b.c; g.beginPath(); g.ellipse(b.x, b.y + 12, 6.5, 10, 0, 0, TAU); g.fill();
        g.globalAlpha = 1; g.fillStyle = '#2a2a2a'; g.fillRect(b.x - 4, b.y - 1, 8, 6);
      }
      g.globalAlpha = 1;
    }),
  };

  TR.DECORS = D;

  // ================================================================ ouvertures
  const I = {};

  // Compte à rebours de film : 5, 4, 3, 2, 1, puis flash
  I.amorce = {
    label: 'Compte à rebours de film 5, 4, 3, 2, 1',
    play(S, v, done) {
      const N = 5;
      const el = h('div', { class: 'in-amorce' });
      const c = canvasLoop({ preview: S.opts.preview }, () => ({ tiles: noiseTiles(4, 640, 360), scr: [], t0: null, last: -1, ended: false, fl: 1, flT: 0 }), (g, dt, t, s) => {
        if (s.t0 === null) s.t0 = t;
        const e = t - s.t0;
        const sec = Math.floor(e);
        if (sec < N && sec !== s.last) { s.last = sec; if (!S.opts.preview && TR.sfx) TR.sfx.play('beep'); }
        if (e >= N && !s.ended) { s.ended = true; el.classList.add('out'); setTimeout(finish, 650); }
        s.flT -= dt;
        if (s.flT <= 0) { s.fl = 0.9 + Math.random() * 0.1; s.flT = 1 / 12; }
        const cx = W / 2 + rnd(-1.5, 1.5), cy = H / 2 + rnd(-1.5, 1.5);
        // fond gris chaud, assombri par le balayage
        const bg = g.createRadialGradient(cx, cy, 80, cx, cy, 1150);
        bg.addColorStop(0, `rgba(${Math.round(198 * s.fl)},${Math.round(190 * s.fl)},${Math.round(172 * s.fl)},1)`);
        bg.addColorStop(1, '#3a352d');
        g.fillStyle = bg; g.fillRect(0, 0, W, H);
        if (e < N) {
          const frac = e - sec;
          g.fillStyle = 'rgba(20,16,10,.38)';
          g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 1400, -Math.PI / 2, -Math.PI / 2 + frac * TAU); g.closePath(); g.fill();
          g.strokeStyle = 'rgba(20,16,10,.85)'; g.lineWidth = 5;
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(-Math.PI / 2 + frac * TAU) * 1400, cy + Math.sin(-Math.PI / 2 + frac * TAU) * 1400); g.stroke();
        }
        // réticule et cercles
        g.strokeStyle = '#f5efe0'; g.lineWidth = 12;
        g.beginPath(); g.arc(cx, cy, 390, 0, TAU); g.stroke();
        g.beginPath(); g.arc(cx, cy, 318, 0, TAU); g.stroke();
        g.strokeStyle = '#17120c'; g.lineWidth = 5;
        g.beginPath(); g.arc(cx, cy, 404, 0, TAU); g.stroke();
        g.beginPath(); g.arc(cx, cy, 304, 0, TAU); g.stroke();
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke();
        if (e < N) {
          g.fillStyle = '#120e09';
          g.font = '900 430px "Josefin Sans", "Helvetica Neue", Arial, sans-serif';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(String(N - sec), cx, cy + 34);
        }
        filmDamage(g, s, dt, 1.6);
        if (e >= N) { g.globalAlpha = Math.max(0, 1 - (e - N) / 0.35); g.fillStyle = '#fffdf6'; g.fillRect(0, 0, W, H); g.globalAlpha = 1; }
      });
      el.appendChild(c.el);
      let finished = false;
      function finish() { if (finished) return; finished = true; c.stop(); done(); }
      if (reduce()) setTimeout(() => { el.classList.add('out'); setTimeout(finish, 650); }, 1500);
      return { el, stop() { finished = true; c.stop(); } };
    },
  };

  // Clap de cinéma
  function clapSvg(prod, scene, take, date) {
    const stripes = 'url(#dc-stripes)';
    return `<svg class="clap-svg" viewBox="0 0 1000 820" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <pattern id="dc-stripes" width="120" height="120" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)">
      <rect width="60" height="120" fill="#f4f1ea"/><rect x="60" width="60" height="120" fill="#121212"/>
    </pattern>
    <linearGradient id="dc-slate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2a2a"/><stop offset="1" stop-color="#151515"/></linearGradient>
  </defs>
  <g class="clap-stick">
    <rect x="18" y="40" width="964" height="96" rx="10" fill="${stripes}" stroke="#0b0b0b" stroke-width="6"/>
    <circle cx="58" cy="128" r="16" fill="#8d8d8d" stroke="#2b2b2b" stroke-width="5"/>
  </g>
  <rect x="18" y="146" width="964" height="96" rx="8" fill="${stripes}" stroke="#0b0b0b" stroke-width="6"/>
  <rect x="18" y="248" width="964" height="560" rx="22" fill="url(#dc-slate)" stroke="#0b0b0b" stroke-width="6"/>
  <g stroke="#ece6d6" stroke-width="5" stroke-linecap="round" opacity=".85">
    <line x1="48" y1="420" x2="952" y2="420"/><line x1="48" y1="580" x2="952" y2="580"/>
    <line x1="500" y1="420" x2="500" y2="780"/>
  </g>
  <g fill="#cfc8b6" font-family="'Josefin Sans', Arial, sans-serif" font-weight="700" font-size="30" letter-spacing="5">
    <text x="58" y="300">PRODUCTION</text><text x="58" y="465">SCÈNE</text><text x="540" y="465">PRISE</text>
    <text x="58" y="625">RÉALISATION</text><text x="540" y="625">DATE</text>
  </g>
  <g fill="#fbf7ee" font-family="'Playfair Display', Georgia, serif" font-style="italic" font-weight="700">
    <text class="clap-prod" x="500" y="384" text-anchor="middle" font-size="64">${esc(prod)}</text>
    <text x="270" y="548" text-anchor="middle" font-size="92">${esc(scene)}</text>
    <text x="725" y="548" text-anchor="middle" font-size="92">${esc(take)}</text>
    <text x="270" y="722" text-anchor="middle" font-size="46">${esc(String((window.TR_EVENT && window.TR_EVENT.title) || "La salle").split(/\s+/).slice(0, 2).join(" ").slice(0, 14))}</text>
    <text x="725" y="722" text-anchor="middle" font-size="58">${esc(date)}</text>
  </g>
</svg>`;
  }
  I.clap = {
    label: 'Clap de cinéma',
    play(S, v, done) {
      const d = new Date();
      const date = String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
      const board = h('div', { class: 'clap-board', html: clapSvg(v.title || 'Tapis Rouge', String((v.index || 0) + 1), '1', date) });
      const el = h('div', { class: 'in-clap' }, board);
      // titre trop long : on réduit la taille
      requestAnimationFrame(() => {
        const t = board.querySelector('.clap-prod');
        try { let fs = 64; while (t.getComputedTextLength() > 860 && fs > 28) { fs -= 4; t.setAttribute('font-size', fs); } } catch (e) { /* rien */ }
      });
      const timers = [];
      const at = (ms, fn) => timers.push(setTimeout(fn, reduce() ? Math.min(ms, 300) : ms));
      at(30, () => el.classList.add('in'));
      at(1250, () => { el.classList.add('snap'); });
      at(1330, () => { if (!S.opts.preview && TR.sfx) TR.sfx.play('clap'); el.classList.add('shake'); });
      at(2050, () => el.classList.add('out'));
      at(2650, () => done());
      return { el, stop() { timers.forEach(clearTimeout); } };
    },
  };

  TR.INTROS = I;
})();
